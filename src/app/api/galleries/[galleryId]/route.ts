
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

async function authorizeGallery(
  galleryId: string,
  allowedRoles: string[]
) {
  if (!UUID_REGEX.test(galleryId)) {
    return {
      error: jsonResponse(
        { success: false, error: "Invalid gallery ID." },
        400
      ),
    };
  }

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: jsonResponse(
        { success: false, error: "Authentication required." },
        401
      ),
    };
  }

  const { data: gallery, error: galleryError } = await supabase
    .from("galleries")
    .select("id, studio_id, title, status, published_at")
    .eq("id", galleryId)
    .maybeSingle();

  if (galleryError) {
    console.error("Gallery lookup failed:", galleryError);

    return {
      error: jsonResponse(
        { success: false, error: "Unable to retrieve gallery." },
        500
      ),
    };
  }

  if (!gallery) {
    return {
      error: jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      ),
    };
  }

  const { data: membership, error: membershipError } =
    await supabase
      .from("studio_members")
      .select("role, status")
      .eq("studio_id", gallery.studio_id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

  if (membershipError) {
    console.error("Gallery studio membership lookup failed:", membershipError);
    return {
      error: jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      ),
    };
  }

  if (!membership) {
    return {
      error: jsonResponse(
        { success: false, error: "Studio access denied." },
        403
      ),
    };
  }

  if (!allowedRoles.includes(membership.role)) {
    return {
      error: jsonResponse(
        { success: false, error: "You are not authorized to perform this action." },
        403
      ),
    };
  }

  return {
    supabase,
    user,
    gallery,
    role: membership.role,
  };
}

// PATCH: Update gallery details.
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;

    const access = await authorizeGallery(
      galleryId,
      ["owner", "admin", "photographer"]
    );

    if ("error" in access) return access.error;

    if (access.gallery.status === "archived") {
      return jsonResponse(
        {
          success: false,
          error: "Archived galleries cannot be edited.",
        },
        409
      );
    }

    const body = await parsePublicJsonBody(request, 32 * 1024);

    if (!body) {
      return jsonResponse(
        { success: false, error: "Invalid or oversized JSON request." },
        400
      );
    }

    const updates: Record<string, unknown> = {};

    if ("title" in body) {
      if (typeof body.title !== "string" || !body.title.trim()) {
        return jsonResponse(
          { success: false, error: "A valid gallery title is required." },
          400
        );
      }

      const title = body.title.trim();

      if (title.length > 200) {
        return jsonResponse(
          { success: false, error: "Gallery title cannot exceed 200 characters." },
          400
        );
      }

      updates.title = title;
    }

    if ("description" in body) {
      if (
        body.description !== null &&
        typeof body.description !== "string"
      ) {
        return jsonResponse(
          { success: false, error: "Invalid gallery description." },
          400
        );
      }

      const description =
        typeof body.description === "string"
          ? body.description.trim()
          : "";

      if (description.length > 5000) {
        return jsonResponse(
          { success: false, error: "Description cannot exceed 5,000 characters." },
          400
        );
      }

      updates.description = description || null;
    }

    if ("slug" in body) {
      if (typeof body.slug !== "string" || !body.slug.trim()) {
        return jsonResponse(
          { success: false, error: "A valid gallery slug is required." },
          400
        );
      }

      if (body.slug.trim().length > 200) {
        return jsonResponse(
          { success: false, error: "Gallery slug cannot exceed 200 characters." },
          400
        );
      }

      const slug = createSlug(body.slug);

      const { data: existing, error: slugError } =
        await access.supabase
          .from("galleries")
          .select("id")
          .eq("studio_id", access.gallery.studio_id)
          .eq("slug", slug)
          .neq("id", galleryId)
          .maybeSingle();

      if (slugError) {
        console.error("Gallery slug lookup failed:", slugError);

        return jsonResponse(
          { success: false, error: "Unable to validate gallery URL." },
          500
        );
      }

      if (existing) {
        return jsonResponse(
          { success: false, error: "That gallery URL is already in use." },
          409
        );
      }

      updates.slug = slug;
    }

    if ("status" in body) {
      if (
        typeof body.status !== "string" ||
        !GALLERY_STATUSES.includes(body.status as GalleryStatus)
      ) {
        return jsonResponse(
          { success: false, error: "Invalid gallery status." },
          400
        );
      }

      if (body.status === "archived") {
        return jsonResponse(
          {
            success: false,
            error: "Use the archive action to archive a gallery.",
          },
          400
        );
      }

      updates.status = body.status;

      if (body.status === "published") {
        updates.published_at =
          access.gallery.status === "published" &&
          access.gallery.published_at
            ? access.gallery.published_at
            : new Date().toISOString();
      } else {
        updates.published_at = null;
      }
    }

    if ("access_mode" in body) {
      if (
        typeof body.access_mode !== "string" ||
        !ACCESS_MODES.includes(body.access_mode as AccessMode)
      ) {
        return jsonResponse(
          { success: false, error: "Invalid gallery access mode." },
          400
        );
      }

      updates.access_mode = body.access_mode;
    }

    if (Object.keys(updates).length === 0) {
      return jsonResponse(
        { success: false, error: "No valid gallery updates were provided." },
        400
      );
    }

    updates.updated_at = new Date().toISOString();

    const { data: updatedGallery, error: updateError } =
      await access.supabase
        .from("galleries")
        .update(updates)
        .eq("id", galleryId)
        .eq("studio_id", access.gallery.studio_id)
        .select()
        .single();

    if (updateError || !updatedGallery) {
      console.error("Gallery update failed:", updateError);

      return jsonResponse(
        { success: false, error: "Unable to update gallery." },
        500
      );
    }

    return jsonResponse({
      success: true,
      message: "Gallery updated successfully.",
      gallery: updatedGallery,
    });
  } catch (error) {
    console.error("Gallery update API error:", error);

    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}

// DELETE: Archive gallery without deleting original photos.
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;

    const access = await authorizeGallery(
      galleryId,
      ["owner", "admin"]
    );

    if ("error" in access) return access.error;

    if (access.gallery.status === "archived") {
      return jsonResponse({
        success: true,
        message: "Gallery is already archived.",
        galleryId,
      });
    }

    const { data: archivedGallery, error } =
      await access.supabase
        .from("galleries")
        .update({
          status: "archived",
          updated_at: new Date().toISOString(),
        })
        .eq("id", galleryId)
        .eq("studio_id", access.gallery.studio_id)
        .select("id, title, status")
        .single();

    if (error || !archivedGallery) {
      console.error("Gallery archive failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to archive gallery." },
        500
      );
    }

    return jsonResponse({
      success: true,
      message: "Gallery archived successfully. Its photos and original files were preserved.",
      gallery: archivedGallery,
    });
  } catch (error) {
    console.error("Gallery archive API error:", error);

    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}
