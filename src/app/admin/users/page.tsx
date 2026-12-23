import { listUsers } from "@/server/admin";
import { requireRole } from "@/server/guard";
import { ApiForm } from "@/components/ApiForm";
import { ActionButton } from "@/components/RowActions";
import { fmt, Pager } from "@/components/ui";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireRole("ADMIN");
  const q = await searchParams;
  const res = await listUsers(q);
  return (
    <>
      <h1>User management</h1>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Add a Warden</h2>
        <p className="small muted">
          The Warden receives an email link to set their own password. Admin accounts are created only with the
          bootstrap command.
        </p>
        <ApiForm
          endpoint="/api/admin/users"
          submitLabel="Create Warden"
          successMessage="Warden created. A password-setup link was emailed."
        >
          <label htmlFor="name">Name</label>
          <input id="name" name="name" required />
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required />
          <label htmlFor="hostel">
            Hostel <span className="hint">(optional)</span>
          </label>
          <input id="hostel" name="hostel" />
        </ApiForm>
      </div>
      <form className="filters" method="get">
        <div>
          <label htmlFor="role">Role</label>
          <select id="role" name="role" defaultValue={q.role ?? ""}>
            <option value="">All</option>
            <option value="STUDENT">Students</option>
            <option value="WARDEN">Wardens</option>
            <option value="ADMIN">Admins</option>
          </select>
        </div>
        <button type="submit">Filter</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Last login</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {res.items.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.name}
                  {u.rollNumber && <div className="small muted">{u.rollNumber}</div>}
                </td>
                <td>{u.email}</td>
                <td>{u.role}</td>
                <td>{u.accountStatus}</td>
                <td>{u.lastLoginAt ? fmt(u.lastLoginAt) : "—"}</td>
                <td>
                  {u.id === admin.id ? (
                    <span className="muted small">(you)</span>
                  ) : (
                    <div className="row">
                      {u.accountStatus === "BLOCKED" ? (
                        <ActionButton
                          endpoint={`/api/admin/users/${u.id}`}
                          body={{ action: "unblock" }}
                          label="Unblock"
                        />
                      ) : (
                        u.accountStatus !== "DISABLED" && (
                          <ActionButton
                            endpoint={`/api/admin/users/${u.id}`}
                            body={{ action: "block" }}
                            label="Block"
                            confirm={`Block ${u.name}? They will be signed out and unable to log in.`}
                          />
                        )
                      )}
                      {u.accountStatus !== "DISABLED" && (
                        <ActionButton
                          endpoint={`/api/admin/users/${u.id}`}
                          body={{ action: "deactivate" }}
                          label="Deactivate"
                          confirm={`Deactivate ${u.name}? They will be signed out and unable to log in.`}
                        />
                      )}
                      <ActionButton
                        endpoint={`/api/admin/users/${u.id}`}
                        method="DELETE"
                        label="Delete"
                        danger
                        confirm={`Permanently delete ${u.name} (${u.role})? Their account will be removed and they would need to register again.`}
                      />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager base="/admin/users" {...res} params={{ role: q.role }} />
    </>
  );
}
