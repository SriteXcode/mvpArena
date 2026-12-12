import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import MegaMatchEnrollment from "@/models/MegaMatchEnrollment";
import Match from "@/models/Match";
import User from "@/models/User";
import Notification from "@/models/Notification";
import { getCurrentUser } from "@/lib/auth";
import { generateSeriesKeyCode } from "@/lib/megaSeries";
import { sendEmail } from "@/lib/email";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

async function resolveMegaTournament(id: string) {
  if (mongoose.Types.ObjectId.isValid(id)) {
    return Tournament.findById(id);
  }
  return Tournament.findOne({ slug: id });
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await connectToDatabase();
    const megaTourney = await resolveMegaTournament(id);
    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Tournament not found" }, { status: 404 });
    }

    const currentUser = await getCurrentUser();
    let enrollment = null;
    if (currentUser && mongoose.Types.ObjectId.isValid(currentUser.userId)) {
      enrollment = await MegaMatchEnrollment.findOne({
        megaTournament: megaTourney._id,
        user: new mongoose.Types.ObjectId(currentUser.userId),
      })
        .populate("assignedMatch")
        .lean();
    }

    const [totalInterested, totalQualified, overflowMatches] = await Promise.all([
      MegaMatchEnrollment.countDocuments({ megaTournament: megaTourney._id }),
      MegaMatchEnrollment.countDocuments({
        megaTournament: megaTourney._id,
        seriesMatchesCounted: { $gte: megaTourney.seriesRequiredMatches || 7 },
      }),
      Match.find({
        tournament: megaTourney._id,
        stage: { $in: ["play_in_eliminator", "group_heat"] },
      })
        .select("matchNumber scheduledAt stage groupLabel advancingSlots eliminationCount status")
        .sort({ scheduledAt: 1 })
        .lean(),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        enrollment,
        stats: {
          totalInterested,
          totalQualified,
          maxSlots: megaTourney.maxSlots,
          seriesRequiredMatches: megaTourney.seriesRequiredMatches || 7,
          qualifierLockAt: megaTourney.qualifierLockAt,
          overflowStatus: megaTourney.overflowStatus,
        },
        overflowMatches,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser || !mongoose.Types.ObjectId.isValid(currentUser.userId)) {
      return NextResponse.json(
        { success: false, error: "Please sign in to enroll in this Mega Match series." },
        { status: 401 }
      );
    }

    const { id } = await params;
    await connectToDatabase();
    const megaTourney = await resolveMegaTournament(id);
    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Mega Match not found." }, { status: 404 });
    }

    if (!megaTourney.isMegaMatch) {
      return NextResponse.json(
        { success: false, error: "This tournament is not configured as a Mega Match Series." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const teamName = String(body.teamName || currentUser.name || currentUser.username || "Athlete").trim();
    const emailRemindersEnabled = body.emailRemindersEnabled !== false;
    const whatsappRemindersEnabled = body.whatsappRemindersEnabled !== false;

    const existing = await MegaMatchEnrollment.findOne({
      megaTournament: megaTourney._id,
      user: new mongoose.Types.ObjectId(currentUser.userId),
    });

    if (existing) {
      return NextResponse.json({
        success: true,
        alreadyEnrolled: true,
        message: `You are already enrolled with Series Key Code ${existing.seriesKeyCode}.`,
        data: existing,
      });
    }

    const seriesKeyCode = await generateSeriesKeyCode();
    const enrollment = await MegaMatchEnrollment.create({
      megaTournament: megaTourney._id,
      user: new mongoose.Types.ObjectId(currentUser.userId),
      teamName,
      seriesKeyCode,
      seriesMatchesCounted: 0,
      seriesKills: 0,
      seriesPoints: 0,
      status: "interested",
      emailRemindersEnabled,
      whatsappRemindersEnabled,
    });

    const userDoc = await User.findById(currentUser.userId).select("name email whatsappNumber").lean();
    const requiredMatches = megaTourney.seriesRequiredMatches || 7;
    const lockDateStr = megaTourney.qualifierLockAt
      ? new Date(megaTourney.qualifierLockAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
      : "24 hours before kickoff";

    await Notification.create({
      recipient: new mongoose.Types.ObjectId(currentUser.userId),
      title: `Mega Match Key Issued: ${seriesKeyCode}`,
      message: `Use Series Key Code ${seriesKeyCode} before starting matches to count ${requiredMatches} qualifying matches for "${megaTourney.title}".`,
      type: "tournament_update",
      link: `/tournaments/${megaTourney._id}`,
    }).catch(() => {});

    if (emailRemindersEnabled && userDoc?.email) {
      await sendEmail({
        to: userDoc.email,
        subject: `[${megaTourney.title}] Your Mega Series Key Code: ${seriesKeyCode}`,
        type: "mega_series",
        templateParams: {
          campaignTitle: `Enrolled in ${megaTourney.title}`,
          seriesKeyCode,
          matchesCounted: 0,
          requiredMatches,
          seriesKills: 0,
          campaignBody: `Hello ${userDoc.name || teamName},\n\nYou are now enrolled in the qualifying series for "${megaTourney.title}".\nAttach your Series Key Code (${seriesKeyCode}) when registering for matches so organizers & admins can count your ${requiredMatches} matches (no strict 7-calendar-day restriction—just complete them before the 1-day-before lock: ${lockDateStr}).\n\nDaily reminders and match updates will be sent via Email & WhatsApp.`,
          ctaUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.gg"}/tournaments/${megaTourney._id}`,
          ctaText: "View Mega Match Progress",
        },
      }).catch(() => {});
    }

    if (whatsappRemindersEnabled && userDoc?.whatsappNumber) {
      await sendWhatsAppMessage({
        toPhone: userDoc.whatsappNumber,
        type: "mega_series_enrolled",
        templateParams: {
          playerName: userDoc.name || teamName,
          tournamentName: megaTourney.title,
          seriesKeyCode,
          requiredMatches,
        },
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: `Enrolled! Your Series Key Code is ${seriesKeyCode}. Daily reminders activated.`,
      data: enrollment,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser || !mongoose.Types.ObjectId.isValid(currentUser.userId)) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const { id } = await params;
    await connectToDatabase();
    const megaTourney = await resolveMegaTournament(id);
    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Mega Match not found" }, { status: 404 });
    }

    const body = await req.json();
    const update: Record<string, unknown> = {};
    if (typeof body.emailRemindersEnabled === "boolean") {
      update.emailRemindersEnabled = body.emailRemindersEnabled;
    }
    if (typeof body.whatsappRemindersEnabled === "boolean") {
      update.whatsappRemindersEnabled = body.whatsappRemindersEnabled;
    }

    const updated = await MegaMatchEnrollment.findOneAndUpdate(
      {
        megaTournament: megaTourney._id,
        user: new mongoose.Types.ObjectId(currentUser.userId),
      },
      { $set: update },
      { new: true }
    );

    if (!updated) {
      return NextResponse.json({ success: false, error: "Enrollment not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
