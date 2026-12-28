
import Link from "next/link";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";

const features = [
  {
    number: "01",
    title: "Beautiful client galleries",
    description:
      "Deliver photographs through private, elegant galleries designed to make every collection feel special.",
    label: "PHOTO DELIVERY",
  },
  {
    number: "02",
    title: "AI-powered photo discovery",
    description:
      "Let clients discover their photographs using a selfie, with secure and permission-based face matching.",
    label: "INTELLIGENT SEARCH",
  },
  {
    number: "03",
    title: "Your photography business",
    description:
      "Manage clients, projects, bookings and payments from one organised workspace.",
    label: "BUSINESS MANAGEMENT",
  },
];

const steps = [
  {
    number: "01",
    title: "Upload your photographs",
    description:
      "Organise your photos and create beautiful private galleries for every client.",
  },
  {
    number: "02",
    title: "Share with your clients",
    description:
      "Send a private gallery link and let clients explore their memories.",
  },
  {
    number: "03",
    title: "Discover with AI",
    description:
      "Help guests find their photographs through permission-based AI face search.",
  },
];

export default function Home() {
  return (
    <>
      <Header />

      <main className="overflow-hidden bg-[#F5F2EC] text-[#171717]">

        {/* HERO SECTION */}
        <section className="mx-auto grid min-h-[680px] max-w-[1440px] items-center gap-12 px-6 py-20 md:grid-cols-2 md:px-16 md:py-24">

          <div>
            <p className="mb-7 text-xs font-medium tracking-[0.3em] text-[#77766F]">
              THE PHOTOGRAPHER'S WORKSPACE
            </p>

            <h1 className="max-w-2xl text-5xl font-medium leading-[1.12] tracking-tight md:text-7xl">
              Photography,
              <br />
              intelligently
              <br />
              connected.
            </h1>

            <p className="mt-8 max-w-lg text-base leading-8 text-[#77766F]">
              One thoughtfully designed platform to deliver photographs,
              discover memories with AI and manage your photography business.
            </p>

            <div className="mt-10 flex flex-wrap gap-4">
              <Link
                href="#features"
                className="bg-[#171717] px-7 py-4 text-xs tracking-widest text-white transition hover:bg-[#34483B]"
              >
                EXPLORE THE PLATFORM
              </Link>

              <Link
                href="#about"
                className="border border-[#171717]/30 px-7 py-4 text-xs tracking-widest transition hover:border-[#171717]"
              >
                DISCOVER MORE
              </Link>
            </div>

            <div className="mt-16 flex flex-wrap gap-10 border-t border-[#171717]/15 pt-7">
              <div>
                <p className="text-2xl font-medium">01</p>
                <p className="mt-1 text-xs tracking-wider text-[#77766F]">
                  ONE PLATFORM
                </p>
              </div>

              <div>
                <p className="text-2xl font-medium">AI</p>
                <p className="mt-1 text-xs tracking-wider text-[#77766F]">
                  SMART DISCOVERY
                </p>
              </div>

              <div>
                <p className="text-2xl font-medium">∞</p>
                <p className="mt-1 text-xs tracking-wider text-[#77766F]">
                  CREATIVE POSSIBILITIES
                </p>
              </div>
            </div>
          </div>

          <div
            className="relative min-h-[420px] overflow-hidden bg-cover bg-center md:min-h-[570px]"
            style={{
              backgroundImage:
                "url('https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1400&q=85')",
            }}
          >
            <div className="absolute inset-0 bg-black/10" />

            <div className="absolute bottom-6 left-6 bg-[#F5F2EC] px-5 py-4">
              <p className="text-[10px] tracking-[0.25em] text-[#77766F]">
                EVERY FRAME MATTERS
              </p>

              <p className="mt-1 text-sm tracking-wide">
                Made for photographers.
              </p>
            </div>
          </div>
        </section>

        {/* ABOUT SECTION */}
        <section
          id="about"
          className="border-y border-[#171717]/10 px-6 py-20 md:px-16 md:py-28"
        >
          <div className="mx-auto max-w-[1440px]">
            <p className="text-xs tracking-[0.3em] text-[#77766F]">
              A NEW WAY TO WORK WITH PHOTOGRAPHY
            </p>

            <h2 className="mt-6 max-w-4xl text-3xl font-medium leading-snug md:text-6xl">
              Your photographs deserve more than just a place to be stored.
            </h2>

            <p className="mt-8 max-w-2xl text-base leading-8 text-[#77766F]">
              PHOTOTHEORY brings photography delivery, intelligent photo
              discovery and business management together in one place.
              Built to make the entire photography experience simpler.
            </p>
          </div>
        </section>

        {/* FEATURES SECTION */}
        <section
          id="features"
          className="px-6 py-20 md:px-16 md:py-28"
        >
          <div className="mx-auto max-w-[1440px]">
            <div className="mb-16 flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <div>
                <p className="text-xs tracking-[0.3em] text-[#77766F]">
                  THE PHOTOTHEORY EXPERIENCE
                </p>

                <h2 className="mt-5 text-4xl font-medium md:text-6xl">
                  Everything in one place.
                </h2>
              </div>

              <p className="max-w-sm text-sm leading-7 text-[#77766F]">
                From the first client enquiry to the final photograph
                delivery, bring your entire workflow together.
              </p>
            </div>

            <div className="grid gap-10 md:grid-cols-3">
              {features.map((feature) => (
                <article
                  key={feature.number}
                  className="border-t border-[#171717]/20 pt-7"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs tracking-widest text-[#B9A486]">
                      {feature.number}
                    </p>

                    <span className="text-[10px] tracking-widest text-[#77766F]">
                      {feature.label}
                    </span>
                  </div>

                  <h3 className="mt-10 text-2xl font-medium">
                    {feature.title}
                  </h3>

                  <p className="mt-5 text-sm leading-7 text-[#77766F]">
                    {feature.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* AI FEATURE SECTION */}
        <section className="bg-[#EAE5DC] px-6 py-20 md:px-16 md:py-28">
          <div className="mx-auto grid max-w-[1440px] items-center gap-14 md:grid-cols-2">
            <div>
              <p className="text-xs tracking-[0.3em] text-[#77766F]">
                INTRODUCING INTELLIGENT DISCOVERY
              </p>

              <h2 className="mt-6 text-4xl font-medium leading-tight md:text-6xl">
                Find your photographs.
                <br />
                Just with a selfie.
              </h2>

              <p className="mt-7 max-w-lg text-sm leading-8 text-[#77766F]">
                Imagine attending a wedding with thousands of photographs.
                Instead of searching manually, guests can use an authorised
                selfie-based search to discover photos in their gallery.
              </p>

              <Link
                href="#contact"
                className="mt-9 inline-flex bg-[#171717] px-7 py-4 text-xs tracking-widest text-white transition hover:bg-[#34483B]"
              >
                EXPLORE AI DISCOVERY
              </Link>
            </div>

            <div className="border border-[#171717]/10 bg-[#F5F2EC] p-8 md:p-12">
              <div className="flex items-center justify-between border-b border-[#171717]/10 pb-5">
                <p className="text-xs tracking-widest">
                  AI PHOTO DISCOVERY
                </p>

                <span className="text-xs text-[#34483B]">
                  CONCEPT PREVIEW
                </span>
              </div>

              <div className="py-12 text-center">
                <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border border-[#B9A486]">
                  <span className="text-3xl">◎</span>
                </div>

                <h3 className="mt-7 text-xl font-medium">
                  Find your moments
                </h3>

                <p className="mx-auto mt-3 max-w-xs text-sm leading-7 text-[#77766F]">
                  Upload a selfie to discover matching photographs in an
                  authorised gallery.
                </p>

                <div className="mx-auto mt-8 max-w-xs border border-[#171717]/20 px-5 py-4 text-xs tracking-widest text-[#77766F]">
                  SELFIE SEARCH PREVIEW
                </div>
              </div>

              <p className="border-t border-[#171717]/10 pt-5 text-center text-[10px] tracking-wider text-[#77766F]">
                PRIVACY-FIRST · GALLERY-BASED DISCOVERY
              </p>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section className="px-6 py-20 md:px-16 md:py-28">
          <div className="mx-auto max-w-[1440px]">
            <p className="text-xs tracking-[0.3em] text-[#77766F]">
              SIMPLE BY DESIGN
            </p>

            <h2 className="mt-5 text-4xl font-medium md:text-6xl">
              How it works.
            </h2>

            <div className="mt-16 grid gap-12 md:grid-cols-3">
              {steps.map((step) => (
                <article
                  key={step.number}
                  className="border-t border-[#171717]/20 pt-7"
                >
                  <p className="text-sm text-[#B9A486]">
                    {step.number}
                  </p>

                  <h3 className="mt-8 text-xl font-medium">
                    {step.title}
                  </h3>

                  <p className="mt-4 text-sm leading-7 text-[#77766F]">
                    {step.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section
          id="contact"
          className="bg-[#171717] px-6 py-24 text-[#F5F2EC] md:px-16 md:py-32"
        >
          <div className="mx-auto max-w-[1440px]">
            <p className="text-xs tracking-[0.3em] text-[#B9A486]">
              PHOTOGRAPHY, REIMAGINED
            </p>

            <h2 className="mt-7 max-w-4xl text-4xl font-medium leading-tight md:text-7xl">
              Your creative business.
              <br />
              One intelligent platform.
            </h2>

            <p className="mt-7 max-w-xl text-sm leading-8 text-white/60">
              We're building a better way for photographers and their
              clients to connect with every photograph.
            </p>

            <Link
              href="/signup"
              className="mt-10 inline-flex bg-[#F5F2EC] px-8 py-4 text-xs tracking-widest text-[#171717] transition hover:bg-[#B9A486]"
            >
              GET EARLY ACCESS
            </Link>

            <p className="mt-16 text-xs tracking-[0.2em] text-white/40">
              PHOTOTHEORY · PHOTOGRAPHY, INTELLIGENTLY CONNECTED.
            </p>
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
