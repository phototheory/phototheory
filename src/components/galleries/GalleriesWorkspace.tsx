
"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

type GalleryStatus = "draft" | "published" | "archived";
type AccessMode = "private" | "link" | "password";

type Gallery = {
  id: string;
  studio_id: string;
  project_id: string;
  title: string;
  slug: string;
  description: string | null;
  status: GalleryStatus;
  access_mode: AccessMode;
  cover_image_path: string | null;
  cover_image_url: string | null;
  created_at: string;
  updated_at: string;
};

type Project = {
  id: string;
  name: string;
  client_name?: string;
};

type Props = {
  studioId: string;
  role: string;
};

type GalleryForm = {
  project_id: string;
  title: string;
  description: string;
  slug: string;
  status: GalleryStatus;
  access_mode: AccessMode;
};

const EMPTY_FORM: GalleryForm = {
  project_id: "",
  title: "",
  description: "",
  slug: "",
  status: "draft",
  access_mode: "private",
};

const STATUSES: GalleryStatus[] = [
  "draft",
  "published",
  "archived",
];

const EDITABLE_STATUSES: GalleryStatus[] = [
  "draft",
  "published",
];

const ACCESS_MODES: AccessMode[] = [
  "private",
  "link",
  "password",
];

function formatLabel(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) =>
    letter.toUpperCase()
  );
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function statusStyle(status: GalleryStatus) {
  switch (status) {
    case "published":
      return "bg-[#34483B]/10 text-[#34483B]";
    case "archived":
      return "bg-stone-100 text-stone-500";
    default:
      return "bg-[#B9A486]/20 text-[#80694C]";
  }
}

