"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PasswordInput } from "@/components/PasswordInput";

export function LoginFlow() {
  const router = useRouter();
  const [captcha, setCaptcha] = useState<{ token: string; imageDataUrl: string } | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [loadingCaptcha, setLoadingCaptcha] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCaptcha = useCallback(async () => {
    setLoadingCaptcha(true);
    try {
      const r = await fetch("/api/auth/captcha", { cache: "no-store" });
      if (r.ok) {
        setCaptcha(await r.json());
        setCaptchaAnswer("");
      }
    } finally {
      setLoadingCaptcha(false);
    }
  }, []);

  useEffect(() => {
    void loadCaptcha();
  }, [loadCaptcha]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: fd.get("email"),
        password: fd.get("password"),
        captchaToken: captcha?.token ?? "",
        captchaAnswer,
      }),
    });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) {
      router.push(String(data.redirect ?? "/"));
      router.refresh();
    } else {
      setError(data?.error?.message ?? "Sign-in failed");
      // Always fetch a fresh single-use challenge after any failed attempt.
      void loadCaptcha();
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="username" required />
      <label htmlFor="password">Password</label>
      <PasswordInput id="password" name="password" autoComplete="current-password" required />

      <div className="captcha-box">
        <label htmlFor="captchaAnswer" style={{ marginTop: 0 }}>
          Security check
        </label>
        <div className="captcha-row">
          {captcha ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={captcha.imageDataUrl}
              alt="Math expression to solve for security verification"
              className="captcha-img"
              width={180}
              height={52}
            />
          ) : (
            <div className="captcha-placeholder muted small">Loading check…</div>
          )}
          <button
            type="button"
            className="secondary btn-sm"
            onClick={() => void loadCaptcha()}
            disabled={loadingCaptcha}
          >
            {loadingCaptcha ? "Loading…" : "New check"}
          </button>
        </div>
        <input
          id="captchaAnswer"
          name="captchaAnswer"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Enter answer"
          value={captchaAnswer}
          onChange={(e) => setCaptchaAnswer(e.target.value.replace(/\D/g, ""))}
          required
        />
      </div>

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <p>
        <button type="submit" disabled={busy || !captcha}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </p>
      <p className="small">
        <Link href="/forgot-password">Forgot password?</Link> · <Link href="/register">Create student account</Link>
      </p>
    </form>
  );
}
