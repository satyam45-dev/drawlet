"use client";

import { useEffect } from "react";
import { API_URL } from "@/config";

// The free server sleeps when idle, so start it on the first page a visitor opens,
// before they reach sign-in. Nothing waits for the answer.
export function WakeServer() {
  useEffect(() => {
    fetch(`${API_URL}/health`, { mode: "no-cors" }).catch(() => {});
  }, []);
  return null;
}
