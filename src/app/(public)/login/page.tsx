import { LoginFlow } from "./LoginFlow";

export default function Page() {
  return (
    <div className="card" style={{ maxWidth: 460, margin: "0 auto" }}>
      <h1>Sign in</h1>
      <p className="muted small">Step 1: password. Step 2: one-time code sent to your email.</p>
      <LoginFlow />
    </div>
  );
}
