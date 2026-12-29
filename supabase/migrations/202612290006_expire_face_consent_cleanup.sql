-- PHOTOTHEORY: expire consent and purge its biometric embeddings automatically.
-- Evidence files remain as the documented-consent audit record.
-- The consent row lock serializes expiry with saving, grouping, retry and withdrawal.

create or replace function public.expire_face_search_consents()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_consent record;
  v_expired_consents integer := 0;
  v_cancelled_jobs integer := 0;
  v_deleted_embeddings integer := 0;
  v_deleted_groups integer := 0;
  v_rows integer := 0;
begin
  create temp table if not exists pg_temp.expired_face_groups (
    group_id uuid primary key
  ) on commit drop;

  for v_consent in
    select c.id, c.studio_id, c.gallery_id
    from public.face_search_consents c
    where c.consent_status = 'granted'
      and c.expires_at is not null
      and c.expires_at <= pg_catalog.now()
    order by c.expires_at, c.id
    for update skip locked
  loop
    update public.face_search_consents
    set
      consent_status = 'expired',
      updated_at = pg_catalog.now()
    where id = v_consent.id
      and studio_id = v_consent.studio_id
      and gallery_id = v_consent.gallery_id
      and consent_status = 'granted'
      and expires_at <= pg_catalog.now();

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      continue;
    end if;
    v_expired_consents := v_expired_consents + 1;

    update public.face_search_jobs
    set
      status = 'cancelled',
      error_code = 'consent_expired',
      error_message = 'Processing cancelled because documented consent expired.',
      completed_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
    where consent_id = v_consent.id
      and studio_id = v_consent.studio_id
      and gallery_id = v_consent.gallery_id
      and status in ('queued', 'processing');

    get diagnostics v_rows = row_count;
    v_cancelled_jobs := v_cancelled_jobs + v_rows;

    truncate table pg_temp.expired_face_groups;

    insert into pg_temp.expired_face_groups (group_id)
    select distinct fm.group_id
    from public.face_group_members fm
    inner join public.face_embeddings fe
      on fe.id = fm.embedding_id
     and fe.studio_id = fm.studio_id
     and fe.gallery_id = fm.gallery_id
    where fe.consent_id = v_consent.id
      and fe.studio_id = v_consent.studio_id
      and fe.gallery_id = v_consent.gallery_id;

    delete from public.face_embeddings
    where consent_id = v_consent.id
      and studio_id = v_consent.studio_id
      and gallery_id = v_consent.gallery_id;

    get diagnostics v_rows = row_count;
    v_deleted_embeddings := v_deleted_embeddings + v_rows;

    update public.face_groups fg
    set
      face_count = (
        select pg_catalog.count(*)
        from public.face_group_members fm
        where fm.group_id = fg.id
          and fm.studio_id = fg.studio_id
          and fm.gallery_id = fg.gallery_id
      ),
      representative_photo_id = (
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
      ),
      updated_at = pg_catalog.now()
    where fg.id in (select group_id from pg_temp.expired_face_groups)
      and fg.studio_id = v_consent.studio_id
      and fg.gallery_id = v_consent.gallery_id;

    delete from public.face_groups fg
    where fg.id in (select group_id from pg_temp.expired_face_groups)
      and fg.studio_id = v_consent.studio_id
      and fg.gallery_id = v_consent.gallery_id
      and not exists (
        select 1
        from public.face_group_members fm
        where fm.group_id = fg.id
          and fm.studio_id = fg.studio_id
          and fm.gallery_id = fg.gallery_id
      );

    get diagnostics v_rows = row_count;
    v_deleted_groups := v_deleted_groups + v_rows;
  end loop;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'expired_consents', v_expired_consents,
    'cancelled_jobs', v_cancelled_jobs,
    'deleted_embeddings', v_deleted_embeddings,
    'deleted_groups', v_deleted_groups
  );
end;
$function$;

revoke all on function public.expire_face_search_consents() from public;
revoke all on function public.expire_face_search_consents() from anon;
revoke all on function public.expire_face_search_consents() from authenticated;
grant execute on function public.expire_face_search_consents() to service_role;

comment on function public.expire_face_search_consents() is
  'Expires granted face-search consent records whose expiry has passed, cancels their jobs, and deletes their biometric embeddings and empty groups while retaining documented-consent evidence.';
