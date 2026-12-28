
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import StudioCalendarWorkspace from "@/components/calendar/StudioCalendarWorkspace";

export default async function CalendarPage() {
  await connection();

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  const { data: membership } = await supabase
    .from("studio_members")
    .select("studio_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (!membership) {
    redirect("/dashboard");
  }

  const { data: studio } = await supabase
    .from("studios")
    .select("id, name")
    .eq("id", membership.studio_id)
    .maybeSingle();

  if (!studio) {
    redirect("/dashboard");
  }

  return (
    <main className="min-h-screen bg-[#F5F2EC]">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <a
            href="/dashboard"
            className="text-lg font-semibold tracking-[0.18em]"
          >
            PHOTOTHEORY
          </a>

          <a
            href="/dashboard"
            className="text-xs tracking-wider text-[#77766F] transition hover:text-[#34483B]"
          >
            BACK TO DASHBOARD
          </a>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-6 py-10">
        <div className="mb-8">
          <p className="text-xs tracking-[0.25em] text-[#77766F]">
            STUDIO MANAGEMENT
          </p>

          <h1 className="mt-3 text-3xl font-medium">
            Studio Calendar
          </h1>

          <p className="mt-2 text-sm text-[#77766F]">
            {studio.name}
          </p>
        </div>

        <StudioCalendarWorkspace
          studioId={studio.id}
          role={membership.role}
        />
      </section>
    </main>
  );
}
