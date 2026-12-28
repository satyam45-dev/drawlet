import Link from "next/link";
import Image from "next/image";
import Navbar from "@/components/Navbar";
import HeroBoard from "@/components/HeroBoard";
import Words from "@/components/Words";
import ScrollReveal from "@/components/ScrollReveal";
import HeroBackdrop from "@/components/HeroBackdrop";
import FeatureTiles from "@/components/FeatureTiles";
import HowItWorks from "@/components/HowItWorks";
import AskTheBoard from "@/components/AskTheBoard";
import StrokeStack from "@/components/StrokeStack";
import TryPencil from "@/components/TryPencil";
import { Button } from "@/components/ui/button";
import { HeroCta } from "@/components/HeroCta";
import { SignedInRedirect } from "@/components/SignedInRedirect";

const REPO = "https://github.com/satyam45-dev/drawlet";



export default function Page() {
  return (
    <div className="paper min-h-screen bg-background text-foreground">
      {/* signed-in visitors go to their rooms; /home shows this page regardless */}
      <SignedInRedirect path="/" />
      <ScrollReveal />
      <Navbar />

      <main id="main">
        <section className="relative isolate px-4 pb-24 pt-16 sm:px-6 lg:px-8 lg:pt-20">
          <HeroBackdrop />
          <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div>
              <h1 className="text-[40px] leading-[1.05] tracking-[-0.03em] sm:text-6xl"><Words text="Whiteboard the system together" onLoad /></h1>
              <p className="sb-rise mt-6 max-w-[34rem] text-lg leading-[1.6] text-muted-foreground" style={{ animationDelay: "450ms" }}>
                Share a room code and everyone draws on the same canvas, live. Ask the assistant to
                sketch a diagram, review it or suggest an edit.
              </p>
              <div className="sb-rise mt-8" style={{ animationDelay: "600ms" }}>
                <HeroCta />
              </div>
            </div>
            <HeroBoard />
          </div>
        </section>

        <section id="features" className="border-t border-border px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-3xl leading-tight sm:text-4xl"><Words text="What a room can do" /></h2>
            <p className="mt-4 max-w-xl text-muted-foreground" data-reveal>
              One canvas per room, kept in the database, so a board is still there when you come back.
            </p>
            <div className="mt-12" data-reveal style={{ "--delay": "250ms" } as React.CSSProperties}>
              <FeatureTiles />
            </div>
          </div>
        </section>

        <section id="assistant" className="border-t border-border px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-3xl leading-tight sm:text-4xl"><Words text="Ask the board" /></h2>
            <p className="mt-4 max-w-xl text-muted-foreground" data-reveal>Type to the assistant in the room. It answers on the canvas, where everyone can see it.</p>
            <div className="mt-12" data-reveal style={{ "--delay": "250ms" } as React.CSSProperties}>
              <AskTheBoard />
            </div>
          </div>
        </section>

        <section id="how-it-works" className="border-t border-border px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-3xl leading-tight sm:text-4xl"><Words text="From empty room to a reviewed diagram" /></h2>
            <div className="mt-12" data-reveal style={{ "--delay": "250ms" } as React.CSSProperties}>
              <HowItWorks />
            </div>
          </div>
        </section>

        <section id="under-the-hood" className="border-t border-border px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-3xl leading-tight sm:text-4xl"><Words text="How a stroke reaches everyone" /></h2>
            <p className="mt-4 max-w-xl text-muted-foreground" data-reveal>Three layers between your pen and the rest of the room. Hover a step to find it in the stack.</p>
            <div className="mt-12" data-reveal style={{ "--delay": "250ms" } as React.CSSProperties}>
              <StrokeStack />
            </div>
          </div>
        </section>

        <section id="try" className="border-t border-border px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-3xl leading-tight sm:text-4xl"><Words text="Try the pencil" /></h2>
            <p className="mt-4 max-w-xl text-muted-foreground" data-reveal>The same pens as a real room. Nobody else is here yet.</p>
            <div className="mt-12" data-reveal style={{ "--delay": "250ms" } as React.CSSProperties}>
              <TryPencil />
            </div>
          </div>
        </section>

        <section className="border-t border-border px-4 py-24 sm:px-6 lg:px-8">
          <div
            className="relative mx-auto max-w-7xl overflow-hidden rounded-3xl border border-border bg-card px-6 py-16 text-foreground sm:px-12 sm:py-24"
            style={{
              backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 12%, transparent) 1px, transparent 1px)",
              backgroundSize: "20px 20px",
            }}
          >
            <div className="relative z-10 max-w-xl">
              <h2 className="text-4xl leading-[1.1] tracking-[-0.02em] sm:text-5xl">
                <Words text="Start with an" />
                <span data-reveal style={{ "--delay": "250ms" } as React.CSSProperties} className="relative inline-block">
                  empty board
                  <svg data-draw viewBox="0 0 200 12" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-3 w-full" aria-hidden="true">
                    <path d="M 2 8 C 50 2, 120 12, 198 4" pathLength={1} className="sb-draw-view" fill="none" stroke="#d9480f" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                </span>
              </h2>
              <p data-reveal className="mt-6 text-lg text-muted-foreground">Free to use, and the code is open source.</p>
              <div data-reveal style={{ "--delay": "300ms" } as React.CSSProperties} className="mt-8 flex flex-wrap gap-3">
                <Button size="lg" asChild>
                  <Link href="/sign-up">Start a board</Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <a href={REPO} target="_blank" rel="noopener noreferrer">
                    View the source
                  </a>
                </Button>
              </div>
            </div>

            <svg
              data-draw
              viewBox="0 0 520 360"
              className="pointer-events-none absolute right-0 top-1/2 hidden h-[100%] -translate-y-1/2 text-foreground/70 lg:block"
              aria-hidden="true"
            >
              <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path pathLength={1} className="sb-draw-view" d="M 120 120 L 260 116 L 262 196 L 118 200 Z" />
                <path pathLength={1} className="sb-draw-view" d="M 262 156 Q 320 150 360 110" />
                <path d="M 348 112 L 360 110 L 356 122" />
                <path strokeDasharray="6 6" d="M 370 70 L 470 70 L 470 130 L 370 130 Z" />
              </g>
              <g transform="translate(200 230)">
                <path d="M0 0 L0 17 L4.5 13 L7.5 20 L10.5 18.8 L7.6 12 L13 12 Z" fill="#d9480f" stroke="var(--card)" strokeWidth="1.2" />
                <rect x="14" y="14" width="50" height="20" rx="6" fill="#d9480f" />
                <text x="21" y="28" fontSize="12" fontWeight="500" fill="#fff">Asha</text>
              </g>
              <g transform="translate(420 150)">
                <path d="M0 0 L0 17 L4.5 13 L7.5 20 L10.5 18.8 L7.6 12 L13 12 Z" fill="#2b8a3e" stroke="var(--card)" strokeWidth="1.2" />
                <rect x="14" y="14" width="44" height="20" rx="6" fill="#2b8a3e" />
                <text x="21" y="28" fontSize="12" fontWeight="500" fill="#fff">Ravi</text>
              </g>
            </svg>
          </div>
        </section>
      </main>

      {/* no data-reveal: the footer never clears the observer's bottom margin */}
      <footer className="border-t border-border px-4 pb-8 pt-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-col justify-between gap-10 sm:flex-row">
            <div className="max-w-xs">
              <Link href="/" className="flex items-center gap-2.5 text-[15px] font-medium">
                <Image src="/logo.png" alt="" width={28} height={28} className="rounded-md" />
                Drawlet
              </Link>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                A shared whiteboard for sketching systems together, with an assistant in the room.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-x-16 text-sm">
              <div className="flex flex-col gap-2">
                <p className="mb-1 font-medium text-foreground">Product</p>
                {[
                  ["#features", "Features"],
                  ["#assistant", "Assistant"],
                  ["#how-it-works", "How it works"],
                  ["#try", "Try the pencil"],
                ].map(([href, label]) => (
                  <a key={href} href={href} className="text-muted-foreground transition-colors hover:text-foreground">
                    {label}
                  </a>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <p className="mb-1 font-medium text-foreground">Get started</p>
                <Link href="/sign-up" className="text-muted-foreground transition-colors hover:text-foreground">Create an account</Link>
                <Link href="/sign-in" className="text-muted-foreground transition-colors hover:text-foreground">Sign in</Link>
                <Link href="/dashboard" className="text-muted-foreground transition-colors hover:text-foreground">Your rooms</Link>
                <a href={REPO} target="_blank" rel="noopener noreferrer" className="text-muted-foreground transition-colors hover:text-foreground">GitHub</a>
              </div>
            </div>
          </div>
          <div className="mt-12 border-t border-border pt-6 text-xs text-muted-foreground">
            <p className="flex flex-wrap gap-x-5 gap-y-2">
              <span>© {new Date().getFullYear()} Drawlet</span>
              <Link href="/privacy" className="transition-colors hover:text-foreground">Privacy</Link>
              <Link href="/terms" className="transition-colors hover:text-foreground">Terms</Link>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
