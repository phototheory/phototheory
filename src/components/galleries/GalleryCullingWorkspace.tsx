"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";

type GalleryPhoto = {
  id: string;
  fileName: string;
  width: number | null;
  height: number | null;
  previewUrl: string | null;
  thumbnailUrl: string | null;
};

type CullingResult = {
  photo_id: string;
  width: number;
  height: number;
  sharpness_score: number;
  exposure_score: number;
  resolution_score: number;
  quality_score: number;
  flags: string[];
  duplicate_of_photo_id: string | null;
  decision: "undecided" | "keep" | "reject";
  analyzed_at: string;
};

const MAX_SELECTION = 4;

function scoreLabel(value: number) {
  return Number(value).toFixed(0);
}

export default function GalleryCullingWorkspace({
  galleryId,
}: {
  galleryId: string;
}) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [results, setResults] = useState<Record<string, CullingResult>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [activeJobIds, setActiveJobIds] = useState<string[]>([]);
  const [savingPhotoId, setSavingPhotoId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPhotos = useCallback(async (nextPage: number, append = false) => {
    const response = await fetch(
      `/api/galleries/${galleryId}/photos?page=${nextPage}`,
      { cache: "no-store" }
    );
    const payload = await response.json();

    if (!response.ok || !payload.success) {
      throw new Error(payload.error || "Unable to load gallery photos.");
    }

    const rows = (Array.isArray(payload.photos) ? payload.photos : []).map(
      (photo: Record<string, unknown>) => ({
        id: String(photo.id),
        fileName: String(photo.fileName || photo.file_name || "Untitled photo"),
        width: typeof photo.width === "number" ? photo.width : null,
        height: typeof photo.height === "number" ? photo.height : null,
        previewUrl: typeof photo.previewUrl === "string" ? photo.previewUrl : null,
        thumbnailUrl: typeof photo.thumbnailUrl === "string" ? photo.thumbnailUrl : null,
      })
    ) as GalleryPhoto[];

    setPhotos((current) => append ? [...current, ...rows] : rows);
    setPage(nextPage);
    setHasMore(payload.hasMore === true);
  }, [galleryId]);

  const loadResults = useCallback(async () => {
    const next: Record<string, CullingResult> = {};
    const activeJobs: string[] = [];
    let offset = 0;

    while (true) {
      const response = await fetch(
        `/api/galleries/${galleryId}/culling?offset=${offset}`,
        { cache: "no-store" }
      );
      const payload = await response.json();

      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to load culling results.");
      }

      for (const item of (Array.isArray(payload.results) ? payload.results : []) as CullingResult[]) {
        next[item.photo_id] = item;
      }

      if (offset === 0 && Array.isArray(payload.activeJobs)) {
        for (const job of payload.activeJobs as Array<{ id?: unknown }>) {
          if (typeof job.id === "string") activeJobs.push(job.id);
        }
      }

      if (typeof payload.nextOffset !== "number") break;
      offset = payload.nextOffset;
    }

    setResults(next);
    setActiveJobIds(activeJobs);
  }, [galleryId]);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError("");
      try {
        await Promise.all([loadPhotos(0), loadResults()]);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to load photo culling.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [loadPhotos, loadResults]);

  useEffect(() => {
    if (activeJobIds.length === 0) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function pollJobs() {
      try {
        const response = await fetch(
          `/api/galleries/${galleryId}/culling?jobIds=${activeJobIds.join(",")}`,
          { cache: "no-store" }
        );
        const payload = await response.json();

        if (!response.ok || !payload.success || !Array.isArray(payload.jobs)) {
          throw new Error(payload.error || "Unable to check photo analysis progress.");
        }

        if (!active) return;
        const jobs = payload.jobs as Array<{ id: string; status: string; error_message?: string | null }>;
        const finished = jobs.every(
          (job) => job.status === "completed" || job.status === "failed"
        );

        if (finished) {
          setActiveJobIds((current) =>
            current.filter((id) => !activeJobIds.includes(id))
          );
          await loadResults();
          const failed = jobs.filter((job) => job.status === "failed");
          const missingCount = Math.max(0, activeJobIds.length - jobs.length);

          if (failed.length > 0) {
            setNotice(
              `Finished processing. ${jobs.length - failed.length} photo(s) analyzed, ${failed.length} failed.`
            );
            setError("Some photos could not be analyzed. You can retry those photos.");
          } else if (missingCount > 0) {
            setNotice(
              `Finished checking the queue. ${missingCount} job(s) were no longer available, possibly because their photos were removed.`
            );
          } else {
            setNotice(`Successfully analyzed ${jobs.length} photo(s).`);
          }
          return;
        }

        setNotice("Photo analysis is queued or processing. You can continue reviewing this gallery.");
        timer = setTimeout(() => { void pollJobs(); }, 5000);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to check photo analysis progress.");
          timer = setTimeout(() => { void pollJobs(); }, 10000);
        }
      }
    }

    void pollJobs();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [activeJobIds, galleryId, loadResults]);

  const summary = useMemo(() => {
    const rows = Object.values(results);
    return {
      analyzed: rows.length,
      keep: rows.filter((row) => row.decision === "keep").length,
      reject: rows.filter((row) => row.decision === "reject").length,
      duplicates: rows.filter((row) => row.duplicate_of_photo_id).length,
      flagged: rows.filter((row) => row.flags.length > 0).length,
    };
  }, [results]);

  function toggleSelection(photoId: string) {
    setSelectedIds((current) => {
      if (current.includes(photoId)) {
        return current.filter((id) => id !== photoId);
      }
      if (current.length >= MAX_SELECTION) {
        setNotice(`Analyze up to ${MAX_SELECTION} photos at a time.`);
        return current;
      }
      return [...current, photoId];
    });
  }

  async function analyzeSelected() {
    if (selectedIds.length === 0 || analyzing) return;

    setAnalyzing(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(`/api/galleries/${galleryId}/culling`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: selectedIds }),
      });
      const payload = await response.json();

      if (!response.ok || !payload.success || !Array.isArray(payload.jobs)) {
        throw new Error(payload.error || "Unable to queue photo analysis.");
      }

      const jobIds = payload.jobs
        .map((job: Record<string, unknown>) => job.id)
        .filter((id: unknown): id is string => typeof id === "string");

      if (jobIds.length === 0) {
        throw new Error("No analysis jobs were returned. Please try again.");
      }

      setActiveJobIds((current) =>
        Array.from(new Set([...current, ...jobIds]))
      );
      setSelectedIds([]);
      setNotice(`Queued ${jobIds.length} photo(s) for background analysis. Progress will update here.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to queue photo analysis.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function saveDecision(
    photoId: string,
    decision: CullingResult["decision"]
  ) {
    setSavingPhotoId(photoId);
    setError("");
    setNotice("");

    try {
      const response = await fetch(`/api/galleries/${galleryId}/culling`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId, decision }),
      });
      const payload = await response.json();

      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to save your decision.");
      }

      setResults((current) => ({
        ...current,
        [photoId]: { ...current[photoId], decision },
      }));
      setNotice("Your culling decision was saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your decision.");
    } finally {
      setSavingPhotoId(null);
    }
  }

  async function loadMore() {
    if (!hasMore || loading) return;
    setLoading(true);
    try {
      await loadPhotos(page + 1, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load more photos.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Analyzed", summary.analyzed],
          ["Marked keep", summary.keep],
          ["Marked reject", summary.reject],
          ["Possible duplicates", summary.duplicates],
          ["Needs review", summary.flagged],
        ].map(([label, value]) => (
          <div key={label} className="border border-black/10 bg-white p-4">
            <p className="text-xs uppercase tracking-wider text-[#77766F]">{label}</p>
            <p className="mt-2 text-2xl font-medium text-[#34483B]">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 border border-black/10 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#252720]">Select photos to analyze</p>
          <p className="mt-1 text-xs text-[#77766F]">
            Choose up to {MAX_SELECTION} photos per batch. Analysis runs in the background using the stored originals.
          </p>
        </div>
        <button
          type="button"
          onClick={analyzeSelected}
          disabled={selectedIds.length === 0 || analyzing}
          className="bg-[#34483B] px-5 py-3 text-xs font-medium tracking-wider text-white transition hover:bg-[#26382E] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {analyzing ? "ANALYZING..." : `ANALYZE SELECTED (${selectedIds.length})`}
        </button>
      </div>

      {error && (
        <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>
      )}
      {notice && (
        <p role="status" className="border border-[#B9A486]/40 bg-white p-3 text-sm text-[#34483B]">{notice}</p>
      )}

      {loading && photos.length === 0 ? (
        <p className="py-12 text-center text-sm text-[#77766F]">Loading gallery photos...</p>
      ) : photos.length === 0 ? (
        <div className="border border-dashed border-black/20 bg-white px-6 py-16 text-center">
          <p className="text-sm text-[#77766F]">This gallery does not have any ready photos yet.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {photos.map((photo) => {
            const result = results[photo.id];
            const selected = selectedIds.includes(photo.id);
            const imageUrl = photo.thumbnailUrl || photo.previewUrl;

            return (
              <article key={photo.id} className={`overflow-hidden border bg-white ${selected ? "border-[#34483B] ring-1 ring-[#34483B]" : "border-black/10"}`}>
                <button
                  type="button"
                  onClick={() => toggleSelection(photo.id)}
                  aria-pressed={selected}
                  className="block w-full text-left"
                >
                  <div className="relative aspect-[4/3] bg-[#F5F2EC]">
                    {imageUrl ? (
                      <Image
                        src={imageUrl}
                        alt={photo.fileName}
                        fill
                        unoptimized
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                        className="object-contain"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-[#77766F]">Preview unavailable</div>
                    )}
                    <span className="absolute left-3 top-3 bg-white/95 px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-[#34483B]">
                      {selected ? "Selected" : result ? "Analyzed" : "Not analyzed"}
                    </span>
                  </div>
                  <div className="p-4">
                    <p className="truncate text-sm font-medium text-[#252720]">{photo.fileName}</p>
                    <p className="mt-1 text-xs text-[#77766F]">
                      {photo.width && photo.height ? `${photo.width} × ${photo.height}` : "Dimensions unavailable"}
                    </p>
                  </div>
                </button>

                {result && (
                  <div className="border-t border-black/10 px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs uppercase tracking-wider text-[#77766F]">Quality score</span>
                      <strong className="text-lg text-[#34483B]">{scoreLabel(result.quality_score)}/100</strong>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-[#77766F]">
                      <span>Sharp {scoreLabel(result.sharpness_score)}</span>
                      <span>Light {scoreLabel(result.exposure_score)}</span>
                      <span>Size {scoreLabel(result.resolution_score)}</span>
                    </div>
                    {result.flags.length > 0 && (
                      <p className="mt-2 text-xs text-amber-800">
                        {result.flags.map((flag) => flag.replaceAll("_", " ")).join(" · ")}
                      </p>
                    )}
                    {result.duplicate_of_photo_id && (
                      <p className="mt-2 text-xs text-amber-800">Possible duplicate of another analyzed photo.</p>
                    )}
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => saveDecision(photo.id, "keep")}
                        disabled={savingPhotoId === photo.id}
                        className={`flex-1 border px-3 py-2 text-xs ${result.decision === "keep" ? "border-[#34483B] bg-[#34483B] text-white" : "border-black/15 text-[#34483B] hover:bg-[#F5F2EC]"}`}
                      >
                        KEEP
                      </button>
                      <button
                        type="button"
                        onClick={() => saveDecision(photo.id, "reject")}
                        disabled={savingPhotoId === photo.id}
                        className={`flex-1 border px-3 py-2 text-xs ${result.decision === "reject" ? "border-[#8B3A32] bg-[#8B3A32] text-white" : "border-black/15 text-[#8B3A32] hover:bg-[#F5F2EC]"}`}
                      >
                        REJECT
                      </button>
                      <button
                        type="button"
                        onClick={() => saveDecision(photo.id, "undecided")}
                        disabled={savingPhotoId === photo.id}
                        className="border border-black/15 px-3 py-2 text-xs text-[#77766F] hover:bg-[#F5F2EC]"
                      >
                        RESET
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="text-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loading}
            className="border border-[#34483B] px-6 py-3 text-xs tracking-wider text-[#34483B] hover:bg-white disabled:opacity-50"
          >
            {loading ? "LOADING..." : "LOAD MORE PHOTOS"}
          </button>
        </div>
      )}

      <p className="text-xs leading-5 text-[#77766F]">
        Culling scores are technical hints, not a verdict on artistic value. Similarity checks are heuristic. Review every suggestion yourself. No photos are deleted by this feature.
      </p>
    </section>
  );
}
