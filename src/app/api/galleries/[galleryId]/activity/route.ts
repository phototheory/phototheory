
import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { sanitizeGalleryActivityMetadata } from "@/lib/public-gallery/activity-metadata";

type RouteContext = {
  params: Promise<{
    galleryId: string;
  }>;
};

type ActivityRow = {
  id: string;
  activity_type: string;
  visitor_id: string | null;
  visitor_name: string | null;
  photo_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

type PhotoStat = {
  photoId: string;
  views: number;
  favorites: number;
  downloads: number;
  comments: number;
};

type ActivityFilter =
  | "all"
  | "views"
  | "downloads"
  | "favorites"
  | "comments";

const ACTIVITY_PAGE_SIZE = 1000;
const MAX_ANALYTICS_EVENTS = 10000;

const DEFAULT_FEED_PAGE_SIZE = 25;
const ALLOWED_FEED_PAGE_SIZES = [25, 50, 100];

const ACTIVITY_FILTERS: Record<
  Exclude<ActivityFilter, "all">,
  string[]
> = {
  views: ["gallery_view", "photo_view"],
  downloads: [
    "photo_download",
    "gallery_download",
    "selection_download",
  ],
  favorites: ["favorite_added", "favorite_removed"],
  comments: ["comment_added", "comment_deleted"],
};

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function validUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function isValidStorageKey(
  key: string,
  studioId: string,
  galleryId: string
) {
  const prefix = `${studioId}/${galleryId}/`;

  if (!key.startsWith(prefix)) {
    return false;
  }

  const filename = key.slice(prefix.length);

  return (
    filename.length > 0 &&
    filename.length <= 255 &&
    !filename.includes("/") &&
    !filename.includes("\\") &&
    !filename.includes("..") &&
    !/[\u0000-\u001F\u007F]/.test(filename)
  );
}

function parsePositiveInteger(
  value: string | null,
  fallback: number
) {
  if (!value) return fallback;

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1
  ) {
    return fallback;
  }

  return parsed;
}

function parseActivityFilter(
  value: string | null
): ActivityFilter {
  if (
    value === "views" ||
    value === "downloads" ||
    value === "favorites" ||
    value === "comments"
  ) {
    return value;
  }

  return "all";
}

