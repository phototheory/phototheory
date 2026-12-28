
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type ApiSummary = {
  totalActivities?: number;
  totalGalleries?: number;
  activeGalleries?: number;
  uniqueVisitors?: number;
  views?: number;
  downloads?: number;
  favoritesAdded?: number;
  commentsAdded?: number;
  averageActivitiesPerVisitor?: number;
};

type ApiBreakdown = {
  galleryViews?: number;
  photoViews?: number;
  photoDownloads?: number;
  galleryDownloads?: number;
  selectionDownloads?: number;
  favoritesAdded?: number;
  favoritesRemoved?: number;
  commentsAdded?: number;
  commentsDeleted?: number;
};

type ApiGallery = {
  galleryId: string;
  title: string;
  views: number;
  downloads: number;
  favorites: number;
  comments: number;
  totalActivities: number;
};

type ApiDailyStat = {
  date: string;
  views: number;
  downloads: number;
  favorites: number;
  comments: number;
};

type ApiResponse = {
  success?: boolean;
  error?: string;
  studio?: {
    id: string;
    name: string;
  };
  periodDays?: number;
  activityTruncated?: boolean;
  analyticsEventCount?: number;
  summary?: ApiSummary;
  activityBreakdown?: ApiBreakdown;
  topGalleries?: ApiGallery[];
  dailyStats?: ApiDailyStat[];
};

type ActivitySummary = {
  totalViews: number;
  totalDownloads: number;
  uniqueVisitors: number;
  totalActivities: number;
  totalGalleries: number;
  activeGalleries: number;
  totalFavorites: number;
  totalComments: number;
  averageActivitiesPerVisitor: number;
};

type BreakdownItem = {
  activityType: string;
  count: number;
};

type GalleryStat = {
  galleryId: string;
  galleryTitle: string;
  views: number;
  downloads: number;
  favorites: number;
  comments: number;
  totalActivities: number;
};

type DailyStat = {
  date: string;
  views: number;
  downloads: number;
  activities: number;
};

type AnalyticsData = {
  summary: ActivitySummary;
  breakdown: BreakdownItem[];
  topGalleries: GalleryStat[];
  dailyStats: DailyStat[];
  activityTruncated: boolean;
};

type Props = {
  studioId: string;
};

const EMPTY_SUMMARY: ActivitySummary = {
  totalViews: 0,
  totalDownloads: 0,
  uniqueVisitors: 0,
  totalActivities: 0,
  totalGalleries: 0,
  activeGalleries: 0,
  totalFavorites: 0,
  totalComments: 0,
  averageActivitiesPerVisitor: 0,
};

const EMPTY_DATA: AnalyticsData = {
  summary: EMPTY_SUMMARY,
  breakdown: [],
  topGalleries: [],
  dailyStats: [],
  activityTruncated: false,
};

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-IN").format(value || 0);
}

