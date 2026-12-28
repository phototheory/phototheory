
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_SIZE,
  processImage,
  readMultipartFormData,
} from "@/lib/supabase/storage";
import {
  lookupActiveStudioMembership,
  hasStudioRole,
} from "@/lib/auth/studio-membership";


const UPLOAD_ROLES = ["owner", "admin", "photographer"];
const MAX_UPLOAD_REQUEST_SIZE = MAX_IMAGE_SIZE + 1024 * 1024;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const supabase = await createClient();

  // 1. Authenticate user
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse("Authentication required.", 401);
  }

  // 2. Read the multipart body with a hard request-size cap.
  const parsedForm = await readMultipartFormData(
    request,
    MAX_UPLOAD_REQUEST_SIZE
  );

  if (!parsedForm.ok) {
    return parsedForm.reason === "too_large"
      ? errorResponse("Upload request exceeds the 25 MB file limit.", 413)
      : errorResponse("Invalid multipart upload request.", 400);
  }

  const formData = parsedForm.formData;

  const studioId = formData.get("studioId");
  const galleryId = formData.get("galleryId");
  const file = formData.get("file");

  if (
    typeof studioId !== "string" ||
    typeof galleryId !== "string" ||
    !(file instanceof File)
  ) {
    return errorResponse(
      "studioId, galleryId and file are required.",
      400
    );
  }

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(studioId) || !uuidPattern.test(galleryId)) {
    return errorResponse("Invalid studio or gallery ID.", 400);
  }

  if (file.size <= 0 || file.size > MAX_IMAGE_SIZE) {
    return errorResponse("Image must be between 1 byte and 25 MB.", 400);
  }

  if (
    !ALLOWED_IMAGE_TYPES.includes(
      file.type as (typeof ALLOWED_IMAGE_TYPES)[number]
    )
  ) {
    return errorResponse("Only JPEG, PNG and WebP images are supported.", 415);
  }

  // 3. Verify active studio membership and upload role
  const { membership, error: membershipError } =
    await lookupActiveStudioMembership(supabase, user.id, studioId);

  if (membershipError) {
    console.error("Photo upload membership lookup failed:", membershipError);
    return errorResponse("Unable to verify studio access.", 500);
  }

  if (!hasStudioRole(membership, user.id, studioId, UPLOAD_ROLES)) {
    return errorResponse("You cannot upload photos to this studio.", 403);
  }

  // 4. Verify gallery belongs to the selected studio
  const { data: gallery, error: galleryError } = await supabase
    .from("galleries")
    .select("id, studio_id, status")
    .eq("id", galleryId)
    .eq("studio_id", studioId)
    .maybeSingle();

  if (galleryError) {
    console.error("Photo upload gallery lookup failed:", galleryError);
    return errorResponse("Unable to verify gallery access.", 500);
  }

  if (!gallery) {
    return errorResponse("Gallery not found or access denied.", 404);
  }

  if (gallery.status === "archived") {
    return errorResponse("Archived galleries cannot receive uploads.", 409);
  }

  // 5. Validate the actual image contents and generate derivatives
  const input = Buffer.from(await file.arrayBuffer());

  let processed;

  try {
    processed = await processImage(input, file.type);
  } catch {
    return errorResponse("The uploaded file is not a valid supported image.", 400);
  }

  // 6. Use a generated filename, never the user-provided filename
  const photoId = randomUUID();
  const fileId = randomUUID();

  const extension =
    file.type === "image/jpeg"
      ? "jpg"
      : file.type === "image/png"
        ? "png"
        : "webp";

  const basePath = `${studioId}/${galleryId}`;

  const originalKey = `${basePath}/${fileId}.${extension}`;
  const previewKey = `${basePath}/${fileId}.webp`;
  const thumbnailKey = `${basePath}/${fileId}.webp`;

  const uploadedFiles: {
    bucket: string;
    key: string;
  }[] = [];

  async function cleanup() {
    const buckets = [
      "photo-originals",
      "photo-previews",
      "photo-thumbnails",
    ];

    await Promise.all(
      buckets.map(async (bucket) => {
        const keys = uploadedFiles
          .filter((item) => item.bucket === bucket)
          .map((item) => item.key);

        if (keys.length > 0) {
          await supabase.storage.from(bucket).remove(keys);
        }
      })
    );
  }

  try {
    // 7. Upload original
    const originalUpload = await supabase.storage
      .from("photo-originals")
      .upload(originalKey, input, {
        contentType: file.type,
        upsert: false,
      });

    if (originalUpload.error) {
      throw new Error("Original image upload failed.");
    }

    uploadedFiles.push({
      bucket: "photo-originals",
      key: originalKey,
    });

    // 8. Upload preview
    const previewUpload = await supabase.storage
      .from("photo-previews")
      .upload(previewKey, processed.preview, {
        contentType: "image/webp",
        upsert: false,
      });

    if (previewUpload.error) {
      throw new Error("Preview upload failed.");
    }

    uploadedFiles.push({
      bucket: "photo-previews",
      key: previewKey,
    });

    // 9. Upload thumbnail
    const thumbnailUpload = await supabase.storage
      .from("photo-thumbnails")
      .upload(thumbnailKey, processed.thumbnail, {
        contentType: "image/webp",
        upsert: false,
      });

    if (thumbnailUpload.error) {
      throw new Error("Thumbnail upload failed.");
    }

    uploadedFiles.push({
      bucket: "photo-thumbnails",
      key: thumbnailKey,
    });

    // 10. Insert photo record
    const { data: photo, error: databaseError } = await supabase
      .from("photos")
      .insert({
        id: photoId,
        studio_id: studioId,
        gallery_id: galleryId,
        file_name: file.name.slice(0, 255),
        media_type: "image",
        storage_key: originalKey,
        preview_key: previewKey,
        thumbnail_key: thumbnailKey,
        mime_type: file.type,
        file_size_bytes: input.length,
        width: processed.width,
        height: processed.height,
        processing_status: "ready",
        sort_order: 0,
        metadata: {
          original_format: extension,
          preview_format: "webp",
          thumbnail_format: "webp",
        },
        uploaded_by: user.id,
      })
      .select("id, file_name, media_type, processing_status, width, height")
      .single();

    if (databaseError || !photo) {
      throw new Error("Photo database insertion failed.");
    }

    return NextResponse.json(
      {
        success: true,
        photo,
      },
      { status: 201 }
    );
  } catch (error) {
    await cleanup();

    console.error("Photo upload failed:", error);

    return errorResponse(
      "Photo upload failed. No completed photo record was created.",
      500
    );
  }
}
