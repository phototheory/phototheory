
import Link from "next/link";

export default function Footer() {
  return (
    <footer className="bg-[#171717] px-6 py-14 text-[#F5F2EC] md:px-16">
      <div className="mx-auto grid max-w-[1440px] gap-12 md:grid-cols-3">
        <div>
          <Link
            href="/"
            className="text-xl font-semibold tracking-[0.18em]"
          >
            PHOTOTHEORY
          </Link>
          <p className="mt-5 max-w-xs text-sm leading-7 text-white/50">
            Photography, intelligently connected.
            A better workspace for photographers and their clients.
          </p>
        </div>

        <div>
          <h3 className="text-xs tracking-[0.2em] text-[#B9A486]">
            EXPLORE
          </h3>
          <div className="mt-6 flex flex-col gap-4 text-sm text-white/65">
            <Link href="/#features">Features</Link>
            <Link href="/#about">About</Link>
            <Link href="/#contact">Contact</Link>
          </div>
        </div>

        <div>
          <h3 className="text-xs tracking-[0.2em] text-[#B9A486]">
            PRODUCT
          </h3>
          <div className="mt-6 flex flex-col gap-4 text-sm text-white/65">
            <Link href="/login">Sign in</Link>
            <Link href="/signup">Create account</Link>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-16 max-w-[1440px] border-t border-white/15 pt-7">
        <p className="text-xs tracking-wider text-white/40">
          © 2026 PHOTOTHEORY. ALL RIGHTS RESERVED.
        </p>
      </div>
    </footer>
  );
}
