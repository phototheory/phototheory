
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type RouteContext = {
  params: Promise<{
    studioId: string;
  }>;
};

type ActivityRow = {
  id: string;
  gallery_id: string;
  activity_type: string;
  visitor_id: string | null;
  created_at: string;
};

type GalleryRow = {
  id: string;
  title: string;
};

type GalleryStats = {
  galleryId: string;
  title: string;
  views: number;
  downloads: number;
  favorites: number;
  comments: number;
  totalActivities: number;
};

const ACTIVITY_PAGE_SIZE = 1000;
const MAX_ANALYTICS_EVENTS = 10000;

const ALLOWED_ROLES = [
  "owner",
  "admin",
  "photographer",
];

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

function getDays(value: string | null) {
  const parsed = Number(value ?? "30");

  return [7, 30, 90].includes(parsed)
    ? parsed
    : 30;
}

async function retrieveActivities(
  supabase: Awaited<ReturnType<typeof createClient>>,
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
      .select(
        "id, gallery_id, activity_type, visitor_id, created_at"
      )
      .eq("studio_id", studioId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (error) {
      console.error(
        "Studio analytics activity retrieval failed:",
        error
      );

      throw new Error(
        "Unable to retrieve studio activity."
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

  return {
    rows: rows.slice(0, MAX_ANALYTICS_EVENTS),
    truncated: rows.length > MAX_ANALYTICS_EVENTS,
  };
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { studioId } = await context.params;

    if (!validUuid(studioId)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid studio ID.",
        },
        400
      );
    }

    const supabase = await createClient();

    // Authenticate the current user.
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

    // Verify active studio membership.
    const {
      data: membership,
      error: membershipError,
    } = await supabase
      .from("studio_members")
      .select("id, role, status")
      .eq("studio_id", studioId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) {
      console.error(
        "Studio analytics membership lookup failed:",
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
      !ALLOWED_ROLES.includes(membership.role)
    ) {
      return jsonResponse(
        {
          success: false,
          error: "You do not have permission to view studio analytics.",
        },
        403
      );
    }

    // Retrieve studio information.
    const {
      data: studio,
      error: studioError,
    } = await supabase
      .from("studios")
      .select("id, name")
      .eq("id", studioId)
      .maybeSingle();

    if (studioError) {
      console.error(
        "Studio analytics studio lookup failed:",
        studioError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to retrieve studio information.",
        },
        500
      );
    }

    if (!studio) {
      return jsonResponse(
        {
          success: false,
          error: "Studio not found.",
        },
        404
      );
    }

    const days = getDays(
      request.nextUrl.searchParams.get("days")
    );

    const now = new Date();

    const since = new Date(
      now.getTime() -
        days * 24 * 60 * 60 * 1000
    ).toISOString();

    // Retrieve all galleries belonging to the studio.
    const {
      data: galleryData,
      error: galleryError,
    } = await supabase
      .from("galleries")
      .select("id, title")
      .eq("studio_id", studioId);

    if (galleryError) {
      console.error(
        "Studio analytics gallery retrieval failed:",
        galleryError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to retrieve studio galleries.",
        },
        500
      );
    }

    const galleries = (galleryData ?? []) as GalleryRow[];

    const galleryMap = new Map<string, GalleryStats>();

    for (const gallery of galleries) {
      galleryMap.set(gallery.id, {
        galleryId: gallery.id,
        title: gallery.title || "Untitled gallery",
        views: 0,
        downloads: 0,
        favorites: 0,
        comments: 0,
        totalActivities: 0,
      });
    }

    // Retrieve activity for the selected period.
    const {
      rows,
      truncated: activityTruncated,
    } = await retrieveActivities(
      supabase,
      studioId,
      since
    );

    const counts: Record<string, number> = {};

    const visitors = new Set<string>();

    const activeGalleryIds = new Set<string>();

    const dailyStats = new Map<
      string,
      {
        date: string;
        views: number;
        downloads: number;
        favorites: number;
        comments: number;
      }
    >();

    // Initialize every day in the selected period.
    for (let offset = days - 1; offset >= 0; offset--) {
      const date = new Date(now);

      date.setDate(date.getDate() - offset);

      const key = date.toISOString().slice(0, 10);

      dailyStats.set(key, {
        date: key,
        views: 0,
        downloads: 0,
        favorites: 0,
        comments: 0,
      });
    }

    for (const activity of rows) {
      const type = activity.activity_type;

      counts[type] = (counts[type] ?? 0) + 1;

      if (activity.visitor_id) {
        visitors.add(activity.visitor_id);
      }

      activeGalleryIds.add(activity.gallery_id);

      const gallery = galleryMap.get(
        activity.gallery_id
      );

      if (gallery) {
        gallery.totalActivities += 1;
      }

      const dayKey = activity.created_at.slice(0, 10);

      const day = dailyStats.get(dayKey);

      switch (type) {
        case "gallery_view":
        case "photo_view":
          if (gallery) gallery.views += 1;
          if (day) day.views += 1;
          break;

        case "photo_download":
        case "gallery_download":
        case "selection_download":
          if (gallery) gallery.downloads += 1;
          if (day) day.downloads += 1;
          break;

        case "favorite_added":
          if (gallery) gallery.favorites += 1;
          if (day) day.favorites += 1;
          break;

        case "favorite_removed":
          break;

        case "comment_added":
          if (gallery) gallery.comments += 1;
          if (day) day.comments += 1;
          break;

        case "comment_deleted":
          break;
      }
    }

    const galleryViews = counts.gallery_view ?? 0;
    const photoViews = counts.photo_view ?? 0;

    const photoDownloads = counts.photo_download ?? 0;
    const galleryDownloads = counts.gallery_download ?? 0;
    const selectionDownloads = counts.selection_download ?? 0;

    const downloads =
      photoDownloads +
      galleryDownloads +
      selectionDownloads;

    const favoritesAdded = counts.favorite_added ?? 0;
    const commentsAdded = counts.comment_added ?? 0;

    const totalActivities = rows.length;
    const uniqueVisitors = visitors.size;

    const topGalleries = Array.from(
      galleryMap.values()
    )
      .filter((gallery) => gallery.totalActivities > 0)
      .sort(
        (a, b) =>
          b.totalActivities - a.totalActivities ||
          b.views - a.views
      )
      .slice(0, 10)
      .map((gallery) => ({
        galleryId: gallery.galleryId,
        title: gallery.title,
        views: gallery.views,
        downloads: gallery.downloads,
        favorites: gallery.favorites,
        comments: gallery.comments,
        totalActivities: gallery.totalActivities,
      }));

    return jsonResponse({
      success: true,

      studio: {
        id: studio.id,
        name: studio.name,
      },

      periodDays: days,

      activityTruncated,

      analyticsEventCount: totalActivities,

      summary: {
        totalActivities,

        totalGalleries: galleries.length,

        activeGalleries: activeGalleryIds.size,

        uniqueVisitors,

        views: galleryViews + photoViews,

        downloads,

        favoritesAdded,

        commentsAdded,

        averageActivitiesPerVisitor:
          uniqueVisitors > 0
            ? Number(
                (
                  totalActivities /
                  uniqueVisitors
                ).toFixed(1)
              )
            : 0,
      },

      activityBreakdown: {
        galleryViews,
        photoViews,
        photoDownloads,
        galleryDownloads,
        selectionDownloads,
        favoritesAdded,
        favoritesRemoved: counts.favorite_removed ?? 0,
        commentsAdded,
        commentsDeleted: counts.comment_deleted ?? 0,
      },

      topGalleries,

      dailyStats: Array.from(dailyStats.values()),
    });
  } catch (error) {
    console.error(
      "Studio activity API error:",
      error
    );

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to load studio analytics.",
      },
      500
    );
  }
}
