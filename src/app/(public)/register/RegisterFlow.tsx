"use client";
import { useState } from "react";
import Link from "next/link";
import { OtpStep } from "@/components/OtpStep";
import { PasswordInput } from "@/components/PasswordInput";

export function RegisterFlow({ domains }: { domains: string[] }) {
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const body = Object.fromEntries(new FormData(e.currentTarget));
    const r = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) setChallengeId(data.challengeId);
    else {
      setError(data?.error?.message ?? "Registration failed");
      setFields(data?.error?.fields ?? {});
    }
  }
  if (done)
    return (
      <div className="alert ok" role="status">
        Your account is verified. <Link href="/login">Sign in</Link> to continue.
      </div>
    );
  if (challengeId)
    return (
      <OtpStep
        initialChallengeId={challengeId}
        verifyEndpoint="/api/auth/verify-registration-otp"
        intro="We sent a verification code to your email."
        onDone={() => setDone(true)}
      />
    );

  const f = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <>
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        aria-invalid={!!fields[name]}
        aria-describedby={fields[name] ? `${name}-err` : undefined}
        required
        {...props}
      />
      {fields[name] && (
        <p id={`${name}-err`} className="field-error">
          {fields[name]}
        </p>
      )}
    </>
  );

  const pwField = (name: string, label: string, autoComplete: string) => (
    <>
      <label htmlFor={name}>{label}</label>
      <PasswordInput
        id={name}
        name={name}
        autoComplete={autoComplete}
        aria-invalid={!!fields[name]}
        aria-describedby={fields[name] ? `${name}-err` : undefined}
        required
      />
      {fields[name] && (
        <p id={`${name}-err`} className="field-error">
          {fields[name]}
        </p>
      )}
    </>
  );

  return (
    <form onSubmit={submit} noValidate>
      {f("name", "Full name", { autoComplete: "name" })}
      {f("rollNumber", "Roll number")}
      {f("email", `Email (${domains.map((d) => "@" + d).join(", ")})`, {
        type: "email",
        autoComplete: "email",
      })}
      {f("hostel", "Hostel")}
      {f("department", "Department")}
      {pwField("password", "Password (min. 10 characters, letters and numbers)", "new-password")}
      {pwField("confirmPassword", "Confirm password", "new-password")}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <p>
        <button type="submit" disabled={busy}>
          {busy ? "Creating…" : "Create account"}
        </button>
      </p>
      <p className="small">
        Already registered? <Link href="/login">Sign in</Link>. Warden and Admin accounts are created by the university.
      </p>
    </form>
  );
}