function sanitizeSearch(value: string | null) {
  if (!value) return "";

  return value
    .slice(0, 100)
    .replace(/[^a-zA-Z0-9 _-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

async function retrieveActivities(
  supabase: Awaited<ReturnType<typeof createClient>>,
  galleryId: string,
  studioId: string,
  since: string
): Promise<{
  rows: ActivityRow[];
  truncated: boolean;
}> {
  const rows: ActivityRow[] = [];

  for (
    let offset = 0;
    offset <= MAX_ANALYTICS_EVENTS;
    offset += ACTIVITY_PAGE_SIZE
  ) {
    const remaining =
      MAX_ANALYTICS_EVENTS + 1 - rows.length;

    const pageSize = Math.min(
      ACTIVITY_PAGE_SIZE,
      remaining
    );

    const { data, error } = await supabase
      .from("gallery_activity")
      .select(`
        id,
        activity_type,
        visitor_id,
        visitor_name,
        photo_id,
        metadata,
        created_at
      `)
      .eq("gallery_id", galleryId)
      .eq("studio_id", studioId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (error) {
      console.error(
        "Gallery analytics retrieval failed:",
        error
      );

      throw new Error(
        "Unable to load gallery analytics."
      );
    }

    const page = (data ?? []) as ActivityRow[];

    rows.push(...page);

    if (page.length < pageSize) {
      break;
    }

    if (rows.length > MAX_ANALYTICS_EVENTS) {
      break;
    }
  }

  const truncated =
    rows.length > MAX_ANALYTICS_EVENTS;

  return {
    rows: rows.slice(0, MAX_ANALYTICS_EVENTS),
    truncated,
  };
}

async function retrieveActivityFeed(
  supabase: Awaited<ReturnType<typeof createClient>>,
  galleryId: string,
  studioId: string,
  since: string,
  page: number,
  pageSize: number,
  filter: ActivityFilter,
  search: string
): Promise<{
  rows: ActivityRow[];
  total: number;
  totalPages: number;
}> {
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("gallery_activity")
    .select(
      `
        id,
        activity_type,
        visitor_id,
        visitor_name,
        photo_id,
        metadata,
        created_at
      `,
      { count: "exact" }
    )
    .eq("gallery_id", galleryId)
    .eq("studio_id", studioId)
    .gte("created_at", since);

  if (filter !== "all") {
    query = query.in(
      "activity_type",
      ACTIVITY_FILTERS[filter]
    );
  }

  if (search) {
    const pattern = `%${search}%`;

    query = query.or(
      [
        `visitor_name.ilike.${pattern}`,
        `visitor_id.ilike.${pattern}`,
        `photo_id.ilike.${pattern}`,
        `activity_type.ilike.${pattern}`,
      ].join(",")
    );
  }

  const {
    data,
    error,
    count,
  } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  if (error) {
    console.error(
      "Gallery activity feed retrieval failed:",
      error
    );

    throw new Error(
      "Unable to retrieve activity feed."
    );
  }

  const total = count ?? 0;

  return {
    rows: (data ?? []) as ActivityRow[],
    total,
    totalPages: Math.ceil(total / pageSize),
  };
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { galleryId } = await context.params;

    if (!validUuid(galleryId)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid gallery ID.",
        },
        400
      );
    }

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse(
        {
          success: false,
          error: "Authentication required.",
        },
        401
      );
    }

    const {
      data: gallery,
      error: galleryError,
    } = await supabase
      .from("galleries")
      .select("id, studio_id, title")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error(
        "Activity gallery lookup failed:",
        galleryError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to retrieve gallery.",
        },
        500
      );
    }

    if (!gallery) {
      return jsonResponse(
        {
          success: false,
          error: "Gallery not found.",
        },
        404
      );
    }

    const {
      data: membership,
      error: membershipError,
    } = await supabase
      .from("studio_members")
      .select("id, role, status")
      .eq("studio_id", gallery.studio_id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) {
      console.error(
        "Activity membership lookup failed:",
        membershipError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to verify studio access.",
        },
        500
      );
    }

    if (
      !membership ||
      !["owner", "admin", "photographer"].includes(
        membership.role
      )
    ) {
      return jsonResponse(
        {
          success: false,
          error:
            "You do not have permission to view activity.",
        },
        403
      );
    }

    const searchParams =
      request.nextUrl.searchParams;

    const requestedDays = Number(
      searchParams.get("days") ?? "30"
    );

    const days = [7, 30, 90].includes(requestedDays)
      ? requestedDays
      : 30;

    const page = Math.min(
      parsePositiveInteger(
        searchParams.get("page"),
        1
      ),
      100000
    );

    const requestedPageSize =
      parsePositiveInteger(
        searchParams.get("pageSize"),
        DEFAULT_FEED_PAGE_SIZE
      );

    const pageSize =
      ALLOWED_FEED_PAGE_SIZES.includes(
        requestedPageSize
      )
        ? requestedPageSize
        : DEFAULT_FEED_PAGE_SIZE;

    const filter = parseActivityFilter(
      searchParams.get("filter")
    );

    const search = sanitizeSearch(
      searchParams.get("search")
    );

    const now = new Date();

    const since = new Date(
      now.getTime() -
        days * 24 * 60 * 60 * 1000
    ).toISOString();

    const [
      analyticsResult,
      feedResult,
    ] = await Promise.all([
      retrieveActivities(
        supabase,
        galleryId,
        gallery.studio_id,
        since
      ),

      retrieveActivityFeed(
        supabase,
        galleryId,
        gallery.studio_id,
        since,
        page,
        pageSize,
        filter,
        search
      ),
    ]);

    const {
      rows,
      truncated: activityTruncated,
    } = analyticsResult;

    const {
      rows: feedActivities,
      total: feedTotal,
      totalPages: feedTotalPages,
    } = feedResult;

    const counts: Record<string, number> = {};

    for (const activity of rows) {
      counts[activity.activity_type] =
        (counts[activity.activity_type] ?? 0) + 1;
    }

    const uniqueVisitors = new Set(
      rows
        .map((activity) => activity.visitor_id)
        .filter(
          (id): id is string => Boolean(id)
        )
    ).size;

    const photoStats = new Map<
      string,
      PhotoStat
    >();

    for (const activity of rows) {
      if (!activity.photo_id) continue;

      const current =
        photoStats.get(activity.photo_id) ?? {
          photoId: activity.photo_id,
          views: 0,
          favorites: 0,
          downloads: 0,
          comments: 0,
        };

      switch (activity.activity_type) {
        case "photo_view":
          current.views += 1;
          break;

        case "favorite_added":
          current.favorites += 1;
          break;

        case "photo_download":
          current.downloads += 1;
          break;

        case "comment_added":
          current.comments += 1;
          break;
      }

      photoStats.set(
        activity.photo_id,
        current
      );
    }

    const photoIds = Array.from(
      photoStats.keys()
    );

    let popularPhotos: Array<
      PhotoStat & {
        fileName: string;
        thumbnailUrl: string | null;
        engagementScore: number;
      }
    > = [];

    if (photoIds.length > 0) {
      const {
        data: photos,
        error: photosError,
      } = await supabase
        .from("photos")
        .select(
          "id, file_name, thumbnail_key"
        )
        .eq("gallery_id", galleryId)
        .eq("studio_id", gallery.studio_id)
        .eq("processing_status", "ready")
        .in("id", photoIds);

      if (photosError) {
        console.error(
          "Analytics photo lookup failed:",
          photosError
        );

        return jsonResponse(
          {
            success: false,
            error:
              "Unable to retrieve popular photos.",
          },
          500
        );
      }

      popularPhotos = await Promise.all(
        (photos ?? []).map(async (photo) => {
          let thumbnailUrl: string | null = null;

          if (photo.thumbnail_key) {
            if (
              !isValidStorageKey(
                photo.thumbnail_key,
                gallery.studio_id,
                galleryId
              )
            ) {
              console.error(
                "Analytics thumbnail path validation failed:",
                photo.id
              );
            } else {
              const {
                data: thumbnail,
                error: thumbnailError,
              } = await supabase.storage
                .from("photo-thumbnails")
                .createSignedUrl(
                  photo.thumbnail_key,
                  60
                );

              if (thumbnailError) {
                console.error(
                  "Analytics thumbnail signing failed:",
                  thumbnailError
                );
              } else {
                thumbnailUrl =
                  thumbnail?.signedUrl ?? null;
              }
            }
          }

          const stats = photoStats.get(
            photo.id
          );

          if (!stats) {
            return null;
          }

          const engagementScore =
            stats.views +
            stats.favorites * 2 +
            stats.downloads * 3 +
            stats.comments * 2;

          return {
            ...stats,
            fileName: photo.file_name,
            thumbnailUrl,
            engagementScore,
          };
        })
      ).then((results) =>
        results.filter(
          (
            photo
          ): photo is NonNullable<
            typeof photo
          > => photo !== null
        )
      );

      popularPhotos.sort(
        (a, b) =>
          b.engagementScore - a.engagementScore ||
          b.views - a.views
      );

      popularPhotos = popularPhotos.slice(
        0,
        10
      );
    }

    const dailyStats = new Map<
      string,
      {
        date: string;
        views: number;
        favorites: number;
        comments: number;
        downloads: number;
      }
    >();

    for (
      let offset = days - 1;
      offset >= 0;
      offset--
    ) {
      const date = new Date(now);

      date.setDate(
        date.getDate() - offset
      );

      const key = date
        .toISOString()
        .slice(0, 10);

      dailyStats.set(key, {
        date: key,
        views: 0,
        favorites: 0,
        comments: 0,
        downloads: 0,
      });
    }

    for (const activity of rows) {
      const key = activity.created_at.slice(
        0,
        10
      );

      const day = dailyStats.get(key);

      if (!day) continue;

      switch (activity.activity_type) {
        case "gallery_view":
        case "photo_view":
          day.views += 1;
          break;

        case "favorite_added":
          day.favorites += 1;
          break;

        case "comment_added":
          day.comments += 1;
          break;

        case "photo_download":
        case "gallery_download":
        case "selection_download":
          day.downloads += 1;
          break;
      }
    }

    const totalDownloads =
      (counts.photo_download ?? 0) +
      (counts.gallery_download ?? 0) +
      (counts.selection_download ?? 0);

    const safeActivities = feedActivities.map(
      (activity) => ({
        ...activity,
        metadata: sanitizeGalleryActivityMetadata(
          activity.metadata
        ),
      })
    );

    return jsonResponse({
      success: true,

      gallery: {
        id: gallery.id,
        title: gallery.title,
      },

      periodDays: days,

      activityTruncated,

      analyticsEventCount: rows.length,

      summary: {
        totalActivities: rows.length,
        uniqueVisitors,

        galleryViews:
          counts.gallery_view ?? 0,

        photoViews:
          counts.photo_view ?? 0,

        downloads: totalDownloads,

        favoritesAdded:
          counts.favorite_added ?? 0,

        favoritesRemoved:
          counts.favorite_removed ?? 0,

        commentsAdded:
          counts.comment_added ?? 0,

        commentsDeleted:
          counts.comment_deleted ?? 0,

        averageActivitiesPerVisitor:
          uniqueVisitors > 0
            ? Number(
                (
                  rows.length /
                  uniqueVisitors
                ).toFixed(1)
              )
            : 0,
      },

      popularPhotos,

      dailyStats: Array.from(
        dailyStats.values()
      ),

      activities: safeActivities,

      activityPagination: {
        page,
        pageSize,
        total: feedTotal,
        totalPages: feedTotalPages,
        hasNextPage:
          page < feedTotalPages,
        hasPreviousPage: page > 1,
      },

      activityFilters: {
        filter,
        search,
      },
    });
  } catch (error) {
    console.error(
      "Gallery activity API error:",
      error
    );

    return jsonResponse(
      {
        success: false,
        error:
          "Unable to load gallery activity.",
      },
      500
    );
  }
}
