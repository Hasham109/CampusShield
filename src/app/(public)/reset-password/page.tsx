import { ApiForm } from "@/components/ApiForm";

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="card" style={{ maxWidth: 460, margin: "0 auto" }}>
      <h1>Choose a new password</h1>
      {!token ? (
        <div className="alert error">This reset link is missing its token. Request a new one.</div>
      ) : (
        <ApiForm endpoint="/api/auth/reset-password" submitLabel="Change password" extra={{ token }} onSuccess="/login">
          <label htmlFor="password">
            New password <span className="hint">(min. 10 characters, letters and numbers)</span>
          </label>
          <input id="password" name="password" type="password" autoComplete="new-password" required />
          <label htmlFor="confirmPassword">Confirm new password</label>
          <input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required />
        </ApiForm>
      )}
    </div>
  );
}
