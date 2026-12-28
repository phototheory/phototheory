
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  paginationRange,
  parsePaginationPage,
} from "@/lib/pagination";

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

function errorResponse(message: string, status = 400) {
  return jsonResponse(
    { success: false, error: message },
    status
  );
}

type ContextResult =
  | {
      error: string;
      status: number;
    }
  | {
      supabase: Awaited<ReturnType<typeof createClient>>;
      user: { id: string };
      studioId: string;
    };

async function getContext(
  request: NextRequest
): Promise<ContextResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: "Authentication required.",
      status: 401,
    };
  }

  const studioId = request.nextUrl.searchParams.get("studioId");

  const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!studioId || !UUID_REGEX.test(studioId)) {
    return {
      error: "A valid studio ID is required.",
      status: 400,
    };
  }

  const { data: membership, error: membershipError } =
    await supabase
      .from("studio_members")
      .select("studio_id")
      .eq("studio_id", studioId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

  if (membershipError) {
    console.error(
      "Notification studio membership lookup failed:",
      membershipError
    );

    return {
      error: "Unable to verify studio access.",
      status: 500,
    };
  }

  if (!membership) {
    return {
      error: "You do not have access to this studio.",
      status: 403,
    };
  }

  return {
    supabase,
    user,
    studioId,
  };
}

export async function GET(request: NextRequest) {
  try {
    const context = await getContext(request);

    if ("error" in context) {
      return errorResponse(context.error, context.status);
    }

    const { supabase, user, studioId } = context;

    const page = parsePaginationPage(
      request.nextUrl.searchParams.get("page")
    );

    if (page === null) {
      return errorResponse("Invalid notification page.", 400);
    }

    const pageSize = 50;
    const { from, through } = paginationRange(page, pageSize);

    const {
      data: notifications,
      error,
      count: totalCount,
    } = await supabase
      .from("studio_notifications")
      .select(
        "id, studio_id, recipient_id, notification_type, title, message, action_url, is_read, read_at, metadata, created_at",
        { count: "exact" }
      )
      .eq("studio_id", studioId)
      .eq("recipient_id", user.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, through);

    if (error) {
      console.error("Notification listing failed:", error);
      return errorResponse(
        "Unable to load notifications.",
        500
      );
    }

    const {
      count: unreadCount,
      error: countError,
    } = await supabase
      .from("studio_notifications")
      .select("id", {
        count: "exact",
        head: true,
      })
      .eq("studio_id", studioId)
      .eq("recipient_id", user.id)
      .eq("is_read", false);

    if (countError) {
      console.error("Unread notification count failed:", countError);
      return errorResponse(
        "Unable to load unread notification count.",
        500
      );
    }

    const rows = notifications ?? [];

    return jsonResponse({
      success: true,
      notifications: rows.slice(0, pageSize),
      total:
        totalCount ??
        from + Math.min(rows.length, pageSize),
      page,
      hasMore: rows.length > pageSize,
      unreadCount: unreadCount ?? 0,
    });
  } catch (error) {
    console.error("Notification GET API error:", error);

    return errorResponse(
      "Unable to load notifications.",
      500
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const context = await getContext(request);

    if ("error" in context) {
      return errorResponse(context.error, context.status);
    }

    const { supabase, user, studioId } = context;

    const { error } = await supabase
      .from("studio_notifications")
      .update({
        is_read: true,
        read_at: new Date().toISOString(),
      })
      .eq("studio_id", studioId)
      .eq("recipient_id", user.id)
      .eq("is_read", false);

    if (error) {
      console.error("Mark-all-notifications-read failed:", error);

      return errorResponse(
        "Unable to update notifications.",
        500
      );
    }

    return jsonResponse({
      success: true,
      message: "All notifications marked as read.",
    });
  } catch (error) {
    console.error("Notification PATCH API error:", error);

    return errorResponse(
      "Unable to update notifications.",
      500
    );
  }
}
