import Link from "next/link";
import { listAdminComplaints } from "@/server/complaints";
import { listActiveWardens } from "@/server/admin";
import { ApiForm } from "@/components/ApiForm";
import { AnonBadge, fmt, Pager } from "@/components/ui";

export default async function Page({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const q = await searchParams;
  const [res, wardens] = await Promise.all([
    listAdminComplaints({ unassigned: true, page: q.page }),
    listActiveWardens(),
  ]);
  return (
    <>
      <h1>Unassigned complaints</h1>
      {res.items.length === 0 ? (
        <div className="card empty">Nothing waiting for assignment.</div>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Unassigned complaints">
          <table>
            <thead>
              <tr>
                <th scope="col">Tracking ID</th>
                <th scope="col">Title</th>
                <th scope="col">Category</th>
                <th scope="col">Submitted</th>
                <th scope="col">Assign to</th>
              </tr>
            </thead>
            <tbody>
              {res.items.map((c) => (
                <tr key={c.id}>
                  <td data-label="Tracking ID">
                    <Link href={`/admin/complaints/${c.id}`}>{c.trackingId}</Link>
                  </td>
                  <td data-label="Title">
                    {c.title} {c.isAnonymous && <AnonBadge />}
                  </td>
                  <td data-label="Category">{c.category.name}</td>
                  <td data-label="Submitted">{fmt(c.createdAt)}</td>
                  <td data-label="Assign to">
                    <ApiForm endpoint={`/api/admin/complaints/${c.id}/assign`} submitLabel="Assign">
                      <label className="small" htmlFor={`w-${c.id}`} style={{ margin: 0 }}>
                        Warden
                      </label>
                      <select id={`w-${c.id}`} name="wardenId" required defaultValue="">
                        <option value="" disabled>
                          Choose…
                        </option>
                        {wardens.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </ApiForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager base="/admin/unassigned" {...res} />
    </>
  );
}
