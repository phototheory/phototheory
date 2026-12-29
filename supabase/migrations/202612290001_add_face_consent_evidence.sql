-- PHOTOTHEORY: retain private evidence for documented biometric consent.
-- Evidence is intentionally preserved when consent is withdrawn so the consent
-- history remains auditable. Access is mediated by authenticated server routes.

alter table public.face_search_consents
  add column evidence_storage_key text,
  add column evidence_file_name text,
  add column evidence_mime_type text,
  add column evidence_size_bytes bigint;

alter table public.face_search_consents
  add constraint face_search_consents_evidence_metadata_check
  check (
    (
      evidence_storage_key is null
      and evidence_file_name is null
      and evidence_mime_type is null
      and evidence_size_bytes is null
    )
    or
    (
      evidence_storage_key is not null
      and evidence_file_name is not null
      and pg_catalog.length(pg_catalog.btrim(evidence_file_name)) between 1 and 180
      and evidence_mime_type in ('application/pdf', 'image/jpeg', 'image/png')
      and evidence_size_bytes between 1 and 10485760
      and evidence_storage_key like (
        studio_id::text || '/' || gallery_id::text || '/' || subject_ref::text || '/%'
      )
    )
  );

comment on column public.face_search_consents.evidence_storage_key is
  'Private storage key for the documented consent evidence. Never expose this key to clients.';
comment on column public.face_search_consents.evidence_file_name is
  'Sanitized original filename for the private consent evidence.';
comment on column public.face_search_consents.evidence_mime_type is
  'Verified MIME type of the private consent evidence.';
comment on column public.face_search_consents.evidence_size_bytes is
  'Verified byte size of the private consent evidence; maximum 10 MiB.';
