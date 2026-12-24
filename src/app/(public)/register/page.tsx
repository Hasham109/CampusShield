import { RegisterFlow } from "./RegisterFlow";
import { allowedEmailDomains } from "@/lib/env";

export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <div className="card" style={{ maxWidth: 520, margin: "0 auto" }}>
      <h1>Student registration</h1>
      <RegisterFlow domains={allowedEmailDomains()} />
      <p className="muted small">
        Security reminder: Never share your verification OTP code with anyone. CampusShield staff will never ask for it.
      </p>
      <p className="muted small">
        Security reminder: Never share your verification OTP code with anyone. CampusShield staff will never ask for
        it.
      </p>
    </div>
  );
}
