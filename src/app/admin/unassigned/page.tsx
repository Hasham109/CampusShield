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
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tracking ID</th>
                <th>Title</th>
                <th>Category</th>
                <th>Submitted</th>
                <th>Assign to</th>
              </tr>
            </thead>
            <tbody>
              {res.items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/admin/complaints/${c.id}`}>{c.trackingId}</Link>
                  </td>
                  <td>
                    {c.title} {c.isAnonymous && <AnonBadge />}
                  </td>
                  <td>{c.category.name}</td>
                  <td>{fmt(c.createdAt)}</td>
                  <td>
                    <ApiForm endpoint={`/api/admin/complaints/${c.id}/assign`} submitLabel="Assign">
                      <label className="small" htmlFor={`w-${c.id}`} style={{ margin: 0 }}>
                        Warden
                      </label>
                      <select id={`w-${c.id}`} name="wardenId" required defaultValue="">
                        <option value="" disabled>
                          Choose�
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
