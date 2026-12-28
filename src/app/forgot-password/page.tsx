
import Link from "next/link";
import { resetPassword } from "./actions";

export const instant = false;

type ForgotPasswordPageProps = {
  searchParams: Promise<{
    error?: string;
    message?: string;
  }>;
};

export default async function ForgotPasswordPage({
  searchParams,
}: ForgotPasswordPageProps) {
  const params = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F2EC] px-6 py-16">
      <div className="w-full max-w-lg">
        <Link href="/" className="text-xl font-semibold tracking-[0.18em]">
          PHOTOTHEORY
        </Link>

        <div className="mt-12">
          <p className="text-xs tracking-[0.3em] text-[#77766F]">
            ACCOUNT RECOVERY
          </p>
          <h1 className="mt-4 text-4xl font-medium">
            Forgot your password?
          </h1>
          <p className="mt-4 text-sm leading-7 text-[#77766F]">
            Enter your registered email address. We'll send you a link to
            reset your password.
          </p>
        </div>

        {params.message === "sent" && (
          <div role="status" className="mt-7 border border-[#34483B]/30 bg-white p-4 text-sm leading-7 text-[#34483B]">
            If an account exists for that email, a password reset link has been sent.
            Please check your inbox.
          </div>
        )}

        {params.error && (
          <div role="alert" className="mt-7 border border-red-300 bg-white p-4 text-sm leading-7 text-red-700">
            {params.error}
          </div>
        )}

        <form action={resetPassword} className="mt-10 space-y-6">
          <div>
            <label htmlFor="email" className="mb-2 block text-sm">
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

          <button
            type="submit"
            className="w-full bg-[#171717] px-6 py-4 text-xs tracking-[0.2em] text-white transition hover:bg-[#34483B]"
          >
            SEND RESET LINK
          </button>
        </form>

        <p className="mt-8 text-center text-sm text-[#77766F]">
          Remember your password?{" "}
          <Link href="/login" className="font-medium text-[#171717] underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
