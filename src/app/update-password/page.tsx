
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { updatePassword } from "./actions";

type UpdatePasswordPageProps = {
  searchParams: Promise<{
    error?: string;
  }>;
};

async function UpdatePasswordPageContent({ searchParams }: UpdatePasswordPageProps) {
  await connection();

  const params = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?error=Please%20open%20a%20valid%20password%20reset%20link.");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F2EC] px-6 py-16">
      <div className="w-full max-w-lg">
        <Link href="/" className="text-xl font-semibold tracking-[0.18em]">
          PHOTOTHEORY
        </Link>

        <div className="mt-12">
          <p className="text-xs tracking-[0.3em] text-[#77766F]">
            ACCOUNT SECURITY
          </p>

          <h1 className="mt-4 text-4xl font-medium">
            Create a new password.
          </h1>

          <p className="mt-4 text-sm leading-7 text-[#77766F]">
            Choose a new password for your PHOTOTHEORY account.
          </p>
        </div>

        {params.error && (
          <div role="alert" className="mt-7 border border-red-300 bg-white p-4 text-sm leading-7 text-red-700">
            {params.error}
          </div>
        )}

        <form action={updatePassword} className="mt-10 space-y-6">
          <div>
            <label htmlFor="password" className="mb-2 block text-sm">
              New password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              minLength={8}
              autoComplete="new-password"
              required
              className="w-full border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#34483B]"
              placeholder="At least 8 characters"
            />
          </div>

          <div>
            <label htmlFor="confirmPassword" className="mb-2 block text-sm">
              Confirm new password
            </label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              minLength={8}
              autoComplete="new-password"
              required
              className="w-full border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#34483B]"
              placeholder="Enter your password again"
            />
          </div>

          <button
            type="submit"
            className="w-full bg-[#171717] px-6 py-4 text-xs tracking-[0.2em] text-white transition hover:bg-[#34483B]"
          >
            UPDATE PASSWORD
          </button>
        </form>
      </div>
    </main>
  );
}

function UpdatePasswordLoading() {
  return (
    <main
      aria-busy="true"
      className="flex min-h-screen items-center justify-center bg-[#F5F2EC] px-6 py-16"
    >
      <div className="w-full max-w-lg">
        <p role="status" className="text-sm text-[#77766F]">
          Checking your password reset link...
        </p>
        <div className="mt-12 animate-pulse">
          <div className="h-3 w-32 bg-[#B9A486]/40" />
          <div className="mt-5 h-10 w-80 max-w-full bg-white/70" />
          <div className="mt-4 h-4 w-full bg-white/60" />
          <div className="mt-10 space-y-6">
            <div className="h-14 border border-black/10 bg-white" />
            <div className="h-14 border border-black/10 bg-white" />
            <div className="h-14 bg-[#171717]/15" />
          </div>
        </div>
      </div>
    </main>
  );
}

export default function UpdatePasswordPage({ searchParams }: UpdatePasswordPageProps) {
  return (
    <Suspense fallback={<UpdatePasswordLoading />}>
      <UpdatePasswordPageContent searchParams={searchParams} />
    </Suspense>
  );
}
