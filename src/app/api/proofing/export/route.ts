
import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";

type ProofingStatus =
  | "pending"
  | "approved"
  | "revision_requested";

type AlbumFilter = "all" | "selected" | "not_selected";

type ProofingRow = {
  id: string;
  share_id: string;
  gallery_id: string;
  photo_id: string;
  status: ProofingStatus;
  revision_note: string | null;
  selected_for_album: boolean;
  created_at: string;
  updated_at: string;
};

type GalleryRow = {
  id: string;
  title: string;
};

type PhotoRow = {
  id: string;
  file_name: string;
};

type ShareRow = {
  id: string;
  recipient_name: string | null;
};

const VALID_STATUSES: ProofingStatus[] = [
  "pending",
  "approved",
  "revision_requested",
];

const VALID_ALBUM_FILTERS: AlbumFilter[] = [
  "all",
  "selected",
  "not_selected",
];

const ALLOWED_ROLES = ["owner", "admin", "photographer"];
const MAX_EXPORT_RECORDS = 5000;

function jsonError(message: string, status: number) {
  return NextResponse.json(
    {
      success: false,
      error: message,
    },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
      },
    }
  );
}

function validUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function sanitizeSearch(value: string | null) {
  if (!value) return "";

  return value
    .slice(0, 100)
    .replace(/[^\p{L}\p{N} _@.-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .slice(0, 80);
}

function csvCell(value: unknown) {
  let text =
    value === null || value === undefined
      ? ""
      : String(value);

  // Prevent spreadsheet formula injection.
  if (/^[\s]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

function csvRow(values: unknown[]) {
  return values.map(csvCell).join(",");
}

function safeFilename(value: string) {
  return (
    value
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 60) || "phototheory"
  );
}

export async function GET(request: NextRequest) {
  try {
    // 1. Authenticate the user.
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonError("Authentication required.", 401);
    }

    // 2. Validate query parameters.
    const params = request.nextUrl.searchParams;

    const studioId = params.get("studioId");
    const galleryId = params.get("galleryId");
    const requestedStatus = params.get("status") || "all";
    const requestedAlbum = params.get("album") || "all";
    const search = sanitizeSearch(params.get("search"));

    if (!studioId || !validUuid(studioId)) {
      return jsonError("A valid studio ID is required.", 400);
    }

    if (galleryId && !validUuid(galleryId)) {
      return jsonError("Invalid gallery ID.", 400);
    }

    if (
      requestedStatus !== "all" &&
      !VALID_STATUSES.includes(requestedStatus as ProofingStatus)
    ) {
      return jsonError("Invalid proofing status.", 400);
    }

    if (
      !VALID_ALBUM_FILTERS.includes(
        requestedAlbum as AlbumFilter
      )
    ) {
      return jsonError("Invalid album selection filter.", 400);
    }

    const albumFilter = requestedAlbum as AlbumFilter;

    // 3. Verify active membership and role.
    const {
      membership,
      error: membershipError,
    } = await lookupActiveStudioMembership(
      supabase,
      user.id,
      studioId
    );

    if (membershipError) {
      console.error(
        "Proofing export membership lookup failed:",
        membershipError
      );

      return jsonError(
        "Unable to verify studio access.",
        500
      );
    }

    if (!membership) {
      return jsonError("Studio access denied.", 403);
    }

    if (!ALLOWED_ROLES.includes(membership.role)) {
      return jsonError(
        "You are not authorized to export proofing decisions.",
        403
      );
    }

    // 4. Retrieve studio-scoped proofing records.
    const admin = createAdminClient();

    let proofingQuery = admin
      .from("gallery_photo_proofing")
      .select(
        `
          id,
          share_id,
          gallery_id,
          photo_id,
          status,
          revision_note,
          selected_for_album,
          created_at,
          updated_at
        `,
        { count: "exact" }
      )
      .eq("studio_id", studioId)
      .order("updated_at", { ascending: false })
      .range(0, MAX_EXPORT_RECORDS - 1);

    if (galleryId) {
      proofingQuery = proofingQuery.eq(
        "gallery_id",
        galleryId
      );
    }

    if (requestedStatus !== "all") {
      proofingQuery = proofingQuery.eq(
        "status",
        requestedStatus as ProofingStatus
      );
    }

    const {
      data: proofingData,
      error: proofingError,
      count,
    } = await proofingQuery;

    if (proofingError) {
      console.error(
        "Proofing export query failed:",
        proofingError
      );

      return jsonError(
        "Unable to retrieve proofing decisions.",
        500
      );
    }

    const proofingRows = (proofingData ?? []) as ProofingRow[];

    // 5. Collect related IDs.
    const galleryIds = [
      ...new Set(proofingRows.map((record) => record.gallery_id)),
    ];

    const photoIds = [
      ...new Set(proofingRows.map((record) => record.photo_id)),
    ];

    const shareIds = [
      ...new Set(proofingRows.map((record) => record.share_id)),
    ];

    // 6. Retrieve related records, scoped to this studio.
    let galleries: GalleryRow[] = [];
    let photos: PhotoRow[] = [];
    let shares: ShareRow[] = [];

    if (galleryIds.length > 0) {
      const { data, error } = await admin
        .from("galleries")
        .select("id, title")
        .eq("studio_id", studioId)
        .in("id", galleryIds);

      if (error) {
        console.error("Proofing export gallery lookup failed:", error);
        return jsonError("Unable to retrieve gallery details.", 500);
      }

      galleries = (data ?? []) as GalleryRow[];
    }

    if (photoIds.length > 0) {
      const { data, error } = await admin
        .from("photos")
        .select("id, file_name")
        .eq("studio_id", studioId)
        .in("id", photoIds);

      if (error) {
        console.error("Proofing export photo lookup failed:", error);
        return jsonError("Unable to retrieve photo details.", 500);
      }

      photos = (data ?? []) as PhotoRow[];
    }

    if (shareIds.length > 0) {
      const { data, error } = await admin
        .from("gallery_shares")
        .select("id, recipient_name")
        .eq("studio_id", studioId)
        .in("id", shareIds);

      if (error) {
        console.error("Proofing export share lookup failed:", error);
        return jsonError("Unable to retrieve client details.", 500);
      }

      shares = (data ?? []) as ShareRow[];
    }

    // 7. Build lookup maps.
    const galleryMap = new Map(
      galleries.map((gallery) => [gallery.id, gallery])
    );

    const photoMap = new Map(
      photos.map((photo) => [photo.id, photo])
    );

    const shareMap = new Map(
      shares.map((share) => [share.id, share])
    );

    // 8. Combine records.
    const records = proofingRows
      .map((record) => {
        const gallery = galleryMap.get(record.gallery_id);
        const photo = photoMap.get(record.photo_id);
        const share = shareMap.get(record.share_id);

        if (!gallery || !photo || !share) {
          return null;
        }

        return {
          galleryTitle: gallery.title,
          photoFileName: photo.file_name,
          recipientName: share.recipient_name,
          status: record.status,
          revisionNote: record.revision_note,
          selectedForAlbum: record.selected_for_album,
          createdAt: record.created_at,
          updatedAt: record.updated_at,
        };
      })
      .filter((record) => record !== null)
      // 9. Apply album selection filter.
      .filter((record) => {
        if (albumFilter === "selected") {
          return record.selectedForAlbum;
        }

        if (albumFilter === "not_selected") {
          return !record.selectedForAlbum;
        }

        return true;
      })
      // 10. Apply search.
      .filter((record) => {
        if (!search) return true;

        const searchableText = [
          record.galleryTitle,
          record.photoFileName,
          record.recipientName ?? "",
          record.revisionNote ?? "",
        ]
          .join(" ")
          .toLowerCase();

        return searchableText.includes(search);
      });

    // 11. Generate CSV content.
    const headers = [
      "Gallery",
      "Photo filename",
      "Client",
      "Decision status",
      "Revision note",
      "Selected for album",
      "Decision recorded",
      "Last updated",
    ];

    const csvRows = records.map((record) =>
      csvRow([
        record.galleryTitle,
        record.photoFileName,
        record.recipientName || "Gallery visitor",
        record.status,
        record.revisionNote,
        record.selectedForAlbum ? "Yes" : "No",
        record.createdAt,
        record.updatedAt,
      ])
    );

    const csvContent =
      "\uFEFF" +
      [csvRow(headers), ...csvRows].join("\r\n");

    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-");

    const filename =
      `phototheory-proofing-${safeFilename(
        galleryId || "all-galleries"
      )}-${timestamp}.csv`;

    const truncated = (count ?? 0) > MAX_EXPORT_RECORDS;

    // 12. Return downloadable CSV.
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        "X-Export-Count": String(records.length),
        "X-Export-Truncated": String(truncated),
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("Proofing CSV export error:", error);

    return jsonError(
      "An unexpected error occurred while exporting proofing decisions.",
      500
    );
  }
}
