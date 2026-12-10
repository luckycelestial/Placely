import Link from "next/link";
import {
  DATA_RETENTION_SCHEDULE,
  OPTIONAL_ANALYTICS_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
} from "@/modules/compliance/constants/policies";
import { LuArrowLeft, LuLock, LuShieldCheck, LuFileText, LuClock } from "react-icons/lu";

export const metadata = {
  title: "Privacy Policy | Placely",
  description: "How Placely collects, processes, stores, retains, and protects student and placement data.",
};

export default function PrivacyPolicyPage() {
  return (
    <main id="main-content" className="h-screen overflow-y-auto bg-background text-foreground py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted hover:text-primary transition-colors"
          >
            <LuArrowLeft size={14} />
            Back to Sign In
          </Link>
          <div className="flex items-center gap-3 text-xs font-bold text-muted">
            <span className="px-3 py-1 rounded-full bg-surface border border-border-subtle">
              Policy Version: {PRIVACY_POLICY_VERSION}
            </span>
            <Link href="/terms" className="text-primary hover:underline">
              View Terms of Service ({TERMS_VERSION})
            </Link>
          </div>
        </div>

        <header className="space-y-4 border-b border-border-subtle pb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-black uppercase tracking-widest">
            <LuShieldCheck size={14} />
            Privacy Notice
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">
            Placely Privacy Policy
          </h1>
          <p className="text-sm sm:text-base text-muted leading-relaxed">
            Effective / Last Updated: <strong>{PRIVACY_POLICY_VERSION}</strong>. This notice explains what personal
            and academic information Placely processes for campus placement management at{" "}
            <strong>Sri Eshwar College of Engineering (SECE)</strong>, who can access it, and how students can exercise their data rights.
          </p>
        </header>

        <section
          aria-label="Institutional Review Notice"
          className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-foreground space-y-1.5"
        >
          <p className="font-bold">Institutional &amp; Legal Notice</p>
          <p className="text-muted leading-relaxed">
            Institutional contact details below reflect publicly listed information from{" "}
            <code>sece.ac.in</code> for Sri Eshwar College of Engineering (SECE). Retention durations marked as
            institutional decisions remain subject to formal administrative approval.
          </p>
        </section>

        <div className="space-y-8 text-sm sm:text-base leading-relaxed">
          <section className="app-card p-6 sm:p-8 space-y-3">
            <h2 className="font-display text-xl font-bold flex items-center gap-2">
              <LuFileText size={18} className="text-primary" />
              1. Information We Collect
            </h2>
            <ul className="list-disc pl-5 space-y-2 text-muted">
              <li>
                <strong>Account &amp; Authentication Data:</strong> Name, institutional email address, role (student,
                staff, or admin), and account status obtained through institutional Google OAuth sign-in.
              </li>
              <li>
                <strong>Academic &amp; Placement Profile:</strong> Register/roll number, department, graduation batch
                year, section, CGPA, 10th/12th/diploma scores, active arrears, backlog history, placement status,
                preferred roles/locations, work-mode preferences, and optional coding/profile links (GitHub, LinkedIn,
                Portfolio, LeetCode username/counts).
              </li>
              <li>
                <strong>Placement Workflow Records:</strong> Drive applications, custom drive form responses,
                recruitment round progress, offers, acceptance/joining status, notices, and event RSVPs.
              </li>
              <li>
                <strong>Uploaded Documents:</strong> Resumes and verification documents (PDF/document metadata such as
                filename, MIME type, file size, category, and verification status).
              </li>
              <li>
                <strong>Consent, Erasure &amp; Audit Metadata:</strong> Policy versions accepted, timestamps, erasure
                request status, and security audit log metadata (without logging exported personal data payloads).
              </li>
            </ul>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-3">
            <h2 className="font-display text-xl font-bold">2. Uploaded Documents &amp; Infrastructure Providers</h2>
            <ul className="list-disc pl-5 space-y-2 text-muted">
              <li>
                <strong>Database &amp; Authentication:</strong> Supabase (PostgreSQL and Supabase Auth) stores structured
                student, placement, consent, and audit records and verifies OAuth/session tokens.
              </li>
              <li>
                <strong>Document Storage:</strong> Uploaded student resumes and credential files are stored in{" "}
                <strong>Google Drive</strong> via the institution&apos;s configured storage integration, while document
                metadata and verification status are stored in PostgreSQL.
              </li>
              <li>
                <strong>Bot Protection &amp; Background Scheduling:</strong> Cloudflare Turnstile protects sign-in and
                sensitive actions; Cloudflare Workers trigger scheduled background job and transient retention processing.
              </li>
              <li>
                <strong>Optional Public Coding Lookup:</strong> When LeetCode statistics are refreshed, only the
                configured LeetCode username is queried against LeetCode&apos;s GraphQL endpoint by authenticated users.
              </li>
            </ul>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-3">
            <h2 className="font-display text-xl font-bold">3. Purpose of Processing &amp; Access Controls</h2>
            <p className="text-muted">
              Personal and academic data is processed strictly to administer campus placement eligibility, drive
              applications, shortlisting, offer tracking, document verification, and institutional placement reporting.
            </p>
            <ul className="list-disc pl-5 space-y-2 text-muted">
              <li>
                <strong>Students:</strong> Can view and update only their own permitted profile fields, upload their own
                documents, apply to eligible drives, manage their offers, export their personal data, and submit erasure
                requests. Students cannot view other students&apos; private records or alter staff-verified academic fields.
              </li>
              <li>
                <strong>Placement Staff &amp; Administrators:</strong> Authorized staff and admins access student
                profiles, documents, applications, offers, and erasure requests as required to operate campus placements.
              </li>
            </ul>
            <p className="text-muted">
              <strong>Required Notices vs. Optional Consent:</strong> Acknowledging this Privacy Policy (
              <code>{PRIVACY_POLICY_VERSION}</code>) and Terms of Service (<code>{TERMS_VERSION}</code>) is required for
              platform access. Optional analytics consent (<code>{OPTIONAL_ANALYTICS_VERSION}</code>) is separate and
              optional—declining optional analytics never blocks core placement features.
            </p>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-3">
            <h2 className="font-display text-xl font-bold flex items-center gap-2">
              <LuLock size={18} className="text-primary" />
              4. Security Measures
            </h2>
            <p className="text-muted">
              Placely enforces server-side session verification, HttpOnly authentication cookies, role-based and
              ownership-scoped RPC policies, PostgreSQL Row-Level Security (RLS) policies, input validation, rate
              limiting, and structured log redaction for tokens and sensitive fields. No internet-connected system can
              guarantee absolute security, and no third-party compliance certification is claimed here.
            </p>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-4">
            <h2 className="font-display text-xl font-bold flex items-center gap-2">
              <LuClock size={18} className="text-primary" />
              5. Data Retention &amp; Deletion Schedule
            </h2>
            <div className="space-y-3">
              {DATA_RETENTION_SCHEDULE.map((rule) => (
                <div key={rule.category} className="rounded-xl border border-border-subtle p-4 bg-background/40 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-foreground">{rule.label}</h3>
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-surface border border-border-subtle text-muted">
                      {rule.automatedCleanupImplemented ? "Automated Cleanup" : "Policy / Review Driven"}
                    </span>
                  </div>
                  <p className="text-xs text-muted">{rule.retentionCriteria}</p>
                  <p className="text-xs text-muted">
                    <strong>Deletion / Anonymization:</strong> {rule.deletionBehavior}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-3">
            <h2 className="font-display text-xl font-bold">6. Your Rights &amp; Request Procedures</h2>
            <ul className="list-disc pl-5 space-y-2 text-muted">
              <li>
                <strong>Inspect Consent History:</strong> Review accepted policy versions and toggle optional consent in{" "}
                <Link href="/settings" className="text-primary font-semibold hover:underline">
                  Student Settings
                </Link>
                .
              </li>
              <li>
                <strong>Export Personal Data:</strong> Download a JSON export of your account, academic profile,
                applications, offers, document metadata, consent history, and erasure requests in{" "}
                <Link href="/settings" className="text-primary font-semibold hover:underline">
                  Student Settings
                </Link>
                .
              </li>
              <li>
                <strong>Request Erasure / Anonymization:</strong> Submit an erasure request in{" "}
                <Link href="/settings" className="text-primary font-semibold hover:underline">
                  Student Settings
                </Link>
                . Requests are reviewed by authorized placement staff/admins; personal contact details, projects, and
                documents are anonymized/removed upon completion, while essential institutional placement/audit records
                are retained per institutional policy.
              </li>
            </ul>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-3">
            <h2 className="font-display text-xl font-bold">7. Contact &amp; Grievance Process</h2>
            <p className="text-muted">
              For privacy questions, data corrections, or grievances, contact:
            </p>
            <div className="rounded-xl border border-border-subtle bg-background/40 p-4 text-xs sm:text-sm space-y-1 text-muted">
              <p><strong>Institution:</strong> Sri Eshwar College of Engineering (SECE)</p>
              <p><strong>Placement Office:</strong> Training &amp; Placement Cell (Dr. J. Arun, Associate Director – Placements &amp; Corporate Relations)</p>
              <p><strong>Placement Email:</strong> placements@sece.ac.in | <strong>Phone:</strong> +91-4259 200300 / +91 4259 200321</p>
              <p><strong>Grievance Redressal Committee (GRC):</strong> grc@sece.ac.in</p>
              <p><strong>Address:</strong> Kondampatti [Post], Vadasithur (via), Coimbatore – 641 202, Tamil Nadu, India</p>
            </div>
            <p className="text-xs text-muted">
              When material changes are made to this Privacy Policy, the policy version is incremented and users are
              prompted for renewed acknowledgement.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
