"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Small confirmed action button (block/unblock/deactivate/delete/toggle). */
export function ActionButton({
  endpoint,
  method = "PATCH",
  body,
  label,
  confirm,
  danger,
}: {
  endpoint: string;
  method?: "PATCH" | "DELETE";
  body?: unknown;
  label: string;
  confirm?: string;
  danger?: boolean;
}) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className={danger ? "danger" : "secondary"}
        style={{ padding: ".25rem .6rem" }}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setErr(null);
          const r = await fetch(endpoint, {
            method,
            headers: { "Content-Type": "application/json" },
            body: body ? JSON.stringify(body) : undefined,
          });
          if (r.ok) router.refresh();
          else setErr((await r.json().catch(() => ({}))).error?.message ?? "Failed");
        }}
      >
        {label}
      </button>
      {err && (
        <div className="alert error" role="alert">
          {err}
        </div>
      )}
    </>
  );
}
