-- PHOTOTHEORY: version-control the four core face-processing RPCs.
-- These definitions were previously created manually in the development Supabase project.
-- Keep all biometric job operations behind service_role and revalidate consent in SQL.

create or replace function public.claim_face_search_job()
returns setof public.face_search_jobs
language plpgsql
security definer
set search_path = ''
as $function$
declare
  selected_job_id uuid;
begin
  select j.id
    into selected_job_id
  from public.face_search_jobs as j
  inner join public.face_search_consents as c
    on c.id = j.consent_id
   and c.studio_id = j.studio_id
   and c.gallery_id = j.gallery_id
  where j.status = 'queued'
    and j.scheduled_at <= pg_catalog.now()
    and j.attempts < j.max_attempts
    and j.consent_id is not null
    and (
      j.job_type = 'delete_subject_data'
      or (
        c.consent_status = 'granted'
        and (
          c.expires_at is null
          or c.expires_at > pg_catalog.now()
        )
      )
    )
  order by j.priority asc, j.scheduled_at asc, j.created_at asc
  limit 1
  for update of j skip locked;

  if selected_job_id is null then
    return;
  end if;

  return query
  update public.face_search_jobs as j
  set
    status = 'processing',
    attempts = j.attempts + 1,
    started_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where j.id = selected_job_id
  returning j.*;
end;
$function$;

revoke all on function public.claim_face_search_job() from public;
revoke all on function public.claim_face_search_job() from anon;
revoke all on function public.claim_face_search_job() from authenticated;
grant execute on function public.claim_face_search_job() to service_role;


create or replace function public.create_face_embedding_job(
  p_studio_id uuid,
  p_gallery_id uuid,
  p_photo_id uuid,
  p_consent_id uuid,
  p_requested_by uuid,
  p_face_region jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_consent public.face_search_consents%rowtype;
  v_job public.face_search_jobs%rowtype;
  v_x numeric;
  v_y numeric;
  v_width numeric;
  v_height numeric;
  v_metadata jsonb;
begin
  -- Validate the selected normalized bounding box.
  if p_face_region is null
     or pg_catalog.jsonb_typeof(p_face_region) <> 'object'
     or pg_catalog.jsonb_object_length(p_face_region) <> 4
     or pg_catalog.jsonb_typeof(p_face_region -> 'x') is distinct from 'number'
     or pg_catalog.jsonb_typeof(p_face_region -> 'y') is distinct from 'number'
     or pg_catalog.jsonb_typeof(p_face_region -> 'width') is distinct from 'number'
     or pg_catalog.jsonb_typeof(p_face_region -> 'height') is distinct from 'number'
  then
    raise exception 'Invalid face region';
  end if;

  v_x := (p_face_region ->> 'x')::numeric;
  v_y := (p_face_region ->> 'y')::numeric;
  v_width := (p_face_region ->> 'width')::numeric;
  v_height := (p_face_region ->> 'height')::numeric;

  if v_x < 0 or v_y < 0
     or v_width <= 0 or v_height <= 0
     or v_x + v_width > 1
     or v_y + v_height > 1
  then
    raise exception 'Face region must be inside normalized image bounds';
  end if;

  if p_embedding is null then
    raise exception 'Embedding is required';
  end if;

  -- Lock consent first, matching withdrawal and embedding saving.
  select *
    into v_consent
  from public.face_search_consents
  where id = p_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id
  for update;

  if not found
     or v_consent.consent_status <> 'granted'
     or (
       v_consent.expires_at is not null
       and v_consent.expires_at <= pg_catalog.now()
     )
  then
    raise exception 'Valid active consent is required';
  end if;

  if not exists (
    select 1
    from public.galleries g
    where g.id = p_gallery_id
      and g.studio_id = p_studio_id
      and g.status <> 'archived'
  ) then
    raise exception 'Gallery is unavailable';
  end if;

  if not exists (
    select 1
    from public.photos p
    where p.id = p_photo_id
      and p.studio_id = p_studio_id
      and p.gallery_id = p_gallery_id
      and p.processing_status = 'ready'
  ) then
    raise exception 'Ready photo not found in this gallery';
  end if;

  v_metadata := pg_catalog.jsonb_build_object(
    'face_region', p_face_region,
    'selection_version', 'phototheory-face-region-v1'
  );

  -- Reuse an existing job for the same consent, photo and region.
  select *
    into v_job
  from public.face_search_jobs
  where studio_id = p_studio_id
    and gallery_id = p_gallery_id
    and photo_id = p_photo_id
    and consent_id = p_consent_id
    and job_type = 'generate_embeddings'
    and status in ('queued', 'processing', 'completed')
    and input_metadata = v_metadata
  order by created_at desc
  limit 1;

  if found then
    return pg_catalog.jsonb_build_object(
      'success', true,
      'created', false,
      'job_id', v_job.id,
      'status', v_job.status
    );
  end if;

  insert into public.face_search_jobs (
    studio_id,
    gallery_id,
    photo_id,
    consent_id,
    requested_by,
    job_type,
    status,
    input_metadata
  )
  values (
    p_studio_id,
    p_gallery_id,
    p_photo_id,
    p_consent_id,
    p_requested_by,
    'generate_embeddings',
    'queued',
    v_metadata
  )
  returning * into v_job;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'created', true,
    'job_id', v_job.id,
    'status', v_job.status
  );
