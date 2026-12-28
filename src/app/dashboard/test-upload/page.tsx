
"use client";

import { useState } from "react";

const STUDIO_ID = "188881aa-3cea-4caa-9695-8e27d625410e";
const GALLERY_ID = "e99d8348-87c7-4be0-b167-744d94c34643";

export default function TestPhotoUploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string>("");

  async function handleUpload() {
    if (!file) {
      setResult("Please select an image first.");
      return;
    }

    const formData = new FormData();
    formData.append("studioId", STUDIO_ID);
    formData.append("galleryId", GALLERY_ID);
    formData.append("file", file);

    setLoading(true);
    setResult("");

    try {
      const response = await fetch("/api/photos/upload", {
        method: "POST",
        body: formData,
        cache: "no-store",
      });

      const data = await response.json();

      setResult(
        JSON.stringify(
          {
            httpStatus: response.status,
            success: response.ok,
            response: data,
          },
          null,
          2
        )
      );
    } catch (error) {
      setResult(
        error instanceof Error
          ? error.message
          : "An unexpected upload error occurred."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <p className="text-sm uppercase tracking-widest text-neutral-500">
        PHOTOTHEORY / Development
      </p>

      <h1 className="mt-4 text-3xl font-semibold">
        Photo Upload Test
      </h1>

      <p className="mt-3 text-neutral-600">
        Test original photo storage, preview generation,
        thumbnail generation and database insertion.
      </p>

      <div className="mt-8 rounded-xl border border-neutral-200 p-6">
        <p className="text-sm font-medium">Test gallery</p>
        <p className="mt-2 break-all text-xs text-neutral-500">
          {GALLERY_ID}
        </p>

        <div className="mt-6">
          <label
            htmlFor="photo"
            className="mb-2 block text-sm font-medium"
          >
            Select a test photograph
          </label>

          <input
            id="photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) =>
              setFile(event.target.files?.[0] ?? null)
            }
            className="block w-full text-sm"
          />
        </div>

        {file && (
          <p className="mt-3 text-sm text-neutral-600">
            {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
          </p>
        )}

        <button
          type="button"
          onClick={handleUpload}
          disabled={!file || loading}
          className="mt-6 rounded-lg bg-neutral-900 px-6 py-3 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Uploading..." : "Upload test photo"}
        </button>
      </div>

      {result && (
        <pre className="mt-8 overflow-x-auto rounded-xl bg-neutral-100 p-5 text-xs leading-6">
          {result}
        </pre>
      )}
    </main>
  );
}
