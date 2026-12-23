import Link from "next/link";
import { currentUser, HOME_BY_ROLE } from "@/server/session";
import { redirect } from "next/navigation";

export default async function Home() {
  const u = await currentUser();
  if (u) redirect(HOME_BY_ROLE[u.role]);
  return (
    <>
      <section className="hero">
        <h1>CampusShield</h1>
        <p>
          A university and hostel complaint portal. File an issue in seconds, follow every status update with a tracking
          ID, and rate the resolution once handled.
        </p>
        <div className="row">
          <Link className="btn" href="/register">
            Student registration
          </Link>
          <Link className="btn secondary" href="/login">
            Sign in
          </Link>
        </div>
      </section>

      <div className="grid">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Students</h2>
          <p className="muted">Report hostel, mess, maintenance, or academic problems — optionally anonymously.</p>
          <Link className="btn" href="/register">
            Create account
          </Link>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Wardens</h2>
          <p className="muted">Review complaints assigned to you, update status, and leave student-visible remarks.</p>
          <Link className="btn secondary" href="/login">
            Sign in
          </Link>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Admins</h2>
          <p className="muted">Assign wardens, manage users and categories, inspect audit logs, and export reports.</p>
          <Link className="btn secondary" href="/login">
            Sign in
          </Link>
        </div>
      </div>

      <p className="muted small">
        Student registration requires email OTP verification, and sign-in is protected by password lockout and a
        single-use security check. Anonymous complaints hide your identity from wardens and admins across the portal;
        see the project README for database-level scope notes.
      </p>
    </>
  );
}
