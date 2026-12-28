
"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  uploadProgressPercent,
  uploadResultKey,
} from "@/lib/galleries/upload-progress";
import {
  GALLERY_PHOTO_PAGE_SIZE,
  pageAfterPhotoDeletion,
} from "@/lib/galleries/photo-pagination";

type Photo = {
  id: string;
  file_name: string;
  media_type: string;
  processing_status: string;
  width: number | null;
  height: number | null;
  file_size_bytes?: number;
  previewUrl?: string;
  thumbnailUrl?: string;
  preview_url?: string;
  thumbnail_url?: string;
};

type PhotoApiRow = {
  id: string;
  file_name?: string | null;
  fileName?: string | null;
  media_type?: string | null;
  mediaType?: string | null;
  processing_status?: string | null;
  width?: number | null;
  height?: number | null;
  file_size_bytes?: number;
  fileSizeBytes?: number;
  previewUrl?: string | null;
  thumbnailUrl?: string | null;
  preview_url?: string | null;
  thumbnail_url?: string | null;
};

type UploadResult = {
  key: string;
  fileName: string;
  status: "uploading" | "success" | "failed";
  progress: number;
  message?: string;
};

function uploadPhotoFile(
  formData: FormData,
  onProgress: (percentage: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/photos/upload");

    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(uploadProgressPercent(event.loaded, event.total));
      }
    };

    request.onerror = () => reject(new Error("Upload connection failed."));
    request.onabort = () => reject(new Error("Upload was interrupted."));
    request.onload = () => {
      let result: { success?: boolean; error?: string };

      try {
        result = JSON.parse(request.responseText) as {
          success?: boolean;
          error?: string;
        };
      } catch {
        reject(new Error("The server returned an invalid upload response."));
        return;
      }

      if (request.status < 200 || request.status >= 300 || !result.success) {
        reject(new Error(result.error || "Upload failed."));
        return;
      }

      onProgress(100);
      resolve();
    };

    request.send(formData);
  });
}

type GalleryPhotoGridProps = {
  galleryId: string;
  studioId: string;
  canUploadPhotos: boolean;
  canDeletePhotos: boolean;
};

