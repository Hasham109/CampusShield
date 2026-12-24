import { ApiForm } from "@/components/ApiForm";

export default function Page() {
  return (
    <div className="card" style={{ maxWidth: 460, margin: "0 auto" }}>
      <h1>Forgot password</h1>
      <ApiForm
        endpoint="/api/auth/forgot-password"
        submitLabel="Send reset link"
        onSuccess="message"
        successMessage="If an account exists for that email, a reset link has been sent."
      >
        <label htmlFor="email">Registered email</label>
        <input id="email" name="email" type="email" required />
      </ApiForm>
      <p className="small muted">
        After resetting, sign in with your new password and the security check. Never share your reset link with anyone.
      </p>
    </div>
  );
}
