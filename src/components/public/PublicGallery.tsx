
"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

type Photo = {
  id: string;
  fileName: string;
  mediaType: string;
  width: number | null;
  height: number | null;
  previewUrl: string | null;
  thumbnailUrl: string | null;
};

type GalleryData = {
  id: string;
  title: string;
  photoCount: number;
  photos: Photo[];
};

type Permissions = {
  allowDownload: boolean;
  allowFavorites: boolean;
  allowComments: boolean;
  allowProofing: boolean;
};

type ProofingStatus = "pending" | "approved" | "revision_requested";

type ProofingRecord = {
  id: string;
  photoId: string;
  status: ProofingStatus;
  revisionNote: string | null;
  selectedForAlbum: boolean;
  createdAt: string;
  updatedAt: string;
};

type ProofingUpdate = {
  status?: ProofingStatus;
  revisionNote?: string;
  selectedForAlbum?: boolean;
};

type ApiResult = {
  success: boolean;
  error?: string;
  passwordRequired?: boolean;
  gallery?: GalleryData;
  permissions?: Permissions;
  comments?: GalleryComment[];
  hasMore?: boolean;
};

type GalleryComment = {
  id: string;
  photo_id: string;
  display_name: string;
  comment: string;
  created_at: string;
};

type Props = {
  token: string;
};

async function requestGallery(apiUrl: string) {
  const response = await fetch(apiUrl, {
    method: "GET",
    cache: "no-store",
  });

  const result: ApiResult = await response.json();
  return { response, result };
}

async function requestFavoriteIds(
  favoritesUrl: string
): Promise<string[]> {
  const response = await fetch(favoritesUrl, {
    method: "GET",
    cache: "no-store",
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(result.error || "Unable to load favorites.");
  }

  return Array.isArray(result.favorites) ? result.favorites : [];
}

async function requestCommentPage(
  commentsUrl: string,
  photoId: string,
  page: number
): Promise<{ comments: GalleryComment[]; hasMore: boolean }> {
  const response = await fetch(
    `${commentsUrl}?photoId=${encodeURIComponent(photoId)}&page=${page}`,
    { method: "GET", cache: "no-store" }
  );

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(result.error || "Unable to load comments.");
  }

  return {
    comments: Array.isArray(result.comments)
      ? (result.comments as GalleryComment[])
      : [],
    hasMore: result.hasMore === true,
  };
}

function proofingStatusLabel(status: ProofingStatus) {
  switch (status) {
    case "approved":
      return "APPROVED";
    case "revision_requested":
      return "REVISION REQUESTED";
    default:
      return "AWAITING REVIEW";
  }
}

