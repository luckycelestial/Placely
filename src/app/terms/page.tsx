import Link from "next/link";
import { PRIVACY_POLICY_VERSION, TERMS_VERSION } from "@/modules/compliance/constants/policies";
import { LuArrowLeft, LuFileText } from "react-icons/lu";

export const metadata = {
  title: "Terms of Service | Placely",
  description: "Terms of Service governing student, staff, and administrator use of the Placely campus placement portal.",
};

export default function TermsOfServicePage() {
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
              Terms Version: {TERMS_VERSION}
            </span>
            <Link href="/privacy" className="text-primary hover:underline">
              View Privacy Policy ({PRIVACY_POLICY_VERSION})
            </Link>
          </div>
        </div>

        <header className="space-y-4 border-b border-border-subtle pb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-black uppercase tracking-widest">
            <LuFileText size={14} />
            Terms of Service
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">
            Placely Terms of Service
          </h1>
          <p className="text-sm sm:text-base text-muted leading-relaxed">
            Effective / Last Updated: <strong>{TERMS_VERSION}</strong>. These Terms govern access to and use of the
            Placely campus placement portal operated for <strong>Sri Eshwar College of Engineering (SECE)</strong>.
          </p>
        </header>

        <section
          aria-label="Institutional Legal Review Notice"
          className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-foreground space-y-1.5"
        >
          <p className="font-bold">Institutional &amp; Legal Notice</p>
          <p className="text-muted leading-relaxed">
            These Terms apply to campus placement workflows at{" "}
            <strong>Sri Eshwar College of Engineering (SECE)</strong> using official institutional contact details
            from <code>sece.ac.in</code>.
          </p>
        </section>

        <div className="space-y-6 text-sm sm:text-base leading-relaxed text-muted">
          <section className="app-card p-6 sm:p-8 space-y-2">
            <h2 className="font-display text-xl font-bold text-foreground">1. Account Responsibility</h2>
            <p>
              Access is provided through authorized institutional Google Workspace accounts. You are responsible for
              maintaining the security of your institutional account and must not share credentials, impersonate another
              student or staff member, or allow unauthorized access to your session.
            </p>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-2">
            <h2 className="font-display text-xl font-bold text-foreground">2. Accuracy of Student Information</h2>
            <p>
              Students must ensure that all submitted contact details, resumes, academic claims, and drive application
              responses are accurate and truthful. Staff-verified academic metrics (such as CGPA, department, register
              number, and arrears) are authoritative for placement eligibility.
            </p>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-2">
            <h2 className="font-display text-xl font-bold text-foreground">3. Acceptable Use &amp; Prohibited Misuse</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Do not attempt to bypass eligibility rules, deadlines, Turnstile checks, or authorization controls.</li>
              <li>Do not scrape, flood, reverse-engineer, or probe API/RPC endpoints or other users&apos; records.</li>
              <li>Do not upload malicious files, falsified credentials, or unrelated third-party personal data.</li>
            </ul>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-2">
            <h2 className="font-display text-xl font-bold text-foreground">4. Placement Applications &amp; Offer Workflows</h2>
            <p>
              Drive eligibility, application deadlines, shortlisting, and offer acceptance limits (including institutional
              placement policy limits and upgrade thresholds) are enforced by server-side placement rules configured by{" "}
              <strong>Sri Eshwar College of Engineering (SECE)</strong>. Submitting an application or accepting an offer constitutes an official
              campus placement action subject to institutional placement cell rules.
            </p>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-2">
            <h2 className="font-display text-xl font-bold text-foreground">5. Platform Availability &amp; Suspension</h2>
            <p>
              Placely is provided on a best-effort basis and may undergo scheduled maintenance or temporary interruptions.
              Accounts may be suspended or deactivated by administrators for policy violations, misuse, or upon
              completion of an approved data erasure request.
            </p>
          </section>

          <section className="app-card p-6 sm:p-8 space-y-2">
            <h2 className="font-display text-xl font-bold text-foreground">6. Intellectual Property, Liability &amp; Disputes</h2>
            <p>
              Platform software, branding, and institutional placement materials remain the property of their respective
              owners. To the extent permitted by applicable law, <strong>Sri Eshwar College of Engineering (SECE)</strong> and platform
              maintainers are not liable for indirect losses arising from third-party recruiter decisions or temporary
              service unavailability. Disputes or appeals regarding placement eligibility, offers, or account actions
              should be raised with <strong>placements@sece.ac.in</strong> (or <strong>grc@sece.ac.in</strong> for grievances) at
              Kondampatti [Post], Vadasithur (via), Coimbatore – 641 202, Tamil Nadu, India.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
