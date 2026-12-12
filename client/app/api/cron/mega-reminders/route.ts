import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import MegaMatchEnrollment from "@/models/MegaMatchEnrollment";
import { requireRole } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;
    const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    if (!isCronAuthorized) {
      await requireRole(["organizer", "super_admin"]);
    }

    await connectToDatabase();
    const body = await req.json().catch(() => ({}));
    const force = Boolean(body.force);
    const targetTournamentId = body.tournamentId;

    const tourneyQuery: Record<string, unknown> = {
      isMegaMatch: true,
      status: { $in: ["registration_open", "registration_closed", "live"] },
    };
    if (targetTournamentId) {
      tourneyQuery._id = targetTournamentId;
    }

    const megaTournaments = await Tournament.find(tourneyQuery).lean();
    if (!megaTournaments.length) {
      return NextResponse.json({
        success: true,
        sentCount: 0,
        message: "No active Mega Match Series tournaments found.",
      });
    }

    const twentyHoursAgo = new Date(Date.now() - 20 * 60 * 60 * 1000);
    let sentCount = 0;

    for (const mega of megaTournaments) {
      const reqMatches = Number(mega.seriesRequiredMatches || 7);
      const lockDateStr = mega.qualifierLockAt
        ? new Date(mega.qualifierLockAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
        : new Date(mega.tournamentDate).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

      const enrollmentQuery: Record<string, unknown> = {
        megaTournament: mega._id,
        status: { $ne: "eliminated" },
      };
      if (!force) {
        enrollmentQuery.$or = [
          { lastReminderSentAt: { $exists: false } },
          { lastReminderSentAt: { $lt: twentyHoursAgo } },
        ];
      }

      const enrollments = await MegaMatchEnrollment.find(enrollmentQuery)
        .populate("user", "name email whatsappNumber")
        .populate("assignedMatch", "scheduledAt groupLabel")
        .lean();

      for (const enr of enrollments) {
        const u: any = enr.user;
        if (!u) continue;

        const assignedMatchObj: any = enr.assignedMatch;
        const matchTimeNote = assignedMatchObj?.scheduledAt
          ? `${assignedMatchObj.groupLabel || enr.assignedGroup} kicks off at ${new Date(
              assignedMatchObj.scheduledAt
            ).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`
          : enr.seriesMatchesCounted >= reqMatches
          ? `You are QUALIFIED (${enr.seriesMatchesCounted}/${reqMatches} matches)! Final list locks on ${lockDateStr}.`
          : `Complete ${reqMatches - enr.seriesMatchesCounted} more match(es) using Series Key Code ${enr.seriesKeyCode} before ${lockDateStr}.`;

        if (enr.emailRemindersEnabled && u.email) {
          await sendEmail({
            to: u.email,
            subject: `[Daily Reminder] ${mega.title} — ${enr.seriesMatchesCounted}/${reqMatches} Matches (${enr.seriesKeyCode})`,
            type: "mega_series",
            templateParams: {
              campaignTitle: `Daily Mega Series Update: ${mega.title}`,
              seriesKeyCode: enr.seriesKeyCode,
              matchesCounted: enr.seriesMatchesCounted,
              requiredMatches: reqMatches,
              seriesKills: enr.seriesKills,
              assignedGroup: enr.assignedGroup || undefined,
              campaignBody: `Hello ${u.name || enr.teamName},\n\n${matchTimeNote}\n\nRemember to enter your Series Key Code (${enr.seriesKeyCode}) before starting your match so organizers & admins can count it!`,
              ctaUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.gg"}/tournaments/${mega._id}`,
              ctaText: "View Mega Match Lobby",
            },
          }).catch(() => {});
        }

        if (enr.whatsappRemindersEnabled && u.whatsappNumber) {
          await sendWhatsAppMessage({
            toPhone: u.whatsappNumber,
            type: "mega_series_reminder",
            templateParams: {
              playerName: u.name || enr.teamName,
              tournamentName: mega.title,
              seriesKeyCode: enr.seriesKeyCode,
              matchesCounted: enr.seriesMatchesCounted,
              requiredMatches: reqMatches,
              seriesKills: enr.seriesKills,
              assignedGroup: enr.assignedGroup || undefined,
              matchStartTime: lockDateStr,
              fixtureNote: matchTimeNote,
            },
          }).catch(() => {});
        }

        await MegaMatchEnrollment.updateOne(
          { _id: enr._id },
          { $set: { lastReminderSentAt: new Date() } }
        );
        sentCount++;
      }
    }

    return NextResponse.json({
      success: true,
      sentCount,
      message: `Dispatched daily Mega Match Email & WhatsApp updates to ${sentCount} enrolled player(s).`,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
