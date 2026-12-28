
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";

import ProofingWorkspace from "@/components/proofing/ProofingWorkspace";

async function ProofingPageContent() {
  await connection();

  const supabase = await createClient();

  // Authenticate the current user.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  // Find the user's active studio membership.
  const { data: membership, error: membershipError } =
    await supabase
      .from("studio_members")
      .select("studio_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();

  if (membershipError) {
    console.error(
      "Proofing membership lookup failed:",
      membershipError
    );

    throw new Error(
      "Unable to verify your studio membership."
    );
  }

  if (!membership) {
    redirect("/dashboard");
  }

  // Verify membership against the exact studio.
  const {
    membership: activeMembership,
    error: activeMembershipError,
  } = await lookupActiveStudioMembership(
    supabase,
    user.id,
    membership.studio_id
  );

  if (activeMembershipError) {
    console.error(
      "Proofing active membership verification failed:",
      activeMembershipError
    );

    throw new Error(
      "Unable to verify proofing access."
    );
  }

  // Only authorized studio roles can access proofing.
  const allowedRoles = [
    "owner",
    "admin",
    "photographer",
  ];

  if (
    !activeMembership ||
    !allowedRoles.includes(activeMembership.role)
  ) {
    redirect("/dashboard");
  }

  return (
    <main className="min-h-screen bg-[#F5F2EC]">
      {/* Page Header */}
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-6">
          <Link
            href="/dashboard"
            className="text-lg font-semibold tracking-[0.18em] text-[#26352c]"
          >
            PHOTOTHEORY
          </Link>

          <Link
            href="/dashboard"
            className="text-xs font-medium tracking-wider text-[#34483B] transition hover:text-[#a58d6c]"
          >
            BACK TO DASHBOARD
          </Link>
        </div>
      </header>

      {/* Photographer Proofing Workspace */}
      <ProofingWorkspace
        studioId={membership.studio_id}
      />
    </main>
  );
}

function ProofingPageLoading() {
  return (
    <main className="min-h-screen bg-[#F5F2EC] p-6">
      <div className="mx-auto max-w-7xl animate-pulse">
        <div className="mb-6 h-8 w-56 rounded bg-stone-200" />

        <div className="mb-8 h-4 w-80 rounded bg-stone-200" />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div
              key={item}
              className="h-28 rounded-xl bg-stone-200"
            />
          ))}
        </div>

        <div className="mt-8 h-96 rounded-xl bg-stone-200" />
      </div>
    </main>
  );
}

export default function ProofingPage() {
  return (
    <Suspense fallback={<ProofingPageLoading />}>
      <ProofingPageContent />
    </Suspense>
  );
}