function formatDate(value: string) {
  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

function labelActivity(value: string) {
  return value
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizeResponse(
  result: ApiResponse
): AnalyticsData {
  const summary = result.summary ?? {};
  const breakdown = result.activityBreakdown ?? {};

  const breakdownItems: BreakdownItem[] = [
    {
      activityType: "Gallery views",
      count: breakdown.galleryViews ?? 0,
    },
    {
      activityType: "Photo views",
      count: breakdown.photoViews ?? 0,
    },
    {
      activityType: "Photo downloads",
      count: breakdown.photoDownloads ?? 0,
    },
    {
      activityType: "Gallery downloads",
      count: breakdown.galleryDownloads ?? 0,
    },
    {
      activityType: "Selection downloads",
      count: breakdown.selectionDownloads ?? 0,
    },
    {
      activityType: "Favorites added",
      count: breakdown.favoritesAdded ?? 0,
    },
    {
      activityType: "Favorites removed",
      count: breakdown.favoritesRemoved ?? 0,
    },
    {
      activityType: "Comments added",
      count: breakdown.commentsAdded ?? 0,
    },
    {
      activityType: "Comments deleted",
      count: breakdown.commentsDeleted ?? 0,
    },
  ].filter((item) => item.count > 0);

  const galleries: GalleryStat[] = (
    Array.isArray(result.topGalleries)
      ? result.topGalleries
      : []
  ).map((gallery) => ({
    galleryId: gallery.galleryId,
    galleryTitle: gallery.title || "Untitled gallery",
    views: gallery.views ?? 0,
    downloads: gallery.downloads ?? 0,
    favorites: gallery.favorites ?? 0,
    comments: gallery.comments ?? 0,
    totalActivities: gallery.totalActivities ?? 0,
  }));

  const dailyStats: DailyStat[] = (
    Array.isArray(result.dailyStats)
      ? result.dailyStats
      : []
  ).map((day) => ({
    date: day.date,
    views: day.views ?? 0,
    downloads: day.downloads ?? 0,
    activities:
      (day.views ?? 0) +
      (day.downloads ?? 0) +
      (day.favorites ?? 0) +
      (day.comments ?? 0),
  }));

  return {
    summary: {
      totalViews: summary.views ?? 0,
      totalDownloads: summary.downloads ?? 0,
      uniqueVisitors: summary.uniqueVisitors ?? 0,
      totalActivities: summary.totalActivities ?? 0,
      totalGalleries: summary.totalGalleries ?? 0,
      activeGalleries: summary.activeGalleries ?? 0,
      totalFavorites: summary.favoritesAdded ?? 0,
      totalComments: summary.commentsAdded ?? 0,
      averageActivitiesPerVisitor:
        summary.averageActivitiesPerVisitor ?? 0,
    },
    breakdown: breakdownItems,
    topGalleries: galleries,
    dailyStats,
    activityTruncated: result.activityTruncated ?? false,
  };
}

function MetricCard({
  label,
  value,
  description,
}: {
  label: string;
  value: number;
  description: string;
}) {
  return (
    <div className="border border-black/10 bg-white p-5">
      <p className="text-xs tracking-wider text-[#77766F]">
        {label}
      </p>

      <p className="mt-4 text-3xl font-medium tabular-nums">
        {formatNumber(value)}
      </p>

      <p className="mt-2 text-xs text-[#77766F]">
        {description}
      </p>
    </div>
  );
}

export default function StudioActivityDashboard({
  studioId,
}: Props) {
  const [period, setPeriod] = useState<7 | 30 | 90>(30);

  const [data, setData] = useState<AnalyticsData | null>(null);

  const [loading, setLoading] = useState(true);

  const [refreshing, setRefreshing] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = useCallback(
    async (isRefresh = false) => {
      if (!studioId) {
        setError("Studio ID is missing.");
        setLoading(false);
        return;
      }

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setError(null);

      try {
        const response = await fetch(
          `/api/studios/${encodeURIComponent(studioId)}/activity?days=${period}`,
          {
            method: "GET",
            cache: "no-store",
            headers: {
              Accept: "application/json",
            },
          }
        );

        const result = (await response.json()) as ApiResponse;

        if (!response.ok || result.success === false) {
          throw new Error(
            result.error || "Unable to load studio analytics."
          );
        }

        if (!result.summary) {
          throw new Error(
            "The analytics API did not return a summary."
          );
        }

        setData(normalizeResponse(result));
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while loading analytics."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [studioId, period]
  );

  useEffect(() => {
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const summary = data?.summary ?? EMPTY_SUMMARY;
  const breakdown = data?.breakdown ?? [];
  const topGalleries = data?.topGalleries ?? [];
  const dailyStats = data?.dailyStats ?? [];

  const maxDailyViews = useMemo(
    () =>
      Math.max(
        1,
        ...dailyStats.map((item) => item.views)
      ),
    [dailyStats]
  );

  const maxBreakdown = useMemo(
    () =>
      Math.max(
        1,
        ...breakdown.map((item) => item.count)
      ),
    [breakdown]
  );

  return (
    <div className="space-y-8">
      {/* Heading and filters */}
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs tracking-[0.25em] text-[#77766F]">
            STUDIO PERFORMANCE
          </p>

          <h2 className="mt-3 text-2xl font-medium md:text-3xl">
            Activity overview
          </h2>

          <p className="mt-2 text-sm text-[#77766F]">
            Understand how clients interact with your studio galleries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([7, 30, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setPeriod(days)}
              className={`border px-4 py-2 text-xs transition ${
                period === days
                  ? "border-[#34483B] bg-[#34483B] text-white"
                  : "border-black/15 bg-white text-[#77766F] hover:border-black"
              }`}
            >
              {days} DAYS
            </button>
          ))}

          <button
            type="button"
            onClick={() => void fetchAnalytics(true)}
            disabled={loading || refreshing}
            className="border border-black/15 bg-white px-4 py-2 text-xs text-[#34483B] transition hover:border-black disabled:cursor-not-allowed disabled:opacity-50"
          >
            {refreshing ? "REFRESHING..." : "REFRESH"}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="border border-red-200 bg-red-50 p-5">
          <p className="text-sm font-medium text-red-800">
            Unable to load studio analytics
          </p>

          <p className="mt-2 text-sm text-red-700">
            {error}
          </p>

          <button
            type="button"
            onClick={() => void fetchAnalytics(true)}
            className="mt-4 border border-red-300 px-4 py-2 text-xs text-red-800 hover:bg-red-100"
          >
            TRY AGAIN
          </button>
        </div>
      )}

      {/* Loading */}
      {loading && !data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div
              key={index}
              className="h-32 animate-pulse border border-black/10 bg-white"
            />
          ))}
        </div>
      )}

      {/* Analytics */}
      {data && (
        <>
          {/* Summary metrics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="GALLERY VIEWS"
              value={summary.totalViews}
              description="Gallery and photo views"
            />

            <MetricCard
              label="DOWNLOADS"
              value={summary.totalDownloads}
              description="Download activity"
            />

            <MetricCard
              label="UNIQUE VISITORS"
              value={summary.uniqueVisitors}
              description="Distinct gallery visitors"
            />

            <MetricCard
              label="TOTAL ACTIVITY"
              value={summary.totalActivities}
              description="Recorded client interactions"
            />

            <MetricCard
              label="TOTAL GALLERIES"
              value={summary.totalGalleries}
              description="Galleries in your studio"
            />

            <MetricCard
              label="ACTIVE GALLERIES"
              value={summary.activeGalleries}
              description="Galleries with activity"
            />

            <MetricCard
              label="FAVORITES"
              value={summary.totalFavorites}
              description="Favorites added"
            />

            <MetricCard
              label="COMMENTS"
              value={summary.totalComments}
              description="Comments added"
            />
          </div>

          {/* Engagement and daily activity */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Activity breakdown */}
            <div className="border border-black/10 bg-white p-6">
              <p className="text-xs tracking-wider text-[#77766F]">
                CLIENT ENGAGEMENT
              </p>

              <h3 className="mt-2 text-xl font-medium">
                Activity breakdown
              </h3>

              {breakdown.length === 0 ? (
                <p className="mt-8 text-sm text-[#77766F]">
                  No activity recorded during this period.
                </p>
              ) : (
                <div className="mt-8 space-y-5">
                  {breakdown.map((item) => (
                    <div key={item.activityType}>
                      <div className="mb-2 flex items-center justify-between gap-4">
                        <span className="text-sm text-[#55544F]">
                          {labelActivity(item.activityType)}
                        </span>

                        <span className="text-sm font-medium tabular-nums">
                          {formatNumber(item.count)}
                        </span>
                      </div>

                      <div className="h-2 overflow-hidden bg-[#F0EDE7]">
                        <div
                          className="h-full bg-[#34483B] transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              (item.count / maxBreakdown) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Daily views */}
            <div className="border border-black/10 bg-white p-6">
              <p className="text-xs tracking-wider text-[#77766F]">
                ACTIVITY TREND
              </p>

              <h3 className="mt-2 text-xl font-medium">
                Daily gallery views
              </h3>

              {dailyStats.length === 0 ? (
                <p className="mt-8 text-sm text-[#77766F]">
                  No daily activity available.
                </p>
              ) : (
                <>
                  <div className="mt-8 flex h-48 items-end gap-1 border-b border-black/10 pb-2">
                    {dailyStats.map((item) => {
                      const height =
                        item.views > 0
                          ? Math.max(
                              4,
                              (item.views / maxDailyViews) * 100
                            )
                          : 0;

                      return (
                        <div
                          key={item.date}
                          className="group relative flex h-full min-w-0 flex-1 items-end"
                          title={`${formatDate(item.date)}: ${item.views} views`}
                        >
                          <div
                            className="w-full bg-[#B9A486] transition hover:bg-[#34483B]"
                            style={{
                              height: `${height}%`,
                              minHeight:
                                item.views > 0 ? "4px" : "0",
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex justify-between text-[10px] text-[#77766F]">
                    <span>{formatDate(dailyStats[0].date)}</span>

                    <span>
                      {formatDate(
                        dailyStats[dailyStats.length - 1].date
                      )}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Top galleries */}
          <div className="border border-black/10 bg-white p-6">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs tracking-wider text-[#77766F]">
                  GALLERY PERFORMANCE
                </p>

                <h3 className="mt-2 text-xl font-medium">
                  Top galleries
                </h3>
              </div>

              <p className="text-xs text-[#77766F]">
                Ranked by recorded activity
              </p>
            </div>

            {topGalleries.length === 0 ? (
              <p className="mt-8 text-sm text-[#77766F]">
                No gallery activity recorded during this period.
              </p>
            ) : (
              <div className="mt-6 overflow-x-auto">
                <table className="w-full min-w-[650px] text-left">
                  <thead>
                    <tr className="border-b border-black/10 text-[10px] tracking-wider text-[#77766F]">
                      <th className="py-4 pr-4 font-normal">
                        GALLERY
                      </th>

                      <th className="px-3 py-4 text-right font-normal">
                        VIEWS
                      </th>

                      <th className="px-3 py-4 text-right font-normal">
                        DOWNLOADS
                      </th>

                      <th className="px-3 py-4 text-right font-normal">
                        FAVORITES
                      </th>

                      <th className="px-3 py-4 text-right font-normal">
                        COMMENTS
                      </th>

                      <th className="py-4 pl-3 text-right font-normal">
                        TOTAL
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {topGalleries.map((gallery) => (
                      <tr
                        key={gallery.galleryId}
                        className="border-b border-black/5 last:border-0"
                      >
                        <td className="py-4 pr-4 text-sm font-medium">
                          {gallery.galleryTitle}
                        </td>

                        <td className="px-3 py-4 text-right text-sm tabular-nums">
                          {formatNumber(gallery.views)}
                        </td>

                        <td className="px-3 py-4 text-right text-sm tabular-nums">
                          {formatNumber(gallery.downloads)}
                        </td>

                        <td className="px-3 py-4 text-right text-sm tabular-nums">
                          {formatNumber(gallery.favorites)}
                        </td>

                        <td className="px-3 py-4 text-right text-sm tabular-nums">
                          {formatNumber(gallery.comments)}
                        </td>

                        <td className="py-4 pl-3 text-right text-sm font-medium tabular-nums">
                          {formatNumber(gallery.totalActivities)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Visitor engagement */}
          <div className="grid gap-5 md:grid-cols-2">
            <div className="border border-black/10 bg-white p-6">
              <p className="text-xs tracking-wider text-[#77766F]">
                VISITOR ENGAGEMENT
              </p>

              <p className="mt-4 text-3xl font-medium tabular-nums">
                {summary.averageActivitiesPerVisitor.toFixed(1)}
              </p>

              <p className="mt-2 text-sm text-[#77766F]">
                Average recorded activities per unique visitor
              </p>
            </div>

            <div className="border border-black/10 bg-white p-6">
              <p className="text-xs tracking-wider text-[#77766F]">
                REPORTING PERIOD
              </p>

              <p className="mt-4 text-3xl font-medium">
                {period} days
              </p>

              <p className="mt-2 text-sm text-[#77766F]">
                Analytics for the selected reporting period
              </p>
            </div>
          </div>

          {data.activityTruncated && (
            <p className="border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-900">
              This report reached the activity retrieval limit.
              Some older events may not be included in these statistics.
            </p>
          )}
        </>
      )}
    </div>
  );
}
