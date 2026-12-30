-- PHOTOTHEORY: adding a new face to a previously reviewed group invalidates
-- that review. Recalculate the representative photo after every new member.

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
  v_inserted integer := 0;
  v_face_count integer := 0;
  v_representative_photo_id uuid;
begin
  if p_max_cosine_distance is null
     or p_max_cosine_distance < 0
     or p_max_cosine_distance > 2 then
    raise exception 'Invalid cosine distance threshold';
  end if;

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

  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    select
      pg_catalog.count(*)::integer,
      (
        select fe.photo_id
        from public.face_group_members member
        inner join public.face_embeddings fe
          on fe.id = member.embedding_id
         and fe.studio_id = member.studio_id
         and fe.gallery_id = member.gallery_id
        where member.group_id = v_group_id
          and member.studio_id = v_target.studio_id
          and member.gallery_id = v_target.gallery_id
        order by fe.quality_score desc nulls last, fe.created_at asc
        limit 1
      )
      into v_face_count, v_representative_photo_id
    from public.face_group_members member
    where member.group_id = v_group_id
      and member.studio_id = v_target.studio_id
      and member.gallery_id = v_target.gallery_id;

    update public.face_groups g
    set
      face_count = v_face_count,
      representative_photo_id = v_representative_photo_id,
      review_status = 'needs_review',
      reviewed_at = null,
      reviewed_by = null,
      updated_at = pg_catalog.now()
    where g.id = v_group_id
      and g.studio_id = v_target.studio_id
      and g.gallery_id = v_target.gallery_id
      and g.consent_id = v_target.consent_id;
  end if;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'group_id', v_group_id,
    'cosine_distance', v_distance,
    'review_reset', v_inserted > 0
  );
end;
$function$;

revoke all on function public.assign_face_embedding_to_group(uuid, double precision) from public;
revoke all on function public.assign_face_embedding_to_group(uuid, double precision) from anon;
revoke all on function public.assign_face_embedding_to_group(uuid, double precision) from authenticated;
grant execute on function public.assign_face_embedding_to_group(uuid, double precision) to service_role;

comment on function public.assign_face_embedding_to_group(uuid, double precision) is
  'Groups a selected face only within its active consent and model version. Adding a new member resets photographer review and recalculates the representative photo.';
