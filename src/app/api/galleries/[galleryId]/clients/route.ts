
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type RouteContext = {
  params: Promise<{
    galleryId: string;
  }>;
};

type ActivityRow = {
  share_id: string | null;
  activity_type: string;
  visitor_id: string | null;
  created_at: string;
};

type ShareRow = {
  id: string;
  recipient_name: string | null;
  recipient_email: string | null;
  status: string;
  expires_at: string | null;
  created_at: string;
  last_accessed_at: string | null;
  allow_download: boolean;
  allow_favorites: boolean;
  allow_comments: boolean;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DOWNLOAD_EVENTS = [
  "photo_download",
  "gallery_download",
  "selection_download",
];

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

function getShareStatus(share: ShareRow) {
  if (
    share.status === "active" &&
    share.expires_at &&
    new Date(share.expires_at).getTime() <= Date.now()
  ) {
    return "expired";
  }

  return share.status;
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { galleryId } = await context.params;

    if (!UUID_REGEX.test(galleryId)) {
      return jsonResponse(
        { success: false, error: "Invalid gallery ID." },
        400
      );
    }

    const daysValue = Number(
      request.nextUrl.searchParams.get("days") ?? "30"
    );

    const days = [7, 30, 90].includes(daysValue)
      ? daysValue
      : 30;

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse(
        { success: false, error: "Authentication required." },
        401
      );
    }

    // Verify that the gallery exists and retrieve its studio.
    const { data: gallery, error: galleryError } = await supabase
      .from("galleries")
      .select("id, studio_id")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error("Client report gallery lookup failed:", galleryError);

      return jsonResponse(
        { success: false, error: "Unable to verify gallery." },
        500
      );
    }

    if (!gallery) {
      return jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      );
    }

    // Only active owners, admins and photographers can view this report.
    const { data: membership, error: membershipError } = await supabase
      .from("studio_members")
      .select("id")
      .eq("studio_id", gallery.studio_id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .in("role", ["owner", "admin", "photographer"])
      .maybeSingle();

    if (membershipError) {
      console.error("Client report membership lookup failed:", membershipError);

      return jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        { success: false, error: "You do not have permission to view this report." },
        403
      );
    }

    const admin = createAdminClient();

    // Read share records through the server-only admin client.
    const { data: shares, error: sharesError } = await admin
      .from("gallery_shares")
      .select(
        "id, recipient_name, recipient_email, status, expires_at, created_at, last_accessed_at, allow_download, allow_favorites, allow_comments"
      )
      .eq("gallery_id", galleryId)
      .eq("studio_id", gallery.studio_id)
      .order("created_at", { ascending: false });

    if (sharesError) {
      console.error("Client report shares lookup failed:", sharesError);

      return jsonResponse(
        { success: false, error: "Unable to load gallery clients." },
        500
      );
    }

    const startDate = new Date(
      Date.now() - days * 24 * 60 * 60 * 1000
    ).toISOString();

    // Read activity through the authenticated session client.
    // This respects the gallery_activity RLS policy.
    const activityRows: ActivityRow[] = [];
    const pageSize = 1000;
    const maximumRows = 10000;

    for (
      let offset = 0;
      offset < maximumRows;
      offset += pageSize
    ) {
      const { data, error } = await supabase
        .from("gallery_activity")
        .select("share_id, activity_type, visitor_id, created_at")
        .eq("gallery_id", galleryId)
        .eq("studio_id", gallery.studio_id)
        .gte("created_at", startDate)
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (error) {
        console.error("Client report activity lookup failed:", error);

        return jsonResponse(
          { success: false, error: "Unable to load client activity." },
          500
        );
      }

      const rows = (data ?? []) as ActivityRow[];
      activityRows.push(...rows);

      if (rows.length < pageSize) {
        break;
      }
    }

    // Aggregate engagement separately for each share link.
    const activityByShare = new Map<
      string,
      {
        galleryViews: number;
        photoViews: number;
        favorites: number;
        comments: number;
        downloads: number;
        visitors: Set<string>;
        lastActivityAt: string | null;
      }
    >();

    for (const activity of activityRows) {
      if (!activity.share_id) {
        continue;
      }

      let stats = activityByShare.get(activity.share_id);

      if (!stats) {
        stats = {
          galleryViews: 0,
          photoViews: 0,
          favorites: 0,
          comments: 0,
          downloads: 0,
          visitors: new Set<string>(),
          lastActivityAt: null,
        };

        activityByShare.set(activity.share_id, stats);
      }

      switch (activity.activity_type) {
        case "gallery_view":
          stats.galleryViews += 1;
          break;

        case "photo_view":
          stats.photoViews += 1;
          break;

        case "favorite_added":
          stats.favorites += 1;
          break;

        case "comment_added":
          stats.comments += 1;
          break;

        default:
          if (DOWNLOAD_EVENTS.includes(activity.activity_type)) {
            stats.downloads += 1;
          }
          break;
      }

      if (activity.visitor_id) {
        stats.visitors.add(activity.visitor_id);
      }

      if (
        !stats.lastActivityAt ||
        new Date(activity.created_at).getTime() >
          new Date(stats.lastActivityAt).getTime()
      ) {
        stats.lastActivityAt = activity.created_at;
      }
    }

    const clients = ((shares ?? []) as ShareRow[]).map((share) => {
      const stats = activityByShare.get(share.id);

      return {
        shareId: share.id,
        recipientName: share.recipient_name,
        recipientEmail: share.recipient_email,
        status: getShareStatus(share),
        expiresAt: share.expires_at,
        createdAt: share.created_at,
        lastAccessedAt: share.last_accessed_at,

        permissions: {
          allowDownload: share.allow_download,
          allowFavorites: share.allow_favorites,
          allowComments: share.allow_comments,
        },

        engagement: {
          galleryViews: stats?.galleryViews ?? 0,
          photoViews: stats?.photoViews ?? 0,
          favorites: stats?.favorites ?? 0,
          comments: stats?.comments ?? 0,
          downloads: stats?.downloads ?? 0,
          uniqueVisitors: stats?.visitors.size ?? 0,
          totalInteractions: stats
            ? stats.galleryViews +
              stats.photoViews +
              stats.favorites +
              stats.comments +
              stats.downloads
            : 0,
          lastActivityAt: stats?.lastActivityAt ?? null,
        },
      };
    });

    const totals = clients.reduce(
      (result, client) => ({
        totalClients: result.totalClients + 1,
        galleryViews:
          result.galleryViews + client.engagement.galleryViews,
        photoViews:
          result.photoViews + client.engagement.photoViews,
        favorites:
          result.favorites + client.engagement.favorites,
        comments:
          result.comments + client.engagement.comments,
        downloads:
          result.downloads + client.engagement.downloads,
        totalInteractions:
          result.totalInteractions +
          client.engagement.totalInteractions,
      }),
      {
        totalClients: 0,
        galleryViews: 0,
        photoViews: 0,
        favorites: 0,
        comments: 0,
        downloads: 0,
        totalInteractions: 0,
      }
    );

    return jsonResponse({
      success: true,
      period: days,
      totals,
      clients,
    });
  } catch (error) {
    console.error("Gallery client engagement API error:", error);

    return jsonResponse(
      {
        success: false,
        error: "An unexpected error occurred while loading client engagement.",
      },
      500
    );
  }
}
