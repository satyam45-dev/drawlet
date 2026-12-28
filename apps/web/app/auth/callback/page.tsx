"use client";

import { useEffect } from "react";

// google logins land here with the session in the fragment
export default function AuthCallback() {
  useEffect(() => {
    const login = new URLSearchParams(window.location.hash.slice(1));
    const token = login.get("token");
    // without this check, a link could sign someone into another person's account
    const ours = !!login.get("tab") && login.get("tab") === sessionStorage.getItem("googleTab");
    sessionStorage.removeItem("googleTab");
    if (!token || !ours) return window.location.replace("/sign-in?error=google_failed");

    localStorage.setItem("token", token);
    localStorage.setItem("userName", login.get("name") ?? "");
    localStorage.setItem("userId", login.get("userId") ?? "");
    // replace, so the token doesn't stay in the history
    window.location.replace("/dashboard");
  }, []);

  return <p className="p-8 text-sm text-muted-foreground">Signing you in…</p>;
}
