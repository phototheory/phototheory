
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "PHOTOTHEORY | Photography, intelligently connected.",
    template: "%s | PHOTOTHEORY",
  },
  description:
    "PHOTOTHEORY is an intelligent photography platform for client galleries, AI-powered photo discovery and photography business management.",
  applicationName: "PHOTOTHEORY",
  keywords: [
    "photography platform",
    "photographer client galleries",
    "AI photo search",
    "photography business management",
    "wedding photography",
  ],
  openGraph: {
    title: "PHOTOTHEORY",
    description: "Photography, intelligently connected.",
    siteName: "PHOTOTHEORY",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className="antialiased">{children}</body>
    </html>
  );
}