end;
$function$;

revoke all on function public.create_face_embedding_job(uuid, uuid, uuid, uuid, uuid, jsonb) from public;
revoke all on function public.create_face_embedding_job(uuid, uuid, uuid, uuid, uuid, jsonb) from anon;
revoke all on function public.create_face_embedding_job(uuid, uuid, uuid, uuid, uuid, jsonb) from authenticated;
grant execute on function public.create_face_embedding_job(uuid, uuid, uuid, uuid, uuid, jsonb) to service_role;


create or replace function public.save_face_embedding_for_job(
  p_job_id uuid,
  p_embedding extensions.vector(512),
  p_face_index integer,
  p_face_region jsonb,
  p_quality_score numeric,
  p_model_name text,
  p_model_version text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_job public.face_search_jobs%rowtype;
  v_consent public.face_search_consents%rowtype;
  v_embedding_id uuid;
  v_consent_id uuid;
  v_studio_id uuid;
  v_gallery_id uuid;
begin
  -- Read identifiers without locking the job.
  select consent_id, studio_id, gallery_id
    into v_consent_id, v_studio_id, v_gallery_id
  from public.face_search_jobs
  where id = p_job_id;

  if not found or v_consent_id is null then
    raise exception 'Job or consent reference not found';
  end if;

  -- Lock consent first, matching the withdrawal function.
  select *
    into v_consent
  from public.face_search_consents
  where id = v_consent_id
    and studio_id = v_studio_id
    and gallery_id = v_gallery_id
  for update;

  if not found
     or v_consent.consent_status <> 'granted'
     or (
       v_consent.expires_at is not null
       and v_consent.expires_at <= pg_catalog.now()
     )
  then
    raise exception 'Valid consent is required';
  end if;

  -- Lock the job only after acquiring the consent lock.
  select *
    into v_job
  from public.face_search_jobs
  where id = p_job_id
  for update;

  if not found
     or v_job.status <> 'processing'
     or v_job.consent_id is distinct from v_consent_id
     or v_job.studio_id is distinct from v_studio_id
     or v_job.gallery_id is distinct from v_gallery_id
  then
    raise exception 'Active processing job not found';
  end if;

  if v_job.job_type <> 'generate_embeddings'
     or v_job.photo_id is null
  then
    raise exception 'Invalid embedding job';
  end if;

  if v_job.input_metadata -> 'face_region' is null
     or v_job.input_metadata -> 'face_region' is distinct from p_face_region
  then
    raise exception 'Face region does not match photographer selection';
  end if;

  if not exists (
    select 1
    from public.photos p
    where p.id = v_job.photo_id
      and p.studio_id = v_job.studio_id
      and p.gallery_id = v_job.gallery_id
  ) then
    raise exception 'Photo does not belong to this gallery';
  end if;

  if p_face_index is null or p_face_index < 0 then
    raise exception 'Invalid face index';
  end if;

  if p_quality_score is not null
     and (p_quality_score < 0 or p_quality_score > 1)
  then
    raise exception 'Invalid quality score';
  end if;

  if p_model_name is null
     or pg_catalog.length(pg_catalog.btrim(p_model_name)) = 0
     or p_model_version is null
     or pg_catalog.length(pg_catalog.btrim(p_model_version)) = 0
  then
    raise exception 'Model name and version are required';
  end if;

  insert into public.face_embeddings (
    studio_id,
    gallery_id,
    photo_id,
    consent_id,
    embedding,
    face_index,
    face_region,
    quality_score,
    model_name,
    model_version
  )
  values (
    v_job.studio_id,
    v_job.gallery_id,
    v_job.photo_id,
    v_job.consent_id,
    p_embedding,
    p_face_index,
    p_face_region,
    p_quality_score,
    p_model_name,
    p_model_version
  )
  returning id into v_embedding_id;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'embedding_id', v_embedding_id,
    'job_id', v_job.id,
    'consent_id', v_consent.id
  );
end;
$function$;

