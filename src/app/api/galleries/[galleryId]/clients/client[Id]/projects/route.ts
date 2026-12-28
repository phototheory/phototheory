
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteContext = {
  params: Promise<{
    galleryId: string;
    Id: string;
  }>;
};

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { galleryId, Id } = await context.params;
    const clientId = Id;

    if (!UUID_REGEX.test(galleryId) || !UUID_REGEX.test(clientId)) {
      return NextResponse.json(
        { success: false, error: "Valid gallery and client IDs are required." },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized." },
        { status: 401 }
      );
    }

    const { data: gallery, error: galleryError } = await supabase
      .from("galleries")
      .select("id, studio_id")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error("Gallery lookup error:", galleryError);
      return NextResponse.json(
        { success: false, error: "Unable to verify gallery." },
        { status: 500 }
      );
    }

    if (!gallery) {
      return NextResponse.json(
        { success: false, error: "Gallery not found." },
        { status: 404 }
      );
    }

    const { membership, error: membershipError } =
      await lookupActiveStudioMembership(
        supabase,
        user.id,
        gallery.studio_id
      );

    if (membershipError) {
      console.error("Studio membership lookup error:", membershipError);
      return NextResponse.json(
        { success: false, error: "Unable to verify studio access." },
        { status: 500 }
      );
    }

    if (!membership) {
      return NextResponse.json(
        { success: false, error: "Gallery not found." },
        { status: 404 }
      );
    }

    const { data: client, error: clientError } = await supabase
      .from("clients")
      .select("id")
      .eq("id", clientId)
      .eq("studio_id", gallery.studio_id)
      .maybeSingle();

    if (clientError) {
      console.error("Client lookup error:", clientError);
      return NextResponse.json(
        { success: false, error: "Unable to verify client." },
        { status: 500 }
      );
    }

    if (!client) {
      return NextResponse.json(
        { success: false, error: "Client not found." },
        { status: 404 }
      );
    }

    const { data: projects, error: projectsError } = await supabase
      .from("projects")
      .select(
        "id, name, client_id, client_name, event_type, event_date, status, notes, created_at, updated_at"
      )
      .eq("studio_id", gallery.studio_id)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (projectsError) {
      console.error("Client project history error:", projectsError);
      return NextResponse.json(
        { success: false, error: "Unable to load client projects." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      clientId,
      projects: projects || [],
      count: projects?.length || 0,
    });
  } catch (error) {
    console.error("Client projects API error:", error);

    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
