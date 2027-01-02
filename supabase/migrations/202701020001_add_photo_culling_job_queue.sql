-- PHOTOTHEORY: asynchronous, per-photo culling jobs.
-- The browser can enqueue work but cannot directly create or claim jobs.

create table if not exists public.photo_culling_jobs (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  gallery_id uuid not null references public.galleries(id) on delete cascade,
  photo_id uuid not null references public.photos(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 5),
  error_message text null check (error_message is null or length(error_message) <= 500),
  started_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists photo_culling_jobs_queue_idx
  on public.photo_culling_jobs (created_at asc)
  where status = 'queued';

create index if not exists photo_culling_jobs_gallery_idx
  on public.photo_culling_jobs (studio_id, gallery_id, created_at desc);

create unique index if not exists photo_culling_jobs_one_active_per_photo
  on public.photo_culling_jobs (photo_id)
  where status in ('queued', 'processing');

alter table public.photo_culling_jobs enable row level security;

drop policy if exists "Active studio members can view photo culling jobs"
  on public.photo_culling_jobs;
create policy "Active studio members can view photo culling jobs"
  on public.photo_culling_jobs
  for select to authenticated
  using (
    exists (
      select 1 from public.studio_members member
      where member.studio_id = photo_culling_jobs.studio_id
        and member.user_id = (select auth.uid())
        and member.status = 'active'
    )
  );

revoke all on public.photo_culling_jobs from anon, authenticated;
grant select on public.photo_culling_jobs to authenticated;
grant all on public.photo_culling_jobs to service_role;

create or replace function public.enqueue_photo_culling_jobs(
  p_studio_id uuid,
  p_gallery_id uuid,
  p_photo_ids uuid[],
  p_requested_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_photo_count integer;
  v_inserted integer;
  v_jobs jsonb;
begin
  if p_studio_id is null or p_gallery_id is null or p_requested_by is null
    or p_photo_ids is null or cardinality(p_photo_ids) < 1
    or cardinality(p_photo_ids) > 4
  then
    raise exception 'Invalid photo culling job request';
  end if;

  if (select count(distinct input.photo_id) from unnest(p_photo_ids) as input(photo_id)) <> cardinality(p_photo_ids) then
    raise exception 'Duplicate photo IDs are not allowed';
  end if;

  if not exists (
    select 1 from public.studio_members member
    where member.studio_id = p_studio_id
      and member.user_id = p_requested_by
      and member.status = 'active'
      and member.role in ('owner', 'admin', 'photographer')
  ) then
    raise exception 'Active photo culling permission is required';
  end if;

  if not exists (
    select 1 from public.galleries gallery
    where gallery.id = p_gallery_id
      and gallery.studio_id = p_studio_id
      and gallery.status <> 'archived'
  ) then
    raise exception 'Gallery is unavailable for photo culling';
  end if;

  select count(*) into v_photo_count
  from public.photos photo
  where photo.id = any(p_photo_ids)
    and photo.studio_id = p_studio_id
    and photo.gallery_id = p_gallery_id
    and photo.processing_status = 'ready';

  if v_photo_count <> cardinality(p_photo_ids) then
    raise exception 'One or more selected photos are unavailable';
  end if;

  insert into public.photo_culling_jobs (
    studio_id, gallery_id, photo_id, requested_by
  )
  select p_studio_id, p_gallery_id, selected.photo_id, p_requested_by
  from unnest(p_photo_ids) as selected(photo_id)
  on conflict (photo_id) where status in ('queued', 'processing') do nothing;

  get diagnostics v_inserted = row_count;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', job.id,
    'photo_id', job.photo_id,
    'status', job.status,
    'attempts', job.attempts,
    'error_message', job.error_message
  ) order by job.created_at), '[]'::jsonb)
  into v_jobs
  from public.photo_culling_jobs job
  where job.gallery_id = p_gallery_id
    and job.studio_id = p_studio_id
    and job.photo_id = any(p_photo_ids)
    and job.status in ('queued', 'processing');

  return jsonb_build_object('inserted', v_inserted, 'jobs', v_jobs);
end;
$$;

create or replace function public.claim_photo_culling_job()
returns setof public.photo_culling_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job_id uuid;
begin
  select job.id into v_job_id
  from public.photo_culling_jobs job
  where job.status = 'queued'
    and job.attempts < job.max_attempts
  order by job.created_at asc
  for update skip locked
  limit 1;

  if v_job_id is null then
    return;
  end if;

  return query
  update public.photo_culling_jobs job
  set status = 'processing',
      attempts = attempts + 1,
      started_at = now(),
      completed_at = null,
      error_message = null,
      updated_at = now()
  where job.id = v_job_id
  returning job.*;
end;
$$;

create or replace function public.recover_stale_photo_culling_jobs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.photo_culling_jobs
  set status = case when attempts < max_attempts then 'queued' else 'failed' end,
      error_message = 'Worker lease expired before completion.',
      started_at = null,
      completed_at = case when attempts < max_attempts then null else now() end,
      updated_at = now()
  where status = 'processing'
    and started_at < now() - interval '15 minutes';

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.enqueue_photo_culling_jobs(uuid, uuid, uuid[], uuid) from public, anon, authenticated;
revoke all on function public.claim_photo_culling_job() from public, anon, authenticated;
revoke all on function public.recover_stale_photo_culling_jobs() from public, anon, authenticated;
grant execute on function public.enqueue_photo_culling_jobs(uuid, uuid, uuid[], uuid) to service_role;
grant execute on function public.claim_photo_culling_job() to service_role;
grant execute on function public.recover_stale_photo_culling_jobs() to service_role;
