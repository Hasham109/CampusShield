"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OtpStep } from "@/components/OtpStep";
import { PasswordInput } from "@/components/PasswordInput";

export function LoginFlow() {
  const router = useRouter();
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }),
    });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) setChallengeId(data.challengeId);
    else setError(data?.error?.message ?? "Sign-in failed");
  }

  if (challengeId) {
    return (
      <OtpStep
        initialChallengeId={challengeId}
        verifyEndpoint="/api/auth/verify-login-otp"
        intro="We emailed a 6-digit code to your email. It expires in 5 minutes."
        onDone={(d) => {
          router.push(String(d.redirect ?? "/"));
          router.refresh();
        }}
      />
    );
  }
  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="username" required />
      <label htmlFor="password">Password</label>
      <PasswordInput id="password" name="password" autoComplete="current-password" required />
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <p>
        <button type="submit" disabled={busy}>
          {busy ? "Checking…" : "Continue"}
        </button>
      </p>
      <p className="small">
        <Link href="/forgot-password">Forgot password?</Link> · <Link href="/register">Create student account</Link>
      </p>
    </form>
  );
}
