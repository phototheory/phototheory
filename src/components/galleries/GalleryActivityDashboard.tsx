
"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

type Activity = {
  id: string;
  activity_type: string;
  visitor_id: string | null;
  visitor_name: string | null;
  photo_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

type Summary = {
  totalActivities: number;
  uniqueVisitors: number;
  galleryViews: number;
  photoViews: number;
  downloads: number;
  favoritesAdded: number;
  favoritesRemoved: number;
  commentsAdded: number;
  commentsDeleted: number;
  averageActivitiesPerVisitor: number;
};

type PopularPhoto = {
  photoId: string;
  fileName: string;
  thumbnailUrl: string | null;
  views: number;
  favorites: number;
  downloads: number;
  comments: number;
  engagementScore: number;
};

type DailyStat = {
  date: string;
  views: number;
  favorites: number;
  comments: number;
  downloads: number;
};

type ActivityPagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

type ActivityResponse = {
  success: boolean;
  error?: string;
  summary?: Summary;
  popularPhotos?: PopularPhoto[];
  dailyStats?: DailyStat[];
  activities?: Activity[];
  activityTruncated?: boolean;
  analyticsEventCount?: number;
  activityPagination?: ActivityPagination;
};

type ExportErrorResponse = {
  error?: string;
  retryAfter?: number;
};

type Props = {
  galleryId: string;
};

const emptySummary: Summary = {
  totalActivities: 0,
  uniqueVisitors: 0,
  galleryViews: 0,
  photoViews: 0,
  downloads: 0,
  favoritesAdded: 0,
  favoritesRemoved: 0,
  commentsAdded: 0,
  commentsDeleted: 0,
  averageActivitiesPerVisitor: 0,
};

const emptyPagination: ActivityPagination = {
  page: 1,
  pageSize: 25,
  total: 0,
  totalPages: 0,
  hasNextPage: false,
  hasPreviousPage: false,
};

const activityLabels: Record<string, string> = {
  gallery_view: "Gallery viewed",
  photo_view: "Photograph viewed",
  photo_download: "Original download requested",
  gallery_download: "Gallery downloaded",
  selection_download: "Selection downloaded",
  favorite_added: "Photograph favorited",
  favorite_removed: "Favorite removed",
  comment_added: "Comment added",
  comment_deleted: "Comment deleted",
};

const activityFilters = [
  { value: "all", label: "All activity" },
  { value: "views", label: "Views" },
  { value: "downloads", label: "Downloads" },
  { value: "favorites", label: "Favorites" },
  { value: "comments", label: "Comments" },
];

const pageSizes = [25, 50, 100];

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatDay(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString(
    undefined,
    {
      day: "numeric",
      month: "short",
    }
  );
}

function getActivityIcon(type: string) {
  switch (type) {
    case "gallery_view":
      return "◉";

    case "photo_view":
      return "▧";

    case "photo_download":
    case "gallery_download":
    case "selection_download":
      return "↓";

    case "favorite_added":
      return "♥";

    case "favorite_removed":
      return "♡";

    case "comment_added":
    case "comment_deleted":
      return "✎";

    default:
      return "•";
  }
}

function getDownloadFilename(response: Response) {
  const disposition = response.headers.get(
    "Content-Disposition"
  );

  const match = disposition?.match(
    /filename="([^"]+)"/i
  );

  return (
    match?.[1] ||
    "phototheory-gallery-activity.csv"
  );
}

function formatWaitTime(seconds: number) {
  const safeSeconds = Math.max(
    1,
    Math.ceil(seconds)
  );

  const minutes = Math.floor(
    safeSeconds / 60
  );

  const remainingSeconds =
    safeSeconds % 60;

  if (minutes === 0) {
    return `${remainingSeconds} second${remainingSeconds === 1 ? "" : "s"}`;
  }

  if (remainingSeconds === 0) {
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }

  return `${minutes} minute${minutes === 1 ? "" : "s"} ${remainingSeconds} seconds`;
}

