
import Link from "next/link";
import { signup } from "./actions";

export const instant = false;


type SignupPageProps = {
  searchParams: Promise<{
    error?: string;
    message?: string;
  }>;
};

export default async function SignupPage({ searchParams }: SignupPageProps) {
  const params = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F2EC] px-6 py-16">
      <div className="w-full max-w-lg">
        <Link href="/" className="text-xl font-semibold tracking-[0.18em]">
          PHOTOTHEORY
        </Link>

        <div className="mt-12">
          <p className="text-xs tracking-[0.3em] text-[#77766F]">
            YOUR PHOTOGRAPHY WORKSPACE
          </p>
          <h1 className="mt-4 text-4xl font-medium">
            Create your account.
          </h1>
          <p className="mt-4 text-sm leading-7 text-[#77766F]">
            Join PHOTOTHEORY and bring your photography business together.
          </p>
        </div>

        {params.message === "check-email" && (
          <div role="status" className="mt-7 border border-[#34483B]/30 bg-white p-4 text-sm leading-7 text-[#34483B]">
            Your registration has been submitted. Check your email for the confirmation link before signing in.
          </div>
        )}

        {params.error && (
          <div role="alert" className="mt-7 border border-red-300 bg-white p-4 text-sm leading-7 text-red-700">
            {params.error}
          </div>
        )}

        <form action={signup} className="mt-10 space-y-6">
          <div>
            <label htmlFor="fullName" className="mb-2 block text-sm">
              Full name
            </label>
            <input
              id="fullName"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              maxLength={100}
              className="w-full border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#34483B]"
              placeholder="Your full name"
            />
          </div>

          <div>
            <label htmlFor="studioName" className="mb-2 block text-sm">
              Studio or business name
            </label>
            <input
              id="studioName"
              name="studioName"
              type="text"
              maxLength={120}
              autoComplete="organization"
              className="w-full border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#34483B]"
              placeholder="Your photography studio"
            />
          </div>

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

          <div>
            <label htmlFor="password" className="mb-2 block text-sm">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="w-full border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#34483B]"
              placeholder="At least 8 characters"
            />
          </div>

          <label className="flex items-start gap-3 text-sm leading-6 text-[#77766F]">
            <input
              type="checkbox"
              name="terms"
              value="accepted"
              required
              className="mt-1 accent-[#34483B]"
            />
            <span>
              I agree to the Terms of Service and Privacy Policy.
            </span>
          </label>

          <button
            type="submit"
            className="w-full bg-[#171717] px-6 py-4 text-xs tracking-[0.2em] text-white transition hover:bg-[#34483B]"
          >
            CREATE ACCOUNT
          </button>
        </form>

        <p className="mt-8 text-center text-sm text-[#77766F]">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-[#171717] underline">
            Sign in
          </Link>
        </p>

        <Link href="/" className="mt-10 block text-center text-xs text-[#77766F]">
          ← Back to homepage
        </Link>
      </div>
    </main>
  );
}
