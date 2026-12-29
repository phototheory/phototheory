"use client";

import { useCallback, useEffect, useState } from "react";

type Consent = {
  id: string;
  subject_ref: string;
  consent_status: "pending" | "granted" | "withdrawn" | "expired";
  consent_method: "web_checkbox" | "signed_form" | "other" | null;
  privacy_notice_version: string | null;
  consented_at: string | null;
  withdrawn_at: string | null;
  expires_at: string | null;
  evidence_file_name: string | null;
  evidence_mime_type: string | null;
  evidence_size_bytes: number | null;
  created_at: string;
};

type Props = {
  galleryId: string;
};

async function readConsents(galleryId: string): Promise<Consent[]> {
  const response = await fetch(`/api/galleries/${galleryId}/face-consents`, {
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.error || "Unable to load consent records.");
  }
  return data.consents ?? [];
}

function formatDate(value: string | null) {
  if (!value) return "Not recorded";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function GalleryFaceConsentManager({ galleryId }: Props) {
  const [consents, setConsents] = useState<Consent[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busySubject, setBusySubject] = useState<string | null>(null);
  const [uploadingSubject, setUploadingSubject] = useState<string | null>(null);
  const [evidenceFiles, setEvidenceFiles] = useState<Record<string, File | null>>({});
  const [expiryDates, setExpiryDates] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const rows = await readConsents(galleryId);
    setConsents(rows);
  }, [galleryId]);

  useEffect(() => {
    let active = true;
    readConsents(galleryId)
      .then((rows) => {
        if (active) {
          setConsents(rows);
          setError("");
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load consent records.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [galleryId]);

  async function createSubject() {
    setCreating(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/galleries/${galleryId}/face-consents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_subject" }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Unable to add subject.");
      await refresh();
      setMessage("Anonymous subject added. Face processing remains disabled until consent is recorded.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add subject.");
    } finally {
      setCreating(false);
    }
  }

  async function uploadEvidence(subjectRef: string) {
    const file = evidenceFiles[subjectRef];
    if (!file) {
      setError("Choose a PDF, JPEG, or PNG consent document first.");
      return;
    }

    setUploadingSubject(subjectRef);
    setError("");
    setMessage("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch(
        `/api/galleries/${galleryId}/face-consents/${subjectRef}/evidence`,
        { method: "POST", body: formData }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to upload consent evidence.");
      }
      await refresh();
      setEvidenceFiles((current) => ({ ...current, [subjectRef]: null }));
      setMessage("Private consent evidence uploaded. You can now record documented permission.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to upload consent evidence.");
    } finally {
      setUploadingSubject(null);
    }
  }

  async function updateConsent(
    subjectRef: string,
    action: "grant_consent" | "withdraw_consent",
    consentMethod?: "signed_form" | "other",
    expiresAt?: string | null
  ) {
    const prompt = action === "withdraw_consent"
      ? "Withdraw consent for this subject? New face processing must stop for this subject."
      : "Confirm that you have received and verified this person's documented consent to biometric face processing.";
    if (!window.confirm(prompt)) return;

    setBusySubject(subjectRef);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/galleries/${galleryId}/face-consents`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          subjectRef,
          confirmed: action === "grant_consent",
          consentMethod,
          expiresAt: expiresAt || null,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Unable to update consent.");
      await refresh();
      setMessage(action === "grant_consent"
        ? "Documented consent recorded. This does not start face processing yet."
        : "Consent withdrawn. This subject must be excluded from face processing.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update consent.");
    } finally {
      setBusySubject(null);
    }
  }

  const grantedCount = consents.filter((item) => item.consent_status === "granted" && (!item.expires_at || new Date(item.expires_at).getTime() > Date.now())).length;

  return (
    <section className="mb-8 rounded-2xl border border-[#e8e3da] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#171717]">AI face search consent</h2>
          <p className="mt-1 max-w-2xl text-sm text-[#77766f]">
            Keep an anonymous consent record for each person. Processing is available only after documented consent and a photographer manually selects that person's face.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void createSubject()}
          disabled={creating}
          className="rounded-lg bg-[#171717] px-4 py-2 text-sm font-medium text-white hover:bg-[#34342f] disabled:opacity-50"
        >
          {creating ? "Adding..." : "+ Add subject"}
        </button>
      </div>

      <div className="mt-4 rounded-xl border border-[#e8e3da] bg-[#f5f2ec] p-4">
        <p className="text-sm font-medium text-[#34342f]">Privacy notice</p>
        <p className="mt-1 text-sm leading-6 text-[#66645d]">
          Face search uses biometric face data to identify and group photos of a person within this gallery. Obtain that person's informed, documented permission before recording consent. They can withdraw permission. Do not add a subject or process their face if permission has not been received.
        </p>
        <p className="mt-2 text-xs text-[#77766f]">
          Upload a PDF, JPEG, or PNG copy of the signed form or other documented permission before recording consent. Evidence is stored privately and retained as an audit record after withdrawal. A client-facing checkbox flow will be added separately.
        </p>
      </div>

      {message && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{message}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="mt-4 flex flex-wrap gap-4 text-sm text-[#77766f]">
        <span>Subjects: {consents.length}</span>
        <span>Granted and unexpired: {grantedCount}</span>
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-[#77766f]">Loading consent records...</p>
      ) : consents.length === 0 ? (
        <p className="py-8 text-center text-sm text-[#77766f]">No subject records yet. Add a subject only after discussing face search with them.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {consents.map((consent, index) => {
            const expired = consent.consent_status === "granted" && !!consent.expires_at && new Date(consent.expires_at).getTime() <= Date.now();
            const status = expired ? "expired" : consent.consent_status;
            const isBusy = busySubject === consent.subject_ref;
            return (
              <article key={consent.id} className="rounded-xl border border-[#eeeae3] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-[#171717]">Subject {index + 1}</p>
                    <p className="mt-1 text-xs text-[#99958c]">Anonymous reference: {consent.subject_ref}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#77766f]">
                      <span className="rounded-full bg-[#f5f2ec] px-2.5 py-1 font-medium capitalize">{status.replace("_", " ")}</span>
                      {consent.consent_method && <span>Method: {consent.consent_method.replace("_", " ")}</span>}
                      {consent.consented_at && <span>Recorded: {formatDate(consent.consented_at)}</span>}
                      {consent.expires_at && <span>Expires: {formatDate(consent.expires_at)}</span>}
                      {consent.evidence_file_name && <span>Evidence: {consent.evidence_file_name}</span>}
                      {consent.withdrawn_at && <span>Withdrawn: {formatDate(consent.withdrawn_at)}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {consent.evidence_file_name && (
                      <a
                        href={`/api/galleries/${galleryId}/face-consents/${consent.subject_ref}/evidence`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-[#ded8ce] px-3 py-2 text-sm text-[#55534d]"
                      >
                        Download private evidence
                      </a>
                    )}
                    {(consent.consent_status === "pending" || consent.consent_status === "granted") && (
                      <button
                        type="button"
                        onClick={() => void updateConsent(consent.subject_ref, "withdraw_consent")}
                        disabled={isBusy}
                        className="rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        Withdraw
                      </button>
                    )}
                  </div>
                </div>
                {consent.consent_status === "pending" && (
                  <div className="mt-4 grid gap-3 border-t border-[#eeeae3] pt-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor={`consent-evidence-${consent.id}`} className="mb-1 block text-xs font-medium text-[#55534d]">
                        Documented permission evidence
                      </label>
                      {consent.evidence_file_name ? (
                        <p className="text-sm text-[#34483b]">Evidence attached: {consent.evidence_file_name}</p>
                      ) : (
                        <>
                          <input
                            id={`consent-evidence-${consent.id}`}
                            type="file"
                            accept="application/pdf,image/jpeg,image/png"
                            onChange={(event) => {
                              const file = event.target.files?.[0] ?? null;
                              setEvidenceFiles((current) => ({ ...current, [consent.subject_ref]: file }));
                            }}
                            disabled={uploadingSubject === consent.subject_ref}
                            className="block w-full text-xs text-[#55534d] file:mr-2 file:rounded-md file:border-0 file:bg-[#f5f2ec] file:px-3 file:py-2 file:text-xs file:font-medium file:text-[#34483b]"
                          />
                          <p className="mt-1 text-[11px] text-[#99958c]">PDF, JPEG or PNG. Maximum 10 MB. Stored privately.</p>
                          <button
                            type="button"
                            onClick={() => void uploadEvidence(consent.subject_ref)}
                            disabled={!evidenceFiles[consent.subject_ref] || uploadingSubject === consent.subject_ref}
                            className="mt-2 rounded-lg border border-[#b9a486] px-3 py-2 text-xs font-medium text-[#34483b] disabled:opacity-50"
                          >
                            {uploadingSubject === consent.subject_ref ? "Uploading..." : "Upload evidence"}
                          </button>
                        </>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`consent-expiry-${consent.id}`} className="mb-1 block text-xs font-medium text-[#55534d]">
                        Consent expiry (optional)
                      </label>
                      <input
                        id={`consent-expiry-${consent.id}`}
                        type="date"
                        min={new Date().toISOString().slice(0, 10)}
                        value={expiryDates[consent.subject_ref] ?? ""}
                        onChange={(event) => setExpiryDates((current) => ({
                          ...current,
                          [consent.subject_ref]: event.target.value,
                        }))}
                        className="w-full rounded-lg border border-[#ded8ce] bg-white px-3 py-2 text-sm text-[#34342f]"
                      />
                      <p className="mt-1 text-[11px] text-[#99958c]">Leave blank if the documented permission has no expiry date.</p>
                    </div>
                    <div className="flex flex-wrap gap-2 sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => void updateConsent(
                          consent.subject_ref,
                          "grant_consent",
                          "signed_form",
                          expiryDates[consent.subject_ref] || null
                        )}
                        disabled={isBusy || !consent.evidence_file_name}
                        className="rounded-lg border border-[#b9a486] px-3 py-2 text-sm font-medium text-[#34483b] disabled:opacity-50"
                      >
                        {isBusy ? "Saving..." : "Record signed consent"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void updateConsent(
                          consent.subject_ref,
                          "grant_consent",
                          "other",
                          expiryDates[consent.subject_ref] || null
                        )}
                        disabled={isBusy || !consent.evidence_file_name}
                        className="rounded-lg border border-[#ded8ce] px-3 py-2 text-sm text-[#55534d] disabled:opacity-50"
                      >
                        Record other permission
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-xs text-[#99958c]">
        Withdrawn records remain as a consent audit record. The withdrawal database function cancels queued jobs and deletes embeddings associated with that consent. Running jobs recheck consent before saving or completing.
      </p>
    </section>
  );
}
