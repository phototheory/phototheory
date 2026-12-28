
"use client";

import Link from "next/link";

import { useCallback, useEffect, useState } from "react";

type ProjectStatus = "planning" | "active" | "completed" | "archived";

type Project = {
  id: string;
  studio_id: string;
  name: string;
  client_id: string | null;
  client_name: string;
  client_email: string | null;
  event_type: string;
  event_date: string | null;
  status: ProjectStatus;
  notes: string | null;
  created_at: string;
  updated_at?: string | null;
};

type ProjectStatusCounts = Record<ProjectStatus, number>;

type ProjectSort = "created_at" | "updated_at" | "name" | "event_date" | "status";

type Client = {
  id: string;
  full_name: string;
  email: string | null;
};

type ClientOptionsPage = {
  clients: Client[];
  count: number;
  page: number;
  hasMore: boolean;
};

type Props = {
  studioId: string;
  role: string;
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

const EMPTY_FORM = {
  name: "",
  client_id: "",
  client_name: "",
  client_email: "",
  event_type: "wedding",
  event_date: "",
  status: "planning" as ProjectStatus,
  notes: "",
};

async function requestProjectPage(
  studioId: string,
  page = 0,
  options: {
    search?: string;
    status?: string;
    sort?: ProjectSort;
    direction?: "asc" | "desc";
  } = {}
) {
  const params = new URLSearchParams({
    studioId,
    page: String(page),
    sort: options.sort || "created_at",
    direction: options.direction || "desc",
  });
  if (options.search?.trim()) params.set("search", options.search.trim());
  if (options.status && options.status !== "all") params.set("status", options.status);

  const response = await fetch(
    `/api/projects?${params.toString()}`,
    { cache: "no-store" }
  );
  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.error || "Unable to load projects.");
  }

  const projects = Array.isArray(data.projects) ? data.projects : [];
  return {
    projects: projects as Project[],
    count: Number.isSafeInteger(data.count) ? data.count as number : projects.length,
    statusCounts: {
      planning: Number.isSafeInteger(data.statusCounts?.planning) ? data.statusCounts.planning : 0,
      active: Number.isSafeInteger(data.statusCounts?.active) ? data.statusCounts.active : 0,
      completed: Number.isSafeInteger(data.statusCounts?.completed) ? data.statusCounts.completed : 0,
      archived: Number.isSafeInteger(data.statusCounts?.archived) ? data.statusCounts.archived : 0,
    } satisfies ProjectStatusCounts,
    page: Number.isSafeInteger(data.page) ? data.page as number : page,
    hasMore: data.hasMore === true,
  };
}

async function requestClientOptionsPage(
  studioId: string,
  page = 0
): Promise<ClientOptionsPage> {
  const response = await fetch(
    `/api/clients?studioId=${encodeURIComponent(studioId)}&page=${page}`,
    { cache: "no-store" }
  );
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.error || "Registered clients could not be loaded.");
  }

  const clients = Array.isArray(data.clients) ? data.clients as Client[] : [];
  return {
    clients,
    count: Number.isSafeInteger(data.count) ? data.count as number : clients.length,
    page: Number.isSafeInteger(data.page) ? data.page as number : page,
    hasMore: data.hasMore === true,
  };
}

async function requestProjectWorkspace(
  studioId: string,
  options: {
    search?: string;
    status?: string;
    sort?: ProjectSort;
    direction?: "asc" | "desc";
  } = {}
) {
  const [projectPage, clientResponse] = await Promise.all([
    requestProjectPage(studioId, 0, options),
    fetch(`/api/clients?studioId=${encodeURIComponent(studioId)}`, {
      cache: "no-store",
    }),
  ]);

  let clients: Client[] = [];
  let clientCount = 0;
  let clientPage = 0;
  let clientHasMore = false;
  let clientLoadError = "";

  try {
    const clientData = await clientResponse.json();
    if (!clientResponse.ok || !clientData.success) {
      clientLoadError =
        clientData.error || "Registered clients could not be loaded.";
    } else {
      clients = Array.isArray(clientData.clients) ? clientData.clients : [];
      clientCount = Number.isSafeInteger(clientData.count)
        ? clientData.count
        : clients.length;
      clientPage = Number.isSafeInteger(clientData.page) ? clientData.page : 0;
      clientHasMore = clientData.hasMore === true;
    }
  } catch {
    clientLoadError = "Registered clients could not be loaded.";
  }

  return {
    ...projectPage,
    clients,
    clientCount,
    clientPage,
    clientHasMore,
    clientLoadError,
  };
}

