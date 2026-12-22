"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Props = {
  endpoint: string;
  method?: "POST" | "PATCH" | "DELETE";
  submitLabel: string;
  children: React.ReactNode;
  multipart?: boolean;
  /** "reload" refreshes the page; a path navigates; "message" shows successMessage. */
  onSuccess?: "reload" | "message" | string;
  successMessage?: string;
  confirmMessage?: string;
  extra?: Record<string, unknown>;
  className?: string;
  secondary?: boolean;
  danger?: boolean;
};

export function ApiForm({
  endpoint,
  method = "POST",
  submitLabel,
  children,
  multipart,
  onSuccess = "reload",
  successMessage = "Saved.",
  confirmMessage,
  extra,
  className,
  secondary,
  danger,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [ok, setOk] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    setBusy(true);
    setError(null);
    setFields({});
    setOk(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    let init: RequestInit;
    if (multipart) {
      for (const el of Array.from(form.elements)) {
        if (el instanceof HTMLInputElement && el.type === "checkbox") fd.set(el.name, el.checked ? "true" : "false");
      }
      init = { method, body: fd };
    } else {
      const body: Record<string, unknown> = { ...extra };
      for (const el of Array.from(form.elements)) {
        if (
          !(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) ||
          !el.name
        )
          continue;
        if (el instanceof HTMLInputElement && el.type === "checkbox") body[el.name] = el.checked;
        else if (el instanceof HTMLInputElement && el.type === "number")
          body[el.name] = el.value === "" ? undefined : Number(el.value);
        else if (el instanceof HTMLInputElement && el.type === "radio") {
          if (el.checked) body[el.name] = /^\d+$/.test(el.value) ? Number(el.value) : el.value;
        } else body[el.name] = el.value;
      }
      init = { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    }
    try {
      const res = await fetch(endpoint, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message ?? "Request failed");
        setFields(data?.error?.fields ?? {});
      } else if (onSuccess === "reload") {
        router.refresh();
        form.reset();
        setOk(successMessage);
      } else if (onSuccess === "message") {
        setOk(successMessage);
        form.reset();
      } else {
        router.push(onSuccess);
        router.refresh();
      }
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={className} noValidate>
      {children}
      {error && (
        <div className="alert error" role="alert">
          {error}
          {Object.keys(fields).length > 0 && (
            <ul>
              {Object.entries(fields).map(([k, v]) => (
                <li key={k}>
                  <strong>{k}:</strong> {v}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {ok && (
        <div className="alert ok" role="status">
          {ok}
        </div>
      )}
      <p>
        <button type="submit" disabled={busy} className={danger ? "danger" : secondary ? "secondary" : undefined}>
          {busy ? "Working�" : submitLabel}
        </button>
      </p>
    </form>
  );
}
