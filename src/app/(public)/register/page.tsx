import { RegisterFlow } from "./RegisterFlow";
import { allowedEmailDomains } from "@/lib/env";

export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <div className="card" style={{ maxWidth: 520, margin: "0 auto" }}>
      <h1>Student registration</h1>
      <RegisterFlow domains={allowedEmailDomains()} />
    </div>
  );
}
