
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

type GalleryRow = {
  id: string;
  title: string;
};

type PhotoRow = {
  id: string;
  file_name: string;
  thumbnail_key: string | null;
};

type ShareRow = {
  id: string;
  recipient_name: string | null;
};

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

const MAX_RECORDS = 5000;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const THUMBNAIL_BUCKET = "photo-thumbnails";
const THUMBNAIL_URL_EXPIRY_SECONDS = 300;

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

function validUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function parsePositiveInteger(
  value: string | null,
  fallback: number,
  maximum: number
) {
  if (!value) return fallback;

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, maximum);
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

export async function GET(request: NextRequest) {
  try {
    // 1. Authenticate the user.
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse(
        {
          success: false,
          error: "Authentication required.",
        },
        401
      );
    }

    // 2. Read and validate query parameters.
    const params = request.nextUrl.searchParams;

    const studioId = params.get("studioId");
    const galleryId = params.get("galleryId");
    const requestedStatus = params.get("status");
    const requestedAlbumFilter = params.get("album");
    const search = sanitizeSearch(params.get("search"));

    if (!studioId || !validUuid(studioId)) {
      return jsonResponse(
        {
          success: false,
          error: "A valid studio ID is required.",
        },
        400
      );
    }

    if (galleryId && !validUuid(galleryId)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid gallery ID.",
        },
        400
      );
    }

    if (
      requestedStatus &&
      requestedStatus !== "all" &&
      !VALID_STATUSES.includes(requestedStatus as ProofingStatus)
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid proofing status.",
        },
        400
      );
    }

    if (
      requestedAlbumFilter &&
      !VALID_ALBUM_FILTERS.includes(
        requestedAlbumFilter as AlbumFilter
      )
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid album selection filter.",
        },
        400
      );
    }

    const albumFilter =
      (requestedAlbumFilter as AlbumFilter | null) || "all";

    const page = parsePositiveInteger(
      params.get("page"),
      1,
      100000
    );

    const pageSize = parsePositiveInteger(
      params.get("pageSize"),
      DEFAULT_PAGE_SIZE,
      MAX_PAGE_SIZE
    );

    // 3. Verify active studio membership.
    const { membership, error: membershipError } =
      await lookupActiveStudioMembership(
        supabase,
        user.id,
        studioId
      );

    if (membershipError) {
      console.error(
        "Proofing membership lookup failed:",
        membershipError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to verify studio access.",
        },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        {
          success: false,
          error: "Studio access denied.",
        },
        403
      );
    }

    if (!ALLOWED_ROLES.includes(membership.role)) {
      return jsonResponse(
        {
          success: false,
          error: "You are not authorized to view proofing decisions.",
        },
        403
      );
    }

    // 4. Use the admin client only after authorization.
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
      .range(0, MAX_RECORDS - 1);

    if (galleryId) {
      proofingQuery = proofingQuery.eq(
        "gallery_id",
        galleryId
      );
    }

    const {
      data: proofingData,
      error: proofingError,
      count,
    } = await proofingQuery;

    if (proofingError) {
      console.error(
        "Proofing records retrieval failed:",
        proofingError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to retrieve proofing decisions.",
        },
        500
      );
    }

    const proofingRows = (proofingData ?? []) as ProofingRow[];

    // 5. Collect related IDs.
    const galleryIds = [
      ...new Set(proofingRows.map((row) => row.gallery_id)),
    ];

    const photoIds = [
      ...new Set(proofingRows.map((row) => row.photo_id)),
    ];

    const shareIds = [
      ...new Set(proofingRows.map((row) => row.share_id)),
    ];

    // 6. Retrieve related records independently.
    const [
      galleriesResult,
      photosResult,
      sharesResult,
      optionsResult,
    ] = await Promise.all([
      galleryIds.length
        ? admin
            .from("galleries")
            .select("id, title")
            .eq("studio_id", studioId)
            .in("id", galleryIds)
        : Promise.resolve({ data: [], error: null }),

      photoIds.length
        ? admin
            .from("photos")
            .select("id, file_name, thumbnail_key")
            .eq("studio_id", studioId)
            .in("id", photoIds)
        : Promise.resolve({ data: [], error: null }),

      shareIds.length
        ? admin
            .from("gallery_shares")
            .select("id, recipient_name")
            .eq("studio_id", studioId)
            .in("id", shareIds)
        : Promise.resolve({ data: [], error: null }),

      admin
        .from("galleries")
        .select("id, title")
        .eq("studio_id", studioId)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    if (
      galleriesResult.error ||
      photosResult.error ||
      sharesResult.error ||
      optionsResult.error
    ) {
      console.error("Proofing related data lookup failed:", {
        galleries: galleriesResult.error,
        photos: photosResult.error,
        shares: sharesResult.error,
        options: optionsResult.error,
      });

      return jsonResponse(
        {
          success: false,
          error: "Unable to retrieve proofing details.",
        },
        500
      );
    }

    const galleries = (galleriesResult.data ?? []) as GalleryRow[];
    const photos = (photosResult.data ?? []) as PhotoRow[];
    const shares = (sharesResult.data ?? []) as ShareRow[];
    const galleryOptions = (optionsResult.data ?? []) as GalleryRow[];

    const galleryMap = new Map(
      galleries.map((gallery) => [gallery.id, gallery])
    );

    const photoMap = new Map(
      photos.map((photo) => [photo.id, photo])
    );

    const shareMap = new Map(
      shares.map((share) => [share.id, share])
    );

    // 7. Build safe dashboard records.
    const allRecords = proofingRows
      .map((record) => {
        const gallery = galleryMap.get(record.gallery_id);
        const photo = photoMap.get(record.photo_id);
        const share = shareMap.get(record.share_id);

        if (!gallery || !photo || !share) {
          return null;
        }

        return {
          id: record.id,
          galleryId: record.gallery_id,
          galleryTitle: gallery.title,
          photoId: record.photo_id,
          photoFileName: photo.file_name,
          thumbnailKey: photo.thumbnail_key,
          recipientName: share.recipient_name,
          status: record.status,
          revisionNote: record.revision_note,
          selectedForAlbum: record.selected_for_album,
          createdAt: record.created_at,
          updatedAt: record.updated_at,
        };
      })
      .filter((record) => record !== null);

    // 8. Calculate summary before applying filters.
    const summary = {
      total: allRecords.length,

      pending: allRecords.filter(
        (record) => record.status === "pending"
      ).length,

      approved: allRecords.filter(
        (record) => record.status === "approved"
      ).length,

      revisionRequested: allRecords.filter(
        (record) => record.status === "revision_requested"
      ).length,

      selectedForAlbum: allRecords.filter(
        (record) => record.selectedForAlbum
      ).length,

      notSelectedForAlbum: allRecords.filter(
        (record) => !record.selectedForAlbum
      ).length,
    };

    // 9. Apply the status filter.
    const statusFilteredRecords =
      requestedStatus && requestedStatus !== "all"
        ? allRecords.filter(
            (record) => record.status === requestedStatus
          )
        : allRecords;

    // 10. Apply the album selection filter.
    const albumFilteredRecords =
      albumFilter === "selected"
        ? statusFilteredRecords.filter(
            (record) => record.selectedForAlbum
          )
        : albumFilter === "not_selected"
          ? statusFilteredRecords.filter(
              (record) => !record.selectedForAlbum
            )
          : statusFilteredRecords;

    // 11. Apply search.
    const filteredRecords = search
      ? albumFilteredRecords.filter((record) => {
          const searchableText = [
            record.galleryTitle,
            record.photoFileName,
            record.recipientName ?? "",
            record.revisionNote ?? "",
          ]
            .join(" ")
            .toLowerCase();

          return searchableText.includes(search);
        })
      : albumFilteredRecords;

    // 12. Paginate.
    const totalMatches = filteredRecords.length;

    const totalPages = Math.max(
      1,
      Math.ceil(totalMatches / pageSize)
    );

    const safePage = Math.min(page, totalPages);
    const from = (safePage - 1) * pageSize;

    const paginatedRecords = filteredRecords.slice(
      from,
      from + pageSize
    );

    // 13. Generate short-lived signed thumbnail URLs
    // only for records on the current page.
    const thumbnailEntries = await Promise.all(
      paginatedRecords.map(async (record) => {
        if (!record.thumbnailKey) {
          return [record.photoId, null] as const;
        }

        const { data, error } = await admin.storage
          .from(THUMBNAIL_BUCKET)
          .createSignedUrl(
            record.thumbnailKey,
            THUMBNAIL_URL_EXPIRY_SECONDS
          );

        if (error) {
          console.error(
            "Proofing thumbnail signing failed:",
            {
              photoId: record.photoId,
              error,
            }
          );

          return [record.photoId, null] as const;
        }

        return [
          record.photoId,
          data?.signedUrl ?? null,
        ] as const;
      })
    );

    const thumbnailMap = new Map(thumbnailEntries);

    // 14. Return dashboard response without storage keys.
    const safeRecords = paginatedRecords.map(
      ({ thumbnailKey, ...record }) => ({
        ...record,
        thumbnailUrl: thumbnailMap.get(record.photoId) ?? null,
      })
    );

    return jsonResponse({
      success: true,
      proofing: safeRecords,
      summary,

      galleries: galleryOptions.map((gallery) => ({
        id: gallery.id,
        title: gallery.title,
      })),

      pagination: {
        page: safePage,
        pageSize,
        total: totalMatches,
        totalPages,
      },

      truncated: (count ?? 0) > MAX_RECORDS,
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("Proofing dashboard API error:", error);

    return jsonResponse(
      {
        success: false,
        error:
          "An unexpected error occurred while loading proofing decisions.",
      },
      500
    );
  }
}
