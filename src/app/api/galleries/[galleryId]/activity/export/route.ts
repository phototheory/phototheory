
import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { consumePublicRateLimit } from "@/lib/public-gallery/rate-limit";
import { sanitizeGalleryActivityMetadata } from "@/lib/public-gallery/activity-metadata";

type RouteContext = {
  params: Promise<{
    galleryId: string;
  }>;
};

type ActivityRow = {
  id: string;
  share_id: string | null;
  activity_type: string;
  visitor_id: string | null;
  visitor_name: string | null;
  photo_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

const PAGE_SIZE = 1000;
const MAX_EXPORT_ROWS = 10000;
const EXPORT_LIMIT = 5;
const EXPORT_WINDOW_SECONDS = 600;

function validUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function escapeCSV(value: unknown): string {
  let text = "";

  if (value === null || value === undefined) {
    text = "";
  } else if (typeof value === "string") {
    text = value;
  } else if (typeof value === "object") {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }

  // Prevent spreadsheet formula injection.
  if (/^[\s]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

function safeFilename(value: string) {
  return (
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "gallery"
  );
}

function csvResponse(
  csv: string,
  filename: string,
  truncated: boolean
) {
  return new NextResponse(`\uFEFF${csv}`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      "X-Export-Truncated": truncated ? "true" : "false",
    },
  });
}

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    }
  );
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { galleryId } = await context.params;

    if (!validUuid(galleryId)) {
      return errorResponse("Invalid gallery ID.", 400);
    }

    const supabase = await createClient();

    // Authenticate the current user.
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse("Authentication required.", 401);
    }

    // Retrieve the gallery.
    const { data: gallery, error: galleryError } = await supabase
      .from("galleries")
      .select("id, studio_id, title")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error(
        "Activity export gallery lookup failed:",
        galleryError
      );

      return errorResponse("Unable to retrieve gallery.", 500);
    }

    if (!gallery) {
      return errorResponse("Gallery not found.", 404);
    }

    // Verify active studio membership.
    const { data: membership, error: membershipError } =
      await supabase
        .from("studio_members")
        .select("id, role, status")
        .eq("studio_id", gallery.studio_id)
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      console.error(
        "Activity export membership lookup failed:",
        membershipError
      );

      return errorResponse("Unable to verify studio access.", 500);
    }

    if (
      !membership ||
      !["owner", "admin", "photographer"].includes(membership.role)
    ) {
      return errorResponse(
        "You do not have permission to export gallery activity.",
        403
      );
    }

    // Rate-limit authorized users before performing the export.
    const rateLimit = await consumePublicRateLimit({
      scope: "gallery-activity-export",
      token: user.id,
      request,
      limit: EXPORT_LIMIT,
      windowSeconds: EXPORT_WINDOW_SECONDS,
    });

    const rateLimitHeaders = {
      "X-RateLimit-Limit": String(EXPORT_LIMIT),
      "X-RateLimit-Remaining": String(rateLimit.remaining),
      "X-RateLimit-Reset": rateLimit.resetAt,
      "Cache-Control": "private, no-store, max-age=0",
    };

    if (!rateLimit.allowed) {
      const resetTime = new Date(rateLimit.resetAt).getTime();

      const retryAfter = Math.max(
        1,
        Math.ceil((resetTime - Date.now()) / 1000)
      );

      return NextResponse.json(
        {
          success: false,
          error: "Export limit reached. Please try again later.",
          retryAfter,
        },
        {
          status: 429,
          headers: {
            ...rateLimitHeaders,
            "Retry-After": String(retryAfter),
          },
        }
      );
    }

    // Validate the reporting period.
    const requestedDays = Number(
      request.nextUrl.searchParams.get("days") ?? "30"
    );

    const days = [7, 30, 90].includes(requestedDays)
      ? requestedDays
      : 30;

    const since = new Date(
      Date.now() - days * 24 * 60 * 60 * 1000
    ).toISOString();

    // Retrieve activity in batches.
    const rows: ActivityRow[] = [];

    let offset = 0;
    let truncated = false;

    while (rows.length < MAX_EXPORT_ROWS + 1) {
      const remaining = MAX_EXPORT_ROWS + 1 - rows.length;
      const batchSize = Math.min(PAGE_SIZE, remaining);

      const { data, error } = await supabase
        .from("gallery_activity")
        .select(`
          id,
          share_id,
          activity_type,
          visitor_id,
          visitor_name,
          photo_id,
          metadata,
          created_at
        `)
        .eq("gallery_id", galleryId)
        .eq("studio_id", gallery.studio_id)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .range(offset, offset + batchSize - 1);

      if (error) {
        console.error("Activity export retrieval failed:", error);

        return errorResponse(
          "Unable to retrieve activity records.",
          500
        );
      }

      const batch = (data ?? []) as ActivityRow[];

      rows.push(...batch);

      if (batch.length < batchSize) {
        break;
      }

      offset += batch.length;
    }

    if (rows.length > MAX_EXPORT_ROWS) {
      truncated = true;
      rows.length = MAX_EXPORT_ROWS;
    }

    const headers = [
      "Activity ID",
      "Gallery ID",
      "Gallery Title",
      "Share ID",
      "Timestamp (UTC)",
      "Activity Type",
      "Visitor Name",
      "Anonymous Visitor ID",
      "Photo ID",
      "Filename",
      "Comment ID",
      "Metadata",
    ];

    const csvRows = rows.map((activity) => {
      const safeMetadata =
        sanitizeGalleryActivityMetadata(activity.metadata);

      return [
        activity.id,
        gallery.id,
        gallery.title,
        activity.share_id,
        activity.created_at,
        activity.activity_type,
        activity.visitor_name,
        activity.visitor_id,
        activity.photo_id,
        safeMetadata.fileName ?? "",
        safeMetadata.commentId ?? "",
        safeMetadata,
      ]
        .map(escapeCSV)
        .join(",");
    });

    const csv = [
      headers.map(escapeCSV).join(","),
      ...csvRows,
    ].join("\r\n");

    const date = new Date().toISOString().slice(0, 10);
    const gallerySlug = safeFilename(gallery.title);

    const filename =
      `phototheory-activity-${gallerySlug}-${days}-days-${date}.csv`;

    const response = csvResponse(csv, filename, truncated);

    // Include rate-limit information in successful exports too.
    Object.entries(rateLimitHeaders).forEach(([key, value]) => {
      response.headers.set(key, value);
    });

    return response;
  } catch (error) {
    console.error("Activity export API error:", error);

    return errorResponse(
      "Unable to export gallery activity.",
      500
    );
  }
}
