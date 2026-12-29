-- PHOTOTHEORY: allow a photographer to select the same region again after
-- explicitly removing its prior embedding. Completed jobs are reusable only
-- while their matching consent-linked embedding still exists.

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

  select *
    into v_consent
  from public.face_search_consents
  where id = p_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id
  for update;

  if not found
     or v_consent.consent_status <> 'granted'
     or (v_consent.expires_at is not null and v_consent.expires_at <= pg_catalog.now()) then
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

  select j.*
    into v_job
  from public.face_search_jobs j
  where j.studio_id = p_studio_id
    and j.gallery_id = p_gallery_id
    and j.photo_id = p_photo_id
    and j.consent_id = p_consent_id
    and j.job_type = 'generate_embeddings'
    and j.input_metadata = v_metadata
    and (
      j.status in ('queued', 'processing')
      or (
        j.status = 'completed'
        and exists (
          select 1
          from public.face_embeddings e
          where e.studio_id = p_studio_id
            and e.gallery_id = p_gallery_id
            and e.photo_id = p_photo_id
            and e.consent_id = p_consent_id
            and e.face_region = p_face_region
        )
      )
    )
  order by j.created_at desc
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

comment on function public.create_face_embedding_job(uuid, uuid, uuid, uuid, uuid, jsonb) is
  'Creates or reuses a manually selected face job. A completed job is reusable only while its exact consent/photo/region embedding still exists, allowing a removed selection to be processed again.';
