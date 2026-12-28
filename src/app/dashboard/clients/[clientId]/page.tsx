import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ClientDetailWorkspace from "@/components/clients/ClientDetailWorkspace";

type PageProps = {
  params: Promise<{
    clientId: string;
  }>;
};

async function ClientDetailPageContent({ params }: PageProps) {
  await connection();

  const { clientId } = await params;

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: membership } = await supabase
    .from("studio_members")
    .select("studio_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!membership) {
    redirect("/dashboard");
  }

  return (
    <main className="min-h-screen bg-[#F5F2EC] px-5 py-10 md:px-10">
      <div className="mx-auto max-w-7xl">
        <ClientDetailWorkspace
          studioId={membership.studio_id}
          clientId={clientId}
          role={membership.role}
        />
      </div>
    </main>
  );
}

function ClientDetailLoading() {
  return (
    <main
      aria-busy="true"
      className="min-h-screen bg-[#F5F2EC] px-5 py-10 md:px-10"
    >
      <div className="mx-auto max-w-7xl">
        <p role="status" className="text-sm text-[#77766F]">
          Loading client profile...
        </p>
        <div className="mt-8 animate-pulse">
          <div className="h-3 w-28 bg-[#B9A486]/40" />
          <div className="mt-4 h-9 w-72 max-w-full bg-white/70" />
          <div className="mt-3 h-4 w-48 bg-white/60" />
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-28 animate-pulse border border-black/10 bg-white"
            />
          ))}
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="h-80 animate-pulse border border-black/10 bg-white" />
          <div className="h-80 animate-pulse border border-black/10 bg-white" />
        </div>
      </div>
    </main>
  );
}

export default function ClientDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<ClientDetailLoading />}>
      <ClientDetailPageContent params={params} />
    </Suspense>
  );
}
