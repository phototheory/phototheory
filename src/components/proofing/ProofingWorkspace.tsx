
"use client";

import { useCallback, useEffect, useState } from "react";

type ProofingStatus =
  | "pending"
  | "approved"
  | "revision_requested";

type AlbumFilter = "all" | "selected" | "not_selected";

type ProofingRecord = {
  id: string;
  galleryId: string;
  galleryTitle: string;
  photoId: string;
  photoFileName: string;
  thumbnailUrl: string | null;
  recipientName: string | null;
  status: ProofingStatus;
  revisionNote: string | null;
  selectedForAlbum: boolean;
  createdAt: string;
  updatedAt: string;
};

type GalleryOption = {
  id: string;
  title: string;
};

type ProofingResponse = {
  success: boolean;
  error?: string;
  proofing: ProofingRecord[];
  summary: {
    total: number;
    pending: number;
    approved: number;
    revisionRequested: number;
    selectedForAlbum: number;
    notSelectedForAlbum: number;
  };
  galleries: GalleryOption[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  truncated: boolean;
};

type Props = {
  studioId: string;
};

const PAGE_SIZE = 25;

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getStatusLabel(status: ProofingStatus) {
  switch (status) {
    case "approved":
      return "Approved";
    case "revision_requested":
      return "Revision requested";
    default:
      return "Pending";
  }
}

function getStatusClasses(status: ProofingStatus) {
  switch (status) {
    case "approved":
      return "border-[#b8cbbd] bg-[#edf4ee] text-[#34483b]";
    case "revision_requested":
      return "border-[#e4c9b8] bg-[#fbf0e9] text-[#9a5839]";
    default:
      return "border-[#e6dcc7] bg-[#f7f2e8] text-[#88734d]";
  }
}

function SummaryCard({
  label,
  value,
  description,
}: {
  label: string;
  value: number;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-[#e8e3da] bg-white p-5">
      <p className="text-sm text-[#77766f]">{label}</p>

      <p className="mt-2 text-3xl font-semibold tracking-tight text-[#26352c]">
        {value.toLocaleString("en-IN")}
      </p>

      <p className="mt-1 text-xs text-[#929087]">
        {description}
      </p>
    </div>
  );
}

function PhotoThumbnail({
  src,
  fileName,
}: {
  src: string | null;
  fileName: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg border border-[#e8e3da] bg-[#f5f2ec] sm:h-28 sm:w-28">
      {src && !failed ? (
        // Signed URLs are short-lived and refreshed when the list reloads.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={`Thumbnail of ${fileName}`}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#aaa397]">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="h-7 w-7"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="m21 15-5-5L5 21" />
          </svg>
          <span className="text-[10px]">No preview</span>
        </div>
      )}
    </div>
  );
}

export default function ProofingWorkspace({ studioId }: Props) {
  const [records, setRecords] = useState<ProofingRecord[]>([]);
  const [galleries, setGalleries] = useState<GalleryOption[]>([]);

  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    revisionRequested: 0,
    selectedForAlbum: 0,
    notSelectedForAlbum: 0,
  });

  const [status, setStatus] = useState("all");
  const [albumFilter, setAlbumFilter] =
    useState<AlbumFilter>("all");
  const [galleryId, setGalleryId] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [truncated, setTruncated] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  // Debounce search.
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [searchInput]);

  // Load proofing records.
  const loadProofing = useCallback(
    async (signal: AbortSignal) => {
      setLoading(true);
      setError("");

      const params = new URLSearchParams({
        studioId,
        page: String(page),
        pageSize: String(PAGE_SIZE),
        status,
        album: albumFilter,
      });

      if (galleryId !== "all") {
        params.set("galleryId", galleryId);
      }

      if (search) {
        params.set("search", search);
      }

      try {
        const response = await fetch(
          `/api/proofing?${params.toString()}`,
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal,
          }
        );

        const result = (await response.json()) as ProofingResponse;

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Unable to load proofing decisions."
          );
        }

        setRecords(result.proofing ?? []);
        setGalleries(result.galleries ?? []);

        setSummary(
          result.summary ?? {
            total: 0,
            pending: 0,
            approved: 0,
            revisionRequested: 0,
            selectedForAlbum: 0,
            notSelectedForAlbum: 0,
          }
        );

        setTotalPages(result.pagination?.totalPages ?? 1);
        setTotalRecords(result.pagination?.total ?? 0);
        setTruncated(result.truncated === true);
      } catch (loadError) {
        if (
          loadError instanceof DOMException &&
          loadError.name === "AbortError"
        ) {
          return;
        }

        setError(
          loadError instanceof Error
            ? loadError.message
            : "Something went wrong while loading proofing decisions."
        );
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [studioId, page, status, albumFilter, galleryId, search]
  );

  useEffect(() => {
    const controller = new AbortController();

    void loadProofing(controller.signal);

    return () => controller.abort();
  }, [loadProofing]);

  function changeStatus(nextStatus: string) {
    setStatus(nextStatus);
    setPage(1);
    setExportError("");
  }

  function changeAlbumFilter(nextFilter: AlbumFilter) {
    setAlbumFilter(nextFilter);
    setPage(1);
    setExportError("");
  }

  function changeGallery(nextGalleryId: string) {
    setGalleryId(nextGalleryId);
    setPage(1);
    setExportError("");
  }

  function clearFilters() {
    setStatus("all");
    setAlbumFilter("all");
    setGalleryId("all");
    setSearchInput("");
    setSearch("");
    setPage(1);
    setExportError("");
  }

  // Export the currently selected filters.
  async function exportProofing() {
    if (exporting || totalRecords === 0) {
      return;
    }

    setExporting(true);
    setExportError("");

    try {
      const params = new URLSearchParams({
        studioId,
        status,
        album: albumFilter,
      });

      if (galleryId !== "all") {
        params.set("galleryId", galleryId);
      }

      if (search) {
        params.set("search", search);
      }

      const response = await fetch(
        `/api/proofing/export?${params.toString()}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }
      );

      if (!response.ok) {
        const result = await response.json().catch(() => null);

        throw new Error(
          result?.error || "Unable to export proofing decisions."
        );
      }

      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);

      const disposition = response.headers.get(
        "Content-Disposition"
      );

      const filenameMatch = disposition?.match(
        /filename="([^"]+)"/
      );

      const filename =
        filenameMatch?.[1] || "phototheory-proofing.csv";

      const link = document.createElement("a");

      link.href = downloadUrl;
      link.download = filename;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(downloadUrl);
      }, 1000);

      if (
        response.headers.get("X-Export-Truncated") === "true"
      ) {
        setExportError(
          "The CSV was downloaded, but only the first 5,000 records were included."
        );
      }
    } catch (exportFailure) {
      setExportError(
        exportFailure instanceof Error
          ? exportFailure.message
          : "Something went wrong during CSV export."
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#a58d6c]">
            Client workflow
          </p>

          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#26352c]">
            Photo proofing
          </h1>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77766f]">
            Review client approvals, revision requests and album
            selections across your photography galleries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportProofing}
            disabled={exporting || loading || totalRecords === 0}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#34483B] px-4 text-sm font-medium text-white transition hover:bg-[#26382E] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                Exporting...
              </>
            ) : (
              "Export CSV"
            )}
          </button>

          <button
            type="button"
            onClick={() => window.location.reload()}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-[#ded8ce] bg-white px-4 text-sm font-medium text-[#34483b] transition hover:bg-[#f7f5f0] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Refresh
          </button>
        </div>
      </div>

      {exportError && (
        <div
          role="status"
          className="mb-5 rounded-lg border border-[#e6dcc7] bg-[#fbf6eb] px-4 py-3 text-sm text-[#806b43]"
        >
          {exportError}
        </div>
      )}

      <section
        aria-label="Proofing summary"
        className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <SummaryCard
          label="Total decisions"
          value={summary.total}
          description="Recorded client responses"
        />

        <SummaryCard
          label="Approved"
          value={summary.approved}
          description="Photos approved by clients"
        />

        <SummaryCard
          label="Revisions"
          value={summary.revisionRequested}
          description="Photos needing attention"
        />

        <SummaryCard
          label="Pending"
          value={summary.pending}
          description="Awaiting a client decision"
        />

        <SummaryCard
          label="Selected for album"
          value={summary.selectedForAlbum}
          description="Client-selected photos"
        />

        <SummaryCard
          label="Not selected"
          value={summary.notSelectedForAlbum}
          description="Photos not chosen for albums"
        />
      </section>

      <section className="overflow-hidden rounded-xl border border-[#e8e3da] bg-white">
        <div className="border-b border-[#eee9e1] p-5">
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#26352c]">
                Client decisions
              </h2>

              <p className="mt-1 text-sm text-[#89877f]">
                {totalRecords.toLocaleString("en-IN")} matching records
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label
                  htmlFor="proofing-search"
                  className="mb-1.5 block text-xs font-medium text-[#77766f]"
                >
                  Search
                </label>

                <input
                  id="proofing-search"
                  type="search"
                  value={searchInput}
                  onChange={(event) =>
                    setSearchInput(event.target.value)
                  }
                  placeholder="Search photos, galleries or notes..."
                  className="h-10 w-full rounded-lg border border-[#ded8ce] bg-[#fdfcf9] px-3 text-sm text-[#26352c] outline-none transition placeholder:text-[#aaa69d] focus:border-[#a58d6c] focus:ring-2 focus:ring-[#b9a486]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="proofing-status"
                  className="mb-1.5 block text-xs font-medium text-[#77766f]"
                >
                  Decision status
                </label>

                <select
                  id="proofing-status"
                  value={status}
                  onChange={(event) =>
                    changeStatus(event.target.value)
                  }
                  className="h-10 w-full rounded-lg border border-[#ded8ce] bg-[#fdfcf9] px-3 text-sm text-[#34483b] outline-none focus:border-[#a58d6c]"
                >
                  <option value="all">All decisions</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="revision_requested">
                    Revision requested
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="proofing-gallery"
                  className="mb-1.5 block text-xs font-medium text-[#77766f]"
                >
                  Gallery
                </label>

                <select
                  id="proofing-gallery"
                  value={galleryId}
                  onChange={(event) =>
                    changeGallery(event.target.value)
                  }
                  className="h-10 w-full rounded-lg border border-[#ded8ce] bg-[#fdfcf9] px-3 text-sm text-[#34483b] outline-none focus:border-[#a58d6c]"
                >
                  <option value="all">All galleries</option>

                  {galleries.map((gallery) => (
                    <option key={gallery.id} value={gallery.id}>
                      {gallery.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="proofing-album"
                  className="mb-1.5 block text-xs font-medium text-[#77766f]"
                >
                  Album selection
                </label>

                <select
                  id="proofing-album"
                  value={albumFilter}
                  onChange={(event) =>
                    changeAlbumFilter(
                      event.target.value as AlbumFilter
                    )
                  }
                  className="h-10 w-full rounded-lg border border-[#ded8ce] bg-[#fdfcf9] px-3 text-sm text-[#34483b] outline-none focus:border-[#a58d6c]"
                >
                  <option value="all">All photos</option>
                  <option value="selected">Selected for album</option>
                  <option value="not_selected">Not selected</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearFilters}
                className="h-9 rounded-lg border border-[#ded8ce] px-4 text-sm font-medium text-[#77766f] transition hover:bg-[#f7f5f0]"
              >
                Clear filters
              </button>
            </div>
          </div>
        </div>

        {truncated && (
          <div className="border-b border-[#e9d9b8] bg-[#fbf6eb] px-5 py-3 text-sm text-[#806b43]">
            This workspace has more than 5,000 proofing records.
            Some older decisions may not appear.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="m-5 rounded-lg border border-[#e6c7bd] bg-[#fbf0ec] px-4 py-3 text-sm text-[#994d3c]"
          >
            {error}

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ml-2 font-semibold underline underline-offset-2"
            >
              Try again
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-3 p-5" aria-busy="true">
            <p className="sr-only" role="status">
              Loading proofing decisions...
            </p>

            {[0, 1, 2, 3, 4].map((item) => (
              <div
                key={item}
                className="h-24 animate-pulse rounded-lg bg-[#f5f2ec]"
              />
            ))}
          </div>
        ) : !error && records.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <h3 className="text-base font-semibold text-[#34483b]">
              No matching photos found
            </h3>

            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#89877f]">
              Try changing your filters, or wait for clients to
              submit their photo decisions.
            </p>
          </div>
        ) : !error ? (
          <>
            <div className="divide-y divide-[#eee9e1]">
              {records.map((record) => (
                <article
                  key={record.id}
                  className="p-5 transition hover:bg-[#fdfcf9]"
                >
                  <div className="flex flex-col gap-4 sm:flex-row">
                    <PhotoThumbnail
                      src={record.thumbnailUrl}
                      fileName={record.photoFileName}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium ${getStatusClasses(
                            record.status
                          )}`}
                        >
                          {getStatusLabel(record.status)}
                        </span>

                        {record.selectedForAlbum && (
                          <span className="inline-flex items-center rounded-full border border-[#d9d4c8] bg-[#f5f2ec] px-2.5 py-1 text-xs font-medium text-[#5f6254]">
                            Selected for album
                          </span>
                        )}
                      </div>

                      <h3 className="mt-3 break-words text-sm font-semibold text-[#26352c]">
                        {record.photoFileName}
                      </h3>

                      <p className="mt-1 text-sm text-[#77766f]">
                        {record.galleryTitle}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#929087]">
                        <span>
                          Client:{" "}
                          {record.recipientName || "Gallery visitor"}
                        </span>

                        <span>
                          Updated: {formatDate(record.updatedAt)}
                        </span>
                      </div>

                      {record.status === "revision_requested" &&
                        record.revisionNote && (
                          <div className="mt-4 rounded-lg border border-[#eee0d7] bg-[#fcf7f3] p-4">
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#9a5839]">
                              Client revision note
                            </p>

                            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[#5f5148]">
                              {record.revisionNote}
                            </p>
                          </div>
                        )}
                    </div>

                    <div className="shrink-0 text-left sm:text-right">
                      <p className="text-xs text-[#929087]">
                        Decision recorded
                      </p>

                      <p className="mt-1 text-sm font-medium text-[#5c6259]">
                        {formatDate(record.createdAt)}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="flex flex-col gap-3 border-t border-[#eee9e1] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[#89877f]">
                Page {page} of {totalPages}
                {" · "}
                {totalRecords.toLocaleString("en-IN")} records
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() =>
                    setPage((current) => Math.max(1, current - 1))
                  }
                  className="rounded-lg border border-[#ded8ce] px-3 py-2 text-sm font-medium text-[#34483b] transition hover:bg-[#f7f5f0] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>

                <button
                  type="button"
                  disabled={page >= totalPages || loading}
                  onClick={() =>
                    setPage((current) =>
                      Math.min(totalPages, current + 1)
                    )
                  }
                  className="rounded-lg border border-[#ded8ce] px-3 py-2 text-sm font-medium text-[#34483b] transition hover:bg-[#f7f5f0] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}