export default function GalleryActivityDashboard({
  galleryId,
}: Props) {
  const [days, setDays] = useState(30);

  const [summary, setSummary] =
    useState<Summary>(emptySummary);

  const [activities, setActivities] =
    useState<Activity[]>([]);

  const [popularPhotos, setPopularPhotos] =
    useState<PopularPhoto[]>([]);

  const [dailyStats, setDailyStats] =
    useState<DailyStat[]>([]);

  const [activityTruncated, setActivityTruncated] =
    useState(false);

  const [analyticsEventCount, setAnalyticsEventCount] =
    useState(0);

  const [pagination, setPagination] =
    useState<ActivityPagination>(emptyPagination);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [activityFilter, setActivityFilter] =
    useState("all");

  const [searchQuery, setSearchQuery] =
    useState("");

  const [debouncedSearch, setDebouncedSearch] =
    useState("");

  const [activityPage, setActivityPage] =
    useState(1);

  const [activityPageSize, setActivityPageSize] =
    useState(25);

  const [exporting, setExporting] =
    useState(false);

  const [exportError, setExportError] =
    useState("");

  const [exportNotice, setExportNotice] =
    useState("");

  // Debounce search to avoid sending a request
  // for every individual keystroke.
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setActivityPage(1);
    }, 350);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [searchQuery]);

  // Fetch analytics and the requested activity page.
  const loadActivity = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");

      try {
        const params = new URLSearchParams({
          days: String(days),
          page: String(activityPage),
          pageSize: String(activityPageSize),
          filter: activityFilter,
          search: debouncedSearch,
        });

        const response = await fetch(
          `/api/galleries/${encodeURIComponent(
            galleryId
          )}/activity?${params.toString()}`,
          {
            method: "GET",
            cache: "no-store",
            signal,
          }
        );

        const result: ActivityResponse =
          await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error ||
              "Unable to load gallery activity."
          );
        }

        if (signal?.aborted) return;

        setSummary(
          result.summary ?? emptySummary
        );

        setActivities(
          result.activities ?? []
        );

        setPopularPhotos(
          result.popularPhotos ?? []
        );

        setDailyStats(
          result.dailyStats ?? []
        );

        setActivityTruncated(
          result.activityTruncated === true
        );

        setAnalyticsEventCount(
          typeof result.analyticsEventCount === "number"
            ? result.analyticsEventCount
            : result.summary?.totalActivities ?? 0
        );

        const nextPagination =
          result.activityPagination;

        if (nextPagination) {
          setPagination(nextPagination);
        } else {
          setPagination(emptyPagination);
        }
      } catch (err) {
        if (
          err instanceof Error &&
          err.name === "AbortError"
        ) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "Unable to load gallery activity."
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [
      galleryId,
      days,
      activityPage,
      activityPageSize,
      activityFilter,
      debouncedSearch,
    ]
  );

  useEffect(() => {
    const controller = new AbortController();

    void loadActivity(controller.signal);

    return () => {
      controller.abort();
    };
  }, [loadActivity]);

  const exportActivity = useCallback(async () => {
    if (exporting) return;

    setExporting(true);
    setExportError("");
    setExportNotice("");

    let downloadUrl: string | null = null;

    try {
      const response = await fetch(
        `/api/galleries/${encodeURIComponent(
          galleryId
        )}/activity/export?days=${days}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );

      if (!response.ok) {
        let message =
          "Unable to export gallery activity.";

        let retryAfter: number | null = null;

        try {
          const result: ExportErrorResponse =
            await response.json();

          if (typeof result.error === "string") {
            message = result.error;
          }

          if (
            typeof result.retryAfter === "number" &&
            Number.isFinite(result.retryAfter)
          ) {
            retryAfter = result.retryAfter;
          }
        } catch {
          // Keep the default error message.
        }

        if (response.status === 429) {
          message =
            retryAfter !== null
              ? `You've reached the export limit. Please try again in ${formatWaitTime(retryAfter)}.`
              : "You've reached the export limit. Please try again later.";
        }

        throw new Error(message);
      }

      const blob = await response.blob();

      if (blob.size === 0) {
        throw new Error(
          "The export file is empty."
        );
      }

      const filename =
        getDownloadFilename(response);

      downloadUrl = URL.createObjectURL(blob);

      const anchor =
        document.createElement("a");

      anchor.href = downloadUrl;
      anchor.download = filename;
      anchor.style.display = "none";

      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      if (
        response.headers.get(
          "X-Export-Truncated"
        ) === "true"
      ) {
        setExportNotice(
          "The export reached the 10,000-record limit. The downloaded CSV contains the most recent 10,000 records."
        );
      } else {
        setExportNotice(
          "Activity CSV exported successfully."
        );
      }
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : "Unable to export gallery activity."
      );
    } finally {
      if (downloadUrl) {
        const urlToRevoke = downloadUrl;

        window.setTimeout(() => {
          URL.revokeObjectURL(urlToRevoke);
        }, 1000);
      }

      setExporting(false);
    }
  }, [galleryId, days, exporting]);

  const firstVisibleActivity =
    pagination.total === 0
      ? 0
      : (pagination.page - 1) *
          pagination.pageSize +
        1;

  const lastVisibleActivity =
    Math.min(
      pagination.page * pagination.pageSize,
      pagination.total
    );

  const totalActivityPages =
    Math.max(1, pagination.totalPages);

  const hasActiveFilters =
    activityFilter !== "all" ||
    searchQuery.trim() !== "";

  const cards = [
    {
      label: "GALLERY VIEWS",
      value: summary.galleryViews,
      description: "Gallery openings",
    },
    {
      label: "UNIQUE VISITORS",
      value: summary.uniqueVisitors,
      description: "Anonymous visitor IDs",
    },
    {
      label: "PHOTO VIEWS",
      value: summary.photoViews,
      description: "Photographs opened",
    },
    {
      label: "DOWNLOADS",
      value: summary.downloads,
      description: "Download requests",
    },
    {
      label: "FAVORITES",
      value: summary.favoritesAdded,
      description: "Favorites added",
    },
    {
      label: "COMMENTS",
      value: summary.commentsAdded,
      description: "Comments submitted",
    },
  ];

  const maxDailyActivity = Math.max(
    1,
    ...dailyStats.map(
      (day) =>
        day.views +
        day.favorites +
        day.comments +
        day.downloads
    )
  );

  function changeFilter(value: string) {
    setActivityFilter(value);
    setActivityPage(1);
  }

  function changePageSize(value: number) {
    setActivityPageSize(value);
    setActivityPage(1);
  }

  function changeDays(value: number) {
    setDays(value);
    setActivityPage(1);
  }

  function clearFilters() {
    setActivityFilter("all");
    setSearchQuery("");
    setDebouncedSearch("");
    setActivityPage(1);
  }

  return (
    <section className="mt-10 border-t border-black/10 pt-10">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-[10px] tracking-[0.25em] text-[#B9A486]">
            GALLERY INSIGHTS
          </p>

          <h2 className="mt-3 text-2xl font-medium text-[#171717]">
            Activity overview
          </h2>

          <p className="mt-2 text-sm text-[#77766F]">
            Understand how clients interact with this gallery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[7, 30, 90].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => changeDays(value)}
              aria-pressed={days === value}
              className={`border px-4 py-2 text-[10px] tracking-wider transition ${
                days === value
                  ? "border-[#171717] bg-[#171717] text-white"
                  : "border-black/15 bg-white text-[#77766F] hover:border-black"
              }`}
            >
              {value} DAYS
            </button>
          ))}

          <button
            type="button"
            onClick={() => void exportActivity()}
            disabled={exporting}
            className="flex items-center gap-2 border border-[#34483B] bg-[#34483B] px-4 py-2 text-[10px] tracking-wider text-white transition hover:bg-[#26372D] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? (
              <>
                <span className="animate-spin">◌</span>
                EXPORTING...
              </>
            ) : (
              <>
                <span aria-hidden="true">↓</span>
                EXPORT CSV
              </>
            )}
          </button>
        </div>
      </div>

      {(exportError || exportNotice) && (
        <div
          className={`mt-5 border p-4 ${
            exportError
              ? "border-red-200 bg-white text-red-700"
              : "border-[#34483B]/20 bg-white text-[#34483B]"
          }`}
          role="status"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs">
              {exportError || exportNotice}
            </p>

            <button
              type="button"
              onClick={() => {
                setExportError("");
                setExportNotice("");
              }}
              className="text-xs underline underline-offset-4"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-8 border border-red-200 bg-white p-5">
          <p className="text-sm text-red-700">
            {error}
          </p>

          <button
            type="button"
            onClick={() => void loadActivity()}
            className="mt-3 text-xs underline"
          >
            Try again
          </button>
        </div>
      )}

      {loading && activities.length === 0 ? (
        <div className="mt-8 flex min-h-40 items-center justify-center border border-black/10 bg-white">
          <p className="text-xs tracking-[0.2em] text-[#77766F]">
            LOADING ANALYTICS...
          </p>
        </div>
      ) : !error ? (
        <>
          {activityTruncated && (
            <div
              className="mt-8 border border-amber-200 bg-amber-50 p-5"
              role="status"
              aria-live="polite"
            >
              <p className="text-sm font-medium text-amber-900">
                Analytics data limit reached
              </p>

              <p className="mt-2 text-xs leading-6 text-amber-800">
                This gallery has more than 10,000 recorded events
                in the selected period. The analytics below use
                the latest 10,000 events, so older activity is
                not included in these calculations. The activity
                feed can still browse older matching records.
              </p>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border border-black/10 bg-white px-5 py-4">
            <div>
              <p className="text-[10px] tracking-[0.18em] text-[#77766F]">
                ANALYTICS DATASET
              </p>

              <p className="mt-1 text-sm font-medium tabular-nums text-[#171717]">
                {analyticsEventCount.toLocaleString()} events
                {activityTruncated ? " (capped)" : ""}
              </p>
            </div>

            <p className="text-xs text-[#77766F]">
              Activity feed uses server-side pagination.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((card) => (
              <div
                key={card.label}
                className="border border-black/10 bg-white p-6"
              >
                <p className="text-[10px] tracking-[0.18em] text-[#77766F]">
                  {card.label}
                </p>

                <p className="mt-4 text-3xl font-medium tabular-nums text-[#171717]">
                  {card.value.toLocaleString()}
                </p>

                <p className="mt-2 text-xs text-[#99958C]">
                  {card.description}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="border border-black/10 bg-white p-6">
              <p className="text-[10px] tracking-[0.18em] text-[#77766F]">
                TOTAL INTERACTIONS
              </p>

              <p className="mt-4 text-3xl font-medium tabular-nums text-[#171717]">
                {summary.totalActivities.toLocaleString()}
              </p>

              <p className="mt-2 text-xs text-[#99958C]">
                Recorded events in this period
              </p>
            </div>

            <div className="border border-black/10 bg-white p-6">
              <p className="text-[10px] tracking-[0.18em] text-[#77766F]">
                INTERACTIONS PER VISITOR
              </p>

              <p className="mt-4 text-3xl font-medium tabular-nums text-[#171717]">
                {summary.averageActivitiesPerVisitor.toLocaleString()}
              </p>

              <p className="mt-2 text-xs text-[#99958C]">
                Average recorded events per anonymous visitor
              </p>
            </div>
          </div>

          <div className="mt-10 border border-black/10 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-medium text-[#171717]">
                  Daily engagement
                </h3>

                <p className="mt-1 text-xs text-[#77766F]">
                  Recorded interactions by day
                </p>
              </div>

              <span className="text-[10px] tracking-wider text-[#99958C]">
                LAST {days} DAYS
              </span>
            </div>

            {dailyStats.length === 0 ? (
              <p className="py-12 text-center text-sm text-[#77766F]">
                No daily activity available.
              </p>
            ) : (
              <>
                <div className="mt-8 flex h-48 items-end gap-1 overflow-x-auto">
                  {dailyStats.map((day, index) => {
                    const total =
                      day.views +
                      day.favorites +
                      day.comments +
                      day.downloads;

                    const height =
                      total === 0
                        ? 2
                        : Math.max(
                            4,
                            (total / maxDailyActivity) * 100
                          );

                    return (
                      <div
                        key={day.date}
                        className="group flex h-full min-w-0 flex-1 flex-col justify-end"
                        title={`${formatDay(day.date)}: ${total} interactions`}
                      >
                        <div className="flex h-full items-end">
                          <div
                            className="relative w-full bg-[#B9A486] transition hover:bg-[#34483B]"
                            style={{
                              height: `${height}%`,
                            }}
                          />
                        </div>

                        <p className="mt-2 truncate text-center text-[9px] text-[#99958C]">
                          {days <= 7 || index % 5 === 0
                            ? formatDay(day.date)
                            : ""}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-5 flex flex-wrap gap-5 border-t border-black/5 pt-5">
                  <div className="flex items-center gap-2 text-xs text-[#77766F]">
                    <span className="h-2 w-2 rounded-full bg-[#B9A486]" />
                    Total daily interactions
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="mt-10 border border-black/10 bg-white">
            <div className="border-b border-black/10 px-6 py-5">
              <h3 className="text-lg font-medium text-[#171717]">
                Popular photographs
              </h3>

              <p className="mt-1 text-xs text-[#77766F]">
                Ranked by views, favorites, downloads and comments.
              </p>
            </div>

            {popularPhotos.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm text-[#77766F]">
                  No photo engagement recorded yet.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/5">
                {popularPhotos.map((photo, index) => (
                  <div
                    key={photo.photoId}
                    className="flex flex-wrap items-center gap-4 px-6 py-5"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center bg-[#F5F2EC] text-sm font-medium text-[#34483B]">
                      {index + 1}
                    </div>

                    <div className="h-20 w-24 shrink-0 overflow-hidden bg-[#F5F2EC]">
                      {photo.thumbnailUrl ? (
                        <img
                          src={photo.thumbnailUrl}
                          alt={photo.fileName}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-xs text-[#99958C]">
                          No preview
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#171717]">
                        {photo.fileName}
                      </p>

                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#77766F]">
                        <span>{photo.views} views</span>
                        <span>{photo.favorites} favorites</span>
                        <span>{photo.downloads} downloads</span>
                        <span>{photo.comments} comments</span>
                      </div>
                    </div>

                    <div className="min-w-20 text-right">
                      <p className="text-lg font-medium tabular-nums text-[#171717]">
                        {photo.engagementScore}
                      </p>

                      <p className="text-[9px] tracking-wider text-[#99958C]">
                        ENGAGEMENT
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-10 border border-black/10 bg-white">
            <div className="border-b border-black/10 px-6 py-5">
              <h3 className="text-lg font-medium text-[#171717]">
                Recent activity
              </h3>

              <p className="mt-1 text-xs text-[#77766F]">
                Search and filter visitor interactions across the selected period.
              </p>

              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) =>
                    setSearchQuery(event.target.value)
                  }
                  placeholder="Search visitor name, visitor ID, photo ID or activity..."
                  aria-label="Search gallery activity"
                  className="w-full border border-black/15 bg-white px-4 py-3 text-sm text-[#171717] outline-none transition placeholder:text-[#99958C] focus:border-[#B9A486]"
                />

                <select
                  value={activityFilter}
                  onChange={(event) =>
                    changeFilter(event.target.value)
                  }
                  aria-label="Filter activity type"
                  className="w-full border border-black/15 bg-white px-4 py-3 text-sm text-[#171717] outline-none focus:border-[#B9A486]"
                >
                  {activityFilters.map((filter) => (
                    <option
                      key={filter.value}
                      value={filter.value}
                    >
                      {filter.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#77766F]">
                  {loading
                    ? "Updating activity..."
                    : `${pagination.total.toLocaleString()} matching events`}
                </p>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-xs text-[#34483B] underline underline-offset-4"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            {activities.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <p className="text-sm text-[#77766F]">
                  {loading
                    ? "Loading activity..."
                    : pagination.total === 0
                      ? "No activity matches your search or filter."
                      : "No activity available on this page."}
                </p>
              </div>
            ) : (
              <>
                <div className="divide-y divide-black/5">
                  {activities.map((activity) => {
                    const fileName =
                      activity.metadata?.fileName ??
                      activity.metadata?.filename;

                    return (
                      <div
                        key={activity.id}
                        className="flex items-start gap-4 px-6 py-5"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F5F2EC] text-lg text-[#34483B]">
                          {getActivityIcon(
                            activity.activity_type
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#171717]">
                            {activityLabels[
                              activity.activity_type
                            ] ??
                              activity.activity_type.replaceAll(
                                "_",
                                " "
                              )}
                          </p>

                          <p className="mt-1 text-xs text-[#77766F]">
                            {activity.visitor_name?.trim() ||
                              "Gallery visitor"}
                          </p>

                          {typeof fileName === "string" && (
                            <p className="mt-1 truncate text-xs text-[#77766F]">
                              File: {fileName}
                            </p>
                          )}

                          {activity.visitor_id && (
                            <p className="mt-1 break-all text-[10px] text-[#99958C]">
                              Visitor ID: {activity.visitor_id}
                            </p>
                          )}

                          {activity.photo_id && (
                            <p className="mt-1 break-all text-[10px] text-[#99958C]">
                              Photo ID: {activity.photo_id}
                            </p>
                          )}

                          <p className="mt-2 text-[10px] text-[#99958C]">
                            {formatDate(activity.created_at)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-black/10 px-6 py-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs text-[#77766F]">
                      Rows per page
                    </span>

                    <select
                      value={activityPageSize}
                      onChange={(event) =>
                        changePageSize(
                          Number(event.target.value)
                        )
                      }
                      className="border border-black/15 bg-white px-3 py-2 text-xs text-[#171717] outline-none focus:border-[#B9A486]"
                      aria-label="Activity rows per page"
                    >
                      {pageSizes.map((size) => (
                        <option
                          key={size}
                          value={size}
                        >
                          {size}
                        </option>
                      ))}
                    </select>

                    <span className="text-xs text-[#77766F]">
                      {firstVisibleActivity}–{lastVisibleActivity} of{" "}
                      {pagination.total.toLocaleString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs text-[#77766F]">
                      Page {pagination.page} of{" "}
                      {totalActivityPages}
                    </span>

                    <button
                      type="button"
                      disabled={
                        loading ||
                        !pagination.hasPreviousPage
                      }
                      onClick={() =>
                        setActivityPage((page) =>
                          Math.max(1, page - 1)
                        )
                      }
                      className="border border-black/15 px-4 py-2 text-xs text-[#171717] transition hover:border-black disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      Previous
                    </button>

                    <button
                      type="button"
                      disabled={
                        loading ||
                        !pagination.hasNextPage
                      }
                      onClick={() =>
                        setActivityPage((page) =>
                          page + 1
                        )
                      }
                      className="border border-black/15 px-4 py-2 text-xs text-[#171717] transition hover:border-black disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
