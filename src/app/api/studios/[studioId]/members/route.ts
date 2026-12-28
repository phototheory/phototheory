import { NextRequest, NextResponse } from "next/server";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import {
  buildStudioMemberDirectory,
  canManageStudioAssignments,
} from "@/lib/studios/members";
import { createClient } from "@/lib/supabase/server";

type RouteContext = {
  params: Promise<{
    studioId: string;
  }>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function GET(
  _request: NextRequest,
  context: RouteContext
) {
  try {
    const { studioId } = await context.params;

    if (!UUID_REGEX.test(studioId)) {
      return jsonResponse(
        { success: false, error: "Invalid studio ID." },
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
        { success: false, error: "Authentication required." },
        401
      );
    }

    const { membership, error: membershipError } =
      await lookupActiveStudioMembership(supabase, user.id, studioId);

    if (membershipError) {
      console.error("Studio member directory access check failed:", membershipError);
      return jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        { success: false, error: "Studio access denied." },
        403
      );
    }

    if (!canManageStudioAssignments(membership.role)) {
      return jsonResponse(
        { success: false, error: "You cannot manage studio assignments." },
        403
      );
    }

    const { data: memberRows, error: membersError } = await supabase
      .from("studio_members")
      .select("user_id, role")
      .eq("studio_id", studioId)
      .eq("status", "active")
      .order("user_id", { ascending: true });

    if (membersError) {
      console.error("Studio member directory query failed:", membersError);
      return jsonResponse(
        { success: false, error: "Unable to load active studio members." },
        500
      );
    }

    const activeMembers = memberRows ?? [];
    const userIds = activeMembers.map((member) => member.user_id);
    let profileRows: { id: string; full_name: string | null }[] = [];

    if (userIds.length > 0) {
      const { data, error: profilesError } = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", userIds);

      if (profilesError) {
        console.warn("Studio member names are unavailable.");
      } else {
        profileRows = data ?? [];
      }
    }

    return jsonResponse({
      success: true,
      members: buildStudioMemberDirectory(activeMembers, profileRows),
    });
  } catch (error) {
    console.error("Studio member directory API error:", error);
    return jsonResponse(
      { success: false, error: "Unable to load active studio members." },
      500
    );
  }
}