export default function GalleryPhotoGrid({
  galleryId,
  studioId,
  canUploadPhotos,
  canDeletePhotos,
}: GalleryPhotoGridProps) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoPage, setPhotoPage] = useState(0);
  const [photoHasMore, setPhotoHasMore] = useState(false);
  const [totalPhotoCount, setTotalPhotoCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [previewRefreshError, setPreviewRefreshError] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sortSaving, setSortSaving] = useState(false);
  const [uploadResults, setUploadResults] = useState<UploadResult[]>([]);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [coverPhotoId, setCoverPhotoId] = useState<string | null>(null);
  const [coverLoading, setCoverLoading] = useState(false);
  const photoRefreshPromiseRef = useRef<Promise<boolean> | null>(null);
  const lastPhotoRefreshAtRef = useRef(0);

  const selectedCount = selectedPhotoIds.length;
  const allSelected =
    photos.length > 0 &&
    photos.every((photo) => selectedPhotoIds.includes(photo.id));

  const getPreviewUrl = (photo: Photo) =>
    photo.previewUrl || photo.preview_url || "";

  const getThumbnailUrl = (photo: Photo) =>
    photo.thumbnailUrl ||
    photo.thumbnail_url ||
    getPreviewUrl(photo);

  const loadCover = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/galleries/${galleryId}/cover`,
        { cache: "no-store" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to load gallery cover.");
      }

      setCoverPhotoId(result.photoId || null);
    } catch (err) {
      console.error("Gallery cover loading error:", err);
    }
  }, [galleryId]);

  const loadPhotos = useCallback(async (page = 0): Promise<boolean> => {
    try {
      setError("");

      const response = await fetch(
        `/api/galleries/${galleryId}/photos?page=${page}`,
        { cache: "no-store" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to load gallery photos.");
      }

      const rows = Array.isArray(result.photos)
        ? (result.photos as PhotoApiRow[])
        : [];

      setPhotos(
        rows.map((photo) => ({
          id: photo.id,
          file_name:
            photo.file_name ||
            photo.fileName ||
            `Photo ${photo.id.slice(0, 8)}`,
          media_type: photo.media_type || photo.mediaType || "image",
          processing_status: photo.processing_status || "ready",
          width: photo.width ?? null,
          height: photo.height ?? null,
          file_size_bytes: photo.file_size_bytes ?? photo.fileSizeBytes,
          previewUrl: photo.previewUrl ?? photo.preview_url ?? undefined,
          thumbnailUrl: photo.thumbnailUrl ?? photo.thumbnail_url ?? undefined,
        }))
      );
      setPhotoPage(page);
      setPhotoHasMore(result.hasMore === true);
      setTotalPhotoCount(
        Number.isSafeInteger(result.total) ? result.total : rows.length
      );
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load photos."
      );
      return false;
    } finally {
      setLoading(false);
    }
  }, [galleryId]);

  const refreshPhotoPreviews = useCallback(async (force = false) => {
    if (photoRefreshPromiseRef.current) {
      return photoRefreshPromiseRef.current;
    }

    const now = Date.now();
    if (!force && now - lastPhotoRefreshAtRef.current < 10_000) {
      setPreviewRefreshError("A photo preview is still unavailable. Try refreshing again.");
      return false;
    }
    lastPhotoRefreshAtRef.current = now;

    const refreshRequest = (async () => {
      const refreshed = await loadPhotos(photoPage);
      setPreviewRefreshError(
        refreshed
          ? ""
          : "Unable to refresh previews. Check your access and connection, then try again."
      );
      return refreshed;
    })();

    photoRefreshPromiseRef.current = refreshRequest;
    try {
      return await refreshRequest;
    } finally {
      if (photoRefreshPromiseRef.current === refreshRequest) {
        photoRefreshPromiseRef.current = null;
      }
    }
  }, [loadPhotos, photoPage]);

  useEffect(() => {
    loadPhotos();
    loadCover();
  }, [loadPhotos, loadCover]);

  useEffect(() => {
    if (activePhotoIndex === null) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActivePhotoIndex(null);
      }

      if (event.key === "ArrowRight") {
        setActivePhotoIndex((current) =>
          current === null
            ? null
            : Math.min(current + 1, photos.length - 1)
        );
      }

      if (event.key === "ArrowLeft") {
        setActivePhotoIndex((current) =>
          current === null ? null : Math.max(current - 1, 0)
        );
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activePhotoIndex, photos.length]);

  async function setGalleryCover(photo: Photo) {
    if (uploading || bulkDeleting || deletingPhotoId || coverLoading || sortSaving) return;

    setCoverLoading(true);
    setNotice("");

    try {
      const response = await fetch(
        `/api/galleries/${galleryId}/cover`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            photoId: photo.id,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to set gallery cover.");
      }

      setCoverPhotoId(photo.id);
      setNotice(`"${photo.file_name}" is now the gallery cover.`);
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : "Unable to update gallery cover."
      );
    } finally {
      setCoverLoading(false);
    }
  }

  async function removeGalleryCover() {
    if (uploading || bulkDeleting || deletingPhotoId || coverLoading || sortSaving) return;

    setCoverLoading(true);
    setNotice("");

    try {
      const response = await fetch(
        `/api/galleries/${galleryId}/cover`,
        { method: "DELETE" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to remove gallery cover.");
      }

      setCoverPhotoId(null);
      setNotice("Gallery cover removed successfully.");
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : "Unable to remove gallery cover."
      );
    } finally {
      setCoverLoading(false);
    }
  }

  async function movePhoto(photoId: string, direction: -1 | 1) {
    if (
      !canUploadPhotos ||
      sortSaving ||
      uploading ||
      bulkDeleting ||
      deletingPhotoId ||
      totalPhotoCount > GALLERY_PHOTO_PAGE_SIZE
    ) return;

    const currentIndex = photos.findIndex((photo) => photo.id === photoId);
    const targetIndex = currentIndex + direction;

    if (
      currentIndex < 0 ||
      targetIndex < 0 ||
      targetIndex >= photos.length
    ) {
      return;
    }

    const nextPhotos = [...photos];
    [nextPhotos[currentIndex], nextPhotos[targetIndex]] = [
      nextPhotos[targetIndex],
      nextPhotos[currentIndex],
    ];
    const photoIds = nextPhotos.map((photo) => photo.id);

    setSortSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(`/api/galleries/${galleryId}/photos`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds }),
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to save photo order.");
      }

      setPhotos(nextPhotos);
      setNotice("Photo order saved.");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to save photo order.";
      await loadPhotos(photoPage);
      setError(message);
    } finally {
      setSortSaving(false);
    }
  }

  function handleFileSelection(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const files = Array.from(event.target.files || []);
    const validFiles: File[] = [];
    const invalidFiles: string[] = [];

    for (const file of files) {
      const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
      ];

      if (!allowedTypes.includes(file.type)) {
        invalidFiles.push(`${file.name}: unsupported file type`);
        continue;
      }

      if (file.size > 25 * 1024 * 1024) {
        invalidFiles.push(`${file.name}: exceeds 25 MB`);
        continue;
      }

      validFiles.push(file);
    }

    setSelectedFiles(validFiles);
    setUploadResults([]);
    setNotice(invalidFiles.join("\n"));

    event.target.value = "";
  }

  async function uploadSelectedFiles() {
    if (!selectedFiles.length || uploading || bulkDeleting || deletingPhotoId) return;

    setUploading(true);
    setUploadResults(
      selectedFiles.map((file, index) => ({
        key: uploadResultKey(index, file.name),
        fileName: file.name,
        status: "uploading",
        progress: 0,
      }))
    );

    let successCount = 0;
    let failedCount = 0;

    for (const [index, file] of selectedFiles.entries()) {
      const resultKey = uploadResultKey(index, file.name);
      const formData = new FormData();

      formData.append("file", file);
      formData.append("studioId", studioId);
      formData.append("galleryId", galleryId);

      try {
        await uploadPhotoFile(formData, (progress) => {
          setUploadResults((current) =>
            current.map((item) =>
              item.key === resultKey
                ? { ...item, progress }
                : item
            )
          );
        });

        successCount++;

        setUploadResults((current) =>
          current.map((item) =>
            item.key === resultKey
              ? { ...item, status: "success", progress: 100 }
              : item
          )
        );
      } catch (err) {
        failedCount++;

        setUploadResults((current) =>
          current.map((item) =>
            item.key === resultKey
              ? {
                  ...item,
                  status: "failed",
                  message:
                    err instanceof Error
                      ? err.message
                      : "Upload failed.",
                }
              : item
          )
        );
      }
    }

    setSelectedFiles([]);
    await loadPhotos(0);
    await loadCover();

    setUploading(false);
    setNotice(
      `Upload completed. ${successCount} successful, ${failedCount} failed.`
    );
  }

  async function deletePhoto(photo: Photo) {
    if (uploading || bulkDeleting || deletingPhotoId || sortSaving) return;

    const confirmed = window.confirm(
      `Delete "${photo.file_name}"? This action cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingPhotoId(photo.id);
    const currentIndex = photos.findIndex(
      (item) => item.id === photo.id
    );

    try {
      const response = await fetch(`/api/photos/${photo.id}`, {
        method: "DELETE",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Photo deletion failed.");
      }

      setPhotos((current) =>
        current.filter((item) => item.id !== photo.id)
      );

      setSelectedPhotoIds((current) =>
        current.filter((id) => id !== photo.id)
      );

      if (coverPhotoId === photo.id) {
        setCoverPhotoId(null);
      }

      const nextPage = pageAfterPhotoDeletion(
        photoPage,
        totalPhotoCount,
        1
      );

      setActivePhotoIndex((current) => {
        if (current === null) return null;
        if (currentIndex === -1) return current;
        if (photos.length <= 1) return null;
        if (currentIndex < current) return current - 1;
        if (currentIndex === current) {
          return Math.min(current, photos.length - 2);
        }
        return current;
      });

      await loadPhotos(nextPage);
      await loadCover();

      setNotice(
        result.cleanupPending
          ? "Photo deleted. Some storage cleanup is still pending."
          : "Photo deleted successfully."
      );
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Unable to delete photo."
      );
    } finally {
      setDeletingPhotoId(null);
    }
  }

  function togglePhotoSelection(photoId: string) {
    setSelectedPhotoIds((current) =>
      current.includes(photoId)
        ? current.filter((id) => id !== photoId)
        : [...current, photoId]
    );
  }

  function toggleSelectAll() {
    const visibleIds = photos.map((photo) => photo.id);

    if (allSelected) {
      setSelectedPhotoIds((current) =>
        current.filter((id) => !visibleIds.includes(id))
      );
    } else {
      setSelectedPhotoIds((current) =>
        Array.from(new Set([...current, ...visibleIds]))
      );
    }
  }

  async function deleteSelectedPhotos() {
    if (!selectedPhotoIds.length || bulkDeleting || uploading || deletingPhotoId || sortSaving) return;

    const idsToDelete = [...selectedPhotoIds];

    const confirmed = window.confirm(
      `Are you sure you want to permanently delete ${idsToDelete.length} selected photos?`
    );

    if (!confirmed) return;

    setBulkDeleting(true);
    setNotice("");

    let successCount = 0;
    let failedCount = 0;
    let cleanupPendingCount = 0;

    const deletedIds: string[] = [];

    for (const id of idsToDelete) {
      try {
        const response = await fetch(`/api/photos/${id}`, {
          method: "DELETE",
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.error || "Deletion failed.");
        }

        successCount++;
        deletedIds.push(id);

        if (result.cleanupPending) {
          cleanupPendingCount++;
        }
      } catch {
        failedCount++;
      }
    }

    setPhotos((current) =>
      current.filter((photo) => !deletedIds.includes(photo.id))
    );

    setSelectedPhotoIds((current) =>
      current.filter((id) => !deletedIds.includes(id))
    );

    if (coverPhotoId && deletedIds.includes(coverPhotoId)) {
      setCoverPhotoId(null);
    }

    setActivePhotoIndex(null);
    setBulkDeleting(false);

    const nextPage = pageAfterPhotoDeletion(
      photoPage,
      totalPhotoCount,
      deletedIds.length
    );
    await loadPhotos(nextPage);
    await loadCover();

    setNotice(
      `Bulk deletion completed. ${successCount} deleted, ${failedCount} failed.${
        cleanupPendingCount
          ? ` Storage cleanup pending for ${cleanupPendingCount} photo(s).`
          : ""
      }`
    );
  }

  const activePhoto =
    activePhotoIndex !== null
      ? photos[activePhotoIndex] || null
      : null;
  const visiblePhotoStart =
    totalPhotoCount > 0 ? photoPage * GALLERY_PHOTO_PAGE_SIZE + 1 : 0;
  const visiblePhotoEnd = Math.min(
    totalPhotoCount,
    photoPage * GALLERY_PHOTO_PAGE_SIZE + photos.length
  );

  return (
    <div className="space-y-6">
      {canUploadPhotos && (
      <section className="rounded-xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-neutral-900">
          Upload photos
        </h2>

        <p className="mt-1 text-sm text-neutral-500">
          JPEG, PNG and WebP. Maximum 25 MB per photo.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="cursor-pointer rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50">
            Choose photos
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={handleFileSelection}
              disabled={uploading || bulkDeleting || deletingPhotoId !== null || sortSaving}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={uploadSelectedFiles}
            disabled={
              selectedFiles.length === 0 ||
              uploading ||
              deletingPhotoId !== null ||
              sortSaving ||
              bulkDeleting
            }
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {uploading ? "Uploading..." : "Upload selected"}
          </button>

          {selectedFiles.length > 0 && (
            <span className="text-sm text-neutral-600">
              {selectedFiles.length} file(s) selected
            </span>
          )}
        </div>

        {selectedFiles.length > 0 && (
          <div className="mt-4 space-y-1">
            {selectedFiles.map((file, index) => (
              <p
                key={`${file.name}-${index}`}
                className="text-sm text-neutral-600"
              >
                {file.name}
              </p>
            ))}
          </div>
        )}

        {uploadResults.length > 0 && (
          <div className="mt-4 space-y-2">
            {uploadResults.map((item) => (
              <div
                key={item.key}
                className="space-y-2 text-sm"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-neutral-700">{item.fileName}</span>
                  <span
                    className={
                      item.status === "success"
                        ? "text-green-700"
                        : item.status === "failed"
                          ? "text-red-600"
                          : "text-neutral-500"
                    }
                  >
                    {item.status === "success"
                      ? "Uploaded"
                      : item.status === "failed"
                        ? item.message || "Failed"
                        : item.progress >= 100
                          ? "Processing..."
                          : `${item.progress}% uploaded`}
                  </span>
                </div>
                {item.status === "uploading" && (
                  <div
                    role="progressbar"
                    aria-label={`Upload progress for ${item.fileName}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.progress}
                    className="h-1.5 overflow-hidden rounded-full bg-neutral-200"
                  >
                    <div
                      className="h-full rounded-full bg-[#34483B] transition-[width]"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      <section>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900">
              Gallery photos
            </h2>

            <p className="text-sm text-neutral-500">
              {totalPhotoCount} photo(s)
              {canDeletePhotos && selectedCount > 0 && ` · ${selectedCount} selected`}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {canUploadPhotos && coverPhotoId && (
              <button
                type="button"
                onClick={removeGalleryCover}
                disabled={coverLoading || uploading || bulkDeleting || deletingPhotoId !== null || sortSaving}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-50 disabled:opacity-40"
              >
                {coverLoading ? "Updating..." : "Remove cover"}
              </button>
            )}

            {canDeletePhotos && photos.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  disabled={uploading || bulkDeleting || deletingPhotoId !== null || sortSaving}
                  className="rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-50 disabled:opacity-40"
                >
                  {allSelected ? "Clear page selection" : "Select page"}
                </button>

                {selectedCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedPhotoIds([])}
                      disabled={uploading || bulkDeleting || deletingPhotoId !== null || sortSaving}
                      className="rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-50 disabled:opacity-40"
                    >
                      Clear
                    </button>

                    <button
                      type="button"
                      onClick={deleteSelectedPhotos}
                      disabled={uploading || bulkDeleting || deletingPhotoId !== null || sortSaving}
                      className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40"
                    >
                      {bulkDeleting
                        ? "Deleting..."
                        : `Delete selected (${selectedCount})`}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {totalPhotoCount > GALLERY_PHOTO_PAGE_SIZE && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-3 text-sm text-neutral-600">
            <div>
              <p>
                Showing {visiblePhotoStart}–{visiblePhotoEnd} of {totalPhotoCount} photos.
              </p>
              {canUploadPhotos && (
                <p className="mt-1 text-xs text-neutral-500">
                  Photo reordering is available for galleries with up to {GALLERY_PHOTO_PAGE_SIZE} photos.
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void loadPhotos(photoPage - 1);
                }}
                disabled={loading || deletingPhotoId !== null || photoPage === 0}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-white disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void loadPhotos(photoPage + 1);
                }}
                disabled={loading || deletingPhotoId !== null || !photoHasMore}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-white disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}

        {notice && (
          <div className="mt-4 whitespace-pre-line rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-700">
            {notice}
          </div>
        )}

        {error && (
          <p className="mt-4 text-sm text-red-600">{error}</p>
        )}

        {previewRefreshError && (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
          >
            <span>{previewRefreshError}</span>
            <button
              type="button"
              onClick={() => void refreshPhotoPreviews(true)}
              className="rounded-md border border-amber-300 px-3 py-1.5 text-xs font-medium hover:bg-white"
            >
              Retry previews
            </button>
          </div>
        )}

        {loading ? (
          <p className="mt-6 text-sm text-neutral-500">
            Loading photos...
          </p>
        ) : photos.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-neutral-300 p-10 text-center">
            <p className="text-neutral-600">
              No photos in this gallery yet.
            </p>
            <p className="mt-1 text-sm text-neutral-400">
              {canUploadPhotos
                ? "Upload your first photos above."
                : "No photos have been added to this gallery yet."}
            </p>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {photos.map((photo, index) => {
              const isSelected = selectedPhotoIds.includes(photo.id);
              const isCover = coverPhotoId === photo.id;

              return (
                <div
                  key={photo.id}
                  className={`group relative overflow-hidden rounded-xl border bg-white ${
                    isSelected
                      ? "border-neutral-900 ring-2 ring-neutral-900"
                      : isCover
                        ? "border-[#B9A486] ring-1 ring-[#B9A486]"
                        : "border-neutral-200"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActivePhotoIndex(index)}
                    className="relative block aspect-square w-full bg-neutral-100"
                    aria-label={`Open ${photo.file_name}`}
                  >
                    {getThumbnailUrl(photo) ? (
                      <Image
                        src={getThumbnailUrl(photo)}
                        alt={photo.file_name}
                        fill
                        unoptimized
                        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                        onError={() => void refreshPhotoPreviews()}
                        className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-neutral-400">
                        Preview unavailable
                      </div>
                    )}
                  </button>

                  {isCover && (
                    <span className="absolute right-2 top-2 rounded-md bg-[#34483B] px-2 py-1 text-xs font-medium text-white shadow">
                      Gallery cover
                    </span>
                  )}

                  {canDeletePhotos && (
                  <label className="absolute left-2 top-2 flex cursor-pointer items-center gap-2 rounded-md bg-white/95 px-2 py-1.5 text-xs shadow">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => togglePhotoSelection(photo.id)}
                      disabled={uploading || bulkDeleting || deletingPhotoId !== null || sortSaving}
                      className="h-4 w-4 accent-neutral-900"
                    />
                    Select
                  </label>
                  )}

                  <div className="p-2">
                    <p
                      className="truncate text-xs font-medium text-neutral-800"
                      title={photo.file_name}
                    >
                      {photo.file_name}
                    </p>

                    <p className="mt-1 text-xs text-neutral-500">
                      {photo.width && photo.height
                        ? `${photo.width} × ${photo.height}`
                        : "Image"}
                    </p>

                    {canUploadPhotos && <button
                      type="button"
                      onClick={() => setGalleryCover(photo)}
                        disabled={
                          isCover ||
                        coverLoading ||
                        uploading ||
                        bulkDeleting ||
                          deletingPhotoId !== null ||
                        sortSaving
                      }
                      className={`mt-2 w-full rounded-md border px-2 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${
                        isCover
                          ? "border-[#B9A486] bg-[#F5F2EC] text-[#34483B]"
                          : "border-neutral-300 text-neutral-700 hover:bg-neutral-50"
                      }`}
                    >
                      {isCover
                        ? "Current cover"
                        : coverLoading
                          ? "Updating..."
                          : "Set as cover"}
                    </button>}

                    {canUploadPhotos && (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => void movePhoto(photo.id, -1)}
                          disabled={
                            index === 0 ||
                            sortSaving ||
                            uploading ||
                            bulkDeleting ||
                            deletingPhotoId !== null ||
                            totalPhotoCount > GALLERY_PHOTO_PAGE_SIZE
                          }
                          aria-label={`Move ${photo.file_name} earlier`}
                          className="rounded-md border border-neutral-300 px-2 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {sortSaving ? "Saving..." : "Move up"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void movePhoto(photo.id, 1)}
                          disabled={
                            index === photos.length - 1 ||
                            sortSaving ||
                            uploading ||
                            bulkDeleting ||
                            deletingPhotoId !== null ||
                            totalPhotoCount > GALLERY_PHOTO_PAGE_SIZE
                          }
                          aria-label={`Move ${photo.file_name} later`}
                          className="rounded-md border border-neutral-300 px-2 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {sortSaving ? "Saving..." : "Move down"}
                        </button>
                      </div>
                    )}

                    {canDeletePhotos && <button
                      type="button"
                      onClick={() => deletePhoto(photo)}
                      disabled={uploading || bulkDeleting || deletingPhotoId !== null || sortSaving}
                      className="mt-2 w-full rounded-md border border-red-200 px-2 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40"
                    >
                      {deletingPhotoId === photo.id ? "Deleting..." : "Delete"}
                    </button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {activePhoto && activePhotoIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4"
          onClick={() => setActivePhotoIndex(null)}
        >
          <button
            type="button"
            onClick={() => setActivePhotoIndex(null)}
            className="absolute right-5 top-5 z-10 rounded-full bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/20"
          >
            Close ✕
          </button>

          {activePhotoIndex > 0 && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setActivePhotoIndex((current) =>
                  current === null ? null : current - 1
                );
              }}
              className="absolute left-3 z-10 rounded-full bg-white/10 px-4 py-3 text-white hover:bg-white/20"
              aria-label="Previous photo"
            >
              ←
            </button>
          )}

          <div
            className="flex max-h-full max-w-6xl flex-col items-center"
            onClick={(event) => event.stopPropagation()}
          >
            {getPreviewUrl(activePhoto) ? (
              <Image
                src={getPreviewUrl(activePhoto)}
                alt={activePhoto.file_name}
                width={
                  activePhoto.width && activePhoto.width > 0
                    ? activePhoto.width
                    : 1600
                }
                height={
                  activePhoto.height && activePhoto.height > 0
                    ? activePhoto.height
                    : 1200
                }
                unoptimized
                onError={() => void refreshPhotoPreviews()}
                sizes="(max-width: 768px) 100vw, 80vw"
                className="max-h-[78vh] max-w-full object-contain"
                style={{ width: "auto", height: "auto" }}
              />
            ) : (
              <p className="text-white">Preview unavailable</p>
            )}

            <div className="mt-4 text-center text-white">
              <p className="text-sm font-medium">
                {activePhoto.file_name}
              </p>

              <p className="mt-1 text-xs text-white/60">
                {activePhoto.width && activePhoto.height
                  ? `${activePhoto.width} × ${activePhoto.height}`
                  : "Image"}{" "}
                · {activePhotoIndex + 1} of {photos.length}
              </p>

              {canUploadPhotos && <button
                type="button"
                onClick={() => setGalleryCover(activePhoto)}
                disabled={
                  coverPhotoId === activePhoto.id ||
                  coverLoading ||
                  uploading ||
                  bulkDeleting ||
                  deletingPhotoId !== null ||
                  sortSaving
                }
                className="mt-3 rounded-lg border border-white/30 px-4 py-2 text-sm text-white hover:bg-white/10 disabled:opacity-50"
              >
                {coverPhotoId === activePhoto.id
                  ? "Current gallery cover"
                  : "Set as gallery cover"}
              </button>}
            </div>
          </div>

          {activePhotoIndex < photos.length - 1 && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setActivePhotoIndex((current) =>
                  current === null ? null : current + 1
                );
              }}
              className="absolute right-3 z-10 rounded-full bg-white/10 px-4 py-3 text-white hover:bg-white/20"
              aria-label="Next photo"
            >
              →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
