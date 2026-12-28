
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";

import { logout } from "./actions";

import NotificationCenter from "@/components/notifications/NotificationCenter";
import StudioActivityDashboard from "@/components/studios/StudioActivityDashboard";
import UpcomingStudioSchedule from "@/components/studios/UpcomingStudioSchedule";

type DashboardStats = {
  totalGalleries: number;
  activeProjects: number;
  totalClients: number;
  storageBytes: number;
  overdueTasks: number;
};

type RecentProject = {
  id: string;
  name: string;
  status: string;
  updated_at: string | null;
  event_date: string | null;
};

function formatStorage(bytes: number) {
  if (bytes <= 0) return "0 MB";

  const mb = bytes / (1024 * 1024);

  if (mb < 1024) {
    return `${mb.toFixed(2)} MB`;
  }

  return `${(mb / 1024).toFixed(2)} GB`;
}

async function DashboardContent() {
  await connection();

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();

  const { data: membership } = await supabase
    .from("studio_members")
    .select("studio_id, role, status")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  let studio: {
    id: string;
    name: string;
    slug: string;
  } | null = null;

  let stats: DashboardStats = {
    totalGalleries: 0,
    activeProjects: 0,
    totalClients: 0,
    storageBytes: 0,
    overdueTasks: 0,
  };
  let recentProjects: RecentProject[] = [];

  if (membership) {
    const { data: studioData } = await supabase
      .from("studios")
      .select("id, name, slug")
      .eq("id", membership.studio_id)
      .maybeSingle();

    studio = studioData;

    if (studio) {
      const [
        galleriesResult,
        projectsResult,
        clientsResult,
        storageResult,
        overdueTasksResult,
        recentProjectsResult,
      ] = await Promise.all([
        supabase
          .from("galleries")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studio.id),

        supabase
          .from("projects")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studio.id)
          .eq("status", "active"),

        supabase
          .from("clients")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studio.id),

        supabase
          .from("photos")
          .select("file_size_bytes")
          .eq("studio_id", studio.id),

        supabase
          .from("studio_tasks")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studio.id)
          .in("task_status", ["pending", "in_progress"])
          .lt("due_at", new Date().toISOString()),

        supabase
          .from("projects")
          .select("id, name, status, updated_at, event_date")
          .eq("studio_id", studio.id)
          .neq("status", "archived")
          .order("updated_at", { ascending: false, nullsFirst: false })
          .order("id", { ascending: true })
          .limit(5),
      ]);

      stats = {
        totalGalleries: galleriesResult.count ?? 0,
        activeProjects: projectsResult.count ?? 0,
        totalClients: clientsResult.count ?? 0,
        storageBytes: (storageResult.data ?? []).reduce(
          (total, photo) =>
            total + Number(photo.file_size_bytes ?? 0),
          0
        ),
        overdueTasks: overdueTasksResult.count ?? 0,
      };
      recentProjects = (recentProjectsResult.data ?? []) as RecentProject[];

      if (
        galleriesResult.error ||
        projectsResult.error ||
        clientsResult.error ||
        storageResult.error
        || overdueTasksResult.error
        || recentProjectsResult.error
      ) {
        console.error("Dashboard statistics error:", {
          galleries: galleriesResult.error?.message,
          projects: projectsResult.error?.message,
          clients: clientsResult.error?.message,
          storage: storageResult.error?.message,
          overdueTasks: overdueTasksResult.error?.message,
          recentProjects: recentProjectsResult.error?.message,
        });
      }
    }
  }

  const fullName =
    profile?.full_name ||
    user.user_metadata?.full_name ||
    "Photographer";

  const studioName = studio?.name || "Studio not found";
  const role = membership?.role || "No role assigned";

  const canViewStudioAnalytics =
    !!studio &&
    ["owner", "admin", "photographer"].includes(role);

  const statCards = [
    {
      label: "Total Galleries",
      value: stats.totalGalleries.toLocaleString("en-IN"),
      description: "Galleries in your studio",
      href: "/dashboard/galleries",
    },
    {
      label: "Active Projects",
      value: stats.activeProjects.toLocaleString("en-IN"),
      description: "Projects currently in progress",
      href: "/dashboard/projects",
    },
    {
      label: "Overdue Tasks",
      value: stats.overdueTasks.toLocaleString("en-IN"),
      description: "Open tasks past their due date",
      href: "/dashboard/projects",
    },
    {
      label: "Total Clients",
      value: stats.totalClients.toLocaleString("en-IN"),
      description: "Registered studio clients",
      href: "/dashboard/clients",
    },
    {
      label: "Storage Used",
      value: formatStorage(stats.storageBytes),
      description: "Original photo file sizes",
      href: null,
    },
  ];

  return (
    <main className="min-h-screen bg-[#F5F2EC]">
      {/* Dashboard Header */}
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <Link
            href="/dashboard"
            className="text-lg font-semibold tracking-[0.18em]"
          >
            PHOTOTHEORY
          </Link>

          <div className="flex items-center gap-4">
            {studio && (
              <NotificationCenter key={studio.id} studioId={studio.id} />
            )}

            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-[#252720]">
                {fullName}
              </p>
              <p className="text-xs text-[#77766F]">
                {studioName}
              </p>
            </div>

            <form action={logout}>
              <button
                type="submit"
                className="border border-black/15 px-4 py-2 text-xs tracking-wider text-[#34483B] transition hover:bg-[#F5F2EC]"
              >
                LOG OUT
              </button>
            </form>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-6 py-12">
        {/* Welcome */}
        <div>
          <p className="text-xs tracking-[0.25em] text-[#77766F]">
            PHOTOGRAPHER WORKSPACE
          </p>

          <h1 className="mt-4 text-3xl font-medium md:text-4xl">
            Welcome, {fullName}.
          </h1>

          <p className="mt-3 text-sm text-[#77766F]">
            {studioName}
          </p>
        </div>

        {/* Main Navigation */}
        <nav className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/dashboard"
            className="border border-[#34483B] bg-[#34483B] px-5 py-3 text-xs tracking-wider text-white"
          >
            OVERVIEW
          </Link>

          <Link
            href="/dashboard/projects"
            className="border border-black/15 bg-white px-5 py-3 text-xs tracking-wider transition hover:border-[#34483B]"
          >
            PROJECTS
          </Link>

          <Link
            href="/dashboard/galleries"
            className="border border-black/15 bg-white px-5 py-3 text-xs tracking-wider transition hover:border-[#34483B]"
          >
            GALLERIES
          </Link>

          <Link
            href="/dashboard/clients"
            className="border border-black/15 bg-white px-5 py-3 text-xs tracking-wider transition hover:border-[#34483B]"
          >
            CLIENTS
          </Link>

          <Link
            href="/dashboard/calendar"
            className="border border-black/15 bg-white px-5 py-3 text-xs tracking-wider transition hover:border-[#34483B]"
          >
            CALENDAR
          </Link>

          {canViewStudioAnalytics && (
            <Link
              href="/dashboard/team"
              className="border border-black/15 bg-white px-5 py-3 text-xs tracking-wider transition hover:border-[#34483B]"
            >
              TEAM
            </Link>
          )}
        </nav>

        {/* Studio and Account */}
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <div className="border border-black/10 bg-white p-6">
            <p className="text-xs tracking-wider text-[#77766F]">
              YOUR STUDIO
            </p>

            <h2 className="mt-4 text-2xl font-medium">
              {studioName}
            </h2>

            <p className="mt-3 text-sm text-[#77766F]">
              {studio?.slug || "Workspace unavailable"}
            </p>
          </div>

          <div className="border border-black/10 bg-white p-6">
            <p className="text-xs tracking-wider text-[#77766F]">
              YOUR ACCOUNT
            </p>

            <h2 className="mt-4 text-xl font-medium">
              {fullName}
            </h2>

            <p className="mt-2 text-sm text-[#77766F]">
              {user.email}
            </p>

            <p className="mt-3 text-xs uppercase tracking-wider text-[#34483B]">
              {role}
            </p>
          </div>
        </div>

        {/* Statistics */}
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {statCards.map((item) => {
            const content = (
              <>
                <p className="text-sm text-[#77766F]">
                  {item.label}
                </p>

                <p className="mt-5 text-3xl font-medium">
                  {item.value}
                </p>

                <p className="mt-2 text-xs text-[#77766F]">
                  {item.description}
                </p>
              </>
            );

            return item.href ? (
              <Link
                key={item.label}
                href={item.href}
                className="block border border-black/10 bg-white p-6 transition hover:border-[#B9A486]"
              >
                {content}
              </Link>
            ) : (
              <div
                key={item.label}
                className="border border-black/10 bg-white p-6"
              >
                {content}
              </div>
            );
          })}
        </div>

        {studio && (
          <section className="mt-10 border border-black/10 bg-white p-6 md:p-8">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                  PROJECT WORKFLOW
                </p>
                <h2 className="mt-2 text-xl font-medium">Recently updated projects</h2>
              </div>
              <Link
                href="/dashboard/projects"
                className="text-xs text-[#34483B] underline underline-offset-4"
              >
                VIEW ALL PROJECTS
              </Link>
            </div>

            {recentProjects.length === 0 ? (
              <p className="mt-6 border border-dashed border-black/15 p-5 text-sm text-[#77766F]">
                No active project records are available yet.
              </p>
            ) : (
              <div className="mt-5 divide-y divide-black/10">
                {recentProjects.map((project) => (
                  <Link
                    key={project.id}
                    href={`/dashboard/projects/${project.id}`}
                    className="flex flex-col gap-2 py-4 transition hover:text-[#34483B] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="font-medium">{project.name}</span>
                    <span className="text-xs capitalize text-[#77766F]">
                      {project.status.replaceAll("_", " ")} · Updated {project.updated_at
                        ? new Date(project.updated_at).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : "date unavailable"}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {studio && (
          <UpcomingStudioSchedule key={studio.id} studioId={studio.id} />
        )}

        {/* Studio Analytics */}
        {canViewStudioAnalytics && studio && (
          <section className="mt-14">
            <StudioActivityDashboard studioId={studio.id} />
          </section>
        )}

        {/* Workspace Shortcuts */}
        <div className="mt-10 border border-black/10 bg-white p-8">
          <p className="text-xs tracking-[0.2em] text-[#77766F]">
            YOUR WORKSPACE
          </p>

          <h2 className="mt-4 text-2xl font-medium">
            Everything starts here.
          </h2>

          <p className="mt-3 max-w-2xl text-sm leading-7 text-[#77766F]">
            Your PHOTOTHEORY workspace brings together
            photography projects, client galleries, AI photo
            discovery and studio management tools.
          </p>

          {!membership || !studio ? (
            <p className="mt-6 text-sm text-red-700">
              Your studio workspace could not be loaded.
              Please check your account setup.
            </p>
          ) : (
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <span className="inline-flex border border-[#B9A486] px-4 py-3 text-xs tracking-wider text-[#77766F]">
                STUDIO CONNECTED
              </span>

              <Link
                href="/dashboard/projects"
                className="inline-flex bg-[#34483B] px-5 py-3 text-xs tracking-wider text-white transition hover:bg-[#26382E]"
              >
                OPEN PROJECTS
              </Link>

              <Link
                href="/dashboard/clients"
                className="inline-flex border border-[#34483B] px-5 py-3 text-xs tracking-wider text-[#34483B] transition hover:bg-[#F5F2EC]"
              >
                MANAGE CLIENTS
              </Link>

              <Link
                href="/dashboard/galleries"
                className="inline-flex border border-[#34483B] px-5 py-3 text-xs tracking-wider text-[#34483B] transition hover:bg-[#F5F2EC]"
              >
                OPEN GALLERIES
              </Link>

              <Link
                href="/dashboard/calendar"
                className="inline-flex border border-[#34483B] px-5 py-3 text-xs tracking-wider text-[#34483B] transition hover:bg-[#F5F2EC]"
              >
                OPEN CALENDAR
              </Link>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function DashboardLoading() {
  return (
    <main className="min-h-screen bg-[#F5F2EC] p-8">
      <div className="mx-auto max-w-7xl animate-pulse">
        <div className="mb-6 h-8 w-56 rounded bg-stone-200" />
        <div className="mb-8 h-4 w-80 rounded bg-stone-200" />

        <div className="grid gap-6 md:grid-cols-3">
          <div className="h-32 rounded-xl bg-stone-200" />
          <div className="h-32 rounded-xl bg-stone-200" />
          <div className="h-32 rounded-xl bg-stone-200" />
        </div>
      </div>
    </main>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardContent />
    </Suspense>
  );
}
