-- PHOTOTHEORY: assign one explicitly consented embedding to a gallery face group.
-- Run this migration in Supabase before enabling the background worker.
-- The caller must be a trusted server using the service role. No client execution is granted.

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

  -- Only compare embeddings whose own consent remains active and whose model matches.
  select gm.group_id, (candidate.embedding OPERATOR(extensions.<=>) v_target.embedding)::double precision
    into v_group_id, v_distance
  from public.face_group_members gm
  join public.face_embeddings candidate
    on candidate.id = gm.embedding_id
   and candidate.studio_id = gm.studio_id
   and candidate.gallery_id = gm.gallery_id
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
      studio_id, gallery_id, group_label, representative_photo_id,
      face_count, confidence_score
    ) values (
      v_target.studio_id, v_target.gallery_id, v_group_label,
      v_target.photo_id, 0, 1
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
    and g.gallery_id = v_target.gallery_id;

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
-- Both this function and withdraw_face_search_consent lock the consent row first.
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
