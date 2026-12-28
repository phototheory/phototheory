-- PHOTOTHEORY: serialize face grouping and withdrawal on the consent row.
-- Lock order for biometric mutations is consent -> job/embedding -> group membership.
-- This prevents a worker from creating or retaining a group after withdrawal commits.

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
  v_consent_id uuid;
  v_studio_id uuid;
  v_gallery_id uuid;
  v_consent_status text;
  v_expires_at timestamptz;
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

  -- Read scope without locking the embedding. Consent is always the first lock.
  select e.consent_id, e.studio_id, e.gallery_id
    into v_consent_id, v_studio_id, v_gallery_id
  from public.face_embeddings e
  where e.id = p_embedding_id;

  if not found or v_consent_id is null then
    raise exception 'Face embedding not found or has no consent';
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
    raise exception 'Active consent is required for face grouping';
  end if;

  -- Now lock and reread the embedding after consent has been secured.
  select e.*
    into v_target
  from public.face_embeddings e
  where e.id = p_embedding_id
    and e.consent_id = v_consent_id
    and e.studio_id = v_studio_id
    and e.gallery_id = v_gallery_id
  for update;

  if not found then
    raise exception 'Face embedding is no longer available';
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
  -- This row lock is the serialization point shared by save, grouping and withdrawal.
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

  -- Cancel queued and in-flight jobs. An already-running provider request cannot
  -- be remotely interrupted, but its save/group RPCs fail after this commits.
  update public.face_search_jobs
  set
    status = 'cancelled',
    error_code = 'consent_withdrawn',
    error_message = 'Processing cancelled because consent was withdrawn.',
    completed_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where consent_id = v_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id
    and status in ('queued', 'processing');

  get diagnostics v_cancelled_jobs = row_count;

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

  delete from public.face_embeddings
  where consent_id = v_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id;

  get diagnostics v_deleted_embeddings = row_count;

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
  where fg.id in (select group_id from pg_temp.affected_face_groups)
    and fg.studio_id = p_studio_id
    and fg.gallery_id = p_gallery_id;

  delete from public.face_groups fg
  where fg.id in (select group_id from pg_temp.affected_face_groups)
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