revoke all on function public.save_face_embedding_for_job(uuid, extensions.vector, integer, jsonb, numeric, text, text) from public;
revoke all on function public.save_face_embedding_for_job(uuid, extensions.vector, integer, jsonb, numeric, text, text) from anon;
revoke all on function public.save_face_embedding_for_job(uuid, extensions.vector, integer, jsonb, numeric, text, text) from authenticated;
grant execute on function public.save_face_embedding_for_job(uuid, extensions.vector, integer, jsonb, numeric, text, text) to service_role;


create or replace function public.withdraw_face_search_consent(
  p_consent_id uuid,
  p_studio_id uuid,
  p_gallery_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_consent_id uuid;
  v_cancelled_jobs integer := 0;
  v_deleted_embeddings integer := 0;
  v_deleted_groups integer := 0;
begin
  -- Lock and withdraw the exact consent record.
  update public.face_search_consents
  set
    consent_status = 'withdrawn',
    withdrawn_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where id = p_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id
    and consent_status in ('pending', 'granted')
  returning id into v_consent_id;

  if v_consent_id is null then
    raise exception 'Active consent record not found';
  end if;

  -- Cancel queued jobs for this consent.
  update public.face_search_jobs
  set
    status = 'cancelled',
    error_code = 'consent_withdrawn',
    error_message = 'Processing cancelled because consent was withdrawn.',
    updated_at = pg_catalog.now()
  where consent_id = v_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id
    and status = 'queued';

  get diagnostics v_cancelled_jobs = row_count;

  -- Remember affected groups before deleting embeddings.
  create temp table if not exists affected_face_groups (
    group_id uuid primary key
  ) on commit drop;

  truncate table pg_temp.affected_face_groups;

  insert into pg_temp.affected_face_groups (group_id)
  select distinct fm.group_id
  from public.face_group_members fm
  inner join public.face_embeddings fe
    on fe.id = fm.embedding_id
   and fe.studio_id = fm.studio_id
   and fe.gallery_id = fm.gallery_id
  where fe.consent_id = v_consent_id
    and fe.studio_id = p_studio_id
    and fe.gallery_id = p_gallery_id;

  -- Delete only this subject's embeddings.
  delete from public.face_embeddings
  where consent_id = v_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id;

  get diagnostics v_deleted_embeddings = row_count;

  -- Recalculate only affected groups and clear stale representatives.
  update public.face_groups fg
  set
    face_count = (
      select pg_catalog.count(*)
      from public.face_group_members fm
      where fm.group_id = fg.id
        and fm.studio_id = fg.studio_id
        and fm.gallery_id = fg.gallery_id
    ),
    representative_photo_id = case
      when exists (
        select 1
        from public.face_group_members fm
        where fm.group_id = fg.id
          and fm.studio_id = fg.studio_id
          and fm.gallery_id = fg.gallery_id
          and exists (
            select 1
            from public.face_embeddings fe
            where fe.id = fm.embedding_id
              and fe.photo_id = fg.representative_photo_id
          )
      )
      then fg.representative_photo_id
      else (
        select fe.photo_id
        from public.face_group_members fm
        inner join public.face_embeddings fe
          on fe.id = fm.embedding_id
         and fe.studio_id = fm.studio_id
         and fe.gallery_id = fm.gallery_id
        where fm.group_id = fg.id
          and fm.studio_id = fg.studio_id
          and fm.gallery_id = fg.gallery_id
        order by fe.quality_score desc nulls last, fe.created_at asc
        limit 1
      )
    end,
    updated_at = pg_catalog.now()
  where fg.id in (
    select group_id from pg_temp.affected_face_groups
  )
    and fg.studio_id = p_studio_id
    and fg.gallery_id = p_gallery_id;

  -- Delete only affected groups that became empty.
  delete from public.face_groups fg
  where fg.id in (
    select group_id from pg_temp.affected_face_groups
  )
    and fg.studio_id = p_studio_id
    and fg.gallery_id = p_gallery_id
    and not exists (
      select 1
      from public.face_group_members fm
      where fm.group_id = fg.id
        and fm.studio_id = fg.studio_id
        and fm.gallery_id = fg.gallery_id
    );

  get diagnostics v_deleted_groups = row_count;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'consent_id', v_consent_id,
    'cancelled_jobs', v_cancelled_jobs,
    'deleted_embeddings', v_deleted_embeddings,
    'deleted_groups', v_deleted_groups
  );
end;
$function$;

revoke all on function public.withdraw_face_search_consent(uuid, uuid, uuid) from public;
revoke all on function public.withdraw_face_search_consent(uuid, uuid, uuid) from anon;
revoke all on function public.withdraw_face_search_consent(uuid, uuid, uuid) from authenticated;
grant execute on function public.withdraw_face_search_consent(uuid, uuid, uuid) to service_role;
