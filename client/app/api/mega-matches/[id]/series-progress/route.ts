import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import MegaMatchEnrollment from "@/models/MegaMatchEnrollment";
import Notification from "@/models/Notification";
import { requireRole } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const search = searchParams.get("q")?.trim();

    const megaTourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id).lean()
      : await Tournament.findOne({ slug: id }).lean();

    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Mega Match not found" }, { status: 404 });
    }

    const query: Record<string, unknown> = { megaTournament: megaTourney._id };
    if (search) {
      query.$or = [
        { seriesKeyCode: { $regex: search, $options: "i" } },
        { teamName: { $regex: search, $options: "i" } },
      ];
    }

    const enrollments = await MegaMatchEnrollment.find(query)
      .populate("user", "name username email whatsappNumber gameProfiles")
      .sort({ seriesPoints: -1, seriesKills: -1, seriesMatchesCounted: -1, createdAt: 1 })
      .lean();

    return NextResponse.json({
      success: true,
      data: {
        tournament: megaTourney,
        enrollments,
      },
    });
  } catch (error) {
    const msg = (error as Error).message || "Unauthorized";
    return NextResponse.json(
      { success: false, error: msg },
      { status: msg.toLowerCase().includes("required") || msg.toLowerCase().includes("forbidden") ? 403 : 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const body = await req.json();
    const { enrollmentId, seriesKeyCode, seriesMatchesCounted, seriesKills, seriesPoints, notifyPlayer } = body;

    const megaTourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id).lean()
      : await Tournament.findOne({ slug: id }).lean();

    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Mega Match not found" }, { status: 404 });
    }

    let enrollment = null;
    if (enrollmentId && mongoose.Types.ObjectId.isValid(enrollmentId)) {
      enrollment = await MegaMatchEnrollment.findOne({
        _id: enrollmentId,
        megaTournament: megaTourney._id,
      });
    } else if (seriesKeyCode) {
      enrollment = await MegaMatchEnrollment.findOne({
        seriesKeyCode: String(seriesKeyCode).trim().toUpperCase(),
        megaTournament: megaTourney._id,
      });
    }

    if (!enrollment) {
      return NextResponse.json({ success: false, error: "Series enrollment not found" }, { status: 404 });
    }

    if (seriesMatchesCounted !== undefined) {
      enrollment.seriesMatchesCounted = Math.max(0, Number(seriesMatchesCounted));
    }
    if (seriesKills !== undefined) {
      enrollment.seriesKills = Math.max(0, Number(seriesKills));
    }
    if (seriesPoints !== undefined) {
      enrollment.seriesPoints = Math.max(0, Number(seriesPoints));
    }

    const reqMatches = Number(megaTourney.seriesRequiredMatches || 7);
    if (["interested", "in_progress", "qualified"].includes(enrollment.status)) {
      enrollment.status =
        enrollment.seriesMatchesCounted >= reqMatches
          ? "qualified"
          : enrollment.seriesMatchesCounted > 0
          ? "in_progress"
          : "interested";
    }

    await enrollment.save();

    if (notifyPlayer) {
      const u = await enrollment.populate("user", "name email whatsappNumber");
      const userObj: any = u.user;

      await Notification.create({
        recipient: userObj._id,
        title: `Mega Series Update (${enrollment.seriesKeyCode})`,
        message: `${megaTourney.title}: ${enrollment.seriesMatchesCounted}/${reqMatches} matches, ${enrollment.seriesKills} kills, ${enrollment.seriesPoints} pts.`,
        type: "tournament_update",
        link: `/tournaments/${megaTourney._id}`,
      }).catch(() => {});

      if (enrollment.emailRemindersEnabled && userObj?.email) {
        await sendEmail({
          to: userObj.email,
          subject: `[${megaTourney.title}] Series Stats Updated (${enrollment.seriesKeyCode})`,
          type: "mega_series",
          templateParams: {
            campaignTitle: `${megaTourney.title} — Series Progress Update`,
            seriesKeyCode: enrollment.seriesKeyCode,
            matchesCounted: enrollment.seriesMatchesCounted,
            requiredMatches: reqMatches,
            seriesKills: enrollment.seriesKills,
            assignedGroup: enrollment.assignedGroup,
            campaignBody: `Your match & kill stats have been updated by the tournament official.\nCurrent Score: ${enrollment.seriesPoints} Pts | ${enrollment.seriesKills} Kills | ${enrollment.seriesMatchesCounted}/${reqMatches} Matches.`,
            ctaUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.gg"}/tournaments/${megaTourney._id}`,
          },
        }).catch(() => {});
      }

      if (enrollment.whatsappRemindersEnabled && userObj?.whatsappNumber) {
        await sendWhatsAppMessage({
          toPhone: userObj.whatsappNumber,
          type: "mega_series_reminder",
          templateParams: {
            playerName: userObj.name || enrollment.teamName,
            tournamentName: megaTourney.title,
            seriesKeyCode: enrollment.seriesKeyCode,
            matchesCounted: enrollment.seriesMatchesCounted,
            requiredMatches: reqMatches,
            seriesKills: enrollment.seriesKills,
            assignedGroup: enrollment.assignedGroup,
            fixtureNote: `Organizer updated your series score (${enrollment.seriesPoints} pts).`,
          },
        }).catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      message: `Updated ${enrollment.seriesKeyCode}: ${enrollment.seriesMatchesCounted}/${reqMatches} matches, ${enrollment.seriesKills} kills.`,
      data: enrollment,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
