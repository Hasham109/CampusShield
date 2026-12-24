import { ApiForm } from "@/components/ApiForm";
import { PasswordInput } from "@/components/PasswordInput";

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
          <PasswordInput id="password" name="password" autoComplete="new-password" required />
          <label htmlFor="confirmPassword">Confirm new password</label>
          <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required />
        </ApiForm>
      )}
      <p className="muted small">
        Changing your password signs out all active sessions. Never share your reset link or new password.
      </p>
    </div>
  );
}
