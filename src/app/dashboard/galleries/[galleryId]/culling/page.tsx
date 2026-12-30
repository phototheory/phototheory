import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";

import GalleryCullingWorkspace from "@/components/galleries/GalleryCullingWorkspace";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ galleryId: string }>;
};

async function GalleryCullingPageContent({ params }: Props) {
  await connection();

  const { galleryId } = await params;
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(galleryId)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: gallery, error } = await supabase
    .from("galleries")
    .select("id, studio_id, title")
    .eq("id", galleryId)
    .maybeSingle();

  if (error) {
    console.error("Photo culling page gallery lookup failed:", error);
    throw new Error("Unable to load gallery.");
  }

  if (!gallery) notFound();

  const { membership, error: membershipError } =
    await lookupActiveStudioMembership(supabase, user.id, gallery.studio_id);

  if (membershipError) {
    console.error("Photo culling page membership lookup failed:", membershipError);
    throw new Error("Unable to verify gallery access.");
  }

  if (
    !membership ||
    !["owner", "admin", "photographer"].includes(membership.role)
  ) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link
          href={`/dashboard/galleries/${gallery.id}`}
          className="text-xs tracking-wider text-[#34483B] hover:underline"
        >
          ← BACK TO GALLERY
        </Link>
        <p className="mt-6 text-xs tracking-[0.25em] text-[#77766F]">
          PHOTOTHEORY · PHOTO CULLING ASSISTANT
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-[#171717]">
          {gallery.title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77766F]">
          Review technical image quality and possible duplicates. PHOTOTHEORY
          will never delete a photo automatically.
        </p>
      </div>
      <GalleryCullingWorkspace galleryId={gallery.id} />
    </main>
  );
}

function GalleryCullingLoading() {
  return (
    <main aria-busy="true" className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
      <p role="status" className="sr-only">Loading photo culling workspace...</p>
      <div className="h-8 w-64 animate-pulse bg-white/70" />
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div key={item} className="aspect-[4/3] animate-pulse border border-black/10 bg-white/70" />
        ))}
      </div>
    </main>
  );
}

export default function GalleryCullingPage({ params }: Props) {
  return (
    <Suspense fallback={<GalleryCullingLoading />}>
      <GalleryCullingPageContent params={params} />
    </Suspense>
  );
}
