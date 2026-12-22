import { listCategories } from "@/server/admin";
import { ApiForm } from "@/components/ApiForm";
import { ActionButton } from "@/components/RowActions";

export const dynamic = "force-dynamic";
export default async function Page() {
  const cats = await listCategories();
  return (
    <>
      <h1>Categories</h1>
      <div className="card">
        <ApiForm endpoint="/api/admin/categories" submitLabel="Add category">
          <label htmlFor="name">Name</label>
          <input id="name" name="name" required />
          <label htmlFor="description">
            Description <span className="hint">(optional)</span>
          </label>
          <input id="description" name="description" />
        </ApiForm>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Complaints</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c.id}>
                <td>
                  {c.name}
                  <div className="small muted">{c.description}</div>
                </td>
                <td>{c._count.complaints}</td>
                <td>{c.isActive ? "Active" : "Inactive"}</td>
                <td>
                  <div className="row">
                    <ActionButton
                      endpoint={`/api/admin/categories/${c.id}`}
                      body={{ isActive: !c.isActive }}
                      label={c.isActive ? "Deactivate" : "Activate"}
                    />
                    <ActionButton
                      endpoint={`/api/admin/categories/${c.id}`}
                      method="DELETE"
                      label="Delete"
                      danger
                      confirm={`Delete category ${c.name}?`}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
