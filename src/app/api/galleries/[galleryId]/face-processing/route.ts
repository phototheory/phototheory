import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const FACE_PROCESSING_ROLES = ["owner", "admin", "photographer"] as const;

type RouteContext = {
  params: Promise<{ galleryId: string }>;
};

type FaceRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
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

function isValidFaceRegion(value: unknown): value is FaceRegion {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return false;
  }

  const region = value as Record<string, unknown>;
  const keys = Object.keys(region).sort();

  if (keys.length !== 4 || keys.join(",") !== "height,width,x,y") {
    return false;
  }

  const { x, y, width, height } = region;

  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return false;
  }

  return (
    x >= 0 &&
    y >= 0 &&
    width > 0 &&
    height > 0 &&
    x + width <= 1 &&
    y + height <= 1
  );
}

export async function POST(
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

    const { data: gallery, error: galleryError } = await supabase
      .from("galleries")
      .select("id, studio_id, status")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error("Face processing gallery lookup failed:", galleryError);
      return jsonResponse(
        { success: false, error: "Unable to verify gallery access." },
        500
      );
    }

    if (!gallery) {
      return jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      );
    }

    if (gallery.status === "archived") {
      return jsonResponse(
        {
          success: false,
          error: "Archived galleries cannot start face processing.",
        },
        409
      );
    }

    const { membership, error: membershipError } =
      await lookupActiveStudioMembership(
        supabase,
        user.id,
        gallery.studio_id
      );

    if (membershipError) {
      console.error(
        "Face processing membership lookup failed:",
        membershipError
      );
      return jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      );
    }

    if (!FACE_PROCESSING_ROLES.includes(
      membership.role as (typeof FACE_PROCESSING_ROLES)[number]
    )) {
      return jsonResponse(
        {
          success: false,
          error: "You are not authorized to start face processing.",
        },
        403
      );
    }

    const body = await parsePublicJsonBody(request, 8 * 1024);

    if (
      !body ||
      Object.keys(body).length !== 3 ||
      typeof body.consentId !== "string" ||
      !UUID_REGEX.test(body.consentId) ||
      typeof body.photoId !== "string" ||
      !UUID_REGEX.test(body.photoId) ||
      !isValidFaceRegion(body.faceRegion)
    ) {
      return jsonResponse(
        {
          success: false,
          error:
            "Provide a valid consent ID, photo ID, and normalized face region.",
        },
        400
      );
    }

    const admin = createAdminClient();

    const { data, error } = await admin.rpc("create_face_embedding_job", {
      p_studio_id: gallery.studio_id,
      p_gallery_id: gallery.id,
      p_photo_id: body.photoId,
      p_consent_id: body.consentId,
      p_requested_by: user.id,
      p_face_region: body.faceRegion,
    });

    if (error) {
      console.error("Face embedding job creation failed:", error);

      const message = error.message ?? "";

      if (message.includes("Valid active consent is required")) {
        return jsonResponse(
          {
            success: false,
            error: "Active, unexpired consent is required.",
          },
          409
        );
      }

      if (
        message.includes("Ready photo not found") ||
        message.includes("Gallery is unavailable")
      ) {
        return jsonResponse(
          {
            success: false,
            error: "The selected photo or gallery is unavailable.",
          },
          409
        );
      }

      if (
        message.includes("Invalid face region") ||
        message.includes("normalized image bounds")
      ) {
        return jsonResponse(
          { success: false, error: "The selected face region is invalid." },
          400
        );
      }

      return jsonResponse(
        {
          success: false,
          error: "Unable to create the face-processing job.",
        },
        500
      );
    }

    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      data.success !== true ||
      typeof data.job_id !== "string" ||
      typeof data.status !== "string"
    ) {
      console.error("Face embedding job creation returned an invalid response.");
      return jsonResponse(
        {
          success: false,
          error: "Unable to confirm the face-processing job.",
        },
        500
      );
    }

    const created = data.created === true;

    return jsonResponse(
      {
        success: true,
        created,
        job: {
          id: data.job_id,
          status: data.status,
        },
        message: created
          ? "Face-processing job queued. Image processing has not started."
          : "An existing job for this face selection was found.",
      },
      created ? 201 : 200
    );
  } catch (error) {
    console.error("Face processing API error:", error);
    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}
