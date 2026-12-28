import type { Metadata } from "next";
import { Suspense } from "react";
import PublicGallery from "@/components/public/PublicGallery";

export const metadata: Metadata = {
  title: "Private Gallery | PHOTOTHEORY",
  robots: {
    index: false,
    follow: false,
  },
};

type SharePageProps = {
  params: Promise<{ token: string }>;
};

async function SharePageContent({ params }: SharePageProps) {
  const { token } = await params;

  return <PublicGallery token={token} />;
}

function SharePageLoading() {
  return (
    <main
      aria-busy="true"
      className="min-h-screen bg-[#F5F2EC] text-[#171717]"
    >
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6">
          <span className="text-sm font-semibold tracking-[0.2em]">
            PHOTOTHEORY
          </span>
          <span className="text-[10px] tracking-[0.18em] text-[#77766F]">
            PRIVATE CLIENT GALLERY
          </span>
        </div>
      </header>
      <section className="flex min-h-[70vh] items-center justify-center px-6">
        <div role="status" className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#B9A486] border-t-transparent" />
          <p className="mt-5 text-xs tracking-[0.2em] text-[#77766F]">
            OPENING YOUR GALLERY
          </p>
        </div>
      </section>
    </main>
  );
}

export default function SharePage({ params }: SharePageProps) {
  return (
    <Suspense fallback={<SharePageLoading />}>
      <SharePageContent params={params} />
    </Suspense>
  );
}
