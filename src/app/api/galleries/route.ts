
import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { notifyGalleryCreated } from "@/lib/notifications/gallery-created";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const GALLERY_STATUSES = [
  "draft",
  "published",
  "archived",
] as const;

const ACCESS_MODES = [
  "private",
  "link",
  "password",
] as const;

const WRITE_ROLES = ["owner", "admin", "photographer"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GalleryStatus = (typeof GALLERY_STATUSES)[number];
type AccessMode = (typeof ACCESS_MODES)[number];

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

function errorResponse(message: string, status: number) {
  return jsonResponse(
    { success: false, error: message },
    status
  );
}

function createSlug(value: string) {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 150)
    .replace(/-+$/g, "");

  return slug || "gallery";
}

function isValidCoverStorageKey(
  key: unknown,
  studioId: string,
  galleryId: string
): key is string {
  if (typeof key !== "string" || key.length > 512) {
    return false;
  }

  const prefix = `${studioId}/${galleryId}/`;

  if (!key.startsWith(prefix)) {
    return false;
  }

  const filename = key.slice(prefix.length);

  return (
    filename.length > 0 &&
    filename.length <= 255 &&
    filename !== "." &&
    filename !== ".." &&
    !filename.includes("/") &&
    !filename.includes("\\") &&
    !filename.includes("..") &&
    !/[\u0000-\u001F\u007F]/.test(filename)
  );
}

