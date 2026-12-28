
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type RouteContext = {
  params: Promise<{
    notificationId: string;
  }>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { notificationId } = await params;
    const studioId = request.nextUrl.searchParams.get("studioId");

    if (
      !UUID_REGEX.test(notificationId) ||
      !studioId ||
      !UUID_REGEX.test(studioId)
    ) {
      return errorResponse(
        "Valid notification and studio IDs are required.",
        400
      );
    }

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse(
        "Authentication required.",
        401
      );
    }

    const {
      data: membership,
      error: membershipError,
    } = await supabase
      .from("studio_members")
      .select("studio_id")
      .eq("studio_id", studioId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) {
      console.error(
        "Notification membership lookup failed:",
        membershipError
      );

      return errorResponse(
        "Unable to verify studio access.",
        500
      );
    }

    if (!membership) {
      return errorResponse(
        "You do not have access to this studio.",
        403
      );
    }

    const { data: notification, error } = await supabase
      .from("studio_notifications")
      .update({
        is_read: true,
        read_at: new Date().toISOString(),
      })
      .eq("id", notificationId)
      .eq("studio_id", studioId)
      .eq("recipient_id", user.id)
      .select("id, is_read, read_at")
      .maybeSingle();

    if (error) {
      console.error(
        "Notification update failed:",
        error
      );

      return errorResponse(
        "Unable to update notification.",
        500
      );
    }

    if (!notification) {
      return errorResponse(
        "Notification not found.",
        404
      );
    }

    return jsonResponse({
      success: true,
      notification,
    });
  } catch (error) {
    console.error(
      "Notification PATCH API error:",
      error
    );

    return errorResponse(
      "Unable to update notification.",
      500
    );
  }
}
