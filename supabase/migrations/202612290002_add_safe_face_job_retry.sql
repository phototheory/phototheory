-- PHOTOTHEORY: allow a photographer to retry a failed manual face-selection job.
-- Lock order remains consent -> job so withdrawal and retry cannot race.

create or replace function public.retry_face_embedding_job(
  p_job_id uuid,
  p_studio_id uuid,
  p_gallery_id uuid,
  p_requested_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_consent_id uuid;
  v_consent_status text;
  v_expires_at timestamptz;
  v_job public.face_search_jobs%rowtype;
  v_manual_retry_count integer;
begin
  select j.consent_id
    into v_consent_id
  from public.face_search_jobs j
  where j.id = p_job_id
    and j.studio_id = p_studio_id
    and j.gallery_id = p_gallery_id;

  if not found or v_consent_id is null then
    raise exception 'Face-processing job not found';
  end if;

  select c.consent_status, c.expires_at
    into v_consent_status, v_expires_at
  from public.face_search_consents c
  where c.id = v_consent_id
    and c.studio_id = p_studio_id
    and c.gallery_id = p_gallery_id
  for update;

  if not found
     or v_consent_status <> 'granted'
     or (v_expires_at is not null and v_expires_at <= pg_catalog.now()) then
    raise exception 'Active, unexpired consent is required to retry this job';
  end if;

  select j.*
    into v_job
  from public.face_search_jobs j
  where j.id = p_job_id
    and j.studio_id = p_studio_id
    and j.gallery_id = p_gallery_id
    and j.consent_id = v_consent_id
  for update;

  if not found then
    raise exception 'Face-processing job not found';
  end if;

  if v_job.job_type <> 'generate_embeddings' then
    raise exception 'Only selected-face embedding jobs can be retried';
  end if;

  if v_job.status <> 'failed' then
    raise exception 'Only failed face-processing jobs can be retried';
  end if;

  if v_job.photo_id is null or not exists (
    select 1
    from public.photos p
    where p.id = v_job.photo_id
      and p.studio_id = p_studio_id
      and p.gallery_id = p_gallery_id
      and p.processing_status = 'ready'
  ) then
    raise exception 'The selected gallery photo is no longer available';
  end if;

  v_manual_retry_count := case
    when pg_catalog.jsonb_typeof(v_job.result_metadata -> 'manual_retry_count') = 'number'
      then (v_job.result_metadata ->> 'manual_retry_count')::integer
    else 0
  end;

  if v_manual_retry_count >= 3 then
    raise exception 'This job has reached the manual retry limit';
  end if;

  update public.face_search_jobs
  set
    status = 'queued',
    attempts = 0,
    scheduled_at = pg_catalog.now(),
    started_at = null,
    completed_at = null,
    error_code = null,
    error_message = null,
    requested_by = p_requested_by,
    result_metadata = pg_catalog.coalesce(result_metadata, '{}'::jsonb)
      || pg_catalog.jsonb_build_object('manual_retry_count', v_manual_retry_count + 1),
    updated_at = pg_catalog.now()
  where id = p_job_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'job_id', p_job_id,
    'status', 'queued',
    'manual_retry_count', v_manual_retry_count + 1
  );
end;
$function$;

revoke all on function public.retry_face_embedding_job(uuid, uuid, uuid, uuid) from public;
revoke all on function public.retry_face_embedding_job(uuid, uuid, uuid, uuid) from anon;
revoke all on function public.retry_face_embedding_job(uuid, uuid, uuid, uuid) from authenticated;
grant execute on function public.retry_face_embedding_job(uuid, uuid, uuid, uuid) to service_role;

comment on function public.retry_face_embedding_job(uuid, uuid, uuid, uuid) is
  'Requeues a failed manually selected face embedding job only when its exact consent remains active and its source photo is ready. Allows at most three manual retries per job.';
