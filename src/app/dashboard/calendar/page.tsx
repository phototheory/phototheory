
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import StudioCalendarWorkspace from "@/components/calendar/StudioCalendarWorkspace";

async function CalendarPageContent() {
  await connection();

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  const { data: membership, error: membershipError } = await supabase
    .from("studio_members")
    .select("studio_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (membershipError || !membership) {
    redirect("/dashboard");
  }

  const { data: studio, error: studioError } = await supabase
    .from("studios")
    .select("id, name")
    .eq("id", membership.studio_id)
    .maybeSingle();

  if (studioError || !studio) {
    redirect("/dashboard");
  }

  return (
    <main className="min-h-screen bg-[#F5F2EC]">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <Link
            href="/dashboard"
            className="text-lg font-semibold tracking-[0.18em]"
          >
            PHOTOTHEORY
          </Link>

          <Link
            href="/dashboard"
            className="text-xs tracking-wider text-[#77766F] transition hover:text-[#34483B]"
          >
            BACK TO DASHBOARD
          </Link>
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

        <StudioCalendarWorkspace studioId={studio.id} role={membership.role} />
      </section>
    </main>
  );
}

function CalendarPageLoading() {
  return (
    <main aria-busy="true" className="min-h-screen bg-[#F5F2EC]">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <span className="text-lg font-semibold tracking-[0.18em]">
            PHOTOTHEORY
          </span>
          <span className="text-xs tracking-wider text-[#77766F]">
            BACK TO DASHBOARD
          </span>
        </div>
      </header>
      <section className="mx-auto max-w-7xl px-6 py-10">
        <p role="status" className="text-sm text-[#77766F]">
          Loading studio calendar...
        </p>
        <div className="mb-8 mt-4 animate-pulse">
          <div className="h-3 w-36 bg-[#B9A486]/40" />
          <div className="mt-4 h-9 w-64 bg-white/70" />
          <div className="mt-3 h-4 w-40 bg-white/60" />
        </div>
        <div className="grid grid-cols-7 gap-px overflow-hidden border border-black/10 bg-black/10">
          {Array.from({ length: 14 }, (_, index) => (
            <div
              key={index}
              className="h-24 animate-pulse bg-white/80 sm:h-32"
            />
          ))}
        </div>
      </section>
    </main>
  );
}

export default function CalendarPage() {
  return (
    <Suspense fallback={<CalendarPageLoading />}>
      <CalendarPageContent />
    </Suspense>
  );
}
