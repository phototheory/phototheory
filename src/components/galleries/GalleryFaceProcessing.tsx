"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";

type FaceRegion = { x: number; y: number; width: number; height: number };
type Photo = { id: string; fileName: string; previewUrl: string | null; thumbnailUrl: string | null };
type Consent = { id: string; subject_ref: string; consent_status: string; expires_at: string | null };
type Job = {
  id: string;
  photo_id: string | null;
  job_type: string;
  status: string;
  attempts: number;
  max_attempts: number;
  error_message: string | null;
  created_at: string;
};
type GroupMember = {
  id: string;
  embeddingId: string;
  photoId: string;
  fileName: string;
  qualityScore: number | null;
  thumbnailUrl: string | null;
};
type FaceGroup = {
  id: string;
  subject_ref: string;
  group_label: string;
  face_count: number;
  group_status: string | null;
  confidence_score: number | null;
  review_status: "needs_review" | "reviewed";
  reviewed_at: string | null;
  members: GroupMember[];
};

type Props = { galleryId: string };

function validConsent(consent: Consent) {
  return consent.consent_status === "granted"
    && (!consent.expires_at || new Date(consent.expires_at).getTime() > Date.now());
}

function clamp(value: number) {
  return Math.max(0, Math.min(1, value));
}

export default function GalleryFaceProcessing({ galleryId }: Props) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [consents, setConsents] = useState<Consent[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [groups, setGroups] = useState<FaceGroup[]>([]);
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [consentId, setConsentId] = useState("");
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [region, setRegion] = useState<FaceRegion | null>(null);
  const [loading, setLoading] = useState(true);
  const [providerReady, setProviderReady] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoPage, setPhotoPage] = useState(0);
  const [hasMorePhotos, setHasMorePhotos] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingJob, setRetryingJob] = useState<string | null>(null);
  const [reviewingGroup, setReviewingGroup] = useState<string | null>(null);
  const [removingFace, setRemovingFace] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [notice, setNotice] = useState("");

  const loadWorkspace = useCallback(async () => {
    const [consentResponse, jobResponse] = await Promise.all([
      fetch(`/api/galleries/${galleryId}/face-consents`, { cache: "no-store" }),
      fetch(`/api/galleries/${galleryId}/face-processing/jobs`, { cache: "no-store" }),
    ]);
    const [consentData, jobData] = await Promise.all([
      consentResponse.json(),
      jobResponse.json(),
    ]);

    if (!consentResponse.ok || !consentData.success) {
      throw new Error(consentData.error || "Unable to load consent records.");
    }
    if (!jobResponse.ok || !jobData.success) {
      throw new Error(jobData.error || "Unable to load processing jobs.");
    }

    const nextConsents: Consent[] = consentData.consents ?? [];
    setConsents(nextConsents);
    setConsentId((current) =>
      nextConsents.some((item) => item.id === current && validConsent(item)) ? current : ""
    );
    setProviderReady(jobData.providerReady === true);
    setJobs(jobData.jobs ?? []);
    setGroups(jobData.groups ?? []);
  }, [galleryId]);

  const loadPhotos = useCallback(async (page: number, append: boolean) => {
    setPhotoLoading(true);
    setPhotoError("");
    try {
      // Gallery photo pages are zero-indexed. Page 0 is the first 100 photos.
      const response = await fetch(`/api/galleries/${galleryId}/photos?page=${page}`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load gallery photos.");
      }

      const nextPhotos: Photo[] = data.photos ?? [];
      setPhotos((current) => append ? [...current, ...nextPhotos] : nextPhotos);
      setPhotoPage(page);
      setHasMorePhotos(data.hasMore === true);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to load gallery photos.";
      setPhotoError(message);
      throw err;
    } finally {
      setPhotoLoading(false);
    }
  }, [galleryId]);

  useEffect(() => {
    let active = true;

    loadWorkspace()
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load face processing.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    loadPhotos(0, false).catch(() => undefined);

    return () => {
      active = false;
    };
  }, [loadWorkspace, loadPhotos]);

  useEffect(() => {
    const hasActiveJobs = jobs.some((job) => job.status === "queued" || job.status === "processing");
    if (!hasActiveJobs) return;

    const timer = window.setInterval(() => {
      loadWorkspace().catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to refresh processing status.");
      });
    }, 5000);

    return () => window.clearInterval(timer);
  }, [jobs, loadWorkspace]);

  function pointFromEvent(event: PointerEvent<HTMLDivElement>) {
    const image = imageRef.current;
    if (!image) return null;
    const rect = image.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!selectedPhoto || !activeConsents.some((item) => item.id === consentId) || !imageRef.current) return;
    const point = pointFromEvent(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragStart(point);
    setRegion(null);
    setError("");
    setNotice("");
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const x = Math.min(dragStart.x, point.x);
    const y = Math.min(dragStart.y, point.y);
    setRegion({
      x,
      y,
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y),
    });
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart) return;
    const point = pointFromEvent(event);
    setDragStart(null);
    if (!point) return;

    const next = {
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y),
    };

    if (next.width < 0.02 || next.height < 0.02) {
      setRegion(null);
      setError("Draw a larger rectangle around the person's face.");
      return;
    }
    setRegion(next);
  }

  async function queueProcessing() {
    if (!selectedPhoto || !consentId || !region || !activeConsents.some((item) => item.id === consentId)) {
      setError("Choose an active consenting subject, select a photo and draw a face region first.");
      return;
    }

    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/galleries/${galleryId}/face-processing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentId, photoId: selectedPhoto.id, faceRegion: region }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to queue face processing.");
      }
      setNotice(data.message || "Face-processing job queued.");
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to queue face processing.");
    } finally {
      setSubmitting(false);
    }
  }

  async function retryJob(jobId: string) {
    setRetryingJob(jobId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/galleries/${galleryId}/face-processing/jobs/${jobId}/retry`,
        { method: "POST" }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to retry this face-processing job.");
      }
      setNotice(data.message || "Face-processing job queued for another attempt.");
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to retry this face-processing job.");
    } finally {
      setRetryingJob(null);
    }
  }

  async function removeSelectedFace(embeddingId: string) {
    if (!window.confirm("Remove this selected face and delete its biometric embedding? This cannot be undone.")) return;
    setRemovingFace(embeddingId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/galleries/${galleryId}/face-processing/faces/${embeddingId}`,
        { method: "DELETE" }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to remove the selected face.");
      }
      setNotice(data.message || "Selected face removed.");
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to remove the selected face.");
    } finally {
      setRemovingFace(null);
    }
  }

  async function updateGroupReview(groupId: string, reviewStatus: "needs_review" | "reviewed") {
    setReviewingGroup(groupId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/galleries/${galleryId}/face-processing/groups/${groupId}/review`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewStatus }),
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to update the face-group review.");
      }
      setNotice(data.message || "Face-group review updated.");
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update the face-group review.");
    } finally {
      setReviewingGroup(null);
    }
  }

  const activeConsents = consents.filter(validConsent);

  return (
    <section className="mb-8 rounded-2xl border border-[#e8e3da] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#171717]">AI face processing</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-[#77766f]">
            Select one person with active documented consent, choose a photo and manually mark only that person's face. Include the full face from forehead to chin with a little space around it, and keep other faces outside the rectangle. The crop is checked for exactly one face. Other people in the gallery are not processed automatically.
          </p>
        </div>
        <span className="rounded-full bg-[#f5f2ec] px-3 py-1 text-xs font-medium text-[#34483b]">Photographer-reviewed</span>
      </div>

      {!providerReady && (
        <div role="status" className="mt-4 rounded-xl border border-[#e8e3da] bg-[#f5f2ec] p-4">
          <p className="text-sm font-medium text-[#34342f]">AI provider is not ready</p>
          <p className="mt-1 text-sm leading-6 text-[#77766f]">
            Face selection and consent records are available, but new jobs stay disabled until the HTTPS embedding service is reachable, its model is loaded, and the worker settings are valid.
          </p>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
        <div className="rounded-xl border border-[#eeeae3] p-4">
          <label htmlFor="face-consent-subject" className="mb-2 block text-sm font-medium text-[#34342f]">Consenting subject</label>
          <select
            id="face-consent-subject"
            value={consentId}
            onChange={(event) => {
              setConsentId(event.target.value);
              setRegion(null);
              setError("");
            }}
            className="w-full rounded-lg border border-[#ded8ce] bg-white px-3 py-2 text-sm text-[#34342f]"
          >
            <option value="">Choose active consent</option>
            {activeConsents.map((consent) => (
              <option key={consent.id} value={consent.id}>
                Subject {consents.findIndex((item) => item.id === consent.id) + 1} · {consent.subject_ref.slice(0, 8)}
              </option>
            ))}
          </select>

          <label htmlFor="face-photo" className="mb-2 mt-4 block text-sm font-medium text-[#34342f]">Gallery photo</label>
          <select
            id="face-photo"
            value={selectedPhoto?.id ?? ""}
            onChange={(event) => {
              const photo = photos.find((item) => item.id === event.target.value) ?? null;
              setSelectedPhoto(photo);
              setRegion(null);
              setError("");
            }}
            className="w-full rounded-lg border border-[#ded8ce] bg-white px-3 py-2 text-sm text-[#34342f]"
          >
            <option value="">Choose a photo</option>
            {photos.map((photo) => (
              <option key={photo.id} value={photo.id}>{photo.fileName}</option>
            ))}
          </select>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#99958c]">
              {photos.length} photo{photos.length === 1 ? "" : "s"} loaded
            </p>
            {hasMorePhotos && (
              <button
                type="button"
                onClick={() => void loadPhotos(photoPage + 1, true).catch(() => undefined)}
                disabled={photoLoading}
                className="text-xs font-medium text-[#34483b] underline underline-offset-2 disabled:opacity-50"
              >
                {photoLoading ? "Loading photos..." : "Load more photos"}
              </button>
            )}
          </div>
          {photoError && (
            <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {photoError}
            </p>
          )}
          {!photoError && !photoLoading && photos.length === 0 && (
            <p className="mt-2 rounded-lg bg-[#f5f2ec] p-3 text-sm text-[#77766f]">
              No ready photos are available in this gallery.
            </p>
          )}

          {selectedPhoto?.previewUrl ? (
            <div
              className="relative mt-4 inline-block max-w-full touch-none cursor-crosshair overflow-hidden rounded-lg bg-[#171717]"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDragStart(null)}
            >
              <img
                ref={imageRef}
                src={selectedPhoto.previewUrl}
                alt={selectedPhoto.fileName}
                draggable={false}
                className="block max-h-[520px] max-w-full select-none object-contain"
              />
              {region && (
                <div
                  className="pointer-events-none absolute border-2 border-[#b9a486] bg-[#b9a486]/20"
                  style={{
                    left: `${region.x * 100}%`,
                    top: `${region.y * 100}%`,
                    width: `${region.width * 100}%`,
                    height: `${region.height * 100}%`,
                  }}
                />
              )}
            </div>
          ) : (
            <p className="mt-4 rounded-lg bg-[#f5f2ec] p-6 text-center text-sm text-[#77766f]">
              {selectedPhoto ? "A preview is not available for this photo." : "Choose a photo to mark the consenting person's face."}
            </p>
          )}
          <p className="mt-2 text-xs text-[#99958c]">Drag a rectangle around one face. The coordinates are normalized to the displayed photo.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void queueProcessing()}
              disabled={!providerReady || submitting || !selectedPhoto || !consentId || !region || !activeConsents.some((item) => item.id === consentId)}
              className="rounded-lg bg-[#34483b] px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Queueing..." : "Process selected face"}
            </button>
            <button
              type="button"
              onClick={() => setRegion(null)}
              disabled={!region}
              className="rounded-lg border border-[#ded8ce] px-4 py-2 text-sm text-[#55534d] disabled:opacity-50"
            >
              Clear selection
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-[#eeeae3] p-4">
            <h3 className="text-sm font-semibold text-[#34342f]">Processing queue</h3>
            {loading ? <p className="mt-3 text-sm text-[#77766f]">Loading...</p> : jobs.length === 0 ? (
              <p className="mt-3 text-sm text-[#77766f]">No face-processing jobs yet.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {jobs.slice(0, 8).map((job) => (
                  <li key={job.id} className="border-b border-[#f0ede7] pb-3 last:border-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#34342f]">{job.job_type.replaceAll("_", " ")}</span>
                      <span className="rounded-full bg-[#f5f2ec] px-2 py-1 text-xs capitalize text-[#55534d]">{job.status}</span>
                    </div>
                    <p className="mt-1 break-all text-[11px] text-[#99958c]">
                      Job {job.id.slice(0, 8)} · attempt {job.attempts}/{job.max_attempts}
                    </p>
                    {job.error_message && <p className="mt-1 text-xs text-red-700">{job.error_message}</p>}
                    {job.status === "failed" && (
                      <button
                        type="button"
                        onClick={() => void retryJob(job.id)}
                        disabled={retryingJob !== null}
                        className="mt-2 rounded-md border border-[#b9a486] px-2.5 py-1.5 text-xs font-medium text-[#34483b] disabled:opacity-50"
                      >
                        {retryingJob === job.id ? "Queueing..." : "Retry job"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-[#eeeae3] p-4">
            <h3 className="text-sm font-semibold text-[#34342f]">Face groups</h3>
            {groups.length === 0 ? (
              <p className="mt-3 text-sm text-[#77766f]">No face groups yet.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {groups.map((group) => (
                  <li key={group.id} className="rounded-xl bg-[#f5f2ec] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-[#34342f]">{group.group_label}</p>
                        <p className="text-[11px] text-[#99958c]">Subject ref: {group.subject_ref.slice(0, 8)}</p>
                        <p className="text-xs text-[#77766f]">{group.face_count} selected face{group.face_count === 1 ? "" : "s"}</p>
                      </div>
                      <span className="rounded-full bg-white px-2 py-1 text-xs capitalize text-[#77766f]">
                        {group.review_status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      {group.reviewed_at && (
                        <p className="text-[11px] text-[#77766f]">
                          Reviewed {new Date(group.reviewed_at).toLocaleDateString("en-IN")}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => void updateGroupReview(
                          group.id,
                          group.review_status === "reviewed" ? "needs_review" : "reviewed"
                        )}
                        disabled={reviewingGroup !== null}
                        className="rounded-lg border border-[#b9a486] px-3 py-1.5 text-xs font-medium text-[#34483b] disabled:opacity-50"
                      >
                        {reviewingGroup === group.id
                          ? "Saving..."
                          : group.review_status === "reviewed"
                            ? "Return to review"
                            : "Mark reviewed"}
                      </button>
                    </div>
                    {group.members?.length ? (
                      <div className="mt-3 grid grid-cols-4 gap-2">
                        {group.members.slice(0, expandedGroups[group.id] ? group.members.length : 8).map((member) => (
                          <div key={member.id} className="min-w-0">
                            <div className="aspect-square overflow-hidden rounded-lg bg-white">
                              {member.thumbnailUrl ? (
                                <img
                                  src={member.thumbnailUrl}
                                  alt={member.fileName}
                                  loading="lazy"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full items-center justify-center px-1 text-center text-[10px] text-[#99958c]">
                                  Preview unavailable
                                </div>
                              )}
                            </div>
                            <p className="mt-1 truncate text-[10px] text-[#77766f]" title={member.fileName}>
                              {member.fileName}
                            </p>
                            <button
                              type="button"
                              onClick={() => void removeSelectedFace(member.embeddingId)}
                              disabled={removingFace !== null}
                              className="mt-1 text-[10px] font-medium text-red-700 underline underline-offset-2 disabled:opacity-50"
                              aria-label={`Remove selected face from ${member.fileName}`}
                            >
                              {removingFace === member.embeddingId ? "Removing..." : "Remove face"}
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-[#99958c]">No photo previews are available for this group.</p>
                    )}
                    {group.members && group.members.length > 8 && (
                      <button
                        type="button"
                        onClick={() => setExpandedGroups((current) => ({
                          ...current,
                          [group.id]: !current[group.id],
                        }))}
                        className="mt-2 text-xs font-medium text-[#34483b] underline underline-offset-2"
                      >
                        {expandedGroups[group.id]
                          ? "Show fewer photos"
                          : `Show all ${group.members.length} selected photos`}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs leading-5 text-[#99958c]">
              Groups are generated only from manually selected faces with active consent. Similarity grouping is automated and should be reviewed before client-facing use.
            </p>
          </div>
        </div>
      </div>

      {notice && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!activeConsents.length && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Face processing is locked because this gallery has no active, unexpired consent record.
        </p>
      )}
    </section>
  );
}
