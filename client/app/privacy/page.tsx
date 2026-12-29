import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, Lock, MessageSquare, Trash2, Mail } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy & Data Deletion | MVP Arena",
  description:
    "Official Privacy Policy, WhatsApp notification policy, and User Data Deletion instructions for MVP Arena Competitive League.",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-slate-50/60 pb-16">
      <div className="bg-slate-900 border-b border-slate-800 text-white py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
        <div className="mx-auto max-w-4xl relative">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-white mb-4 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
          </Link>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono font-medium text-emerald-400 mb-3">
            <ShieldCheck className="h-3.5 w-3.5" /> LEGAL &amp; COMPLIANCE
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
            Privacy Policy &amp; User Data Deletion
          </h1>
          <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
            Effective Date: December 2026 · Applies to MVP Arena Competitive League (`mvparena.onrender.com`) and official WhatsApp Cloud API notifications.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 -mt-6 space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-7 text-sm text-slate-700 leading-relaxed">
          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Lock className="h-4 w-4 text-emerald-600" />
              1. Information We Collect
            </h2>
            <p>
              When you register and compete on MVP Arena, we collect only the information needed to run fair, free-to-enter esports tournaments:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-600">
              <li>
                <strong>Account Details:</strong> Full name, username, email address, and encrypted password.
              </li>
              <li>
                <strong>WhatsApp Phone Number:</strong> Used for one-time password (OTP) verification, match check-ins, and essential tournament alerts.
              </li>
              <li>
                <strong>Competitive Gaming Profiles:</strong> In-game names (IGNs) and character UIDs for supported titles (BGMI, Free Fire MAX), squad names, and verified match statistics.
              </li>
              <li>
                <strong>Support Submissions:</strong> Inquiries, dispute screenshots, or messages sent through the Contact Support desk.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              2. How We Use Information &amp; WhatsApp Cloud API Messaging
            </h2>
            <p>MVP Arena uses your information strictly to operate tournaments and verify fair play:</p>
            <ul className="list-disc pl-5 space-y-1 text-slate-600">
              <li>Account verification via WhatsApp OTP and password-reset verification codes.</li>
              <li>Delivering squad invitations, League fixture schedules, Submatch updates, and private Lobby Room ID &amp; Passwords to registered participants.</li>
              <li>Sending daily qualification reminders for Mega Match Series events you explicitly enroll in.</li>
              <li>Publishing tournament fixtures, public submatch livestreams, and official point tables without exposing private contact numbers or private Room credentials to non-participants.</li>
            </ul>
            <p className="text-xs text-slate-500 pt-1">
              We do <strong>not</strong> sell, rent, or trade player phone numbers or personal data to third-party advertisers. All WhatsApp messages are dispatched via Meta WhatsApp Cloud API solely for platform operations requested by you.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              3. Data Storage, Security &amp; Retention
            </h2>
            <p>
              Account credentials are stored using cryptographic password hashing and authenticated HTTP-only session cookies. Webhook events received from Meta are validated via HMAC-SHA256 request signatures. We retain tournament performance records only as long as your account remains active or as required to audit completed prize distributions.
            </p>
          </section>

          <section id="data-deletion" className="space-y-2 pt-2 border-t border-slate-100">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-rose-600" />
              4. User Data Deletion Instructions
            </h2>
            <p>
              You may request complete deletion of your MVP Arena account, WhatsApp phone number, game IDs, and personal profile data at any time:
            </p>
            <ol className="list-decimal pl-5 space-y-1 text-slate-600">
              <li>
                Submit a deletion request via our{" "}
                <Link href="/contact" className="text-emerald-700 font-semibold underline hover:text-emerald-900">
                  Contact Support Desk
                </Link>{" "}
                using your registered email or WhatsApp number, <strong>or</strong>
              </li>
              <li>
                Email{" "}
                <a href="mailto:support@mvparena.gg?subject=Data%20Deletion%20Request" className="text-emerald-700 font-semibold underline">
                  support@mvparena.gg
                </a>{" "}
                with subject line <strong>&ldquo;Data Deletion Request&rdquo;</strong>.
              </li>
            </ol>
            <p className="text-xs text-slate-500">
              Verified requests are processed within 48 hours and permanently remove personal contact details and WhatsApp opt-in records.
            </p>
          </section>

          <section className="space-y-2 pt-2 border-t border-slate-100">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Mail className="h-4 w-4 text-emerald-600" />
              5. Contact Information
            </h2>
            <p className="text-slate-600">
              For privacy questions or Meta compliance inquiries, contact{" "}
              <a href="mailto:support@mvparena.gg" className="text-emerald-700 font-semibold underline">
                support@mvparena.gg
              </a>{" "}
              or visit our{" "}
              <Link href="/contact" className="text-emerald-700 font-semibold underline">
                Support &amp; Concierge page
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
