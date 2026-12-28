
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ProjectDetailWorkspace from "@/components/projects/ProjectDetailWorkspace";

type PageProps = {
  params: Promise<{
    projectId: string;
  }>;
};

async function ProjectDetailPageContent({ params }: PageProps) {
  await connection();

  const { projectId } = await params;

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
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !membership) {
    redirect("/dashboard");
  }

  return (
    <main className="min-h-screen bg-[#F5F2EC] px-5 py-10 md:px-10">
      <div className="mx-auto max-w-7xl">
        <ProjectDetailWorkspace
          key={`${membership.studio_id}:${projectId}`}
          studioId={membership.studio_id}
          projectId={projectId}
          role={membership.role}
        />
      </div>
    </main>
  );
}

function ProjectDetailLoading() {
  return (
    <main
      aria-busy="true"
      className="min-h-screen bg-[#F5F2EC] px-6 py-10 md:px-10"
    >
      <div className="mx-auto max-w-7xl">
        <p role="status" className="text-sm text-[#77766F]">
          Loading project...
        </p>
        <div className="mt-8 animate-pulse">
          <div className="h-3 w-32 bg-[#B9A486]/40" />
          <div className="mt-4 h-10 w-80 max-w-full bg-white/70" />
          <div className="mt-3 h-4 w-52 bg-white/60" />
        </div>
        <div className="mt-9 grid gap-5 sm:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-32 animate-pulse border border-black/10 bg-white"
            />
          ))}
        </div>
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="h-80 animate-pulse border border-black/10 bg-white" />
          <div className="h-80 animate-pulse border border-black/10 bg-white" />
        </div>
      </div>
    </main>
  );
}

export default function ProjectDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<ProjectDetailLoading />}>
      <ProjectDetailPageContent params={params} />
    </Suspense>
  );
}
