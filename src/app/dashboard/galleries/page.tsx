import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import GalleriesWorkspace from "@/components/galleries/GalleriesWorkspace";

async function GalleriesContent() {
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
    redirect("/dashboard");
  }

  return (
    <GalleriesWorkspace
      studioId={membership.studio_id}
      role={membership.role}
    />
  );
}

export default function GalleriesPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#F5F2EC] p-8">
          <div className="mx-auto max-w-7xl">
            <p className="text-sm text-[#77766F]">
              Loading galleries...
            </p>
          </div>
        </main>
      }
    >
      <GalleriesContent />
    </Suspense>
  );
}