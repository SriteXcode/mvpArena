import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import Match from "@/models/Match";
import TournamentRegistration from "@/models/TournamentRegistration";
import Notification from "@/models/Notification";
import { requireRole } from "@/lib/auth";
import { sendWhatsAppMessage } from "@/lib/whatsapp";
import {
  advanceTopFromPointTableToFinal,
  generateNext1v1EliminationRound,
} from "@/lib/leagueFixtures";

async function notifySubmatchRoomCredentials(params: {
  tourneyId: mongoose.Types.ObjectId;
  tournamentTitle: string;
  submatchTitle: string;
  matchNumber: number;
  roomId: string;
  roomPassword: string;
  registrationIds: mongoose.Types.ObjectId[];
}) {
  if (!params.roomId || !params.registrationIds.length) return;
  const regs = await TournamentRegistration.find({ _id: { $in: params.registrationIds } })
    .populate("captain", "name whatsappNumber whatsappAlertsEnabled")
    .lean();

  const notifs = regs
    .filter((r) => r.captain)
    .map((r) => {
      const cap = r.captain as unknown as { _id?: mongoose.Types.ObjectId } | mongoose.Types.ObjectId;
      const capId = typeof cap === "object" && cap && "_id" in cap ? cap._id : cap;
      return {
        recipient: capId,
        title: `Room ID Ready: ${params.submatchTitle}`,
        message: `${params.tournamentTitle} — ${params.submatchTitle} (#${params.matchNumber}): Room ID ${params.roomId} | Pass ${params.roomPassword || "N/A"}. Check your Profile for match details.`,
        type: "room_credentials",
        link: `/profile`,
      };
    });

  if (notifs.length > 0) {
    await Notification.insertMany(notifs, { ordered: false }).catch(() => {});
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.onrender.com";
  await Promise.allSettled(
    regs.map((r) => {
      const cap = r.captain as unknown as { whatsappNumber?: string; whatsappAlertsEnabled?: boolean } | null;
      if (!cap?.whatsappNumber || cap.whatsappAlertsEnabled === false) return Promise.resolve();
      return sendWhatsAppMessage({
        toPhone: cap.whatsappNumber,
        type: "room_credentials",
        templateParams: {
          tournamentName: `${params.tournamentTitle} (${params.submatchTitle})`,
          matchNumber: params.matchNumber,
          roomId: params.roomId,
          roomPassword: params.roomPassword,
          lobbyUrl: `${baseUrl}/profile`,
        },
      });
    })
  );
}

async function resolveTourney(id: string) {
  return mongoose.Types.ObjectId.isValid(id)
    ? Tournament.findById(id)
    : Tournament.findOne({ slug: id });
}

// GET /api/league-tournaments/[id]/submatches - List all Submatches + registered teams for organizer scheduler
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;

    const tourney = await resolveTourney(id);
    if (!tourney) {
      return NextResponse.json({ success: false, error: "Tournament not found." }, { status: 404 });
    }

    const [submatches, registrations] = await Promise.all([
      Match.find({ tournament: tourney._id })
        .sort({ roundNumber: 1, matchNumber: 1, scheduledAt: 1 })
        .lean(),
      TournamentRegistration.find({ tournament: tourney._id })
        .select("_id teamName squadToken leagueGroup leagueStatus")
        .sort({ createdAt: 1 })
        .lean(),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        submatches,
        registrations,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}

// POST /api/league-tournaments/[id]/submatches
// Supports creating a custom Submatch, advancing Top N (e.g. Top 25) from Point Table to Grand Final,
// or generating the next 1v1 Elimination Round.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const body = await req.json();

    const tourney = await resolveTourney(id);
    if (!tourney || !tourney.isLeagueTournament) {
      return NextResponse.json(
        { success: false, error: "League Tournament not found." },
        { status: 404 }
      );
    }

    if (body.action === "advance_top_from_point_table") {
      const result = await advanceTopFromPointTableToFinal({
        tournamentId: tourney._id.toString(),
        topCount: body.topCount ? Number(body.topCount) : undefined,
        scheduledAt: body.scheduledAt || undefined,
        submatchTitle: body.submatchTitle || undefined,
        youtubeStreamUrl: body.youtubeStreamUrl || undefined,
      });

      return NextResponse.json({
        success: true,
        message: `Top ${result.advancingCount} teams selected from Point Table for Grand Final (${result.eliminatedCount} eliminated).`,
        data: result,
      });
    }

    if (body.action === "next_1v1_round") {
      const result = await generateNext1v1EliminationRound({
        tournamentId: tourney._id.toString(),
        scheduledAt: body.scheduledAt || undefined,
        intervalMinutes: body.intervalMinutes ? Number(body.intervalMinutes) : undefined,
        youtubeStreamUrl: body.youtubeStreamUrl || undefined,
      });

      return NextResponse.json({
        success: true,
        message: `Generated ${result.createdMatches.length} Round ${result.roundNumber} 1v1 Submatch(es).`,
        data: result,
      });
    }

    // Create a custom Submatch under this League
    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : new Date(tourney.tournamentDate);
    if (isNaN(scheduledAt.getTime())) {
      return NextResponse.json(
        { success: false, error: "Valid scheduledAt date & time is required." },
        { status: 400 }
      );
    }

    const latestMatch = await Match.findOne({ tournament: tourney._id })
      .sort({ matchNumber: -1 })
      .select("matchNumber")
      .lean();
    const nextMatchNumber = (latestMatch?.matchNumber || 0) + 1;

    const submatchTitle = String(body.submatchTitle || body.groupLabel || `Submatch #${nextMatchNumber}`).trim();
    const groupLabel = String(body.groupLabel || submatchTitle).trim();
    const stream = String(body.youtubeStreamUrl || body.streamUrl || "").trim();
    const regIds = Array.isArray(body.participatingRegistrationIds)
      ? body.participatingRegistrationIds
          .filter((r: string) => mongoose.Types.ObjectId.isValid(r))
          .map((r: string) => new mongoose.Types.ObjectId(r))
      : [];

    const stage = ["group_heat", "play_in_eliminator", "grand_final", "standard"].includes(body.stage)
      ? body.stage
      : "group_heat";
    const roomId = String(body.roomId || "").trim();
    const roomPassword = String(body.roomPassword || "").trim();
    const hasRoomCreds = Boolean(roomId && roomPassword);

    const created = await Match.create({
      tournament: tourney._id,
      matchNumber: nextMatchNumber,
      submatchTitle,
      roundNumber: Number(body.roundNumber || (stage === "grand_final" ? 99 : 1)),
      scheduledAt,
      status: "scheduled",
      stage,
      groupLabel,
      streamUrl: stream,
      youtubeStreamUrl: stream,
      roomId: roomId || undefined,
      roomPassword: roomPassword || undefined,
      credentialsReleasedAt: roomId ? new Date() : undefined,
      advancingSlots: Number(body.advancingSlots || 0),
      eliminationCount: Number(body.eliminationCount || 0),
      eliminationRuleText: String(body.eliminationRuleText || "").trim(),
      participatingRegistrations: regIds,
    });

    if (regIds.length > 0) {
      const regs = await TournamentRegistration.find({ _id: { $in: regIds } })
        .select("captain")
        .lean();
      const notifs = regs
        .filter((r) => r.captain)
        .map((r) => ({
          recipient: r.captain,
          title: `New Submatch Scheduled: ${submatchTitle}`,
          message: `Your team is scheduled for "${submatchTitle}" in "${tourney.title}" on ${scheduledAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.${stream ? " Stream link is live!" : ""}`,
          type: "tournament_update",
          link: `/tournaments/${tourney._id}`,
        }));
      if (notifs.length > 0) {
        await Notification.insertMany(notifs, { ordered: false }).catch(() => {});
      }
      if (hasRoomCreds) {
        await notifySubmatchRoomCredentials({
          tourneyId: tourney._id,
          tournamentTitle: tourney.title,
          submatchTitle,
          matchNumber: created.matchNumber,
          roomId,
          roomPassword,
          registrationIds: regIds,
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: hasRoomCreds
        ? `Submatch "${submatchTitle}" scheduled & Room ID sent to participating teams.`
        : `Submatch "${submatchTitle}" scheduled cleanly.`,
      data: created,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 400 }
    );
  }
}

// PATCH /api/league-tournaments/[id]/submatches - Edit schedule, stream link, title, or status of a Submatch
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const body = await req.json();

    const tourney = await resolveTourney(id);
    if (!tourney) {
      return NextResponse.json({ success: false, error: "Tournament not found." }, { status: 404 });
    }

    if (!body.matchId || !mongoose.Types.ObjectId.isValid(body.matchId)) {
      return NextResponse.json({ success: false, error: "Valid matchId is required." }, { status: 400 });
    }

    const updates: Record<string, unknown> = {};
    if (body.submatchTitle !== undefined) updates.submatchTitle = String(body.submatchTitle).trim();
    if (body.groupLabel !== undefined) updates.groupLabel = String(body.groupLabel).trim();
    if (body.roundNumber !== undefined) updates.roundNumber = Number(body.roundNumber);
    if (body.scheduledAt) {
      const d = new Date(body.scheduledAt);
      if (isNaN(d.getTime())) {
        return NextResponse.json({ success: false, error: "Invalid scheduledAt date." }, { status: 400 });
      }
      updates.scheduledAt = d;
    }
    if (body.youtubeStreamUrl !== undefined || body.streamUrl !== undefined) {
      const url = String(body.youtubeStreamUrl ?? body.streamUrl ?? "").trim();
      updates.youtubeStreamUrl = url;
      updates.streamUrl = url;
    }
    if (body.status && ["scheduled", "live", "completed", "cancelled"].includes(body.status)) {
      updates.status = body.status;
    }
    if (body.roomId !== undefined) updates.roomId = String(body.roomId).trim();
    if (body.roomPassword !== undefined) updates.roomPassword = String(body.roomPassword).trim();
    if (Array.isArray(body.participatingRegistrationIds)) {
      updates.participatingRegistrations = body.participatingRegistrationIds
        .filter((r: string) => mongoose.Types.ObjectId.isValid(r))
        .map((r: string) => new mongoose.Types.ObjectId(r));
    }
    const nextRoomId = typeof updates.roomId === "string" ? updates.roomId : "";
    const nextRoomPassword = typeof updates.roomPassword === "string" ? updates.roomPassword : "";
    if (nextRoomId) {
      updates.credentialsReleasedAt = new Date();
    }
    if (body.eliminationRuleText !== undefined) updates.eliminationRuleText = String(body.eliminationRuleText);

    const updated = await Match.findOneAndUpdate(
      { _id: new mongoose.Types.ObjectId(body.matchId), tournament: tourney._id },
      { $set: updates },
      { new: true }
    );

    if (!updated) {
      return NextResponse.json({ success: false, error: "Submatch not found." }, { status: 404 });
    }

    const effectiveRoomId = updated.roomId || nextRoomId;
    const effectiveRoomPass = updated.roomPassword || nextRoomPassword;
    const shouldNotifyCreds =
      Boolean(effectiveRoomId && effectiveRoomPass) &&
      (Boolean(body.notifyCredentials) || Boolean(nextRoomId && nextRoomPassword));

    if (shouldNotifyCreds && updated.participatingRegistrations?.length) {
      await notifySubmatchRoomCredentials({
        tourneyId: tourney._id,
        tournamentTitle: tourney.title,
        submatchTitle: updated.submatchTitle || updated.groupLabel || `Submatch #${updated.matchNumber}`,
        matchNumber: updated.matchNumber,
        roomId: effectiveRoomId,
        roomPassword: effectiveRoomPass,
        registrationIds: updated.participatingRegistrations as mongoose.Types.ObjectId[],
      });
    }

    return NextResponse.json({
      success: true,
      message: shouldNotifyCreds
        ? "Submatch updated & Room ID sent to participating teams."
        : "Submatch schedule and stream link updated.",
      data: updated,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 400 }
    );
  }
}

// DELETE /api/league-tournaments/[id]/submatches?matchId=...
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const matchId = searchParams.get("matchId");

    if (!matchId || !mongoose.Types.ObjectId.isValid(matchId)) {
      return NextResponse.json({ success: false, error: "Valid matchId is required." }, { status: 400 });
    }

    const tourney = await resolveTourney(id);
    if (!tourney) {
      return NextResponse.json({ success: false, error: "Tournament not found." }, { status: 404 });
    }

    const deleted = await Match.findOneAndDelete({
      _id: new mongoose.Types.ObjectId(matchId),
      tournament: tourney._id,
      status: { $ne: "completed" },
    });

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Scheduled submatch not found or already completed." },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, message: "Submatch removed." });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 400 }
    );
  }
}
