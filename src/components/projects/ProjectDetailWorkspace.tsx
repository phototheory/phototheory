
"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ProjectTasksWorkspace, { type TaskSummary } from "./ProjectTasksWorkspace";
import ProjectScheduleWorkspace from "./ProjectScheduleWorkspace";

type ProjectStatus = "planning" | "active" | "completed" | "archived";

type Project = {
  id: string;
  studio_id: string;
  name: string;
  client_id: string | null;
  client_name: string | null;
  client_email: string | null;
  event_type: string;
  event_date: string | null;
  status: ProjectStatus;
  notes: string | null;
  created_at: string;
  updated_at?: string;
};

type Props = {
  studioId: string;
  projectId: string;
  role: string;
};

type ProjectGallery = {
  id: string;
  title: string;
  status: string;
  cover_image_url: string | null;
  created_at?: string;
};

const STATUSES: ProjectStatus[] = [
  "planning",
  "active",
  "completed",
  "archived",
];

const EVENT_TYPES = [
  "wedding",
  "pre_wedding",
  "engagement",
  "portrait",
  "event",
  "commercial",
  "other",
];

const STATUS_STYLES: Record<ProjectStatus, string> = {
  planning: "bg-[#B9A486]/20 text-[#80694C]",
  active: "bg-[#34483B]/10 text-[#34483B]",
  completed: "bg-blue-50 text-blue-700",
  archived: "bg-stone-100 text-stone-500",
};

