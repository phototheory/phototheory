import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import StudioTeamDirectory from "@/components/studios/StudioTeamDirectory";
import { createClient } from "@/lib/supabase/server";
import { canManageStudioAssignments } from "@/lib/studios/members";

function TeamPageFrame({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-[#F5F2EC]">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <Link href="/dashboard" className="text-lg font-semibold tracking-[0.18em]">
            PHOTOTHEORY
          </Link>
          <Link
            href="/dashboard"
            className="border border-black/15 px-4 py-2 text-xs tracking-wider text-[#34483B] transition hover:bg-[#F5F2EC]"
          >
            DASHBOARD
          </Link>
        </div>
      </header>
      <section className="mx-auto max-w-7xl px-6 py-12">{children}</section>
    </main>
  );
}

function TeamLoading() {
  return (
    <TeamPageFrame>
      <div className="border border-black/10 bg-white p-8 text-sm text-[#77766F]">
        Loading your studio team...
      </div>
    </TeamPageFrame>
  );
}

export default function TeamPage() {
  return (
    <Suspense fallback={<TeamLoading />}>
      <TeamContent />
    </Suspense>
  );
}

async function TeamContent() {
  await connection();

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: membership, error: membershipError } = await supabase
    .from("studio_members")
    .select("studio_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (membershipError) {
    console.error("Studio team membership lookup failed.");
    return (
      <TeamPageFrame>
        <h1 className="text-3xl font-medium text-[#252720]">Studio team</h1>
        <div className="mt-6 border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Your active studio membership could not be verified. Please try again.
        </div>
      </TeamPageFrame>
    );
  }

  if (!membership) {
    return (
      <TeamPageFrame>
        <h1 className="text-3xl font-medium text-[#252720]">Studio team</h1>
        <div className="mt-6 border border-black/10 bg-white p-6 text-sm text-[#77766F]">
          Your account is not connected to an active studio.
        </div>
      </TeamPageFrame>
    );
  }

  if (!canManageStudioAssignments(membership.role)) {
    return (
      <TeamPageFrame>
        <h1 className="text-3xl font-medium text-[#252720]">Studio team</h1>
        <div className="mt-6 border border-black/10 bg-white p-6 text-sm text-[#77766F]">
          Your current studio role does not include access to the team directory.
        </div>
      </TeamPageFrame>
    );
  }

  return (
    <TeamPageFrame>
      <p className="text-xs tracking-[0.25em] text-[#77766F]">STUDIO MANAGEMENT</p>
      <h1 className="mt-4 text-3xl font-medium text-[#252720] md:text-4xl">
        Studio team
      </h1>
      <p className="mt-3 text-sm text-[#77766F]">
        Active members and their workspace roles.
      </p>
      <div className="mt-8">
        <StudioTeamDirectory studioId={membership.studio_id} />
      </div>
    </TeamPageFrame>
  );
}
