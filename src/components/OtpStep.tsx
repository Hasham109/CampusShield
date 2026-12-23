"use client";
import { useState } from "react";

/** Shared OTP entry with resend. `verifyEndpoint` completes registration or login. */
export function OtpStep({
  initialChallengeId,
  verifyEndpoint,
  onDone,
  intro,
}: {
  initialChallengeId: string;
  verifyEndpoint: string;
  onDone: (data: Record<string, unknown>) => void;
  intro: string;
}) {
  const [challengeId, setChallengeId] = useState(initialChallengeId);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showSpamTip, setShowSpamTip] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dead, setDead] = useState(false);

  async function post(url: string, body: unknown) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const { ok, data } = await post(verifyEndpoint, { challengeId, code });
    setBusy(false);
    if (ok) return onDone(data);
    const msg: string = data?.error?.message ?? "Verification failed";
    setError(msg);
    if (/no longer valid/i.test(msg)) setDead(true);
  }
  async function resend() {
    setError(null);
    setInfo(null);
    const { ok, data } = await post("/api/auth/resend-otp", { challengeId });
    if (ok) {
      setChallengeId(data.challengeId);
      setCode("");
      setShowSpamTip(true);
      setInfo("A new code was sent. Earlier codes no longer work.");
    } else setError(data?.error?.message ?? "Could not resend");
  }
  return (
    <form onSubmit={verify} noValidate>
      {showSpamTip && (
        <div className="otp-popup" role="status">
          <div>
            <strong>Check your Spam / Junk folder</strong>
            <div className="small">
              OTP sent! If you don&apos;t see the email in your Primary Inbox within a minute, please check your{" "}
              <strong>Spam</strong> or <strong>Junk</strong> folder.
            </div>
          </div>
          <button
            type="button"
            className="otp-popup-close"
            aria-label="Dismiss spam folder reminder"
            onClick={() => setShowSpamTip(false)}
          >
            ×
          </button>
        </div>
      )}
      <p>{intro}</p>
      <label htmlFor="code">6-digit code</label>
      <input
        id="code"
        name="code"
        className="otp"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        aria-invalid={!!error}
        required
      />
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {info && (
        <div className="alert info" role="status">
          {info}
        </div>
      )}
      {dead ? (
        <p>
          <a href="/login">Start again</a>
        </p>
      ) : (
        <div className="row">
          <button type="submit" disabled={busy || code.length !== 6}>
            {busy ? "Verifying…" : "Verify"}
          </button>
          <button type="button" className="secondary" onClick={resend}>
            Resend code
          </button>
        </div>
      )}
    </form>
  );
}