function formatLabel(value: string | null | undefined) {
  if (!value) return "Not specified";

  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value: string | null) {
  if (!value) return "Not scheduled";

  const date = new Date(`${value.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) return "Invalid date";

  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function ProjectDetailWorkspace({
  studioId,
  projectId,
  role,
}: Props) {
  const router = useRouter();

  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [galleries, setGalleries] = useState<ProjectGallery[]>([]);
  const [galleriesLoading, setGalleriesLoading] = useState(true);
  const [galleriesError, setGalleriesError] = useState("");
  const [taskSummary, setTaskSummary] = useState<TaskSummary | null>(null);

  const [form, setForm] = useState({
    name: "",
    event_type: "wedding",
    event_date: "",
    status: "planning" as ProjectStatus,
    notes: "",
  });

  const canEdit = ["owner", "admin", "photographer"].includes(role);
  const canDelete = ["owner", "admin"].includes(role);

  const loadGalleries = useCallback(async () => {
    setGalleriesLoading(true);
    setGalleriesError("");
    try {
      const params = new URLSearchParams({ studioId, projectId });
      const response = await fetch(`/api/galleries?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.galleries)) {
        throw new Error(data.error || "Unable to load project galleries.");
      }
      setGalleries(data.galleries as ProjectGallery[]);
    } catch (err) {
      setGalleriesError(
        err instanceof Error ? err.message : "Unable to load project galleries."
      );
    } finally {
      setGalleriesLoading(false);
    }
  }, [projectId, studioId]);

  const loadProject = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/projects/${projectId}?studioId=${encodeURIComponent(studioId)}`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load project.");
      }

      const item = data.project as Project;

      setProject(item);
      setForm({
        name: item.name || "",
        event_type: item.event_type || "other",
        event_date: item.event_date || "",
        status: item.status || "planning",
        notes: item.notes || "",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load project."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, studioId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  useEffect(() => {
    void loadGalleries();
  }, [loadGalleries]);

  async function changeStatus(status: ProjectStatus) {
    if (!canEdit || !project || saving) return;

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/projects/${projectId}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to update project status.");
      }
      setProject(data.project as Project);
      setForm((current) => ({ ...current, status }));
      setNotice(status === "archived" ? "Project archived." : "Project restored to planning.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update project status.");
    } finally {
      setSaving(false);
    }
  }

  async function saveChanges(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canEdit || !project) return;

    if (!form.name.trim()) {
      setError("Project name is required.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/projects/${projectId}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name.trim(),
            event_type: form.event_type,
            event_date: form.event_date || null,
            status: form.status,
            notes: form.notes.trim() || null,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to update project.");
      }

      setProject(data.project);
      setEditing(false);
      setNotice("Project updated successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update project."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteProject() {
    if (!canDelete || !project || deleting) return;

    const confirmed = window.confirm(
      `Delete "${project.name}"? This action cannot be undone.`
    );

    if (!confirmed) return;

    setDeleting(true);
    setError("");

    try {
      const response = await fetch(
        `/api/projects/${projectId}?studioId=${encodeURIComponent(studioId)}`,
        { method: "DELETE" }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to delete project.");
      }

      router.push("/dashboard/projects");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete project."
      );
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#F5F2EC] px-6 py-16">
        <div className="mx-auto max-w-7xl text-sm text-[#77766F]">
          Loading project...
        </div>
      </main>
    );
  }

  if (error && !project) {
    return (
      <main className="min-h-screen bg-[#F5F2EC] px-6 py-16">
        <div className="mx-auto max-w-7xl">
          <Link
            href="/dashboard/projects"
            className="text-xs text-[#77766F] underline"
          >
            BACK TO PROJECTS
          </Link>

          <div className="mt-8 border border-red-200 bg-red-50 p-6">
            <p className="text-sm text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => void loadProject()}
              className="mt-4 text-xs underline"
            >
              Try again
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!project) return null;

  return (
    <main className="min-h-screen bg-[#F5F2EC] px-6 py-10 md:px-10">
      <div className="mx-auto max-w-7xl">
        <Link
          href="/dashboard/projects"
          className="text-xs tracking-wider text-[#77766F] hover:text-[#34483B]"
        >
          BACK TO PROJECTS
        </Link>

        <div className="mt-8 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="text-[10px] tracking-[0.25em] text-[#77766F]">
              PROJECT WORKSPACE
            </p>

            <h1 className="mt-3 text-3xl font-medium md:text-4xl">
              {project.name}
            </h1>

            <p className="mt-3 text-sm text-[#77766F]">
              {formatLabel(project.event_type)}
              {" · "}
              {formatDate(project.event_date)}
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            {canEdit && (project.status === "archived" ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void changeStatus("planning")}
                className="border border-[#34483B] px-5 py-3 text-xs tracking-wider text-[#34483B] hover:bg-white disabled:opacity-50"
              >
                {saving ? "UPDATING..." : "RESTORE PROJECT"}
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void changeStatus("archived")}
                className="border border-black/15 px-5 py-3 text-xs tracking-wider hover:bg-white disabled:opacity-50"
              >
                {saving ? "UPDATING..." : "ARCHIVE PROJECT"}
              </button>
            ))}

            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setForm({
                    name: project.name || "",
                    event_type: project.event_type || "other",
                    event_date: project.event_date || "",
                    status: project.status,
                    notes: project.notes || "",
                  });
                  setEditing((current) => !current);
                  setError("");
                  setNotice("");
                }}
                className="border border-black/15 px-5 py-3 text-xs tracking-wider hover:bg-white"
              >
                {editing ? "CANCEL EDIT" : "EDIT PROJECT"}
              </button>
            )}

            {canDelete && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => void deleteProject()}
                className="border border-red-200 px-5 py-3 text-xs tracking-wider text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                {deleting ? "DELETING..." : "DELETE PROJECT"}
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div className="mt-7 border border-[#34483B]/20 bg-[#EDF3ED] px-5 py-4 text-sm text-[#34483B]">
            {notice}
          </div>
        )}

        {error && (
          <div className="mt-7 border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="border border-black/10 bg-white p-6">
            <p className="text-[10px] tracking-widest text-[#77766F]">
              PROJECT STATUS
            </p>
            <span
              className={`mt-4 inline-block px-3 py-2 text-xs ${STATUS_STYLES[project.status] || STATUS_STYLES.planning}`}
            >
              {formatLabel(project.status)}
            </span>
          </div>

          <div className="border border-black/10 bg-white p-6">
            <p className="text-[10px] tracking-widest text-[#77766F]">
              EVENT DATE
            </p>
            <p className="mt-4 text-lg font-medium">
              {formatDate(project.event_date)}
            </p>
          </div>

          <div className="border border-black/10 bg-white p-6">
            <p className="text-[10px] tracking-widest text-[#77766F]">
              EVENT TYPE
            </p>
            <p className="mt-4 text-lg font-medium">
              {formatLabel(project.event_type)}
            </p>
          </div>

          <div className="border border-black/10 bg-white p-6">
            <p className="text-[10px] tracking-widest text-[#77766F]">
              TASK PROGRESS
            </p>
            <p className="mt-4 text-lg font-medium">
              {taskSummary ? `${taskSummary.completed} of ${Math.max(0, taskSummary.total - taskSummary.cancelled)} complete` : "Loading tasks..."}
            </p>
            <div
              className="mt-3 h-2 overflow-hidden bg-[#F0EEE8]"
              role="progressbar"
              aria-label="Project task completion"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={taskSummary && taskSummary.total > taskSummary.cancelled
                ? Math.round((taskSummary.completed / (taskSummary.total - taskSummary.cancelled)) * 100)
                : 0}
            >
              <div
                className="h-full bg-[#34483B] transition-all"
                style={{
                  width: `${taskSummary && taskSummary.total > taskSummary.cancelled
                    ? Math.round((taskSummary.completed / (taskSummary.total - taskSummary.cancelled)) * 100)
                    : 0}%`,
                }}
              />
            </div>
          </div>
        </div>

        {editing ? (
          <form
            onSubmit={saveChanges}
            className="mt-8 space-y-6 border border-black/10 bg-white p-6 md:p-8"
          >
            <div>
              <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                PROJECT SETTINGS
              </p>
              <h2 className="mt-2 text-xl font-medium">Edit project</h2>
            </div>

            <div>
              <label className="mb-2 block text-xs text-[#77766F]">
                PROJECT NAME *
              </label>
              <input
                required
                maxLength={150}
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
              />
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              <div>
                <label className="mb-2 block text-xs text-[#77766F]">
                  EVENT TYPE
                </label>
                <select
                  value={form.event_type}
                  onChange={(event) =>
                    setForm({ ...form, event_type: event.target.value })
                  }
                  className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm"
                >
                  {EVENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {formatLabel(type)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-2 block text-xs text-[#77766F]">
                  EVENT DATE
                </label>
                <input
                  type="date"
                  value={form.event_date}
                  onChange={(event) =>
                    setForm({ ...form, event_date: event.target.value })
                  }
                  className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs text-[#77766F]">
                  STATUS
                </label>
                <select
                  value={form.status}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      status: event.target.value as ProjectStatus,
                    })
                  }
                  className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm"
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {formatLabel(status)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs text-[#77766F]">
                PROJECT NOTES
              </label>
              <textarea
                rows={6}
                maxLength={10000}
                value={form.notes}
                onChange={(event) =>
                  setForm({ ...form, notes: event.target.value })
                }
                className="w-full resize-y border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                placeholder="Add shoot details, requirements or notes..."
              />
            </div>

            <div className="flex justify-end gap-3 border-t border-black/10 pt-5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(false)}
                className="border border-black/15 px-5 py-3 text-xs tracking-wider disabled:opacity-50"
              >
                CANCEL
              </button>
              <button
                type="submit"
                disabled={saving}
                className="bg-[#34483B] px-6 py-3 text-xs tracking-wider text-white disabled:opacity-50"
              >
                {saving ? "SAVING..." : "SAVE CHANGES"}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <section className="border border-black/10 bg-white p-6 md:p-8">
              <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                PROJECT INFORMATION
              </p>

              <h2 className="mt-2 text-xl font-medium">
                Shoot details
              </h2>

              <div className="mt-7">
                <p className="text-xs text-[#77766F]">PROJECT NOTES</p>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[#55554F]">
                  {project.notes || "No project notes have been added."}
                </p>
              </div>

              <div className="mt-8 grid gap-5 border-t border-black/10 pt-6 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-[#77766F]">CREATED</p>
                  <p className="mt-2 text-sm">
                    {formatDate(project.created_at)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#77766F]">PROJECT ID</p>
                  <p className="mt-2 break-all text-xs text-[#77766F]">
                    {project.id}
                  </p>
                </div>
              </div>
            </section>

            <section className="border border-black/10 bg-white p-6 md:p-8">
              <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                CLIENT WORKSPACE
              </p>

              <h2 className="mt-2 text-xl font-medium">
                Client information
              </h2>

              <div className="mt-7">
                <p className="text-xs text-[#77766F]">CLIENT NAME</p>
                <p className="mt-2 text-lg font-medium">
                  {project.client_name || "No client assigned"}
                </p>
              </div>

              <div className="mt-6">
                <p className="text-xs text-[#77766F]">CLIENT EMAIL</p>
                <p className="mt-2 break-all text-sm">
                  {project.client_email || "Not provided"}
                </p>
              </div>

              {project.client_id ? (
                <Link
                  href={`/dashboard/clients/${project.client_id}`}
                  className="mt-8 inline-block bg-[#34483B] px-5 py-3 text-xs tracking-wider text-white hover:bg-[#26372D]"
                >
                  VIEW CLIENT PROFILE
                </Link>
              ) : (
                <p className="mt-8 border border-dashed border-black/15 p-4 text-xs leading-6 text-[#77766F]">
                  This project is not linked to a registered client.
                  You can link one by editing the project from the Projects
                  workspace.
                </p>
              )}
            </section>
          </div>
        )}

        <section className="mt-8 border border-black/10 bg-white p-6 md:p-8">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                PROJECT DELIVERABLES
              </p>
              <h2 className="mt-2 text-xl font-medium">Related galleries</h2>
            </div>
            <Link
              href="/dashboard/galleries"
              className="text-xs text-[#34483B] underline underline-offset-4"
            >
              OPEN GALLERY WORKSPACE
            </Link>
          </div>

          {galleriesLoading ? (
            <p className="mt-6 text-sm text-[#77766F]">Loading project galleries...</p>
          ) : galleriesError ? (
            <div className="mt-6 border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <p>{galleriesError}</p>
              <button type="button" onClick={() => void loadGalleries()} className="mt-3 underline">Try again</button>
            </div>
          ) : galleries.length === 0 ? (
            <p className="mt-6 border border-dashed border-black/15 p-5 text-sm text-[#77766F]">
              No galleries are linked to this project yet.
            </p>
          ) : (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {galleries.map((gallery) => (
                <Link
                  key={gallery.id}
                  href={`/dashboard/galleries/${gallery.id}`}
                  className="group border border-black/10 bg-[#FAF9F6] transition hover:border-[#B9A486]"
                >
                  <div className="relative aspect-[16/10] bg-[#E8E4DB]">
                    {gallery.cover_image_url && (
                      <Image
                        src={gallery.cover_image_url}
                        alt=""
                        fill
                        unoptimized
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        className="object-cover"
                      />
                    )}
                  </div>
                  <div className="p-4">
                    <p className="font-medium group-hover:text-[#34483B]">{gallery.title}</p>
                    <p className="mt-2 text-xs capitalize text-[#77766F]">{gallery.status.replaceAll("_", " ")}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Project tasks */}
        <ProjectTasksWorkspace
          studioId={studioId}
          projectId={projectId}
          role={role}
          onSummaryChange={setTaskSummary}
        />

        {/* Project schedule */}
        <ProjectScheduleWorkspace
          studioId={studioId}
          projectId={projectId}
          role={role}
        />
      </div>
    </main>
  );
}
