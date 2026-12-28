-- PHOTOTHEORY: keep face groups strictly scoped to one consented subject.
-- Existing groups are split by consent before the new NOT NULL constraint is applied.

alter table public.face_groups
  add column if not exists consent_id uuid;

do $migration$
declare
  v_group record;
  v_consent record;
  v_new_group_id uuid;
  v_first_consent boolean;
  v_next_label integer;
begin
  for v_group in
    select g.id, g.studio_id, g.gallery_id, g.group_status, g.confidence_score
    from public.face_groups g
  loop
    v_first_consent := true;

    for v_consent in
      select
        e.consent_id,
        count(*)::integer as face_count,
        (array_agg(e.photo_id order by e.created_at))[1] as representative_photo_id
      from public.face_group_members gm
      join public.face_embeddings e
        on e.id = gm.embedding_id
       and e.studio_id = gm.studio_id
       and e.gallery_id = gm.gallery_id
      where gm.group_id = v_group.id
        and gm.studio_id = v_group.studio_id
        and gm.gallery_id = v_group.gallery_id
      group by e.consent_id
      order by e.consent_id
    loop
      if v_consent.consent_id is null then
        raise exception 'Cannot migrate face group % because an embedding has no consent record', v_group.id;
      end if;

      if v_first_consent then
        v_new_group_id := v_group.id;
        update public.face_groups
        set consent_id = v_consent.consent_id,
            face_count = v_consent.face_count,
            representative_photo_id = v_consent.representative_photo_id,
            updated_at = pg_catalog.now()
        where id = v_group.id
          and studio_id = v_group.studio_id
          and gallery_id = v_group.gallery_id;
        v_first_consent := false;
      else
        select count(*)::integer + 1
          into v_next_label
        from public.face_groups
        where studio_id = v_group.studio_id
          and gallery_id = v_group.gallery_id;

        insert into public.face_groups (
          studio_id, gallery_id, consent_id, group_label,
          representative_photo_id, face_count, group_status, confidence_score
        ) values (
          v_group.studio_id, v_group.gallery_id, v_consent.consent_id,
          'Person ' || v_next_label::text,
          v_consent.representative_photo_id, v_consent.face_count,
          v_group.group_status, v_group.confidence_score
        )
        returning id into v_new_group_id;

        update public.face_group_members gm
        set group_id = v_new_group_id
        where gm.group_id = v_group.id
          and gm.studio_id = v_group.studio_id
          and gm.gallery_id = v_group.gallery_id
          and exists (
            select 1
            from public.face_embeddings e
            where e.id = gm.embedding_id
              and e.studio_id = gm.studio_id
              and e.gallery_id = gm.gallery_id
              and e.consent_id = v_consent.consent_id
          );
      end if;
    end loop;

    if v_first_consent then
      delete from public.face_group_members
      where group_id = v_group.id
        and studio_id = v_group.studio_id
        and gallery_id = v_group.gallery_id;

      delete from public.face_groups
      where id = v_group.id
        and studio_id = v_group.studio_id
        and gallery_id = v_group.gallery_id;
    end if;
  end loop;
end;
$migration$;

alter table public.face_groups
  alter column consent_id set not null;

do $constraint$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'face_groups_consent_scope_fkey'
      and conrelid = 'public.face_groups'::regclass
  ) then
    alter table public.face_groups
      add constraint face_groups_consent_scope_fkey
      foreign key (consent_id, studio_id, gallery_id)
      references public.face_search_consents (id, studio_id, gallery_id)
      on delete cascade;
  end if;
end;
$constraint$;

create index if not exists idx_face_groups_consent_scope
  on public.face_groups (consent_id, studio_id, gallery_id);

