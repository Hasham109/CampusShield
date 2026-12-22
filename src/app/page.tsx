import Link from "next/link";
import { currentUser, HOME_BY_ROLE } from "@/server/session";
import { redirect } from "next/navigation";

export default async function Home() {
  const u = await currentUser();
  if (u) redirect(HOME_BY_ROLE[u.role]);
  return (
    <>
      <h1>CampusShield</h1>
      <p>
        A complaint portal for university and hostel issues. Submit a complaint, follow its progress with a tracking ID,
        and give feedback once it is resolved.
      </p>
      <div className="grid">
        <div className="card">
          <h2>Students</h2>
          <p>Report hostel, mess, maintenance or academic problems � optionally anonymously.</p>
          <Link className="btn" href="/register">
            Register
          </Link>
        </div>
        <div className="card">
          <h2>Wardens</h2>
          <p>Work through the complaints assigned to you and keep students informed.</p>
          <Link className="btn secondary" href="/login">
            Sign in
          </Link>
        </div>
        <div className="card">
          <h2>Admins</h2>
          <p>Assign complaints, manage users and categories, review reports and audit logs.</p>
          <Link className="btn secondary" href="/login">
            Sign in
          </Link>
        </div>
      </div>
      <p className="muted small">
        Sign-in always requires your password and a one-time code emailed to you. Anonymous complaints hide your
        identity from wardens and admins in this application; see the README for the limits of that guarantee.
      </p>
    </>
  );
}
