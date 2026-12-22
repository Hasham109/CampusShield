import { ApiForm } from "@/components/ApiForm";
import { listCategories } from "@/server/admin";

export const dynamic = "force-dynamic";
export default async function Page() {
  const cats = await listCategories(true);
  return (
    <div className="card">
      <h1>New complaint</h1>
      <ApiForm endpoint="/api/complaints" multipart submitLabel="Submit complaint" onSuccess="/student/complaints">
        <label htmlFor="categoryId">Category</label>
        <select id="categoryId" name="categoryId" required defaultValue="">
          <option value="" disabled>
            Choose�
          </option>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label htmlFor="title">Title</label>
        <input id="title" name="title" maxLength={120} required />
        <label htmlFor="description">
          Description <span className="hint">(20�4000 characters)</span>
        </label>
        <textarea id="description" name="description" maxLength={4000} required />
        <label htmlFor="attachment">
          Picture <span className="hint">(optional � JPEG, PNG or WebP � max 5 MB)</span>
        </label>
        <input id="attachment" name="attachment" type="file" accept="image/jpeg,image/png,image/webp" />
        <label>
          <input type="checkbox" name="isAnonymous" /> Submit anonymously
        </label>
        <p className="hint">
          Anonymous: your name, email, roll number and profile are never shown to wardens or admins in this application,
          and you can still track the complaint here. Any text or photo you include can reveal who you are, so avoid
          personal details. You will get a tracking ID after submitting.
        </p>
      </ApiForm>
    </div>
  );
}