function createSlug(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function requestGalleryWorkspace(studioId: string) {
  const [galleryResponse, projectResponse] = await Promise.all([
    fetch(`/api/galleries?studioId=${encodeURIComponent(studioId)}`, {
      cache: "no-store",
    }),
    fetch(`/api/projects?studioId=${encodeURIComponent(studioId)}`, {
      cache: "no-store",
    }),
  ]);

  const galleryData = await galleryResponse.json();
  const projectData = await projectResponse.json();
  if (!galleryResponse.ok || !galleryData.success) {
    throw new Error(galleryData.error || "Unable to load galleries.");
  }
  if (!projectResponse.ok || !projectData.success) {
    throw new Error(projectData.error || "Unable to load projects.");
  }

  const galleries: Gallery[] = Array.isArray(galleryData.galleries)
    ? galleryData.galleries
    : [];
  const projects: Project[] = Array.isArray(projectData.projects)
    ? projectData.projects
    : [];
  return {
    galleries,
    projects,
    projectCount: Number.isSafeInteger(projectData.count)
      ? projectData.count
      : projects.length,
    projectPage: Number.isSafeInteger(projectData.page) ? projectData.page : 0,
    projectsHaveMore: projectData.hasMore === true,
  };
}

export default function GalleriesWorkspace({
  studioId,
  role,
}: Props) {
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [totalProjectCount, setTotalProjectCount] = useState(0);
  const [projectPage, setProjectPage] = useState(0);
  const [projectsHaveMore, setProjectsHaveMore] = useState(false);
  const [loadingMoreProjects, setLoadingMoreProjects] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [archivingGalleryId, setArchivingGalleryId] = useState("");

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingGallery, setEditingGallery] =
    useState<Gallery | null>(null);
  const [form, setForm] = useState<GalleryForm>(EMPTY_FORM);

  const canCreate = [
    "owner",
    "admin",
    "photographer",
  ].includes(role);

  const canEdit = [
    "owner",
    "admin",
    "photographer",
  ].includes(role);

  const canArchive = [
    "owner",
    "admin",
  ].includes(role);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await requestGalleryWorkspace(studioId);
      setGalleries(result.galleries);
      setProjects(result.projects);
      setTotalProjectCount(result.projectCount);
      setProjectPage(result.projectPage);
      setProjectsHaveMore(result.projectsHaveMore);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load gallery workspace."
      );
    } finally {
      setLoading(false);
    }
  }, [studioId]);

  const loadMoreProjects = useCallback(async () => {
    if (!projectsHaveMore || loadingMoreProjects) return;

    setLoadingMoreProjects(true);
    setError("");
    try {
      const response = await fetch(
        `/api/projects?studioId=${encodeURIComponent(studioId)}&page=${projectPage + 1}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load more projects.");
      }

      const nextProjects: Project[] = Array.isArray(data.projects)
        ? data.projects
        : [];
      setProjects((current) => [...current, ...nextProjects]);
      setTotalProjectCount(Number.isSafeInteger(data.count) ? data.count : totalProjectCount);
      setProjectPage(Number.isSafeInteger(data.page) ? data.page : projectPage + 1);
      setProjectsHaveMore(data.hasMore === true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load more projects.");
    } finally {
      setLoadingMoreProjects(false);
    }
  }, [loadingMoreProjects, projectPage, projectsHaveMore, studioId, totalProjectCount]);

  useEffect(() => {
    let active = true;

    requestGalleryWorkspace(studioId)
      .then((result) => {
        if (!active) return;
        setError("");
        setGalleries(result.galleries);
        setProjects(result.projects);
        setTotalProjectCount(result.projectCount);
        setProjectPage(result.projectPage);
        setProjectsHaveMore(result.projectsHaveMore);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load gallery workspace."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [studioId]);

  const projectMap = useMemo(() => {
    return new Map(
      projects.map((project) => [project.id, project])
    );
  }, [projects]);

  const filteredGalleries = useMemo(() => {
    const query = search.trim().toLowerCase();

    return galleries.filter((gallery) => {
      const project = projectMap.get(gallery.project_id);

      const matchesSearch =
        !query ||
        gallery.title.toLowerCase().includes(query) ||
        gallery.slug.toLowerCase().includes(query) ||
        (project?.name || "").toLowerCase().includes(query);

      const matchesStatus =
        filter === "all" || gallery.status === filter;

      return matchesSearch && matchesStatus;
    });
  }, [galleries, projectMap, search, filter]);

  const counts = useMemo(
    () => ({
      all: galleries.length,
      draft: galleries.filter((g) => g.status === "draft").length,
      published: galleries.filter(
        (g) => g.status === "published"
      ).length,
      archived: galleries.filter(
        (g) => g.status === "archived"
      ).length,
    }),
    [galleries]
  );

  function closeModal() {
    if (saving) return;

    setModalOpen(false);
    setEditingGallery(null);
    setForm(EMPTY_FORM);
    setError("");
  }

  function openCreate() {
    setEditingGallery(null);

    setForm({
      ...EMPTY_FORM,
      project_id: projects[0]?.id || "",
    });

    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function openEdit(gallery: Gallery) {
    if (!canEdit || gallery.status === "archived") return;

    setEditingGallery(gallery);

    setForm({
      project_id: gallery.project_id,
      title: gallery.title,
      description: gallery.description || "",
      slug: gallery.slug,
      status: gallery.status,
      access_mode: gallery.access_mode,
    });

    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function updateTitle(value: string) {
    setForm((current) => ({
      ...current,
      title: value,
      slug: createSlug(value),
    }));
  }

  async function createGallery(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!canCreate || saving) return;

    if (!form.project_id) {
      setError("Select a project for this gallery.");
      return;
    }

    if (!form.title.trim()) {
      setError("Enter a gallery title.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/galleries?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            project_id: form.project_id,
            title: form.title.trim(),
            description: form.description.trim() || null,
            slug: form.slug.trim() || undefined,
            status: form.status,
            access_mode: form.access_mode,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Unable to create gallery."
        );
      }

      setModalOpen(false);
      setEditingGallery(null);
      setForm(EMPTY_FORM);
      setNotice("Gallery created successfully.");

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to create gallery."
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateGallery(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!canEdit || !editingGallery || saving) return;

    if (!form.title.trim()) {
      setError("Enter a gallery title.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/galleries/${editingGallery.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: form.title.trim(),
            description: form.description.trim() || null,
            slug: form.slug.trim(),
            status: form.status,
            access_mode: form.access_mode,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Unable to update gallery."
        );
      }

      setModalOpen(false);
      setEditingGallery(null);
      setForm(EMPTY_FORM);
      setNotice("Gallery updated successfully.");

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update gallery."
      );
    } finally {
      setSaving(false);
    }
  }

  async function archiveGallery(gallery: Gallery) {
    if (!canArchive || archivingGalleryId) return;

    const confirmed = window.confirm(
      `Archive "${gallery.title}"?\n\nThe gallery will no longer be active. Its photos and original files will be preserved.`
    );

    if (!confirmed) return;

    setArchivingGalleryId(gallery.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/galleries/${gallery.id}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Unable to archive gallery."
        );
      }

      setNotice(
        "Gallery archived. Its photos and original files were preserved."
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to archive gallery."
      );
    } finally {
      setArchivingGalleryId("");
    }
  }

  const submitGallery = editingGallery
    ? updateGallery
    : createGallery;

  return (
    <main className="min-h-screen bg-[#F5F2EC] px-6 py-10 md:px-10">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="text-[10px] tracking-[0.25em] text-[#77766F]">
              PHOTOTHEORY WORKSPACE
            </p>

            <h1 className="mt-3 text-3xl font-medium md:text-4xl">
              Galleries
            </h1>

            <p className="mt-3 text-sm text-[#77766F]">
              Organize, manage and share your photography collections.
            </p>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              disabled={projects.length === 0}
              className="bg-[#34483B] px-6 py-3 text-xs tracking-wider text-white hover:bg-[#26372D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              + CREATE GALLERY
            </button>
          )}
        </div>

        {notice && (
          <div className="mt-7 border border-[#34483B]/20 bg-[#EDF3ED] px-5 py-4 text-sm text-[#34483B]">
            {notice}
          </div>
        )}

        {error && !modalOpen && (
          <div className="mt-7 border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
            {error}
            <button
              type="button"
              onClick={() => void loadData()}
              className="ml-3 underline"
            >
              Retry
            </button>
          </div>
        )}

        <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ["ALL GALLERIES", counts.all, "all"],
              ["PUBLISHED", counts.published, "published"],
              ["DRAFTS", counts.draft, "draft"],
              ["ARCHIVED", counts.archived, "archived"],
            ] as const
          ).map(([label, value, key]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`border bg-white p-5 text-left transition ${
                filter === key
                  ? "border-[#B9A486]"
                  : "border-black/10 hover:border-[#B9A486]"
              }`}
            >
              <p className="text-[10px] tracking-widest text-[#77766F]">
                {label}
              </p>
              <p className="mt-3 text-3xl font-medium tabular-nums">
                {value}
              </p>
            </button>
          ))}
        </div>

        <div className="mt-9 flex flex-col gap-4 sm:flex-row">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search galleries or projects..."
            className="min-w-0 flex-1 border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
          />

          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="border border-black/10 bg-white px-4 py-3 text-sm"
          >
            <option value="all">All galleries</option>
            <option value="draft">Drafts</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
          </select>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="border border-black/15 bg-white px-5 py-3 text-xs tracking-wider hover:bg-[#FAF9F6] disabled:opacity-50"
          >
            {loading ? "LOADING..." : "REFRESH"}
          </button>
        </div>

        <div className="mt-7">
          {loading ? (
            <div className="border border-black/10 bg-white p-12 text-center text-sm text-[#77766F]">
              Loading galleries...
            </div>
          ) : filteredGalleries.length === 0 ? (
            <div className="border border-dashed border-black/15 bg-white px-6 py-16 text-center">
              <p className="text-lg font-medium">
                {galleries.length === 0
                  ? "No galleries created yet"
                  : "No matching galleries"}
              </p>

              <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-[#77766F]">
                {galleries.length === 0
                  ? "Create your first gallery and start organizing photos for your clients."
                  : "Try changing your search or status filter."}
              </p>

              {canCreate && galleries.length === 0 && (
                <button
                  type="button"
                  onClick={openCreate}
                  disabled={projects.length === 0}
                  className="mt-7 bg-[#34483B] px-6 py-3 text-xs tracking-wider text-white disabled:opacity-50"
                >
                  CREATE YOUR FIRST GALLERY
                </button>
              )}

              {projects.length === 0 && canCreate && (
                <p className="mt-4 text-xs text-[#77766F]">
                  Create a project first to attach a gallery to it.
                </p>
              )}
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredGalleries.map((gallery) => {
                const project = projectMap.get(gallery.project_id);
                const isArchiving =
                  archivingGalleryId === gallery.id;

                return (
                  <article
                    key={gallery.id}
                    className="overflow-hidden border border-black/10 bg-white transition hover:border-[#B9A486]"
                  >
                    <div className="relative flex min-h-56 items-start justify-between overflow-hidden bg-[#EAE6DE] p-6">
                      {gallery.cover_image_url && (
                        <Image
                          src={gallery.cover_image_url}
                          alt={`${gallery.title} cover`}
                          fill
                          unoptimized
                          sizes="(max-width: 768px) 100vw, (max-width: 1280px) 50vw, 33vw"
                          className="object-cover"
                        />
                      )}

                      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-black/20" />

                      <div className="relative z-10">
                        <p className="text-[10px] tracking-[0.2em] text-white/80">
                          PHOTOGRAPHY GALLERY
                        </p>

                        <h2 className="mt-4 max-w-xs text-xl font-medium text-white">
                          {gallery.title}
                        </h2>
                      </div>

                      <span
                        className={`relative z-10 px-3 py-2 text-[10px] ${statusStyle(gallery.status)}`}
                      >
                        {formatLabel(gallery.status)}
                      </span>
                    </div>

                    <div className="p-6">
                      <p className="text-[10px] tracking-widest text-[#77766F]">
                        PROJECT
                      </p>

                      <p className="mt-2 text-sm font-medium">
                        {project?.name || "Project unavailable"}
                      </p>

                      {gallery.description && (
                        <p className="mt-4 line-clamp-2 text-sm leading-6 text-[#77766F]">
                          {gallery.description}
                        </p>
                      )}

                      <div className="mt-5 flex items-center justify-between border-t border-black/10 pt-4">
                        <div>
                          <p className="text-[10px] text-[#77766F]">
                            ACCESS
                          </p>
                          <p className="mt-1 text-xs">
                            {formatLabel(gallery.access_mode)}
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="text-[10px] text-[#77766F]">
                            CREATED
                          </p>
                          <p className="mt-1 text-xs">
                            {formatDate(gallery.created_at)}
                          </p>
                        </div>
                      </div>

                      <Link
                        href={`/dashboard/galleries/${gallery.id}`}
                        className="mt-6 block bg-[#34483B] px-5 py-3 text-center text-xs tracking-wider text-white hover:bg-[#26372D]"
                      >
                        OPEN GALLERY
                      </Link>

                      {(canEdit || canArchive) &&
                        gallery.status !== "archived" && (
                          <div className="mt-3 grid grid-cols-2 gap-3">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEdit(gallery)}
                                disabled={isArchiving}
                                className="border border-black/15 px-4 py-3 text-xs tracking-wider hover:bg-[#FAF9F6] disabled:opacity-50"
                              >
                                EDIT
                              </button>
                            )}

                            {canArchive && (
                              <button
                                type="button"
                                onClick={() =>
                                  void archiveGallery(gallery)
                                }
                                disabled={
                                  Boolean(archivingGalleryId)
                                }
                                className="border border-red-200 px-4 py-3 text-xs tracking-wider text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                {isArchiving
                                  ? "ARCHIVING..."
                                  : "ARCHIVE"}
                              </button>
                            )}
                          </div>
                        )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {projectsHaveMore && (
            <div className="mt-5 text-center">
              <button
                type="button"
                onClick={() => void loadMoreProjects()}
                disabled={loadingMoreProjects}
                className="border border-[#34483B] bg-white px-5 py-3 text-xs tracking-wider text-[#34483B] disabled:cursor-wait disabled:opacity-60"
              >
                {loadingMoreProjects ? "LOADING PROJECTS..." : "LOAD MORE PROJECTS"}
              </button>
            </div>
          )}
        </div>

        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
            <div className="my-8 w-full max-w-2xl border border-black/10 bg-[#F5F2EC] shadow-xl">
              <div className="flex items-start justify-between border-b border-black/10 p-6 md:p-8">
                <div>
                  <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
                    GALLERY MANAGEMENT
                  </p>

                  <h2 className="mt-2 text-2xl font-medium">
                    {editingGallery
                      ? "Edit gallery"
                      : "Create gallery"}
                  </h2>

                  <p className="mt-2 text-sm text-[#77766F]">
                    {editingGallery
                      ? "Update your gallery details and sharing settings."
                      : "Create a collection for your photography project."}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="text-xl text-[#77766F] disabled:opacity-50"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>

              <form
                onSubmit={submitGallery}
                className="space-y-6 p-6 md:p-8"
              >
                {!editingGallery && (
                  <div>
                    <label className="mb-2 block text-xs text-[#77766F]">
                      SELECT PROJECT *
                    </label>

                    <select
                      required
                      value={form.project_id}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          project_id: event.target.value,
                        })
                      }
                      className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                    >
                      <option value="">Choose a project</option>

                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                        </option>
                      ))}
                    </select>
                    <p className="mt-2 text-xs text-[#77766F]">
                      Showing {projects.length} of {totalProjectCount} projects.
                    </p>
                    {projectsHaveMore && (
                      <button
                        type="button"
                        onClick={() => void loadMoreProjects()}
                        disabled={loadingMoreProjects}
                        className="mt-2 border border-[#34483B] px-3 py-2 text-xs font-medium text-[#34483B] disabled:cursor-wait disabled:opacity-60"
                      >
                        {loadingMoreProjects ? "Loading..." : "Load more projects"}
                      </button>
                    )}
                  </div>
                )}

                {editingGallery && (
                  <div className="border border-black/10 bg-white px-4 py-3">
                    <p className="text-[10px] tracking-widest text-[#77766F]">
                      ATTACHED PROJECT
                    </p>
                    <p className="mt-2 text-sm font-medium">
                      {projectMap.get(editingGallery.project_id)?.name ||
                        "Project unavailable"}
                    </p>
                    <p className="mt-1 text-xs text-[#77766F]">
                      The attached project cannot be changed here.
                    </p>
                  </div>
                )}

                <div>
                  <label className="mb-2 block text-xs text-[#77766F]">
                    GALLERY TITLE *
                  </label>

                  <input
                    required
                    maxLength={200}
                    value={form.title}
                    onChange={(event) =>
                      updateTitle(event.target.value)
                    }
                    placeholder="e.g. Varun & Priya Wedding"
                    className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-xs text-[#77766F]">
                    GALLERY URL SLUG
                  </label>

                  <div className="flex items-center border border-black/10 bg-white">
                    <span className="border-r border-black/10 px-3 py-3 text-xs text-[#77766F]">
                      /share/
                    </span>

                    <input
                      maxLength={200}
                      value={form.slug}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          slug: createSlug(event.target.value),
                        })
                      }
                      placeholder="gallery-name"
                      className="min-w-0 flex-1 bg-transparent px-3 py-3 text-sm outline-none"
                    />
                  </div>

                  <p className="mt-2 text-xs text-[#77766F]">
                    The slug must be unique within your studio.
                  </p>
                </div>

                <div>
                  <label className="mb-2 block text-xs text-[#77766F]">
                    DESCRIPTION
                  </label>

                  <textarea
                    rows={4}
                    maxLength={5000}
                    value={form.description}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        description: event.target.value,
                      })
                    }
                    placeholder="Add a short description for this gallery..."
                    className="w-full resize-y border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                  />
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs text-[#77766F]">
                      GALLERY STATUS
                    </label>

                    <select
                      value={form.status}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          status: event.target.value as GalleryStatus,
                        })
                      }
                      className="w-full border border-black/10 bg-white px-4 py-3 text-sm"
                    >
                      {(editingGallery
                        ? EDITABLE_STATUSES
                        : STATUSES
                      ).map((status) => (
                        <option key={status} value={status}>
                          {formatLabel(status)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-2 block text-xs text-[#77766F]">
                      ACCESS MODE
                    </label>

                    <select
                      value={form.access_mode}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          access_mode: event.target.value as AccessMode,
                        })
                      }
                      className="w-full border border-black/10 bg-white px-4 py-3 text-sm"
                    >
                      {ACCESS_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {formatLabel(mode)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {error && (
                  <div className="border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    {error}
                  </div>
                )}

                <div className="flex justify-end gap-3 border-t border-black/10 pt-5">
                  <button
                    type="button"
                    onClick={closeModal}
                    disabled={saving}
                    className="border border-black/15 px-5 py-3 text-xs tracking-wider disabled:opacity-50"
                  >
                    CANCEL
                  </button>

                  <button
                    type="submit"
                    disabled={
                      saving ||
                      (!editingGallery && projects.length === 0)
                    }
                    className="bg-[#34483B] px-6 py-3 text-xs tracking-wider text-white disabled:opacity-50"
                  >
                    {saving
                      ? editingGallery
                        ? "SAVING..."
                        : "CREATING..."
                      : editingGallery
                        ? "SAVE CHANGES"
                        : "CREATE GALLERY"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
