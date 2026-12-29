import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, Trash2, Mail } from "lucide-react";

export const metadata: Metadata = {
  title: "User Data Deletion Instructions | MVP Arena",
  description:
    "How to request deletion of your MVP Arena account, WhatsApp number, and game profile data.",
};

export default function DataDeletionPage() {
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
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-[11px] font-mono font-medium text-rose-300 mb-3">
            <Trash2 className="h-3.5 w-3.5" /> USER DATA DELETION
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
            User Data Deletion Instructions
          </h1>
          <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
            How to permanently remove your MVP Arena account, WhatsApp number, and tournament profile data.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 -mt-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6 text-sm text-slate-700 leading-relaxed">
          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-rose-600" />
              How to Request Data Deletion
            </h2>
            <p>
              You can request complete deletion of your MVP Arena profile, registered WhatsApp phone number, email address, and game character IDs at any time using either method below:
            </p>
            <ol className="list-decimal pl-5 space-y-2 text-slate-600">
              <li>
                <strong>Via Support Desk:</strong> Submit a request on our{" "}
                <Link href="/contact" className="text-emerald-700 font-semibold underline hover:text-emerald-900">
                  Contact Support Page
                </Link>{" "}
                including your registered email address and WhatsApp phone number.
              </li>
              <li>
                <strong>Via Email:</strong> Send an email to{" "}
                <a
                  href="mailto:support@mvparena.gg?subject=Data%20Deletion%20Request"
                  className="text-emerald-700 font-semibold underline"
                >
                  support@mvparena.gg
                </a>{" "}
                from your registered email address with the subject line{" "}
                <strong>&ldquo;Data Deletion Request&rdquo;</strong>.
              </li>
            </ol>
          </section>

          <section className="space-y-2 pt-4 border-t border-slate-100">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              What Gets Deleted &amp; Processing Timeline
            </h2>
            <ul className="list-disc pl-5 space-y-1 text-slate-600">
              <li>Account profile credentials, registered email, and WhatsApp notification opt-in number.</li>
              <li>Saved BGMI / Free Fire MAX in-game names (IGNs), UIDs, and active squad invitations.</li>
              <li>Verified deletion requests are completed within <strong>48 hours</strong>, and confirmation is sent to your email.</li>
            </ul>
          </section>

          <section className="space-y-2 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Mail className="h-4 w-4 text-emerald-600" />
              <span>Questions? Email support@mvparena.gg</span>
            </div>
            <Link
              href="/privacy"
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 underline"
            >
              Read Full Privacy Policy →
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
