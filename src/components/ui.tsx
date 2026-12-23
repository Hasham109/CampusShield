import Link from "next/link";
import type { ComplaintStatus } from "@prisma/client";
import { STATUS_LABEL } from "@/server/workflow";

export const StatusBadge = ({ status }: { status: ComplaintStatus }) => (
  <span className={`badge ${status}`}>{STATUS_LABEL[status]}</span>
);
export const AnonBadge = () => (
  <span className="badge anon" title="Identity hidden from staff">
    Anonymous
  </span>
);
export const fmt = (d: Date | string) =>
  new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

export function Pager({
  base,
  page,
  pageSize,
  total,
  params = {},
}: {
  base: string;
  page: number;
  pageSize: number;
  total: number;
  params?: Record<string, string | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v && q.set(k, v));
    q.set("page", String(p));
    return `${base}?${q}`;
  };
  return (
    <nav className="pager" aria-label="Pagination">
      {page > 1 ? <Link href={href(page - 1)}>← Previous</Link> : <span className="muted">← Previous</span>}
      <span>
        Page {page} of {pages} · {total} total
      </span>
      {page < pages ? <Link href={href(page + 1)}>Next →</Link> : <span className="muted">Next →</span>}
    </nav>
  );
}

export function Timeline({
  items,
}: {
  items: { newStatus: ComplaintStatus; remark: string | null; changedAt: Date; changedBy: { role: string } | null }[];
}) {
  return (
    <ol className="timeline">
      {items.map((h, i) => (
        <li key={i}>
          <StatusBadge status={h.newStatus} />{" "}
          <span className="muted small">
            {fmt(h.changedAt)} · by {(h.changedBy?.role ?? "deleted user").toLowerCase()}
          </span>
          {h.remark && <div>{h.remark}</div>}
        </li>
      ))}
    </ol>
  );
}