-- Assign one explicitly consented embedding to a group belonging to that same consent.
create or replace function public.assign_face_embedding_to_group(
  p_embedding_id uuid,
  p_max_cosine_distance double precision default 0.35
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_target record;
  v_group_id uuid;
  v_distance double precision;
  v_group_label text;
  v_group_count integer;
begin
  if p_max_cosine_distance is null
     or p_max_cosine_distance < 0
     or p_max_cosine_distance > 2 then
    raise exception 'Invalid cosine distance threshold';
  end if;

  select e.*, c.consent_status, c.expires_at
    into v_target
  from public.face_embeddings e
  join public.face_search_consents c
    on c.id = e.consent_id
   and c.studio_id = e.studio_id
   and c.gallery_id = e.gallery_id
  where e.id = p_embedding_id
  for update of e;

  if not found then
    raise exception 'Face embedding not found';
  end if;

  if v_target.consent_status <> 'granted'
     or (v_target.expires_at is not null and v_target.expires_at <= pg_catalog.now()) then
    raise exception 'Active consent is required for face grouping';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_target.gallery_id::text));

  -- Idempotency: do not move an embedding that has already been grouped.
  select gm.group_id
    into v_group_id
  from public.face_group_members gm
  join public.face_groups g
    on g.id = gm.group_id
   and g.studio_id = gm.studio_id
   and g.gallery_id = gm.gallery_id
  where gm.embedding_id = v_target.id
    and gm.studio_id = v_target.studio_id
    and gm.gallery_id = v_target.gallery_id
    and g.consent_id = v_target.consent_id
  limit 1;

  if found then
    return pg_catalog.jsonb_build_object(
      'success', true,
      'group_id', v_group_id,
      'cosine_distance', 0
    );
  end if;

  -- Never compare or group embeddings across separate consent records.
  select gm.group_id,
         (candidate.embedding OPERATOR(extensions.<=>) v_target.embedding)::double precision
    into v_group_id, v_distance
  from public.face_group_members gm
  join public.face_groups g
    on g.id = gm.group_id
   and g.studio_id = gm.studio_id
   and g.gallery_id = gm.gallery_id
   and g.consent_id = v_target.consent_id
  join public.face_embeddings candidate
    on candidate.id = gm.embedding_id
   and candidate.studio_id = gm.studio_id
   and candidate.gallery_id = gm.gallery_id
   and candidate.consent_id = v_target.consent_id
  join public.face_search_consents candidate_consent
    on candidate_consent.id = candidate.consent_id
   and candidate_consent.studio_id = candidate.studio_id
   and candidate_consent.gallery_id = candidate.gallery_id
  where gm.studio_id = v_target.studio_id
    and gm.gallery_id = v_target.gallery_id
    and candidate.id <> v_target.id
    and candidate.model_name = v_target.model_name
    and candidate.model_version = v_target.model_version
    and candidate_consent.consent_status = 'granted'
    and (candidate_consent.expires_at is null or candidate_consent.expires_at > pg_catalog.now())
  order by candidate.embedding OPERATOR(extensions.<=>) v_target.embedding
  limit 1;

  if v_group_id is null or v_distance is null or v_distance > p_max_cosine_distance then
    select pg_catalog.count(*)::integer + 1
      into v_group_count
    from public.face_groups
    where studio_id = v_target.studio_id
      and gallery_id = v_target.gallery_id;

    v_group_label := 'Person ' || v_group_count::text;

    insert into public.face_groups (
      studio_id, gallery_id, consent_id, group_label, representative_photo_id,
      face_count, confidence_score
    ) values (
      v_target.studio_id, v_target.gallery_id, v_target.consent_id,
      v_group_label, v_target.photo_id, 0, 1
    )
    returning id into v_group_id;

    v_distance := 0;
  end if;

  insert into public.face_group_members (
    group_id, embedding_id, studio_id, gallery_id
  ) values (
    v_group_id, v_target.id, v_target.studio_id, v_target.gallery_id
  )
  on conflict do nothing;

  update public.face_groups g
  set face_count = (
        select pg_catalog.count(*)::integer
        from public.face_group_members gm
        where gm.group_id = g.id
          and gm.studio_id = g.studio_id
          and gm.gallery_id = g.gallery_id
      ),
      updated_at = pg_catalog.now()
  where g.id = v_group_id
    and g.studio_id = v_target.studio_id
    and g.gallery_id = v_target.gallery_id
    and g.consent_id = v_target.consent_id;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'group_id', v_group_id,
    'cosine_distance', v_distance
  );