async function getAuthenticatedStudio(
  request: NextRequest,
  requireWrite = true
) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: errorResponse("Authentication required.", 401),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  const studioId = request.nextUrl.searchParams.get("studioId");

  if (!studioId || !UUID_REGEX.test(studioId)) {
    return {
      error: errorResponse("A valid studioId is required.", 400),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  const {
    data: membership,
    error: membershipError,
  } = await supabase
    .from("studio_members")
    .select("studio_id, role, status")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError) {
    console.error(
      "Gallery studio membership lookup failed:",
      membershipError
    );

    return {
      error: errorResponse(
        "Unable to verify studio access.",
        500
      ),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  if (!membership) {
    return {
      error: errorResponse("Studio access denied.", 403),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  if (requireWrite && !WRITE_ROLES.includes(membership.role)) {
    return {
      error: errorResponse(
        "You do not have permission to create galleries.",
        403
      ),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  return {
    error: null,
    supabase,
    user,
    studioId,
  };
}

// GET /api/galleries?studioId=UUID
export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedStudio(request, false);

    if (auth.error) {
      return auth.error;
    }

    const { supabase, studioId } = auth;

    if (!supabase || !studioId) {
      return errorResponse("Unable to access studio.", 500);
    }

    const projectId =
      request.nextUrl.searchParams.get("projectId");

    if (projectId && !UUID_REGEX.test(projectId)) {
      return errorResponse("Invalid project ID.", 400);
    }

    let query = supabase
      .from("galleries")
      .select("*")
      .eq("studio_id", studioId)
      .order("created_at", { ascending: false });

    if (projectId) {
      query = query.eq("project_id", projectId);
    }

    const {
      data: galleries,
      error,
    } = await query;

    if (error) {
      console.error("Gallery listing error:", error);

      return errorResponse(
        "Unable to load galleries. Please try again.",
        500
      );
    }

    const galleriesWithCovers = await Promise.all(
      (galleries ?? []).map(async (gallery) => {
        const coverPath = gallery.cover_image_path;

        if (!coverPath) {
          return {
            ...gallery,
            cover_image_url: null,
          };
        }

        if (
          !isValidCoverStorageKey(
            coverPath,
            studioId,
            gallery.id
          )
        ) {
          console.error(
            "Invalid gallery cover storage path:",
            gallery.id
          );

          return {
            ...gallery,
            cover_image_url: null,
          };
        }

        const {
          data: signedUrlData,
          error: signedUrlError,
        } = await supabase.storage
          .from("photo-previews")
          .createSignedUrl(coverPath, 60 * 60);

        if (signedUrlError || !signedUrlData?.signedUrl) {
          console.error(
            "Gallery cover signing failed:",
            gallery.id,
            signedUrlError
          );

          return {
            ...gallery,
            cover_image_url: null,
          };
        }

        return {
          ...gallery,
          cover_image_url: signedUrlData.signedUrl,
        };
      })
    );

    return jsonResponse({
      success: true,
      galleries: galleriesWithCovers,
    });
  } catch (error) {
    console.error("Gallery listing API error:", error);

    return errorResponse(
      "Unable to load galleries. Please try again.",
      500
    );
  }
}

// POST /api/galleries?studioId=UUID
export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthenticatedStudio(request);

    if (auth.error) {
      return auth.error;
    }

    const { supabase, studioId, user } = auth;

    if (!supabase || !studioId || !user) {
      return errorResponse("Unable to access studio.", 500);
    }

    const body = await parsePublicJsonBody(request);

    if (!body) {
      return errorResponse(
        "Invalid or oversized JSON request body.",
        400
      );
    }

    const allowedFields = new Set([
      "project_id",
      "title",
      "description",
      "slug",
      "status",
      "access_mode",
    ]);

    if (
      Object.keys(body).some(
        (key) => !allowedFields.has(key)
      )
    ) {
      return errorResponse(
        "The request contains unsupported fields.",
        400
      );
    }

    if (
      typeof body.project_id !== "string" ||
      typeof body.title !== "string"
    ) {
      return errorResponse(
        "A valid project_id and gallery title are required.",
        400
      );
    }

    if (
      body.description !== undefined &&
      body.description !== null &&
      typeof body.description !== "string"
    ) {
      return errorResponse(
        "Gallery description must be text.",
        400
      );
    }

    if (
      body.slug !== undefined &&
      typeof body.slug !== "string"
    ) {
      return errorResponse(
        "Gallery slug must be text.",
        400
      );
    }

    if (
      body.status !== undefined &&
      typeof body.status !== "string"
    ) {
      return errorResponse("Invalid gallery status.", 400);
    }

    if (
      body.access_mode !== undefined &&
      typeof body.access_mode !== "string"
    ) {
      return errorResponse(
        "Invalid gallery access mode.",
        400
      );
    }

    const projectId = body.project_id.trim();
    const title = body.title.trim();

    const description =
      typeof body.description === "string"
        ? body.description.trim()
        : null;

    const requestedSlug =
      typeof body.slug === "string"
        ? body.slug.trim()
        : "";

    const status =
      body.status === undefined
        ? "draft"
        : body.status;

    const accessMode =
      body.access_mode === undefined
        ? "private"
        : body.access_mode;

    if (!UUID_REGEX.test(projectId)) {
      return errorResponse(
        "A valid project_id is required.",
        400
      );
    }

    if (!title) {
      return errorResponse(
        "Gallery title is required.",
        400
      );
    }

    if (title.length > 200) {
      return errorResponse(
        "Gallery title cannot exceed 200 characters.",
        400
      );
    }

    if (description && description.length > 5000) {
      return errorResponse(
        "Gallery description cannot exceed 5,000 characters.",
        400
      );
    }

    if (requestedSlug.length > 200) {
      return errorResponse(
        "Gallery slug cannot exceed 200 characters.",
        400
      );
    }

    if (
      !GALLERY_STATUSES.includes(status as GalleryStatus)
    ) {
      return errorResponse("Invalid gallery status.", 400);
    }

    if (!ACCESS_MODES.includes(accessMode as AccessMode)) {
      return errorResponse(
        "Invalid gallery access mode.",
        400
      );
    }

    const {
      data: project,
      error: projectError,
    } = await supabase
      .from("projects")
      .select("id, name, studio_id")
      .eq("id", projectId)
      .eq("studio_id", studioId)
      .maybeSingle();

    if (projectError) {
      console.error(
        "Gallery project lookup error:",
        projectError
      );

      return errorResponse(
        "Unable to validate the selected project.",
        500
      );
    }

    if (!project) {
      return errorResponse(
        "Selected project was not found in this studio.",
        400
      );
    }

    const baseSlug = createSlug(requestedSlug || title);

    let gallery: Record<string, unknown> | null = null;
    let insertError: { message: string; code?: string } | null =
      null;

    for (let attempt = 1; attempt <= 20; attempt++) {
      const candidateSlug =
        attempt === 1
          ? baseSlug
          : `${baseSlug}-${attempt}`;

      const {
        data: existingGallery,
        error: lookupError,
      } = await supabase
        .from("galleries")
        .select("id")
        .eq("studio_id", studioId)
        .eq("slug", candidateSlug)
        .maybeSingle();

      if (lookupError) {
        console.error(
          "Gallery slug lookup error:",
          lookupError
        );

        return errorResponse(
          "Unable to generate a gallery URL.",
          500
        );
      }

      if (existingGallery) {
        continue;
      }

      const now = new Date().toISOString();

      const {
        data,
        error: createError,
      } = await supabase
        .from("galleries")
        .insert({
          studio_id: studioId,
          project_id: projectId,
          title,
          slug: candidateSlug,
          description: description || null,
          status: status as GalleryStatus,
          access_mode: accessMode as AccessMode,
          created_by: user.id,
          published_at:
            status === "published" ? now : null,
          updated_at: now,
        })
        .select()
        .single();

      if (createError) {
        insertError = createError;

        if (createError.code === "23505") {
          continue;
        }

        console.error(
          "Gallery creation error:",
          createError
        );

        return errorResponse(
          "Unable to create gallery. Please check the gallery details and permissions.",
          500
        );
      }

      if (data) {
        gallery = data;
        break;
      }

      return errorResponse(
        "Gallery creation returned no data.",
        500
      );
    }

    if (!gallery) {
      console.error(
        "Gallery slug generation exhausted:",
        insertError?.message
      );

      return errorResponse(
        "Unable to generate a unique gallery URL. Please try again.",
        409
      );
    }

    try {
      await notifyGalleryCreated({
        studioId,
        galleryId: gallery.id as string,
        galleryTitle: title,
        projectId,
        projectName: project.name,
        createdBy: user.id,
      });
    } catch (notificationError) {
      console.error(
        "Gallery created notification failed:",
        notificationError
      );
    }

    return jsonResponse(
      {
        success: true,
        message: "Gallery created successfully.",
        gallery,
      },
      201
    );
  } catch (error) {
    console.error("Gallery creation API error:", error);

    return errorResponse(
      "Unable to create gallery. Please try again.",
      500
    );
  }
}
