"use client";

import { useState } from "react";
import axios from "axios";
import { API_URL } from "@/config";
import { emailError } from "@/lib/validate";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import AuthCard from "./AuthCard";
import AuthTabs, { LegalNote } from "./AuthTabs";

// step 1 of sign-up: name and email. The emailed link opens /verify-email, where the password is chosen.
export default function SignUpForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState("");

  const handleSubmit = async () => {
    if (!name.trim() || !email.trim()) {
      setError("Please fill in all fields.");
      return;
    }
    if (emailError(email)) {
      setError(emailError(email));
      return;
    }
    setError("");
    setLoading(true);
    try {
      await axios.post(`${API_URL}/auth/sign-up`, { name, email });
      setSentTo(email.trim());
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? err.response.data.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  if (sentTo) {
    return (
      <AuthCard title="Check your email" subtitle={`We sent a link to ${sentTo}.`}>
        <div className="space-y-4 text-sm text-muted-foreground">
          <p>Open it to confirm your email and choose a password. It works for an hour.</p>
          <p>Nothing arrived? Check spam, or try again in a minute.</p>
          <p>
            <button
              type="button"
              onClick={() => setSentTo("")}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Use a different email
            </button>
          </p>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle="Free. We'll email you a link to set your password.">
      <AuthTabs current="/sign-up" />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Name</label>
          <Input
            type="text"
            placeholder="Your name"
            autoComplete="name"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium">Email</label>
          <Input
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <Button className="w-full" type="submit" disabled={loading}>
          {loading ? "Sending link…" : "Continue"}
        </Button>
      </form>
      <LegalNote />
    </AuthCard>
  );
}
