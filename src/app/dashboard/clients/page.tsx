
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ClientsWorkspace from "@/components/clients/ClientsWorkspace";

async function ClientsPageContent() {
  await connection();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: membership, error } = await supabase
    .from("studio_members")
    .select("studio_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (error || !membership) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F2EC] p-6">
        <div className="max-w-md rounded-2xl border border-[#E3DED4] bg-white p-8 text-center">
          <h1 className="text-xl font-semibold">No active studio found</h1>
          <p className="mt-2 text-sm text-[#77766F]">
            You need an active studio membership to manage clients.
          </p>
          <a
            href="/dashboard"
            className="mt-5 inline-block rounded-xl bg-[#34483B] px-5 py-3 text-sm font-medium text-white"
          >
            Back to dashboard
          </a>
        </div>
      </main>
    );
  }

  return (
    <ClientsWorkspace
      studioId={membership.studio_id}
      role={membership.role}
    />
  );
}

export default function ClientsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#F5F2EC] text-sm text-[#77766F]">
          Loading clients workspace...
        </main>
      }
    >
      <ClientsPageContent />
    </Suspense>
  );
}
