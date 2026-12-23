import { LoginFlow } from "./LoginFlow";

export default function Page() {
  return (
    <div className="card" style={{ maxWidth: 460, margin: "0 auto" }}>
      <h1>Sign in</h1>
      <p className="muted small">Enter your email, password, and solve the quick security check.</p>
      <LoginFlow />
    </div>
  );
}
