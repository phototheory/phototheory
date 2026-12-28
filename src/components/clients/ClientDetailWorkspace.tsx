"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Client = {
  id: string;
  studio_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  address_line: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postal_code: string | null;
  notes: string | null;
  client_status: string | null;
  created_at: string;
  updated_at: string;
};

type Project = {
  id: string;
  name: string;
  client_id: string | null;
  client_name: string;
  event_type: string;
  event_date: string | null;
  status: string;
  notes: string | null;
  created_at: string;
};

type Props = {
  studioId: string;
  clientId: string;
  role: string;
};

const STATUS_STYLES: Record<string, string> = {
  planning: "bg-amber-50 text-amber-800",
  active: "bg-green-50 text-green-800",
  completed: "bg-blue-50 text-blue-800",
  archived: "bg-gray-100 text-gray-600",
};

function formatDate(value: string | null) {
  if (!value) return "Not scheduled";

  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString(
    "en-IN",
    {
      day: "numeric",
      month: "short",
      year: "numeric",
    }
  );
}

function formatLabel(value: string | null | undefined) {
  if (!value) return "Not specified";

  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

async function requestClientDetailData(studioId: string, clientId: string) {
  const [clientResponse, projectsResponse] = await Promise.all([
    fetch(
      `/api/clients/${clientId}?studioId=${encodeURIComponent(studioId)}`,
      { cache: "no-store" }
    ),
    fetch(
      `/api/projects?studioId=${encodeURIComponent(studioId)}&clientId=${encodeURIComponent(clientId)}`,
      { cache: "no-store" }
    ),
  ]);

  const clientResult = await clientResponse.json();
  const projectsResult = await projectsResponse.json();

  if (!clientResponse.ok || !clientResult.success) {
    throw new Error(clientResult.error || "Unable to load client details.");
  }
  if (!projectsResponse.ok || !projectsResult.success) {
    throw new Error(projectsResult.error || "Unable to load client projects.");
  }

  const projects: Project[] = Array.isArray(projectsResult.projects)
    ? projectsResult.projects
    : [];
  return {
    client: clientResult.client as Client,
    projects,
    count: Number.isSafeInteger(projectsResult.count)
      ? projectsResult.count
      : projects.length,
    page: Number.isSafeInteger(projectsResult.page) ? projectsResult.page : 0,
    hasMore: projectsResult.hasMore === true,
  };
}

export default function ClientDetailWorkspace({
  studioId,
  clientId,
  role,
}: Props) {
  const [client, setClient] = useState<Client | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectCount, setProjectCount] = useState(0);
  const [projectPage, setProjectPage] = useState(0);
  const [projectsHaveMore, setProjectsHaveMore] = useState(false);
  const [loadingMoreProjects, setLoadingMoreProjects] = useState(false);
  const [projectPageError, setProjectPageError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const canEdit = ["owner", "admin", "photographer"].includes(role);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await requestClientDetailData(studioId, clientId);
      setClient(result.client);
      setProjects(result.projects);
      setProjectCount(result.count);
      setProjectPage(result.page);
      setProjectsHaveMore(result.hasMore);
      setProjectPageError("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }, [studioId, clientId]);

  const loadMoreProjects = useCallback(async () => {
    if (!projectsHaveMore || loadingMoreProjects) return;

    setLoadingMoreProjects(true);
    setProjectPageError("");
    try {
      const response = await fetch(
        `/api/projects?studioId=${encodeURIComponent(studioId)}&clientId=${encodeURIComponent(clientId)}&page=${projectPage + 1}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load more projects.");
      }

      setProjects((current) => [
        ...current,
        ...(Array.isArray(data.projects) ? data.projects as Project[] : []),
      ]);
      setProjectCount(Number.isSafeInteger(data.count) ? data.count : projectCount);
      setProjectPage(Number.isSafeInteger(data.page) ? data.page : projectPage + 1);
      setProjectsHaveMore(data.hasMore === true);
    } catch (err) {
      setProjectPageError(
        err instanceof Error ? err.message : "Unable to load more projects."
      );
    } finally {
      setLoadingMoreProjects(false);
    }
  }, [clientId, loadingMoreProjects, projectCount, projectPage, projectsHaveMore, studioId]);

  useEffect(() => {
    let active = true;

    requestClientDetailData(studioId, clientId)
      .then((result) => {
        if (!active) return;
        setError("");
        setClient(result.client);
        setProjects(result.projects);
        setProjectCount(result.count);
        setProjectPage(result.page);
        setProjectsHaveMore(result.hasMore);
        setProjectPageError("");
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Something went wrong.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [clientId, studioId]);

  if (loading) {
    return (
      <div className="py-20 text-center text-sm text-[#77766F]">
        Loading client profile...
      </div>
    );
  }

  if (error || !client) {
    return (
      <div className="border border-red-200 bg-red-50 p-6">
        <p className="text-sm text-red-700">
          {error || "Client not found."}
        </p>

        <button
          onClick={() => void loadData()}
          className="mt-4 text-xs underline"
        >
          Try again
        </button>
      </div>
    );
  }

  const location = [
    client.city,
    client.state,
    client.country,
    client.postal_code,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <section className="space-y-8 text-[#25251F]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/dashboard/clients"
            className="text-xs text-[#77766F] hover:text-[#34483B]"
          >
            BACK TO CLIENTS
          </Link>

          <p className="mt-5 text-[10px] tracking-[0.22em] text-[#77766F]">
            CLIENT PROFILE
          </p>

          <h1 className="mt-2 text-3xl font-medium">
            {client.full_name}
          </h1>

          <p className="mt-2 text-sm text-[#77766F]">
            {client.company_name || "Individual client"}
          </p>
        </div>

        <div className="flex gap-3">
          {canEdit && (
            <Link
              href={`/dashboard/clients?edit=${client.id}`}
              className="border border-black/15 px-5 py-3 text-xs tracking-wider hover:bg-white"
            >
              EDIT CLIENT
            </Link>
          )}

          <Link
            href="/dashboard/projects"
            className="bg-[#34483B] px-5 py-3 text-xs tracking-wider text-white"
          >
            PROJECTS
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="border border-black/10 bg-white p-5">
          <p className="text-[10px] tracking-widest text-[#77766F]">
            TOTAL PROJECTS
          </p>
          <p className="mt-3 text-3xl font-medium">
            {projectCount}
          </p>
        </div>

        <div className="border border-black/10 bg-white p-5">
          <p className="text-[10px] tracking-widest text-[#77766F]">
            ACTIVE PROJECTS
          </p>
          <p className="mt-3 text-3xl font-medium">
            {projects.filter((p) => p.status === "active").length}
          </p>
        </div>

        <div className="border border-black/10 bg-white p-5">
          <p className="text-[10px] tracking-widest text-[#77766F]">
            COMPLETED PROJECTS
          </p>
          <p className="mt-3 text-3xl font-medium">
            {projects.filter((p) => p.status === "completed").length}
          </p>
        </div>
      </div>

      <p className="text-xs text-[#77766F]">
        Showing {projects.length} of {projectCount} linked projects. Project status summaries reflect loaded projects.
      </p>

      <div className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="space-y-6">
          <div className="border border-black/10 bg-white p-6">
            <h2 className="text-sm font-medium">Contact information</h2>

            <div className="mt-5 space-y-5 text-sm">
              <div>
                <p className="text-xs text-[#77766F]">EMAIL</p>
                <p className="mt-1 break-all">
                  {client.email || "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-[#77766F]">PHONE</p>
                <p className="mt-1">
                  {client.phone || "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-[#77766F]">COMPANY</p>
                <p className="mt-1">
                  {client.company_name || "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-[#77766F]">LOCATION</p>
                <p className="mt-1">
                  {location || "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-[#77766F]">ADDRESS</p>
                <p className="mt-1">
                  {client.address_line || "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-[#77766F]">CLIENT STATUS</p>
                <p className="mt-1">
                  {formatLabel(client.client_status)}
                </p>
              </div>
            </div>
          </div>

          <div className="border border-black/10 bg-white p-6">
            <h2 className="text-sm font-medium">Client notes</h2>

            <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-[#77766F]">
              {client.notes || "No notes have been added for this client."}
            </p>
          </div>

          <div className="text-xs text-[#77766F]">
            Client since {formatDate(client.created_at)}
          </div>
        </div>

        <div className="border border-black/10 bg-white p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                CLIENT WORKSPACE
              </p>
              <h2 className="mt-2 text-lg font-medium">
                Project history
              </h2>
            </div>

            <span className="text-xs text-[#77766F]">
              {projectCount} projects
            </span>
          </div>

          {projects.length === 0 ? (
            <div className="mt-8 border border-dashed border-black/15 p-8 text-center">
              <p className="text-sm">No linked projects yet.</p>
              <p className="mt-2 text-xs text-[#77766F]">
                Assign this client to a project to see its history here.
              </p>

              <Link
                href="/dashboard/projects"
                className="mt-5 inline-block bg-[#34483B] px-5 py-3 text-xs tracking-wider text-white"
              >
                OPEN PROJECTS
              </Link>
            </div>
          ) : (
            <div className="mt-6 divide-y divide-black/10">
              {projects.map((project) => (
                <div key={project.id} className="py-5 first:pt-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-medium">
                        {project.name}
                      </h3>

                      <p className="mt-2 text-xs text-[#77766F]">
                        {formatLabel(project.event_type)}
                      </p>

                      <p className="mt-1 text-xs text-[#77766F]">
                        Event date: {formatDate(project.event_date)}
                      </p>
                    </div>

                    <span
                      className={`px-3 py-1 text-[10px] ${STATUS_STYLES[project.status] || "bg-gray-100 text-gray-600"}`}
                    >
                      {formatLabel(project.status)}
                    </span>
                  </div>

                  {project.notes && (
                    <p className="mt-3 line-clamp-2 text-xs leading-6 text-[#77766F]">
                      {project.notes}
                    </p>
                  )}

                  <Link
                    href="/dashboard/projects"
                    className="mt-3 inline-block text-xs text-[#34483B] underline underline-offset-4"
                  >
                    View projects
                  </Link>
                </div>
              ))}
            </div>
          )}
          {projectsHaveMore && (
            <button
              type="button"
              onClick={() => void loadMoreProjects()}
              disabled={loadingMoreProjects}
              className="mt-5 border border-[#34483B] px-4 py-2 text-xs font-medium text-[#34483B] disabled:cursor-wait disabled:opacity-60"
            >
              {loadingMoreProjects ? "Loading..." : "Load more projects"}
            </button>
          )}
          {projectPageError && (
            <p className="mt-3 text-xs text-red-700">{projectPageError}</p>
          )}
        </div>
      </div>
    </section>
  );
}
