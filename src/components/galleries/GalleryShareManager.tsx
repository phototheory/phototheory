
"use client";

import { useCallback, useEffect, useState } from "react";

type Share = {
  id: string;
  galleryId: string;
  recipientName: string | null;
  recipientEmail: string | null;
  passwordProtected: boolean;
  allowDownload: boolean;
  allowFavorites: boolean;
  allowComments: boolean;
  allowProofing: boolean;
  expiresAt: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string | null;
};

type Props = {
  galleryId: string;
  canRevoke: boolean;
};

async function requestGalleryShares(galleryId: string): Promise<Share[]> {
  const response = await fetch(`/api/galleries/${galleryId}/shares`, {
    cache: "no-store",
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.error || "Unable to load gallery shares.");
  }

  return (data.shares || []).map((share: Partial<Share>) => ({
    ...share,
    allowProofing: share.allowProofing === true,
  })) as Share[];
}

export default function GalleryShareManager({
  galleryId,
  canRevoke,
}: Props) {
  const [shares, setShares] = useState<Share[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revoking, setRevoking] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [showForm, setShowForm] = useState(false);

  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [password, setPassword] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [allowDownload, setAllowDownload] = useState(false);
  const [allowFavorites, setAllowFavorites] = useState(true);
  const [allowComments, setAllowComments] = useState(true);
  const [allowProofing, setAllowProofing] = useState(false);

  const loadShares = useCallback(async () => {
    try {
      const nextShares = await requestGalleryShares(galleryId);
      setError("");
      setShares(nextShares);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load shares."
      );
    } finally {
      setLoading(false);
    }
  }, [galleryId]);

  useEffect(() => {
    let active = true;

    setLoading(true);

    requestGalleryShares(galleryId)
      .then((nextShares) => {
        if (!active) return;
        setError("");
        setShares(nextShares);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Unable to load shares."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [galleryId]);

  async function createShare(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setCreating(true);
    setError("");
    setMessage("");
    setShareUrl("");

    try {
      const response = await fetch(`/api/galleries/${galleryId}/shares`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recipientName: recipientName.trim(),
          recipientEmail: recipientEmail.trim(),
          password,
          expiresAt: expiresAt
            ? new Date(expiresAt).toISOString()
            : null,
          allowDownload,
          allowFavorites,
          allowComments,
          allowProofing,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to create share.");
      }

      setShareUrl(data.share.shareUrl);
      setMessage("Gallery share created successfully.");

      setRecipientName("");
      setRecipientEmail("");
      setPassword("");
      setExpiresAt("");
      setAllowDownload(false);
      setAllowFavorites(true);
      setAllowComments(true);
      setAllowProofing(false);

      setShowForm(false);

      await loadShares();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to create share."
      );
    } finally {
      setCreating(false);
    }
  }

  async function revokeShare(shareId: string) {
    if (!canRevoke) return;

    const confirmed = window.confirm(
      "Are you sure you want to revoke this gallery link? The recipient will lose access."
    );

    if (!confirmed) return;

    setRevoking(shareId);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/galleries/${galleryId}/shares?shareId=${encodeURIComponent(shareId)}`,
        { method: "DELETE" }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to revoke share.");
      }

      setMessage("Gallery share revoked successfully.");
      await loadShares();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to revoke share."
      );
    } finally {
      setRevoking(null);
    }
  }

  async function copyShareUrl() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setMessage("Share link copied to clipboard.");
    } catch {
      setError("Unable to copy link. Please copy it manually.");
    }
  }

  function formatDate(value: string | null) {
    if (!value) return "Never";

    return new Date(value).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }

  return (
    <section className="mb-8 rounded-2xl border border-[#e8e3da] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#171717]">
            Gallery sharing
          </h2>
          <p className="mt-1 text-sm text-[#77766f]">
            Manage private links and control client access.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadShares();
            }}
            disabled={loading}
            className="rounded-lg border border-[#ded8ce] px-4 py-2 text-sm font-medium text-[#34342f] hover:bg-[#f5f2ec] disabled:opacity-50"
          >
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setShowForm(!showForm)}
            className="rounded-lg bg-[#171717] px-4 py-2 text-sm font-medium text-white hover:bg-[#34342f]"
          >
            {showForm ? "Close form" : "+ Create share"}
          </button>
        </div>
      </div>

      {message && (
        <div className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">
          {message}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {shareUrl && (
        <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-4">
          <p className="font-medium text-green-900">
            Your gallery link is ready.
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              readOnly
              value={shareUrl}
              className="min-w-0 flex-1 rounded-lg border border-green-200 bg-white px-3 py-2 text-sm text-gray-700"
            />

            <button
              type="button"
              onClick={() => void copyShareUrl()}
              className="rounded-lg bg-[#171717] px-4 py-2 text-sm font-medium text-white"
            >
              Copy link
            </button>
          </div>

          <p className="mt-2 text-xs text-green-800">
            Save this link. It will not be displayed again after you leave this page.
          </p>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={createShare}
          className="mt-6 rounded-xl border border-[#e8e3da] bg-[#faf9f6] p-5"
        >
          <h3 className="text-base font-semibold text-[#171717]">
            Create private gallery link
          </h3>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#34342f]">
                Recipient name
              </label>
              <input
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                maxLength={150}
                placeholder="Client name"
                className="w-full rounded-lg border border-[#ded8ce] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#b9a486]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#34342f]">
                Recipient email
              </label>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                maxLength={254}
                placeholder="client@example.com"
                className="w-full rounded-lg border border-[#ded8ce] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#b9a486]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#34342f]">
                Password protection
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={password ? 8 : undefined}
                maxLength={128}
                autoComplete="new-password"
                placeholder="Optional, minimum 8 characters"
                className="w-full rounded-lg border border-[#ded8ce] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#b9a486]"
              />
              <p className="mt-1 text-xs text-[#77766f]">
                Leave empty for no password.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#34342f]">
                Link expiry
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full rounded-lg border border-[#ded8ce] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#b9a486]"
              />
              <p className="mt-1 text-xs text-[#77766f]">
                Leave empty for no expiry.
              </p>
            </div>
          </div>

          <div className="mt-6">
            <h4 className="text-sm font-semibold text-[#34342f]">
              Client permissions
            </h4>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm text-[#55534d]">
                <input
                  type="checkbox"
                  checked={allowDownload}
                  onChange={(e) => setAllowDownload(e.target.checked)}
                  className="accent-[#171717]"
                />
                Allow downloads
              </label>

              <label className="flex items-center gap-2 text-sm text-[#55534d]">
                <input
                  type="checkbox"
                  checked={allowFavorites}
                  onChange={(e) => setAllowFavorites(e.target.checked)}
                  className="accent-[#171717]"
                />
                Allow favorites
              </label>

              <label className="flex items-center gap-2 text-sm text-[#55534d]">
                <input
                  type="checkbox"
                  checked={allowComments}
                  onChange={(e) => setAllowComments(e.target.checked)}
                  className="accent-[#171717]"
                />
                Allow comments
              </label>

              <label className="flex items-center gap-2 rounded-lg border border-[#d8cbbb] bg-[#f5f2ec] p-3 text-sm font-medium text-[#34483b]">
                <input
                  type="checkbox"
                  checked={allowProofing}
                  onChange={(e) => setAllowProofing(e.target.checked)}
                  className="accent-[#34483b]"
                />
                Allow photo proofing
              </label>
            </div>

            <p className="mt-2 text-xs text-[#77766f]">
              Clients can approve individual photos, request revisions with notes,
              and select photos for their album.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-[#ded8ce] px-4 py-2.5 text-sm font-medium text-[#55534d]"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-[#171717] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#34342f] disabled:opacity-50"
            >
              {creating ? "Creating..." : "Create gallery link"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-[#77766f]">
          Loading share links...
        </p>
      ) : shares.length === 0 ? (
        <p className="py-8 text-center text-sm text-[#77766f]">
          No share links yet.
        </p>
      ) : (
        <div className="mt-5 space-y-3">
          {shares.map((share) => {
            const isActive = share.status === "active";

            return (
              <div
                key={share.id}
                className="rounded-xl border border-[#eeeae3] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-[#171717]">
                      {share.recipientName || "Unnamed recipient"}
                    </p>

                    {share.recipientEmail && (
                      <p className="mt-1 text-sm text-[#77766f]">
                        {share.recipientEmail}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-2">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          isActive
                            ? "bg-green-50 text-green-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {isActive ? "Active" : share.status}
                      </span>

                      {share.allowDownload && (
                        <span className="rounded-full bg-[#f5f2ec] px-2.5 py-1 text-xs">
                          Downloads
                        </span>
                      )}

                      {share.passwordProtected && (
                        <span className="rounded-full bg-[#f5f2ec] px-2.5 py-1 text-xs">
                          Password protected
                        </span>
                      )}

                      {share.allowFavorites && (
                        <span className="rounded-full bg-[#f5f2ec] px-2.5 py-1 text-xs">
                          Favorites
                        </span>
                      )}

                      {share.allowComments && (
                        <span className="rounded-full bg-[#f5f2ec] px-2.5 py-1 text-xs">
                          Comments
                        </span>
                      )}

                      {share.allowProofing && (
                        <span className="rounded-full bg-[#e8efe9] px-2.5 py-1 text-xs font-medium text-[#34483b]">
                          Photo proofing enabled
                        </span>
                      )}
                    </div>
                  </div>

                  {canRevoke && isActive && (
                    <button
                      type="button"
                      onClick={() => void revokeShare(share.id)}
                      disabled={revoking === share.id}
                      className="rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {revoking === share.id ? "Revoking..." : "Revoke link"}
                    </button>
                  )}
                </div>

                <div className="mt-4 grid gap-2 border-t border-[#eeeae3] pt-3 text-xs text-[#77766f] sm:grid-cols-3">
                  <p>Created: {formatDate(share.createdAt)}</p>
                  <p>Expires: {formatDate(share.expiresAt)}</p>
                  <p>Last accessed: {formatDate(share.lastAccessedAt)}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-xs text-[#99958c]">
        Share tokens are never displayed after creation. Revoking a link
        prevents further access through that link.
      </p>
    </section>
  );
}
