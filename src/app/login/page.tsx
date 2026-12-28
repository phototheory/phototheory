
import Link from "next/link";
import { login } from "./actions";

export const instant = false;

type LoginPageProps = {
  searchParams: Promise<{
    error?: string;
    message?: string;
  }>;
};

export default async function LoginPage({
  searchParams,
}: LoginPageProps) {
  const params = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F2EC] px-6 py-16">
      <div className="w-full max-w-lg">
        <Link
          href="/"
          className="text-xl font-semibold tracking-[0.18em]"
        >
          PHOTOTHEORY
        </Link>

        <div className="mt-12">
          <p className="text-xs tracking-[0.3em] text-[#77766F]">
            YOUR PHOTOGRAPHY WORKSPACE
          </p>

          <h1 className="mt-4 text-4xl font-medium">
            Welcome back.
          </h1>

          <p className="mt-4 text-sm leading-7 text-[#77766F]">
            Sign in to manage your studio, galleries and clients.
          </p>
        </div>

        {params.message === "verified" && (
          <div
            role="status"
            className="mt-7 border border-[#34483B]/30 bg-white p-4 text-sm leading-7 text-[#34483B]"
          >
            Your email has been verified. You can now sign in.
          </div>
        )}

        {params.message === "password-updated" && (
          <div
            role="status"
            className="mt-7 border border-[#34483B]/30 bg-white p-4 text-sm leading-7 text-[#34483B]"
          >
            Your password has been updated. Please sign in with your new password.
          </div>
        )}

        {params.error && (
          <div
            role="alert"
            className="mt-7 border border-red-300 bg-white p-4 text-sm leading-7 text-red-700"
          >
            {params.error === "confirmation"
              ? "Your confirmation link is invalid or expired. Please request a new one."
              : params.error}
          </div>
        )}

        <form action={login} className="mt-10 space-y-6">
          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-sm"
            >
              Email address
            </label>

            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="w-full border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#34483B]"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm"
            >
              Password
            </label>

            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="w-full border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#34483B]"
              placeholder="Enter your password"
            />

            <div className="mt-3 text-right">
              <Link
                href="/forgot-password"
                className="text-sm text-[#77766F] underline hover:text-[#171717]"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <button
            type="submit"
            className="w-full bg-[#171717] px-6 py-4 text-xs tracking-[0.2em] text-white transition hover:bg-[#34483B]"
          >
            SIGN IN
          </button>
        </form>

        <p className="mt-8 text-center text-sm text-[#77766F]">
          Don't have an account?{" "}
          <Link
            href="/signup"
            className="font-medium text-[#171717] underline"
          >
            Create account
          </Link>
        </p>

        <Link
          href="/"
          className="mt-10 block text-center text-xs text-[#77766F]"
        >
          ← Back to homepage
        </Link>
      </div>
    </main>
  );
}