export default function PublicGallery({ token }: Props) {
  const [gallery, setGallery] = useState<GalleryData | null>(null);
  const [permissions, setPermissions] = useState<Permissions | null>(null);

  const [password, setPassword] = useState("");
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState("");

  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);

  // Favorites
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [favoriteBusyIds, setFavoriteBusyIds] = useState<string[]>([]);
  const [favoritesError, setFavoritesError] = useState("");

  // Photo proofing
  const [proofingRecords, setProofingRecords] = useState<
    Record<string, ProofingRecord>
  >({});
  const [proofingLoading, setProofingLoading] = useState(false);
  const [proofingError, setProofingError] = useState("");
  const [proofingBusyIds, setProofingBusyIds] = useState<string[]>([]);
  const [revisionNoteDraft, setRevisionNoteDraft] = useState("");

  // Comments
  const [comments, setComments] = useState<GalleryComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsLoadingMore, setCommentsLoadingMore] = useState(false);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [commentsPage, setCommentsPage] = useState(0);
  const [commentsError, setCommentsError] = useState("");
  const [commentName, setCommentName] = useState("");
  const [commentText, setCommentText] = useState("");
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [deletingCommentIds, setDeletingCommentIds] = useState<string[]>([]);

  // Media refresh
  const [mediaRefreshError, setMediaRefreshError] = useState("");

  const apiUrl = `/api/public/shares/${encodeURIComponent(token)}`;
  const favoritesUrl = `${apiUrl}/favorites`;
  const commentsUrl = `${apiUrl}/comments`;
  const proofingUrl = `${apiUrl}/proofing`;

  const galleryViewRecordedRef = useRef(false);
  const galleryViewPendingRef = useRef(false);
  const photoViewsRecordedRef = useRef(new Set<string>());
  const photoViewsPendingRef = useRef(new Set<string>());
  const commentsRequestIdRef = useRef(0);
  const proofingRequestIdRef = useRef(0);
  const galleryMediaRefreshPromiseRef =
    useRef<Promise<GalleryData | null> | null>(null);
  const lastGalleryMediaRefreshAtRef = useRef(0);

  const recordActivity = useCallback(
    async (
      activityType: "gallery_view" | "photo_view",
      photoId?: string
    ): Promise<boolean> => {
      try {
        const response = await fetch(`${apiUrl}/activity`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({
            activityType,
            ...(photoId ? { photoId } : {}),
          }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          console.error(
            "Gallery activity was not recorded:",
            result.error
          );
          return false;
        }

        return true;
      } catch (activityError) {
        console.error(
          "Gallery activity request failed:",
          activityError
        );
        return false;
      }
    },
    [apiUrl]
  );

  const recordGalleryView = useCallback(async () => {
    if (
      galleryViewRecordedRef.current ||
      galleryViewPendingRef.current
    ) {
      return;
    }

    galleryViewPendingRef.current = true;

    const recorded = await recordActivity("gallery_view");

    if (recorded) {
      galleryViewRecordedRef.current = true;
    }

    galleryViewPendingRef.current = false;
  }, [recordActivity]);

  const openPhoto = useCallback(
    async (photo: Photo) => {
      commentsRequestIdRef.current += 1;
      setSelectedPhoto(photo);
      setComments([]);
      setCommentsPage(0);
      setCommentsHasMore(false);
      setCommentsError("");
      setCommentsLoading(permissions?.allowComments === true);
      setCommentsLoadingMore(false);

      const existingProofing = proofingRecords[photo.id];
      setRevisionNoteDraft(existingProofing?.revisionNote ?? "");

      if (
        photoViewsRecordedRef.current.has(photo.id) ||
        photoViewsPendingRef.current.has(photo.id)
      ) {
        return;
      }

      photoViewsPendingRef.current.add(photo.id);

      const recorded = await recordActivity("photo_view", photo.id);

      photoViewsPendingRef.current.delete(photo.id);

      if (recorded) {
        photoViewsRecordedRef.current.add(photo.id);
      }
    },
    [permissions, recordActivity, proofingRecords]
  );

  const loadGallery = useCallback(async () => {
    try {
      const { response, result } = await requestGallery(apiUrl);

      setError("");

      if (response.status === 423 && result.passwordRequired) {
        setPasswordRequired(true);
        setGallery(null);
        setPermissions(null);
        setFavoriteIds([]);
        setProofingRecords({});
        return;
      }

      if (!response.ok || !result.success || !result.gallery) {
        setError(result.error || "Unable to open this gallery.");
        return;
      }

      setPasswordRequired(false);
      setGallery(result.gallery);
      setPermissions(result.permissions ?? null);

      void recordGalleryView();
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [apiUrl, recordGalleryView]);

  // Initial gallery load.
  useEffect(() => {
    let active = true;

    requestGallery(apiUrl)
      .then(({ response, result }) => {
        if (!active) return;

        setError("");

        if (response.status === 423 && result.passwordRequired) {
          setPasswordRequired(true);
          setGallery(null);
          setPermissions(null);
          setFavoriteIds([]);
          setProofingRecords({});
          return;
        }

        if (!response.ok || !result.success || !result.gallery) {
          setError(result.error || "Unable to open this gallery.");
          return;
        }

        setPasswordRequired(false);
        setGallery(result.gallery);
        setPermissions(result.permissions ?? null);

        void recordGalleryView();
      })
      .catch(() => {
        if (active) {
          setError("Unable to connect. Please try again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [apiUrl, recordGalleryView]);

  // Load favorites for this visitor.
  useEffect(() => {
    if (!gallery || !permissions?.allowFavorites) return;

    let active = true;

    requestFavoriteIds(favoritesUrl)
      .then((ids) => {
        if (!active) return;
        setFavoritesError("");
        setFavoriteIds(ids);
      })
      .catch((err) => {
        if (!active) return;

        setFavoritesError(
          err instanceof Error
            ? err.message
            : "Unable to load favorites."
        );
      });

    return () => {
      active = false;
    };
  }, [favoritesUrl, gallery, permissions]);

  // Load proofing decisions belonging to this visitor.
  useEffect(() => {
    if (!gallery || !permissions?.allowProofing) {
      setProofingRecords({});
      setProofingError("");
      setProofingLoading(false);
      return;
    }

    let active = true;
    const requestId = ++proofingRequestIdRef.current;

    setProofingLoading(true);
    setProofingError("");

    fetch(proofingUrl, {
      method: "GET",
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Unable to load photo proofing."
          );
        }

        return result;
      })
      .then((result) => {
        if (!active || requestId !== proofingRequestIdRef.current) {
          return;
        }

        const records: Record<string, ProofingRecord> = {};

        if (Array.isArray(result.proofing)) {
          for (const item of result.proofing) {
            if (
              item &&
              typeof item.photoId === "string" &&
              ["pending", "approved", "revision_requested"].includes(
                item.status
              )
            ) {
              records[item.photoId] = item as ProofingRecord;
            }
          }
        }

        setProofingRecords(records);
      })
      .catch((err) => {
        if (!active || requestId !== proofingRequestIdRef.current) {
          return;
        }

        setProofingError(
          err instanceof Error
            ? err.message
            : "Unable to load photo proofing."
        );
      })
      .finally(() => {
        if (active && requestId === proofingRequestIdRef.current) {
          setProofingLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [gallery?.id, permissions?.allowProofing, proofingUrl]);

  // Keep the revision note synchronized when the selected photo changes.
  useEffect(() => {
    if (!selectedPhoto) {
      setRevisionNoteDraft("");
      return;
    }

    setRevisionNoteDraft(
      proofingRecords[selectedPhoto.id]?.revisionNote ?? ""
    );
  }, [selectedPhoto?.id, proofingRecords]);

  // Refresh signed gallery media URLs when necessary.
  const refreshGalleryMedia = useCallback(
    async (force = false): Promise<GalleryData | null> => {
      if (galleryMediaRefreshPromiseRef.current) {
        return galleryMediaRefreshPromiseRef.current;
      }

      const now = Date.now();

      if (
        !force &&
        now - lastGalleryMediaRefreshAtRef.current < 10_000
      ) {
        setMediaRefreshError(
          "A photo preview is still unavailable. Try refreshing again."
        );
        return null;
      }

      lastGalleryMediaRefreshAtRef.current = now;

      const refreshRequest = (async (): Promise<GalleryData | null> => {
        try {
          const { response, result } = await requestGallery(apiUrl);

          if (response.status === 423 && result.passwordRequired) {
            setPasswordRequired(true);
            setGallery(null);
            setPermissions(null);
            setFavoriteIds([]);
            setProofingRecords({});
            setSelectedPhoto(null);
            setMediaRefreshError("");

            commentsRequestIdRef.current += 1;
            setComments([]);
            setCommentsLoading(false);
            setCommentsLoadingMore(false);

            return null;
          }

          if (!response.ok || !result.success || !result.gallery) {
            const message =
              result.error || "Unable to refresh gallery previews.";

            if (response.status === 404 || response.status === 410) {
              setGallery(null);
              setSelectedPhoto(null);
              setError(message);
            } else {
              setMediaRefreshError(message);
            }

            return null;
          }

          const refreshedGallery = result.gallery;

          setGallery(refreshedGallery);
          setPermissions(result.permissions ?? null);
          setPasswordRequired(false);
          setMediaRefreshError("");

          setSelectedPhoto((current) =>
            current
              ? refreshedGallery.photos.find(
                  (photo) => photo.id === current.id
                ) ?? current
              : current
          );

          return refreshedGallery;
        } catch {
          setMediaRefreshError(
            "Unable to refresh previews. Check your connection and try again."
          );
          return null;
        }
      })();

      galleryMediaRefreshPromiseRef.current = refreshRequest;

      try {
        return await refreshRequest;
      } finally {
        if (galleryMediaRefreshPromiseRef.current === refreshRequest) {
          galleryMediaRefreshPromiseRef.current = null;
        }
      }
    },
    [apiUrl]
  );

  async function unlockGallery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!password.trim()) {
      setError("Please enter the gallery password.");
      return;
    }

    setUnlocking(true);
    setError("");

    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({ password }),
      });

      const result: ApiResult = await response.json();

      if (!response.ok || !result.success || !result.gallery) {
        setError(result.error || "Unable to unlock this gallery.");
        return;
      }

      setGallery(result.gallery);
      setPermissions(result.permissions ?? null);
      setPasswordRequired(false);
      setPassword("");

      void recordGalleryView();
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setUnlocking(false);
    }
  }

  async function toggleFavorite(photoId: string) {
    if (
      !permissions?.allowFavorites ||
      favoriteBusyIds.includes(photoId)
    ) {
      return;
    }

    const isFavorite = favoriteIds.includes(photoId);

    setFavoriteBusyIds((current) => [...current, photoId]);
    setFavoritesError("");

    try {
      const response = await fetch(favoritesUrl, {
        method: isFavorite ? "DELETE" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({ photoId }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to update favorite.");
      }

      setFavoriteIds((current) =>
        isFavorite
          ? current.filter((id) => id !== photoId)
          : current.includes(photoId)
            ? current
            : [...current, photoId]
      );
    } catch (err) {
      setFavoritesError(
        err instanceof Error
          ? err.message
          : "Unable to update favorite."
      );
    } finally {
      setFavoriteBusyIds((current) =>
        current.filter((id) => id !== photoId)
      );
    }
  }

  // Save an approval, revision request or album selection.
  async function updateProofing(
    photoId: string,
    changes: ProofingUpdate
  ) {
    if (
      !permissions?.allowProofing ||
      proofingBusyIds.includes(photoId)
    ) {
      return false;
    }

    if (
      changes.status === "revision_requested" &&
      !changes.revisionNote?.trim()
    ) {
      setProofingError(
        "Please add a note explaining the revision you need."
      );
      return false;
    }

    setProofingBusyIds((current) => [...current, photoId]);
    setProofingError("");

    try {
      const response = await fetch(proofingUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({
          photoId,
          ...changes,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success || !result.proofing) {
        throw new Error(
          result.error || "Unable to save your photo decision."
        );
      }

      const saved = result.proofing as ProofingRecord;

      setProofingRecords((current) => ({
        ...current,
        [photoId]: saved,
      }));

      return true;
    } catch (err) {
      setProofingError(
        err instanceof Error
          ? err.message
          : "Unable to save your photo decision."
      );

      return false;
    } finally {
      setProofingBusyIds((current) =>
        current.filter((id) => id !== photoId)
      );
    }
  }

  async function approvePhoto(photoId: string) {
    const saved = await updateProofing(photoId, {
      status: "approved",
    });

    if (saved) {
      setRevisionNoteDraft("");
    }
  }

  async function requestPhotoRevision(photoId: string) {
    const note = revisionNoteDraft.trim();

    if (!note) {
      setProofingError(
        "Please add a note explaining the revision you need."
      );
      return;
    }

    const saved = await updateProofing(photoId, {
      status: "revision_requested",
      revisionNote: note,
    });

    if (saved) {
      setRevisionNoteDraft(note);
    }
  }

  async function toggleAlbumSelection(photoId: string) {
    const currentlySelected =
      proofingRecords[photoId]?.selectedForAlbum === true;

    await updateProofing(photoId, {
      selectedForAlbum: !currentlySelected,
    });
  }

  // Load comments for the selected photograph.
  const loadComments = useCallback(
    async (photoId: string, page = 0) => {
      const requestId = ++commentsRequestIdRef.current;

      try {
        const result = await requestCommentPage(
          commentsUrl,
          photoId,
          page
        );

        if (requestId !== commentsRequestIdRef.current) return;

        setComments((current) =>
          page === 0
            ? result.comments
            : [...current, ...result.comments].sort(
                (a, b) =>
                  new Date(a.created_at).getTime() -
                    new Date(b.created_at).getTime() ||
                  a.id.localeCompare(b.id)
              )
        );

        setCommentsPage(page);
        setCommentsHasMore(result.hasMore);
        setCommentsError("");
      } catch (err) {
        if (requestId === commentsRequestIdRef.current) {
          setCommentsError(
            err instanceof Error
              ? err.message
              : "Unable to load comments."
          );
        }
      } finally {
        if (requestId === commentsRequestIdRef.current) {
          if (page === 0) setCommentsLoading(false);
          else setCommentsLoadingMore(false);
        }
      }
    },
    [commentsUrl]
  );

  useEffect(() => {
    if (!selectedPhoto || !permissions?.allowComments) return;

    const requestId = ++commentsRequestIdRef.current;

    requestCommentPage(commentsUrl, selectedPhoto.id, 0)
      .then((result) => {
        if (requestId !== commentsRequestIdRef.current) return;

        setComments(result.comments);
        setCommentsPage(0);
        setCommentsHasMore(result.hasMore);
        setCommentsError("");
      })
      .catch((err) => {
        if (requestId === commentsRequestIdRef.current) {
          setCommentsError(
            err instanceof Error
              ? err.message
              : "Unable to load comments."
          );
        }
      })
      .finally(() => {
        if (requestId === commentsRequestIdRef.current) {
          setCommentsLoading(false);
        }
      });
  }, [commentsUrl, permissions, selectedPhoto]);

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      !selectedPhoto ||
      !permissions?.allowComments ||
      commentSubmitting
    ) {
      return;
    }

    const displayName = commentName.trim();
    const comment = commentText.trim();

    if (!displayName || displayName.length > 80) {
      setCommentsError(
        "Please enter a name between 1 and 80 characters."
      );
      return;
    }

    if (!comment || comment.length > 2000) {
      setCommentsError(
        "Your comment must be between 1 and 2000 characters."
      );
      return;
    }

    setCommentSubmitting(true);
    setCommentsError("");

    try {
      const response = await fetch(commentsUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({
          photoId: selectedPhoto.id,
          displayName,
          comment,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success || !result.comment) {
        throw new Error(
          result.error || "Unable to post your comment."
        );
      }

      setComments((current) =>
        [...current, result.comment as GalleryComment].sort(
          (a, b) =>
            new Date(a.created_at).getTime() -
              new Date(b.created_at).getTime() ||
            a.id.localeCompare(b.id)
        )
      );

      setCommentText("");
    } catch (err) {
      setCommentsError(
        err instanceof Error
          ? err.message
          : "Unable to post your comment."
      );
    } finally {
      setCommentSubmitting(false);
    }
  }

  async function deleteComment(commentId: string) {
    if (deletingCommentIds.includes(commentId)) return;

    setDeletingCommentIds((current) => [...current, commentId]);
    setCommentsError("");

    try {
      const response = await fetch(commentsUrl, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({ commentId }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to delete comment.");
      }

      setComments((current) =>
        current.filter((item) => item.id !== commentId)
      );

      if (selectedPhoto) {
        setCommentsLoading(true);
        setCommentsLoadingMore(false);
        setCommentsPage(0);
        setCommentsHasMore(false);
        void loadComments(selectedPhoto.id);
      }
    } catch (err) {
      setCommentsError(
        err instanceof Error
          ? err.message
          : "Unable to delete comment."
      );
    } finally {
      setDeletingCommentIds((current) =>
        current.filter((id) => id !== commentId)
      );
    }
  }

  function closeLightbox() {
    commentsRequestIdRef.current += 1;
    setSelectedPhoto(null);
    setComments([]);
    setCommentsPage(0);
    setCommentsHasMore(false);
    setCommentsLoading(false);
    setCommentsLoadingMore(false);
    setCommentsError("");
    setProofingError("");
  }

  useEffect(() => {
    if (!selectedPhoto) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeLightbox();
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedPhoto]);

  const approvedCount = Object.values(proofingRecords).filter(
    (record) => record.status === "approved"
  ).length;

  const revisionCount = Object.values(proofingRecords).filter(
    (record) => record.status === "revision_requested"
  ).length;

  const albumSelectionCount = Object.values(proofingRecords).filter(
    (record) => record.selectedForAlbum
  ).length;

  const selectedProofing = selectedPhoto
    ? proofingRecords[selectedPhoto.id]
    : undefined;

  const selectedProofingBusy = selectedPhoto
    ? proofingBusyIds.includes(selectedPhoto.id)
    : false;

  return (
    <main className="min-h-screen bg-[#F5F2EC] text-[#171717]">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6">
          <span className="text-sm font-semibold tracking-[0.2em]">
            PHOTOTHEORY
          </span>

          <span className="text-[10px] tracking-[0.18em] text-[#77766F]">
            PRIVATE CLIENT GALLERY
          </span>
        </div>
      </header>

      {loading ? (
        <section className="flex min-h-[70vh] items-center justify-center px-6">
          <div className="text-center">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#B9A486] border-t-transparent" />
            <p className="mt-5 text-xs tracking-[0.2em] text-[#77766F]">
              OPENING YOUR GALLERY
            </p>
          </div>
        </section>
      ) : passwordRequired ? (
        <section className="flex min-h-[75vh] items-center justify-center px-6 py-16">
          <div className="w-full max-w-md border border-black/10 bg-white p-8 sm:p-12">
            <p className="text-center text-[10px] tracking-[0.25em] text-[#B9A486]">
              PRIVATE ACCESS
            </p>

            <h1 className="mt-5 text-center text-3xl font-medium">
              Your memories await.
            </h1>

            <p className="mt-4 text-center text-sm leading-7 text-[#77766F]">
              This gallery is password protected. Enter the
              password provided by your photographer to continue.
            </p>

            <form onSubmit={unlockGallery} className="mt-9">
              <label
                htmlFor="gallery-password"
                className="mb-2 block text-xs tracking-wider text-[#77766F]"
              >
                GALLERY PASSWORD
              </label>

              <input
                id="gallery-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                maxLength={128}
                required
                className="w-full border border-black/15 bg-[#F5F2EC] px-4 py-4 text-sm outline-none transition focus:border-[#B9A486]"
                placeholder="Enter your password"
              />

              {error && (
                <p className="mt-3 text-sm text-red-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={unlocking}
                className="mt-6 w-full bg-[#171717] px-5 py-4 text-xs tracking-[0.2em] text-white transition hover:bg-[#34483B] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {unlocking ? "VERIFYING..." : "UNLOCK GALLERY"}
              </button>
            </form>

            <p className="mt-8 text-center text-[10px] tracking-wider text-[#77766F]">
              SECURED BY PHOTOTHEORY
            </p>
          </div>
        </section>
      ) : error ? (
        <section className="flex min-h-[70vh] items-center justify-center px-6">
          <div className="max-w-md text-center">
            <p className="text-xs tracking-[0.2em] text-[#B9A486]">
              GALLERY UNAVAILABLE
            </p>

            <h1 className="mt-5 text-3xl font-medium">
              We couldn&apos;t open this gallery.
            </h1>

            <p className="mt-4 text-sm leading-7 text-[#77766F]">
              {error}
            </p>

            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError("");
                void loadGallery();
              }}
              className="mt-7 border border-black/20 px-6 py-3 text-xs tracking-wider transition hover:border-black"
            >
              TRY AGAIN
            </button>
          </div>
        </section>
      ) : gallery ? (
        <>
          <section className="mx-auto max-w-7xl px-6 pb-10 pt-16">
            <div className="text-center">
              <p className="text-[10px] tracking-[0.3em] text-[#B9A486]">
                A COLLECTION OF MEMORIES
              </p>

              <h1 className="mt-5 text-3xl font-medium sm:text-5xl">
                {gallery.title}
              </h1>

              <p className="mt-5 text-sm text-[#77766F]">
                {gallery.photoCount} photographs
              </p>
            </div>

            <div className="mt-12 flex flex-wrap items-center justify-between gap-3 border-y border-black/10 py-4">
              <p className="text-[10px] tracking-[0.18em] text-[#77766F]">
                YOUR PRIVATE COLLECTION
              </p>

              <div className="flex flex-wrap items-center gap-5">
                {permissions?.allowFavorites && (
                  <p className="text-[10px] tracking-wider text-[#77766F]">
                    {favoriteIds.length} FAVORITES
                  </p>
                )}

                {permissions?.allowProofing && (
                  <p className="text-[10px] tracking-wider text-[#77766F]">
                    {approvedCount} APPROVED · {revisionCount} REVISIONS ·{" "}
                    {albumSelectionCount} FOR ALBUM
                  </p>
                )}

                <p className="text-[10px] tracking-wider text-[#77766F]">
                  {permissions?.allowDownload
                    ? "DOWNLOADS ENABLED"
                    : "VIEWING ONLY"}
                </p>
              </div>
            </div>

            {favoritesError && permissions?.allowFavorites && (
              <p className="mt-4 text-center text-xs text-red-700">
                {favoritesError}
              </p>
            )}

            {permissions?.allowProofing && proofingError && (
              <p className="mt-4 text-center text-xs text-red-700">
                {proofingError}
              </p>
            )}

            {permissions?.allowProofing && proofingLoading && (
              <p className="mt-4 text-center text-xs text-[#77766F]">
                LOADING YOUR PHOTO DECISIONS...
              </p>
            )}

            {mediaRefreshError && (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-center justify-center gap-3 text-center text-xs text-red-700"
              >
                <span>{mediaRefreshError}</span>
                <button
                  type="button"
                  onClick={() => void refreshGalleryMedia(true)}
                  className="border border-red-200 px-3 py-2 font-medium hover:bg-red-50"
                >
                  TRY AGAIN
                </button>
              </div>
            )}
          </section>

          <section className="mx-auto max-w-7xl px-6 pb-20">
            {gallery.photos.length === 0 ? (
              <div className="border border-black/10 bg-white p-16 text-center">
                <p className="text-sm text-[#77766F]">
                  No photographs are available in this gallery yet.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
                {gallery.photos.map((photo) => {
                  const isFavorite = favoriteIds.includes(photo.id);
                  const isFavoriteBusy = favoriteBusyIds.includes(photo.id);
                  const proofing = proofingRecords[photo.id];

                  return (
                    <div
                      key={photo.id}
                      className="group relative aspect-[4/5] overflow-hidden bg-[#E8E3DA]"
                    >
                      <button
                        type="button"
                        onClick={() => void openPhoto(photo)}
                        disabled={!photo.previewUrl}
                        aria-label={`View ${photo.fileName}`}
                        className="absolute inset-0 h-full w-full text-left"
                      >
                        {photo.thumbnailUrl || photo.previewUrl ? (
                          <Image
                            src={
                              photo.thumbnailUrl ||
                              photo.previewUrl ||
                              ""
                            }
                            alt={photo.fileName}
                            fill
                            unoptimized
                            loading="lazy"
                            onError={() => void refreshGalleryMedia()}
                            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-[#77766F]">
                            Preview unavailable
                          </div>
                        )}

                        <div className="absolute inset-0 bg-black/0 transition group-hover:bg-black/10" />
                      </button>

                      {permissions?.allowProofing && proofing && (
                        <div className="absolute left-3 top-3 z-10 flex flex-col items-start gap-2">
                          <span
                            className={`rounded-sm px-3 py-2 text-[9px] font-medium tracking-wider shadow-sm ${
                              proofing.status === "approved"
                                ? "bg-[#34483B] text-white"
                                : proofing.status === "revision_requested"
                                  ? "bg-[#8B593D] text-white"
                                  : "bg-white/95 text-[#55534E]"
                            }`}
                          >
                            {proofingStatusLabel(proofing.status)}
                          </span>

                          {proofing.selectedForAlbum && (
                            <span className="rounded-sm bg-white/95 px-3 py-2 text-[9px] font-medium tracking-wider text-[#34483B] shadow-sm">
                              FOR ALBUM
                            </span>
                          )}
                        </div>
                      )}

                      {permissions?.allowFavorites && (
                        <button
                          type="button"
                          onClick={() => void toggleFavorite(photo.id)}
                          disabled={isFavoriteBusy}
                          aria-label={
                            isFavorite
                              ? "Remove from favorites"
                              : "Add to favorites"
                          }
                          aria-pressed={isFavorite}
                          title={
                            isFavorite
                              ? "Remove from favorites"
                              : "Add to favorites"
                          }
                          className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-2xl shadow-sm transition hover:scale-110 hover:bg-white disabled:opacity-50"
                        >
                          <span
                            className={
                              isFavorite
                                ? "text-red-600"
                                : "text-[#77766F]"
                            }
                          >
                            {isFavorite ? "♥" : "♡"}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}

      <footer className="border-t border-black/10 bg-white px-6 py-7 text-center">
        <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
          PHOTOTHEORY · PHOTOGRAPHY, INTELLIGENTLY CONNECTED.
        </p>
      </footer>

      {selectedPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/95 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          onClick={closeLightbox}
        >
          <button
            type="button"
            onClick={closeLightbox}
            className="fixed right-4 top-3 z-[60] flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-2xl text-white transition hover:bg-white/20"
            aria-label="Close photo"
          >
            ×
          </button>

          <div
            className="my-auto flex w-full max-w-7xl flex-col items-stretch gap-4 lg:flex-row lg:items-center lg:gap-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex min-h-[35vh] min-w-0 flex-1 flex-col items-center justify-center">
              {selectedPhoto.previewUrl ? (
                <Image
                  src={selectedPhoto.previewUrl}
                  alt={selectedPhoto.fileName}
                  width={selectedPhoto.width || 1600}
                  height={selectedPhoto.height || 1200}
                  unoptimized
                  loading="eager"
                  onError={() => void refreshGalleryMedia()}
                  className="max-h-[65vh] max-w-full object-contain lg:max-h-[75vh]"
                />
              ) : (
                <p className="text-sm text-white">
                  Preview unavailable.
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-center gap-4">
                <p className="text-xs text-white/70">
                  {selectedPhoto.fileName}
                </p>

                {permissions?.allowFavorites && (
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(selectedPhoto.id)}
                    disabled={favoriteBusyIds.includes(selectedPhoto.id)}
                    aria-pressed={favoriteIds.includes(selectedPhoto.id)}
                    className="border border-white/40 bg-white/10 px-5 py-3 text-[10px] tracking-[0.18em] text-white transition hover:bg-white hover:text-black disabled:opacity-50"
                  >
                    {favoriteIds.includes(selectedPhoto.id)
                      ? "♥ FAVORITED"
                      : "♡ ADD TO FAVORITES"}
                  </button>
                )}

                {permissions?.allowDownload && (
                  <a
                    href={`/api/public/shares/${encodeURIComponent(token)}/photos/${encodeURIComponent(selectedPhoto.id)}/download`}
                    className="border border-white/40 bg-white/10 px-5 py-3 text-[10px] tracking-[0.18em] text-white transition hover:bg-white hover:text-black"
                  >
                    DOWNLOAD ORIGINAL
                  </a>
                )}
              </div>

              {/* Client photo proofing */}
              {permissions?.allowProofing && (
                <section className="mt-6 w-full max-w-2xl border border-white/20 bg-white px-5 py-6 text-[#171717] sm:px-7">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[10px] tracking-[0.22em] text-[#B9A486]">
                        CLIENT PHOTO PROOFING
                      </p>
                      <h2 className="mt-2 text-xl font-medium">
                        Your photo decision
                      </h2>
                    </div>

                    {selectedProofing && (
                      <span
                        className={`px-3 py-2 text-[9px] font-medium tracking-wider ${
                          selectedProofing.status === "approved"
                            ? "bg-[#34483B] text-white"
                            : selectedProofing.status === "revision_requested"
                              ? "bg-[#8B593D] text-white"
                              : "bg-[#E8E3DA] text-[#55534E]"
                        }`}
                      >
                        {proofingStatusLabel(selectedProofing.status)}
                      </span>
                    )}
                  </div>

                  {proofingLoading ? (
                    <p className="mt-5 text-xs text-[#77766F]">
                      Loading your saved decision...
                    </p>
                  ) : (
                    <>
                      <p className="mt-4 text-sm leading-6 text-[#77766F]">
                        Approve this photograph, request a revision from
                        your photographer, or add it to your album selection.
                      </p>

                      {selectedProofing?.status === "revision_requested" &&
                        selectedProofing.revisionNote && (
                          <div className="mt-5 border-l-2 border-[#B9A486] bg-[#F5F2EC] px-4 py-3">
                            <p className="text-[9px] tracking-wider text-[#77766F]">
                              YOUR REVISION NOTE
                            </p>
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#55534E]">
                              {selectedProofing.revisionNote}
                            </p>
                          </div>
                        )}

                      {proofingError && (
                        <p
                          role="alert"
                          className="mt-4 text-xs leading-5 text-red-700"
                        >
                          {proofingError}
                        </p>
                      )}

                      <div className="mt-5 flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => void approvePhoto(selectedPhoto.id)}
                          disabled={selectedProofingBusy}
                          className={`px-5 py-3 text-[10px] tracking-wider transition disabled:cursor-not-allowed disabled:opacity-50 ${
                            selectedProofing?.status === "approved"
                              ? "border border-[#34483B] bg-[#34483B] text-white"
                              : "bg-[#34483B] text-white hover:bg-[#26382D]"
                          }`}
                        >
                          {selectedProofingBusy
                            ? "SAVING..."
                            : selectedProofing?.status === "approved"
                              ? "✓ APPROVED"
                              : "APPROVE PHOTO"}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void toggleAlbumSelection(selectedPhoto.id)
                          }
                          disabled={selectedProofingBusy}
                          aria-pressed={
                            selectedProofing?.selectedForAlbum === true
                          }
                          className={`border px-5 py-3 text-[10px] tracking-wider transition disabled:cursor-not-allowed disabled:opacity-50 ${
                            selectedProofing?.selectedForAlbum
                              ? "border-[#B9A486] bg-[#F5F2EC] text-[#34483B]"
                              : "border-black/20 text-[#55534E] hover:border-[#B9A486]"
                          }`}
                        >
                          {selectedProofingBusy
                            ? "SAVING..."
                            : selectedProofing?.selectedForAlbum
                              ? "✓ SELECTED FOR ALBUM"
                              : "SELECT FOR ALBUM"}
                        </button>
                      </div>

                      <div className="mt-6 border-t border-black/10 pt-5">
                        <label
                          htmlFor="proofing-revision-note"
                          className="block text-[10px] tracking-wider text-[#77766F]"
                        >
                          REQUEST A REVISION
                        </label>

                        <textarea
                          id="proofing-revision-note"
                          value={revisionNoteDraft}
                          onChange={(event) =>
                            setRevisionNoteDraft(event.target.value)
                          }
                          maxLength={2000}
                          rows={3}
                          placeholder="Tell your photographer what you would like changed..."
                          className="mt-3 w-full resize-y border border-black/15 bg-[#F5F2EC] px-4 py-3 text-sm leading-6 outline-none transition focus:border-[#B9A486]"
                        />

                        <div className="mt-2 flex items-center justify-between gap-3">
                          <p className="text-[10px] text-[#99958C]">
                            {revisionNoteDraft.length}/2000 characters
                          </p>

                          <button
                            type="button"
                            onClick={() =>
                              void requestPhotoRevision(selectedPhoto.id)
                            }
                            disabled={
                              selectedProofingBusy ||
                              !revisionNoteDraft.trim()
                            }
                            className="bg-[#171717] px-5 py-3 text-[10px] tracking-wider text-white transition hover:bg-[#34483B] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {selectedProofingBusy
                              ? "SAVING..."
                              : "SUBMIT REVISION REQUEST"}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              )}
            </div>

            {permissions?.allowComments && (
              <aside className="flex max-h-[75vh] w-full flex-col border border-white/15 bg-[#F5F2EC] text-[#171717] lg:max-h-[85vh] lg:w-[380px] lg:shrink-0">
                <div className="border-b border-black/10 px-5 py-5">
                  <p className="text-[10px] tracking-[0.22em] text-[#B9A486]">
                    YOUR THOUGHTS
                  </p>

                  <div className="mt-2 flex items-center justify-between">
                    <h2 className="text-xl font-medium">
                      Photo comments
                    </h2>

                    <span className="text-xs text-[#77766F]">
                      {commentsHasMore
                        ? `${comments.length}+`
                        : comments.length}
                    </span>
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
                  {commentsLoading ? (
                    <p className="py-8 text-center text-xs text-[#77766F]">
                      LOADING COMMENTS...
                    </p>
                  ) : comments.length === 0 ? (
                    <div className="py-8 text-center">
                      <p className="text-sm text-[#77766F]">
                        No comments yet.
                      </p>

                      <p className="mt-2 text-xs text-[#99958C]">
                        Be the first to share a thought.
                      </p>
                    </div>
                  ) : (
                    comments.map((item) => (
                      <article
                        key={item.id}
                        className="border-b border-black/10 pb-4 last:border-0"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">
                              {item.display_name}
                            </p>

                            <p className="mt-1 text-[10px] text-[#99958C]">
                              {new Date(item.created_at).toLocaleString()}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => void deleteComment(item.id)}
                            disabled={deletingCommentIds.includes(item.id)}
                            className="shrink-0 text-[10px] tracking-wider text-[#99958C] transition hover:text-red-700 disabled:opacity-40"
                            aria-label="Delete your comment"
                            title="Delete your comment"
                          >
                            {deletingCommentIds.includes(item.id)
                              ? "..."
                              : "DELETE"}
                          </button>
                        </div>

                        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#55534E]">
                          {item.comment}
                        </p>
                      </article>
                    ))
                  )}

                  {!commentsLoading &&
                    commentsHasMore &&
                    selectedPhoto && (
                      <button
                        type="button"
                        onClick={() => {
                          setCommentsLoadingMore(true);
                          void loadComments(
                            selectedPhoto.id,
                            commentsPage + 1
                          );
                        }}
                        disabled={commentsLoadingMore}
                        className="w-full border border-black/15 px-4 py-3 text-[10px] tracking-wider text-[#55534E] transition hover:border-black/40 disabled:opacity-50"
                      >
                        {commentsLoadingMore
                          ? "LOADING OLDER COMMENTS..."
                          : "LOAD OLDER COMMENTS"}
                      </button>
                    )}
                </div>

                <div className="border-t border-black/10 bg-white px-5 py-5">
                  {commentsError && (
                    <p className="mb-3 text-xs leading-5 text-red-700">
                      {commentsError}
                    </p>
                  )}

                  <form onSubmit={submitComment} className="space-y-3">
                    <div>
                      <label
                        htmlFor="public-comment-name"
                        className="mb-2 block text-[10px] tracking-wider text-[#77766F]"
                      >
                        YOUR NAME
                      </label>

                      <input
                        id="public-comment-name"
                        type="text"
                        value={commentName}
                        onChange={(event) =>
                          setCommentName(event.target.value)
                        }
                        maxLength={80}
                        required
                        autoComplete="name"
                        placeholder="Enter your name"
                        className="w-full border border-black/15 bg-[#F5F2EC] px-3 py-3 text-sm outline-none transition focus:border-[#B9A486]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="public-comment-text"
                        className="mb-2 block text-[10px] tracking-wider text-[#77766F]"
                      >
                        YOUR COMMENT
                      </label>

                      <textarea
                        id="public-comment-text"
                        value={commentText}
                        onChange={(event) =>
                          setCommentText(event.target.value)
                        }
                        maxLength={2000}
                        required
                        rows={3}
                        placeholder="Write something about this photograph..."
                        className="w-full resize-y border border-black/15 bg-[#F5F2EC] px-3 py-3 text-sm leading-6 outline-none transition focus:border-[#B9A486]"
                      />

                      <p className="mt-1 text-right text-[10px] text-[#99958C]">
                        {commentText.length}/2000
                      </p>
                    </div>

                    <button
                      type="submit"
                      disabled={
                        commentSubmitting ||
                        !commentName.trim() ||
                        !commentText.trim()
                      }
                      className="w-full bg-[#171717] px-5 py-4 text-[10px] tracking-[0.2em] text-white transition hover:bg-[#34483B] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {commentSubmitting ? "POSTING..." : "POST COMMENT"}
                    </button>
                  </form>
                </div>
              </aside>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