function formatDate(date: string | null) {
  if (!date) return "Date not set";

  const parsed = new Date(`${date.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(parsed.getTime())) return "Invalid date";

  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function statusLabel(status: ProjectStatus) {
  return status.replaceAll("_", " ");
}

function statusStyle(status: ProjectStatus) {
  switch (status) {
    case "active":
      return "bg-[#34483B]/10 text-[#34483B]";
    case "completed":
      return "bg-blue-50 text-blue-700";
    case "archived":
      return "bg-stone-100 text-stone-500";
    default:
      return "bg-[#B9A486]/20 text-[#80694C]";
  }
}

export default function ProjectsWorkspace({ studioId, role }: Props) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [totalProjectCount, setTotalProjectCount] = useState(0);
  const [statusCounts, setStatusCounts] = useState<ProjectStatusCounts>({
    planning: 0,
    active: 0,
    completed: 0,
    archived: 0,
  });
  const [projectPage, setProjectPage] = useState(0);
  const [projectsHaveMore, setProjectsHaveMore] = useState(false);
  const [loadingMoreProjects, setLoadingMoreProjects] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [totalClientCount, setTotalClientCount] = useState(0);
  const [clientOptionsPage, setClientOptionsPage] = useState(0);
  const [clientOptionsHaveMore, setClientOptionsHaveMore] = useState(false);
  const [loadingMoreClientOptions, setLoadingMoreClientOptions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clientLoadError, setClientLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<ProjectSort>("created_at");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [updatingProjectId, setUpdatingProjectId] = useState<string | null>(null);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const canCreate = ["owner", "admin", "photographer"].includes(role);
  const canDelete = ["owner", "admin"].includes(role);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    setClientLoadError("");

    try {
      const result = await requestProjectWorkspace(studioId, {
        search,
        status: filter,
        sort,
        direction,
      });
      setProjects(result.projects);
      setTotalProjectCount(result.count);
      setStatusCounts(result.statusCounts);
      setProjectPage(result.page);
      setProjectsHaveMore(result.hasMore);
      setClients(result.clients);
      setTotalClientCount(result.clientCount);
      setClientOptionsPage(result.clientPage);
      setClientOptionsHaveMore(result.clientHasMore);
      setClientLoadError(result.clientLoadError);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load workspace."
      );
    } finally {
      setLoading(false);
    }
  }, [direction, filter, search, sort, studioId]);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError("");
    requestProjectWorkspace(studioId, {
      search,
      status: filter,
      sort,
      direction,
    })
      .then((result) => {
        if (!active) return;
        setError("");
        setProjects(result.projects);
        setTotalProjectCount(result.count);
        setStatusCounts(result.statusCounts);
        setProjectPage(result.page);
        setProjectsHaveMore(result.hasMore);
        setClients(result.clients);
        setTotalClientCount(result.clientCount);
        setClientOptionsPage(result.clientPage);
        setClientOptionsHaveMore(result.clientHasMore);
        setClientLoadError(result.clientLoadError);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Unable to load workspace."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [direction, filter, search, sort, studioId]);

  const loadMoreProjects = useCallback(async () => {
    if (!projectsHaveMore || loadingMoreProjects) return;

    setLoadingMoreProjects(true);
    setError("");
    try {
      const result = await requestProjectPage(studioId, projectPage + 1, {
        search,
        status: filter,
        sort,
        direction,
      });
      setProjects((current) => [...current, ...result.projects]);
      setTotalProjectCount(result.count);
      setStatusCounts(result.statusCounts);
      setProjectPage(result.page);
      setProjectsHaveMore(result.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load more projects.");
    } finally {
      setLoadingMoreProjects(false);
    }
  }, [direction, filter, loadingMoreProjects, projectPage, projectsHaveMore, search, sort, studioId]);

  const loadMoreClientOptions = useCallback(async () => {
    if (!clientOptionsHaveMore || loadingMoreClientOptions) return;

    setLoadingMoreClientOptions(true);
    setClientLoadError("");
    try {
      const result = await requestClientOptionsPage(studioId, clientOptionsPage + 1);
      setClients((current) => [...current, ...result.clients]);
      setTotalClientCount(result.count);
      setClientOptionsPage(result.page);
      setClientOptionsHaveMore(result.hasMore);
    } catch (err) {
      setClientLoadError(
        err instanceof Error ? err.message : "Registered clients could not be loaded."
      );
    } finally {
      setLoadingMoreClientOptions(false);
    }
  }, [clientOptionsHaveMore, clientOptionsPage, loadingMoreClientOptions, studioId]);

  const filteredProjects = projects;
  const counts = {
    all: Object.values(statusCounts).reduce((total, count) => total + count, 0),
    ...statusCounts,
  };

  function openCreate() {
    setEditingProject(null);
    setForm(EMPTY_FORM);
    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function openEdit(project: Project) {
    if (
      project.client_id &&
      !clients.some((client) => client.id === project.client_id)
    ) {
      setClients((current) => [
        ...current,
        {
          id: project.client_id!,
          full_name: project.client_name || "Linked client",
          email: project.client_email,
        },
      ]);
    }
    setEditingProject(project);
    setForm({
      name: project.name || "",
      client_id: project.client_id || "",
      client_name: project.client_name || "",
      client_email: project.client_email || "",
      event_type: project.event_type || "other",
      event_date: project.event_date || "",
      status: project.status,
      notes: project.notes || "",
    });
    setError("");
    setNotice("");
    setModalOpen(true);
  }

  async function saveProject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form.name.trim()) {
      setError("Enter a project name.");
      return;
    }

    if (!form.client_id && !form.client_name.trim()) {
      setError("Enter a client name or select a registered client.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const url = editingProject
        ? `/api/projects/${editingProject.id}?studioId=${encodeURIComponent(studioId)}`
        : `/api/projects?studioId=${encodeURIComponent(studioId)}`;

      const payload = {
        ...form,
        name: form.name.trim(),
        client_id: form.client_id || null,
        client_name: form.client_id
          ? undefined
          : form.client_name.trim(),
        client_email: form.client_id
          ? undefined
          : form.client_email.trim() || null,
        event_date: form.event_date || null,
        notes: form.notes.trim() || null,
      };

      const response = await fetch(url, {
        method: editingProject ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to save project.");
      }

      setModalOpen(false);
      setForm(EMPTY_FORM);
      setEditingProject(null);
      setNotice(
        editingProject
          ? "Project updated successfully."
          : "Project created successfully."
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save project."
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(project: Project, status: ProjectStatus) {
    if (!canCreate || updatingProjectId || deletingProjectId) return;

    setUpdatingProjectId(project.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/projects/${project.id}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to update status.");
      }

      setNotice("Project status updated.");
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Status update failed."
      );
      await loadData();
    } finally {
      setUpdatingProjectId(null);
    }
  }

  async function deleteProject(project: Project) {
    if (!canDelete || deletingProjectId || updatingProjectId) return;

    const confirmed = window.confirm(
      `Delete "${project.name}"? This action cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingProjectId(project.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/projects/${project.id}?studioId=${encodeURIComponent(studioId)}`,
        { method: "DELETE" }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to delete project.");
      }

      setNotice("Project deleted successfully.");
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete project."
      );
    } finally {
      setDeletingProjectId(null);
    }
  }

  return (
    <section className="min-h-screen bg-[#F5F2EC]">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs tracking-[0.25em] text-[#77766F]">
              STUDIO MANAGEMENT
            </p>
            <h1 className="mt-3 text-3xl font-medium md:text-4xl">
              Projects
            </h1>
            <p className="mt-3 text-sm text-[#77766F]">
              Organize your shoots, clients and upcoming events.
            </p>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              className="bg-[#34483B] px-6 py-3 text-xs tracking-[0.15em] text-white transition hover:bg-[#26372D]"
            >
              + NEW PROJECT
            </button>
          )}
        </div>

        <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { label: "All projects", value: totalProjectCount },
            { label: "Planning", value: counts.planning },
            { label: "Active", value: counts.active },
            { label: "Completed", value: counts.completed },
            { label: "Archived", value: counts.archived },
          ].map((item) => (
            <div
              key={item.label}
              className="border border-black/10 bg-white p-5"
            >
              <p className="text-xs text-[#77766F]">{item.label}</p>
              <p className="mt-3 text-3xl font-medium">{item.value}</p>
            </div>
          ))}
        </div>

        <div className="mt-9 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search projects, clients or event types..."
            className="min-h-12 flex-1 border border-black/10 bg-white px-4 text-sm outline-none focus:border-[#B9A486]"
          />

          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="min-h-12 border border-black/10 bg-white px-4 text-sm outline-none focus:border-[#B9A486]"
          >
            <option value="all">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>

          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as ProjectSort)}
            aria-label="Sort projects by"
            className="min-h-12 border border-black/10 bg-white px-4 text-sm outline-none focus:border-[#B9A486]"
          >
            <option value="created_at">Recently created</option>
            <option value="updated_at">Recently updated</option>
            <option value="name">Project name</option>
            <option value="event_date">Event date</option>
            <option value="status">Status</option>
          </select>

          <select
            value={direction}
            onChange={(event) => setDirection(event.target.value as "asc" | "desc")}
            aria-label="Sort direction"
            className="min-h-12 border border-black/10 bg-white px-4 text-sm outline-none focus:border-[#B9A486]"
          >
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </div>

        {notice && (
          <div className="mt-6 border border-[#34483B]/20 bg-[#EDF3ED] px-5 py-4 text-sm text-[#34483B]">
            {notice}
          </div>
        )}

        {error && (
          <div className="mt-6 border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="mt-7">
          {loading ? (
            <div className="border border-black/10 bg-white p-10 text-center text-sm text-[#77766F]">
              Loading projects...
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="border border-black/10 bg-white px-6 py-20 text-center">
              <h2 className="text-xl font-medium">No projects found</h2>
              <p className="mt-3 text-sm text-[#77766F]">
                {search || filter !== "all"
                  ? "Try changing your search or filters."
                  : "Create your first project to get started."}
              </p>
              {canCreate && !search && filter === "all" && (
                <button
                  type="button"
                  onClick={openCreate}
                  className="mt-7 bg-[#34483B] px-6 py-3 text-xs tracking-wider text-white"
                >
                  CREATE PROJECT
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-hidden border border-black/10 bg-white">
              <div className="hidden grid-cols-[2fr_1.2fr_1fr_1fr_1.2fr] gap-4 border-b border-black/10 bg-[#FAF9F6] px-6 py-4 text-[10px] tracking-[0.16em] text-[#77766F] md:grid">
                <span>PROJECT</span>
                <span>CLIENT</span>
                <span>EVENT DATE</span>
                <span>STATUS</span>
                <span>ACTIONS</span>
              </div>

              {filteredProjects.map((project) => (
                <div
                  key={project.id}
                  className="grid gap-4 border-b border-black/10 px-6 py-5 last:border-b-0 md:grid-cols-[2fr_1.2fr_1fr_1fr_1.2fr] md:items-center"
                >
                  <div>
                    <Link
  href={`/dashboard/projects/${project.id}`}
  className="font-medium transition hover:text-[#34483B]"
>
  {project.name}
</Link>
                    <p className="mt-1 text-xs capitalize text-[#77766F]">
                      {(project.event_type || "other").replaceAll("_", " ")}
                    </p>
                  </div>

                  <div>
                    <p className="text-sm">
                      {project.client_name || "No client assigned"}
                    </p>
                    <p className="mt-1 text-xs text-[#77766F]">
                      {project.client_email || "No email"}
                    </p>
                    {project.client_id && (
                      <p className="mt-1 text-[10px] text-[#34483B]">
                        REGISTERED CLIENT
                      </p>
                    )}
                  </div>

                  <p className="text-sm text-[#77766F]">
                    {formatDate(project.event_date)}
                  </p>

                  <div>
                    <select
                      value={project.status}
                      disabled={
                        !canCreate ||
                        updatingProjectId !== null ||
                        deletingProjectId !== null
                      }
                      onChange={(event) =>
                        void updateStatus(
                          project,
                          event.target.value as ProjectStatus
                        )
                      }
                      className={`border-0 px-3 py-2 text-xs capitalize outline-none disabled:cursor-not-allowed ${statusStyle(project.status)}`}
                    >
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {statusLabel(status)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {canCreate && (
                      <button
                        type="button"
                        onClick={() => openEdit(project)}
                        className="text-xs text-[#34483B] underline underline-offset-4"
                      >
                        Edit
                      </button>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void deleteProject(project)}
                        disabled={
                          updatingProjectId !== null ||
                          deletingProjectId !== null
                        }
                        className="text-xs text-red-600 underline underline-offset-4 disabled:cursor-wait disabled:opacity-50"
                      >
                        {deletingProjectId === project.id
                          ? "Deleting..."
                          : "Delete"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="mt-5 text-xs text-[#77766F]">
          Showing {filteredProjects.length} of {totalProjectCount} matching projects. Search and status filters apply across the studio; status counts include all projects.
        </p>
        {projectsHaveMore && (
          <button
            type="button"
            onClick={() => void loadMoreProjects()}
            disabled={loadingMoreProjects}
            className="mt-4 border border-[#34483B] px-5 py-2.5 text-sm font-medium text-[#34483B] transition hover:bg-white disabled:cursor-wait disabled:opacity-60"
          >
            {loadingMoreProjects ? "Loading..." : "Load more projects"}
          </button>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
          <div className="my-auto w-full max-w-2xl border border-black/10 bg-[#F5F2EC] shadow-xl">
            <div className="flex items-center justify-between border-b border-black/10 bg-white px-6 py-5">
              <div>
                <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                  PROJECT MANAGEMENT
                </p>
                <h2 className="mt-2 text-xl font-medium">
                  {editingProject ? "Edit project" : "Create project"}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3 py-2 text-xl text-[#77766F]"
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <form onSubmit={saveProject} className="space-y-5 p-6">
              <div>
                <label className="mb-2 block text-xs text-[#77766F]">
                  PROJECT NAME *
                </label>
                <input
                  required
                  maxLength={150}
                  value={form.name}
                  onChange={(e) =>
                    setForm({ ...form, name: e.target.value })
                  }
                  className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                  placeholder="e.g. Sharma Wedding"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs text-[#77766F]">
                  REGISTERED CLIENT
                </label>
                <select
                  value={form.client_id}
                  onChange={(e) => {
                    const selected = clients.find(
                      (client) => client.id === e.target.value
                    );

                    setForm({
                      ...form,
                      client_id: e.target.value,
                      client_name: selected?.full_name || "",
                      client_email: selected?.email || "",
                    });
                  }}
                  className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                >
                  <option value="">Choose a client or enter manually</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.full_name}
                      {client.email ? ` (${client.email})` : ""}
                    </option>
                  ))}
                </select>

                {clientLoadError && (
                  <p className="mt-2 text-xs text-red-600">
                    {clientLoadError}
                  </p>
                )}

                <p className="mt-2 text-xs text-[#77766F]">
                  Showing {clients.length} of {totalClientCount} registered clients.
                </p>
                {clientOptionsHaveMore && (
                  <button
                    type="button"
                    onClick={() => void loadMoreClientOptions()}
                    disabled={loadingMoreClientOptions}
                    className="mt-2 border border-[#34483B] px-3 py-2 text-xs font-medium text-[#34483B] disabled:cursor-wait disabled:opacity-60"
                  >
                    {loadingMoreClientOptions ? "Loading..." : "Load more clients"}
                  </button>
                )}

                <p className="mt-2 text-xs text-[#77766F]">
                  Selecting a registered client links this project to their
                  client profile and project history.
                </p>
              </div>

              {!form.client_id && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs text-[#77766F]">
                      CLIENT NAME *
                    </label>
                    <input
                      required
                      value={form.client_name}
                      onChange={(e) =>
                        setForm({ ...form, client_name: e.target.value })
                      }
                      className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                      placeholder="Client full name"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-xs text-[#77766F]">
                      CLIENT EMAIL
                    </label>
                    <input
                      type="email"
                      value={form.client_email}
                      onChange={(e) =>
                        setForm({ ...form, client_email: e.target.value })
                      }
                      className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                      placeholder="client@example.com"
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs text-[#77766F]">
                    EVENT TYPE
                  </label>
                  <select
                    value={form.event_type}
                    onChange={(e) =>
                      setForm({ ...form, event_type: e.target.value })
                    }
                    className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none"
                  >
                    {EVENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type.replaceAll("_", " ")}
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
                    onChange={(e) =>
                      setForm({ ...form, event_date: e.target.value })
                    }
                    className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs text-[#77766F]">
                  STATUS
                </label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      status: e.target.value as ProjectStatus,
                    })
                  }
                  className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none"
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {statusLabel(status)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-2 block text-xs text-[#77766F]">
                  PROJECT NOTES
                </label>
                <textarea
                  rows={4}
                  maxLength={10000}
                  value={form.notes}
                  onChange={(e) =>
                    setForm({ ...form, notes: e.target.value })
                  }
                  className="w-full resize-y border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                  placeholder="Add shoot details, requirements or notes..."
                />
              </div>

              {error && (
                <p className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-3 border-t border-black/10 pt-5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className="border border-black/15 px-5 py-3 text-xs tracking-wider disabled:opacity-50"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-[#34483B] px-6 py-3 text-xs tracking-wider text-white disabled:opacity-50"
                >
                  {saving
                    ? "SAVING..."
                    : editingProject
                      ? "SAVE CHANGES"
                      : "CREATE PROJECT"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
