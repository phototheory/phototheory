-- PHOTOTHEORY: photographer-controlled technical photo culling results.
-- This migration stores image-quality metrics only. It does not store face data.

create table if not exists public.photo_culling_results (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  gallery_id uuid not null references public.galleries(id) on delete cascade,
  photo_id uuid not null references public.photos(id) on delete cascade,
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  sharpness_score numeric(5, 2) not null check (sharpness_score between 0 and 100),
  exposure_score numeric(5, 2) not null check (exposure_score between 0 and 100),
  resolution_score numeric(5, 2) not null check (resolution_score between 0 and 100),
  quality_score numeric(5, 2) not null check (quality_score between 0 and 100),
  flags text[] not null default '{}',
  exact_hash text not null check (exact_hash ~ '^[0-9a-f]{64}$'),
  perceptual_hash text not null check (perceptual_hash ~ '^[0-9a-f]{16}$'),
  duplicate_of_photo_id uuid references public.photos(id) on delete set null,
  decision text not null default 'undecided'
    check (decision in ('undecided', 'keep', 'reject')),
  analyzed_by uuid references auth.users(id) on delete set null,
  analyzed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint photo_culling_results_photo_unique unique (photo_id)
);

create index if not exists photo_culling_results_gallery_quality_idx
  on public.photo_culling_results (studio_id, gallery_id, quality_score asc);

create index if not exists photo_culling_results_gallery_hash_idx
  on public.photo_culling_results (studio_id, gallery_id, perceptual_hash);

alter table public.photo_culling_results enable row level security;

drop policy if exists "Active studio members can view photo culling results"
  on public.photo_culling_results;
create policy "Active studio members can view photo culling results"
  on public.photo_culling_results
  for select to authenticated
  using (
    exists (
      select 1
      from public.studio_members member
      where member.studio_id = photo_culling_results.studio_id
        and member.user_id = (select auth.uid())
        and member.status = 'active'
    )
  );

drop policy if exists "Photo culling writers can insert results"
  on public.photo_culling_results;
create policy "Photo culling writers can insert results"
  on public.photo_culling_results
  for insert to authenticated
  with check (
    analyzed_by = (select auth.uid())
    and exists (
      select 1
      from public.studio_members member
      where member.studio_id = photo_culling_results.studio_id
        and member.user_id = (select auth.uid())
        and member.status = 'active'
        and member.role in ('owner', 'admin', 'photographer')
    )
    and exists (
      select 1
      from public.photos photo
      where photo.id = photo_culling_results.photo_id
        and photo.studio_id = photo_culling_results.studio_id
        and photo.gallery_id = photo_culling_results.gallery_id
    )
    and (
      photo_culling_results.duplicate_of_photo_id is null
      or exists (
        select 1
        from public.photos duplicate_photo
        where duplicate_photo.id = photo_culling_results.duplicate_of_photo_id
          and duplicate_photo.studio_id = photo_culling_results.studio_id
          and duplicate_photo.gallery_id = photo_culling_results.gallery_id
      )
    )
  );

drop policy if exists "Photo culling writers can update results"
  on public.photo_culling_results;
create policy "Photo culling writers can update results"
  on public.photo_culling_results
  for update to authenticated
  using (
    exists (
      select 1
      from public.studio_members member
      where member.studio_id = photo_culling_results.studio_id
        and member.user_id = (select auth.uid())
        and member.status = 'active'
        and member.role in ('owner', 'admin', 'photographer')
    )
  )
  with check (
    exists (
      select 1
      from public.studio_members member
      where member.studio_id = photo_culling_results.studio_id
        and member.user_id = (select auth.uid())
        and member.status = 'active'
        and member.role in ('owner', 'admin', 'photographer')
    )
    and exists (
      select 1
      from public.photos photo
      where photo.id = photo_culling_results.photo_id
        and photo.studio_id = photo_culling_results.studio_id
        and photo.gallery_id = photo_culling_results.gallery_id
    )
    and (
      photo_culling_results.duplicate_of_photo_id is null
      or exists (
        select 1
        from public.photos duplicate_photo
        where duplicate_photo.id = photo_culling_results.duplicate_of_photo_id
          and duplicate_photo.studio_id = photo_culling_results.studio_id
          and duplicate_photo.gallery_id = photo_culling_results.gallery_id
      )
    )
  );

grant select, insert, update on public.photo_culling_results to authenticated;
