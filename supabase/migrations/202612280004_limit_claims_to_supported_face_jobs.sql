-- PHOTOTHEORY: the current worker implements only generate_embeddings.
-- Keep other job types queued until their dedicated workers and deletion semantics exist.
-- In particular, never claim delete_subject_data in the embedding worker and mark it failed.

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
    and j.job_type = 'generate_embeddings'
    and j.scheduled_at <= pg_catalog.now()
    and j.attempts < j.max_attempts
    and j.consent_id is not null
    and c.consent_status = 'granted'
    and (
      c.expires_at is null
      or c.expires_at > pg_catalog.now()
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

comment on function public.claim_face_search_job() is
  'Claims only consented generate_embeddings jobs. Other job types remain queued until a dedicated worker is deployed.';
