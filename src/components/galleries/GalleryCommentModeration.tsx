
"use client";

import { useCallback, useEffect, useState } from "react";

type GalleryComment = {
  id: string;
  photoId: string;
  displayName: string;
  comment: string;
  createdAt: string;
  updatedAt: string;
  photo: {
    fileName: string;
    thumbnailUrl: string | null;
  } | null;
};

type Props = {
  galleryId: string;
};

export default function GalleryCommentModeration({
  galleryId,
}: Props) {
  const [comments, setComments] = useState<GalleryComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const apiUrl = `/api/galleries/${encodeURIComponent(galleryId)}/comments`;

  const loadComments = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(apiUrl, {
        method: "GET",
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to load comments.");
      }

      setComments(result.comments || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load comments."
      );
    } finally {
      setLoading(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  async function deleteComment(commentId: string) {
    const confirmed = window.confirm(
      "Are you sure you want to permanently delete this comment?"
    );

    if (!confirmed) return;

    setDeletingId(commentId);
    setError("");

    try {
      const response = await fetch(
        `${apiUrl}?commentId=${encodeURIComponent(commentId)}`,
        {
          method: "DELETE",
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to delete comment.");
      }

      setComments((current) =>
        current.filter((item) => item.id !== commentId)
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to delete comment."
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="my-8 rounded-2xl border border-[#e8e5df] bg-white p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#171717]">
            Client comments
          </h2>
          <p className="mt-1 text-sm text-[#77766f]">
            Review and moderate comments left by gallery visitors.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadComments()}
          disabled={loading}
          className="rounded-lg border border-[#dedbd4] px-4 py-2 text-sm font-medium text-[#444] transition hover:bg-[#f5f2ec] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {loading && comments.length === 0 ? (
        <div className="py-10 text-center text-sm text-[#77766f]">
          Loading comments...
        </div>
      ) : comments.length === 0 ? (
        <div className="rounded-xl bg-[#f8f7f4] px-4 py-10 text-center">
          <p className="font-medium text-[#444]">
            No comments yet
          </p>
          <p className="mt-1 text-sm text-[#77766f]">
            Comments from your gallery visitors will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-xs text-[#77766f]">
            Showing {comments.length} latest comments
          </div>

          {comments.map((item) => (
            <article
              key={item.id}
              className="flex flex-col gap-4 rounded-xl border border-[#eeece7] p-4 sm:flex-row"
            >
              <div className="h-24 w-full shrink-0 overflow-hidden rounded-lg bg-[#f1efea] sm:h-24 sm:w-28">
                {item.photo?.thumbnailUrl ? (
                  <img
                    src={item.photo.thumbnailUrl}
                    alt={item.photo.fileName || "Gallery photo"}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-[#77766f]">
                    Photo unavailable
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#171717]">
                      {item.displayName}
                    </p>
                    <p className="mt-1 text-xs text-[#77766f]">
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void deleteComment(item.id)}
                    disabled={deletingId === item.id}
                    className="rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {deletingId === item.id
                      ? "Deleting..."
                      : "Delete comment"}
                  </button>
                </div>

                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#444]">
                  {item.comment}
                </p>

                {item.photo?.fileName && (
                  <p className="mt-3 text-xs text-[#99958c]">
                    Photo: {item.photo.fileName}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
