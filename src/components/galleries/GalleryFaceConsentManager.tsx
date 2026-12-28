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

  async function updateConsent(subjectRef: string, action: "grant_consent" | "withdraw_consent", consentMethod?: "signed_form" | "other") {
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
          Only a documented signed form or other documented permission can be recorded here. A client-facing checkbox flow will be added separately.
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
                      {consent.withdrawn_at && <span>Withdrawn: {formatDate(consent.withdrawn_at)}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {consent.consent_status === "pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void updateConsent(consent.subject_ref, "grant_consent", "signed_form")}
                          disabled={isBusy}
                          className="rounded-lg border border-[#b9a486] px-3 py-2 text-sm font-medium text-[#34483b] disabled:opacity-50"
                        >
                          {isBusy ? "Saving..." : "Record signed consent"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateConsent(consent.subject_ref, "grant_consent", "other")}
                          disabled={isBusy}
                          className="rounded-lg border border-[#ded8ce] px-3 py-2 text-sm text-[#55534d] disabled:opacity-50"
                        >
                          Record other permission
                        </button>
                      </>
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
