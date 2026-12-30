-- PHOTOTHEORY: allow a photographer to remove one incorrectly selected face.
-- Lock order is consent -> embedding, matching processing, grouping and withdrawal.

create or replace function public.remove_selected_face_embedding(
  p_embedding_id uuid,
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
  v_consent_status text;
  v_expires_at timestamptz;
  v_photo_id uuid;
  v_group_id uuid;
  v_remaining_faces bigint;
  v_representative_photo_id uuid;
begin
  select e.consent_id
    into v_consent_id
  from public.face_embeddings e
  where e.id = p_embedding_id
    and e.studio_id = p_studio_id
    and e.gallery_id = p_gallery_id;

  if not found or v_consent_id is null then
    raise exception 'Selected face not found';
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
    raise exception 'Active, unexpired consent is required to remove a selected face';
  end if;

  select e.photo_id
    into v_photo_id
  from public.face_embeddings e
  where e.id = p_embedding_id
    and e.consent_id = v_consent_id
    and e.studio_id = p_studio_id
    and e.gallery_id = p_gallery_id
  for update;

  if not found then
    raise exception 'Selected face is no longer available';
  end if;

  select fm.group_id
    into v_group_id
  from public.face_group_members fm
  where fm.embedding_id = p_embedding_id
    and fm.studio_id = p_studio_id
    and fm.gallery_id = p_gallery_id
  for update;

  delete from public.face_group_members
  where embedding_id = p_embedding_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id;

  delete from public.face_embeddings
  where id = p_embedding_id
    and consent_id = v_consent_id
    and studio_id = p_studio_id
    and gallery_id = p_gallery_id;

  if v_group_id is not null then
    select pg_catalog.count(*)
      into v_remaining_faces
    from public.face_group_members fm
    where fm.group_id = v_group_id
      and fm.studio_id = p_studio_id
      and fm.gallery_id = p_gallery_id;

    if v_remaining_faces = 0 then
      delete from public.face_groups
      where id = v_group_id
        and consent_id = v_consent_id
        and studio_id = p_studio_id
        and gallery_id = p_gallery_id;
    else
      select fe.photo_id
        into v_representative_photo_id
      from public.face_group_members fm
      inner join public.face_embeddings fe
        on fe.id = fm.embedding_id
       and fe.studio_id = fm.studio_id
       and fe.gallery_id = fm.gallery_id
      where fm.group_id = v_group_id
        and fm.studio_id = p_studio_id
        and fm.gallery_id = p_gallery_id
      order by fe.quality_score desc nulls last, fe.created_at asc
      limit 1;

      update public.face_groups
      set
        face_count = v_remaining_faces,
        representative_photo_id = v_representative_photo_id,
        review_status = 'needs_review',
        reviewed_at = null,
        reviewed_by = null,
        updated_at = pg_catalog.now()
      where id = v_group_id
        and consent_id = v_consent_id
        and studio_id = p_studio_id
        and gallery_id = p_gallery_id;
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'removed_embedding_id', p_embedding_id,
    'photo_id', v_photo_id,
    'group_id', v_group_id,
    'remaining_group_faces', case when v_group_id is null then null else v_remaining_faces end
  );
end;
$function$;

revoke all on function public.remove_selected_face_embedding(uuid, uuid, uuid) from public;
revoke all on function public.remove_selected_face_embedding(uuid, uuid, uuid) from anon;
revoke all on function public.remove_selected_face_embedding(uuid, uuid, uuid) from authenticated;
grant execute on function public.remove_selected_face_embedding(uuid, uuid, uuid) to service_role;

comment on function public.remove_selected_face_embedding(uuid, uuid, uuid) is
  'Removes one photographer-selected face embedding under an active consent lock, recalculates its group and returns changed groups to photographer review.';
