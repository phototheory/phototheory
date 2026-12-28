
"use client";

import Link from "next/link";
import { useState } from "react";

const navigation = [
  { label: "Features", href: "/#features" },
  { label: "About", href: "/#about" },
  { label: "Contact", href: "/#contact" },
];

export default function Header() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="relative z-50 border-b border-black/10 bg-[#F5F2EC]">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-5 md:px-16">
        <Link
          href="/"
          className="text-xl font-semibold tracking-[0.18em]"
        >
          PHOTOTHEORY
        </Link>

        <nav className="hidden items-center gap-9 text-sm md:flex">
          {navigation.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="transition-opacity hover:opacity-50"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <Link
          href="/#contact"
          className="hidden border border-[#171717] px-5 py-2.5 text-xs tracking-wider transition hover:bg-[#171717] hover:text-white md:block"
        >
          GET STARTED
        </Link>

        <button
          type="button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
          className="text-sm tracking-widest md:hidden"
        >
          {menuOpen ? "CLOSE" : "MENU"}
        </button>
      </div>

      {menuOpen && (
        <nav className="flex flex-col gap-6 border-t border-black/10 px-6 py-8 md:hidden">
          {navigation.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              className="text-sm"
            >
              {item.label}
            </Link>
          ))}
          <Link
            href="/#contact"
            onClick={() => setMenuOpen(false)}
            className="text-sm font-medium"
          >
            GET STARTED
          </Link>
        </nav>
      )}
    </header>
  );
}
