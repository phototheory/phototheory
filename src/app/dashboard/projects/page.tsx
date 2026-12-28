
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import ProjectsWorkspace from "@/components/projects/ProjectsWorkspace";

async function ProjectsContent() {
  await connection();

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: membership, error: membershipError } =
    await supabase
      .from("studio_members")
      .select("studio_id, role, status")
      .eq("user_id", user.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();

  if (membershipError || !membership) {
    redirect("/dashboard");
  }

  return (
    <ProjectsWorkspace
      studioId={membership.studio_id}
      role={membership.role}
    />
  );
}

export default function ProjectsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#F5F2EC] p-8">
          <div className="mx-auto max-w-7xl">
            <p className="text-sm text-[#77766F]">
              Loading projects...
            </p>
          </div>
        </main>
      }
    >
      <ProjectsContent />
    </Suspense>
  );
}
