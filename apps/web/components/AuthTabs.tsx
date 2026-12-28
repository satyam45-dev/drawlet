"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { API_URL } from "@/config";
import { Button } from "./ui/button";

const TABS = [
  { href: "/sign-in", label: "Sign in" },
  { href: "/sign-up", label: "Create account" },
];

const ERRORS: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "Google sign-in didn't work. Try again, or use your email.",
};

function GoogleError() {
  const message = ERRORS[useSearchParams().get("error") ?? ""];
  return message ? <p role="alert" className="mt-4 text-sm text-destructive">{message}</p> : null;
}

// the callback page only accepts a login carrying the id this tab made
function continueWithGoogle() {
  const tab = crypto.randomUUID();
  sessionStorage.setItem("googleTab", tab);
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- the api server, not a page
  window.location.href = `${API_URL}/auth/google?tab=${tab}`;
}

// top of both auth cards: switch between them, or skip the form with google
export default function AuthTabs({ current }: { current: "/sign-in" | "/sign-up" }) {
  // shown until the server says it's off, so a slow cold start doesn't hide it
  const [google, setGoogle] = useState(true);
  useEffect(() => {
    fetch(`${API_URL}/auth/google/enabled`)
      .then((r) => r.json())
      .then((b) => setGoogle(b.enabled !== false))
      .catch(() => {});
  }, []);

  return (
    <div className="mb-5">
      <nav aria-label="Account" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === current ? "page" : undefined}
            className={`flex h-9 items-center justify-center rounded-lg text-sm transition-colors ${
              t.href === current ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <Suspense>
        <GoogleError />
      </Suspense>
      {google && (
        <>
          <Button type="button" variant="outline" className="mt-5 w-full" onClick={continueWithGoogle}>
            <GoogleMark />
            Continue with Google
          </Button>
          <p className="mt-5 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or with email <span className="h-px flex-1 bg-border" />
          </p>
        </>
      )}
    </div>
  );
}

export function LegalNote() {
  return (
    <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
      By continuing you agree to the{" "}
      <Link href="/terms" className="text-foreground underline underline-offset-4">Terms</Link> and{" "}
      <Link href="/privacy" className="text-foreground underline underline-offset-4">Privacy Policy</Link>.
    </p>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
    </svg>
  );
}
