import Link from "next/link";
import Image from "next/image";
import ThemeToggle from "./ThemeToggle";

export const REPO = "https://github.com/satyam45-dev/drawlet";
export const ISSUES = `${REPO}/issues`;

// shell for the public reading pages (privacy, terms)
export function DocPage({ title, intro, updated, children }: {
  title: string;
  intro: React.ReactNode;
  updated: string;
  children: React.ReactNode;
}) {
  return (
    <div className="paper min-h-screen bg-background text-foreground">
      <header className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 text-[17px] font-medium">
          <Image src="/logo.png" alt="" width={32} height={32} className="rounded-lg" />
          Drawlet
        </Link>
        <ThemeToggle />
      </header>

      <main id="main" className="mx-auto max-w-3xl px-4 pb-24 pt-14 sm:px-6">
        <h1 className="text-4xl leading-tight tracking-[-0.02em] sm:text-5xl">{title}</h1>
        <p className="mt-5 text-lg leading-relaxed text-muted-foreground">{intro}</p>
        <p className="mt-4 text-sm text-muted-foreground">Last updated {updated}</p>
        <div className="mt-12 flex flex-col gap-12">{children}</div>
      </main>

      <footer className="border-t border-border px-4 py-8 sm:px-6">
        <nav aria-label="Footer" className="mx-auto flex max-w-3xl flex-wrap gap-6 text-sm text-muted-foreground">
          <Link href="/" className="transition-colors hover:text-foreground">Home</Link>
          <Link href="/privacy" className="transition-colors hover:text-foreground">Privacy</Link>
          <Link href="/terms" className="transition-colors hover:text-foreground">Terms</Link>
          <a href={REPO} className="transition-colors hover:text-foreground">Source on GitHub</a>
        </nav>
      </footer>
    </div>
  );
}

export function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="text-2xl leading-tight tracking-[-0.01em]">{title}</h2>
      <div className="mt-4 flex flex-col gap-4 leading-relaxed text-muted-foreground [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:ml-5 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2">
        {children}
      </div>
    </section>
  );
}
