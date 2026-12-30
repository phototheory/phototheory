-- PHOTOTHEORY: make photographer review explicit before face groups are used downstream.
-- Review mutations serialize on the same consent row used by withdrawal and grouping.

alter table public.face_groups
  add column review_status text not null default 'needs_review',
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users(id) on delete restrict;

alter table public.face_groups
  add constraint face_groups_review_status_check
  check (
    review_status in ('needs_review', 'reviewed')
    and (
      (review_status = 'needs_review' and reviewed_at is null and reviewed_by is null)
      or
      (review_status = 'reviewed' and reviewed_at is not null and reviewed_by is not null)
    )
  );

create or replace function public.set_face_group_review_status(
  p_group_id uuid,
  p_studio_id uuid,
  p_gallery_id uuid,
  p_reviewer_id uuid,
  p_review_status text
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
  v_updated_group public.face_groups%rowtype;
begin
  if p_review_status is null or p_review_status not in ('needs_review', 'reviewed') then
    raise exception 'Invalid face group review status';
  end if;

  select g.consent_id
    into v_consent_id
  from public.face_groups g
  where g.id = p_group_id
    and g.studio_id = p_studio_id
    and g.gallery_id = p_gallery_id;

  if not found or v_consent_id is null then
    raise exception 'Face group not found';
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
    raise exception 'Active, unexpired consent is required to review this group';
  end if;

  update public.face_groups g
  set
    review_status = p_review_status,
    reviewed_at = case when p_review_status = 'reviewed' then pg_catalog.now() else null end,
    reviewed_by = case when p_review_status = 'reviewed' then p_reviewer_id else null end,
    updated_at = pg_catalog.now()
  where g.id = p_group_id
    and g.studio_id = p_studio_id
    and g.gallery_id = p_gallery_id
    and g.consent_id = v_consent_id
  returning g.* into v_updated_group;

  if not found then
    raise exception 'Face group is no longer available';
  end if;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'group_id', v_updated_group.id,
    'review_status', v_updated_group.review_status,
    'reviewed_at', v_updated_group.reviewed_at
  );
end;
$function$;

revoke all on function public.set_face_group_review_status(uuid, uuid, uuid, uuid, text) from public;
revoke all on function public.set_face_group_review_status(uuid, uuid, uuid, uuid, text) from anon;
revoke all on function public.set_face_group_review_status(uuid, uuid, uuid, uuid, text) from authenticated;
grant execute on function public.set_face_group_review_status(uuid, uuid, uuid, uuid, text) to service_role;

comment on function public.set_face_group_review_status(uuid, uuid, uuid, uuid, text) is
  'Allows an authorized server route to mark a consent-linked face group reviewed or return it to review, serializing against consent withdrawal.';