end;
$function$;

revoke all on function public.assign_face_embedding_to_group(uuid, double precision) from public;
revoke all on function public.assign_face_embedding_to_group(uuid, double precision) from anon;
revoke all on function public.assign_face_embedding_to_group(uuid, double precision) from authenticated;
grant execute on function public.assign_face_embedding_to_group(uuid, double precision) to service_role;


-- Mark a processing job complete while serializing against consent withdrawal.
create or replace function public.complete_face_embedding_job(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_consent_id uuid;
  v_studio_id uuid;
  v_gallery_id uuid;
  v_consent_status text;
  v_expires_at timestamptz;
begin
  select j.consent_id, j.studio_id, j.gallery_id
    into v_consent_id, v_studio_id, v_gallery_id
  from public.face_search_jobs j
  where j.id = p_job_id;

  if not found or v_consent_id is null then
    raise exception 'Face-processing job not found or has no consent';
  end if;

  select c.consent_status, c.expires_at
    into v_consent_status, v_expires_at
  from public.face_search_consents c
  where c.id = v_consent_id
    and c.studio_id = v_studio_id
    and c.gallery_id = v_gallery_id
  for update;

  if not found
     or v_consent_status <> 'granted'
     or (v_expires_at is not null and v_expires_at <= pg_catalog.now()) then
    raise exception 'Active consent is required to complete face processing';
  end if;

  update public.face_search_jobs j
  set status = 'completed',
      error_code = null,
      error_message = null,
      completed_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where j.id = p_job_id
    and j.consent_id = v_consent_id
    and j.studio_id = v_studio_id
    and j.gallery_id = v_gallery_id
    and j.status = 'processing';

  if not found then
    raise exception 'Face-processing job is no longer processing';
  end if;

  return true;
end;
$function$;

revoke all on function public.complete_face_embedding_job(uuid) from public;
revoke all on function public.complete_face_embedding_job(uuid) from anon;
revoke all on function public.complete_face_embedding_job(uuid) from authenticated;
grant execute on function public.complete_face_embedding_job(uuid) to service_role;


-- Recover jobs left in processing after a worker crash or timeout.
-- A three-minute lease is longer than the provider's 45-second request timeout.
create or replace function public.recover_stale_face_search_jobs()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_recovered integer;
begin
  with stale_jobs as (
    select
      j.id,
      (c.id is not null
        and c.consent_status = 'granted'
        and (c.expires_at is null or c.expires_at > pg_catalog.now())) as consent_active,
      (j.attempts >= j.max_attempts) as attempts_exhausted
    from public.face_search_jobs j
    left join public.face_search_consents c
      on c.id = j.consent_id
     and c.studio_id = j.studio_id
     and c.gallery_id = j.gallery_id
    where j.status = 'processing'
      and j.started_at < pg_catalog.now() - interval '3 minutes'
    for update of j skip locked
  ),
  recovered as (
    update public.face_search_jobs j
    set status = case
          when not s.consent_active then 'cancelled'
          when s.attempts_exhausted then 'failed'
          else 'queued'
        end,
        error_code = case
          when not s.consent_active then 'consent_unavailable'
          else 'worker_timeout'
        end,
        error_message = case
          when not s.consent_active then 'Consent is missing, withdrawn or expired.'
          else 'The worker did not finish before its processing lease expired.'
        end,
        started_at = null,
        completed_at = case
          when not s.consent_active or s.attempts_exhausted then pg_catalog.now()
          else null
        end,
        scheduled_at = pg_catalog.now(),
        updated_at = pg_catalog.now()
    from stale_jobs s
    where j.id = s.id
    returning j.id
  )
  select pg_catalog.count(*)::integer into v_recovered from recovered;

  return v_recovered;
end;
$function$;

revoke all on function public.recover_stale_face_search_jobs() from public;
revoke all on function public.recover_stale_face_search_jobs() from anon;
revoke all on function public.recover_stale_face_search_jobs() from authenticated;
grant execute on function public.recover_stale_face_search_jobs() to service_role;
