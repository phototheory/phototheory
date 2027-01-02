
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";

import GalleryPhotoGrid from "@/components/galleries/GalleryPhotoGrid";
import GalleryShareManager from "@/components/galleries/GalleryShareManager";
import GalleryCommentModeration from "@/components/galleries/GalleryCommentModeration";
import GalleryActivityDashboard from "@/components/galleries/GalleryActivityDashboard";
import ClientEngagementReport from "@/components/galleries/ClientEngagementReport";
import GalleryFaceConsentManager from "@/components/galleries/GalleryFaceConsentManager";
import GalleryFaceProcessing from "@/components/galleries/GalleryFaceProcessing";

type Props = {
  params: Promise<{
    galleryId: string;
  }>;
};

async function GalleryPageContent({ params }: Props) {
  await connection();

  const { galleryId } = await params;

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(galleryId)) {
    notFound();
  }

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: gallery, error } = await supabase
    .from("galleries")
    .select("id, studio_id, title")
    .eq("id", galleryId)
    .maybeSingle();

  if (error) {
    console.error("Gallery page lookup failed:", error);
    throw new Error("Unable to load gallery.");
  }

  if (!gallery) {
    notFound();
  }

  const { membership, error: membershipError } =
    await lookupActiveStudioMembership(supabase, user.id, gallery.studio_id);

  if (membershipError) {
    console.error("Gallery membership lookup failed:", membershipError);
    throw new Error("Unable to verify gallery access.");
  }

  if (!membership) {
    notFound();
  }

  const canViewActivity = ["owner", "admin", "photographer"].includes(
    membership.role
  );

  const canModerateComments = ["owner", "admin"].includes(membership.role);
  const canManageShares = ["owner", "admin", "photographer"].includes(
    membership.role
  );
  const canRevokeShares = ["owner", "admin"].includes(membership.role);
  const canUploadPhotos = ["owner", "admin", "photographer"].includes(
    membership.role
  );
  const canDeletePhotos = ["owner", "admin"].includes(membership.role);

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[#171717]">
            {gallery.title}
          </h1>

          <p className="mt-1 text-sm text-[#77766f]">
            Manage your gallery, photos and client access.
          </p>
        </div>

        {canManageShares && (
          <Link
            href={`/dashboard/galleries/${gallery.id}/culling`}
            className="inline-flex items-center justify-center border border-[#34483B] px-5 py-3 text-xs font-medium tracking-wider text-[#34483B] transition hover:bg-white"
          >
            AI PHOTO CULLING
          </Link>
        )}
      </div>

      {canManageShares && (
        <GalleryShareManager
          galleryId={gallery.id}
          canRevoke={canRevokeShares}
        />
      )}

      {canViewActivity && (
        <>
          <GalleryActivityDashboard galleryId={gallery.id} />

          <ClientEngagementReport galleryId={gallery.id} />
        </>
      )}

      {canManageShares && (
        <>
          <GalleryFaceConsentManager galleryId={gallery.id} />
          <GalleryFaceProcessing galleryId={gallery.id} />
        </>
      )}

      {canModerateComments && (
        <GalleryCommentModeration galleryId={gallery.id} />
      )}

      <GalleryPhotoGrid
        key={gallery.id}
        galleryId={gallery.id}
        studioId={gallery.studio_id}
        canUploadPhotos={canUploadPhotos}
        canDeletePhotos={canDeletePhotos}
      />
    </main>
  );
}

function GalleryPageLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6"
    >
      <p role="status" className="sr-only">
        Loading gallery...
      </p>
      <div className="mb-6 animate-pulse">
        <div className="h-8 w-64 bg-white/70" />
        <div className="mt-3 h-4 w-80 max-w-full bg-white/60" />
      </div>
      <div className="mb-6 h-28 animate-pulse border border-black/10 bg-white" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="aspect-[4/3] animate-pulse border border-black/10 bg-white/70"
          />
        ))}
      </div>
    </main>
  );
}

export default function GalleryPage({ params }: Props) {
  return (
    <Suspense fallback={<GalleryPageLoading />}>
      <GalleryPageContent params={params} />
    </Suspense>
  );
}
