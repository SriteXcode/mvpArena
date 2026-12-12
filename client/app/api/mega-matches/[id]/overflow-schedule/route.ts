import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import Match from "@/models/Match";
import MegaMatchEnrollment from "@/models/MegaMatchEnrollment";
import Notification from "@/models/Notification";
import { requireRole } from "@/lib/auth";
import {
  computeOverflowPlan,
  generateAndPublishOverflowFixtures,
} from "@/lib/megaSeries";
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

    const megaTourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id).lean()
      : await Tournament.findOne({ slug: id }).lean();

    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Mega Match not found" }, { status: 404 });
    }

    const strategy = searchParams.get("strategy") as
      | "play_in_eliminator"
      | "multi_group_league"
      | null;
    const playInSize = searchParams.get("playInSize") ? Number(searchParams.get("playInSize")) : undefined;
    const numGroups = searchParams.get("numGroups") ? Number(searchParams.get("numGroups")) : undefined;
    const includeInProgress = searchParams.get("includeInProgress") === "true";

    const preview = await computeOverflowPlan(megaTourney._id.toString(), {
      strategy: strategy || undefined,
      playInSize,
      numGroups,
      includeInProgress,
    });

    const existingMatches = await Match.find({
      tournament: megaTourney._id,
      stage: { $in: ["play_in_eliminator", "group_heat"] },
    })
      .sort({ scheduledAt: 1 })
      .lean();

    return NextResponse.json({
      success: true,
      data: {
        preview,
        existingMatches,
        overflowStatus: megaTourney.overflowStatus,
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
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const body = await req.json().catch(() => ({}));

    const megaTourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id).lean()
      : await Tournament.findOne({ slug: id }).lean();

    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Mega Match not found" }, { status: 404 });
    }

    const result = await generateAndPublishOverflowFixtures(megaTourney._id.toString(), {
      strategy: body.strategy,
      playInSize: body.playInSize ? Number(body.playInSize) : undefined,
      numGroups: body.numGroups ? Number(body.numGroups) : undefined,
      firstMatchAt: body.firstMatchAt,
      includeInProgress: Boolean(body.includeInProgress),
    });

    return NextResponse.json({
      success: true,
      message:
        result.plan.extraTeamsToEliminate === 0
          ? `Finalized ${result.plan.totalQualified} teams directly into the Grand Final (no overflow).`
          : `Published ${result.createdMatches.length} overflow fixture(s) to eliminate ${result.plan.extraTeamsToEliminate} extra team(s) and notified all squads.`,
      data: result,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}

/**
 * PUT - Finalizes an overflow Play-In or Group Heat match by advancing Top-K
 * enrollments to "finalist" and marking the remaining extra teams as "eliminated".
 */
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const body = await req.json();
    const { matchId, advancingEnrollmentIds } = body;

    if (!matchId || !Array.isArray(advancingEnrollmentIds)) {
      return NextResponse.json(
        { success: false, error: "matchId and advancingEnrollmentIds array are required." },
        { status: 400 }
      );
    }

    const megaTourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id)
      : await Tournament.findOne({ slug: id });
    if (!megaTourney) {
      return NextResponse.json({ success: false, error: "Mega Match not found" }, { status: 404 });
    }

    const match = await Match.findOne({ _id: matchId, tournament: megaTourney._id });
    if (!match) {
      return NextResponse.json({ success: false, error: "Overflow fixture match not found" }, { status: 404 });
    }

    const advancingSet = new Set(advancingEnrollmentIds.map(String));
    const allParticipants = (match.participatingEnrollments || []).map((oid) => oid.toString());
    const eliminatedIds = allParticipants.filter((eid) => !advancingSet.has(eid));

    await Promise.all([
      MegaMatchEnrollment.updateMany(
        { _id: { $in: Array.from(advancingSet).map((s) => new mongoose.Types.ObjectId(s)) } },
        { $set: { status: "finalist", assignedGroup: "Grand Finalist" } }
      ),
      MegaMatchEnrollment.updateMany(
        { _id: { $in: eliminatedIds.map((s) => new mongoose.Types.ObjectId(s)) } },
        { $set: { status: "eliminated" } }
      ),
    ]);

    match.status = "completed";
    await match.save();

    // If no scheduled overflow fixtures remain, promote Direct Byes to finalist & mark tournament finalized
    const remainingOpenFixtures = await Match.countDocuments({
      tournament: megaTourney._id,
      stage: { $in: ["play_in_eliminator", "group_heat"] },
      status: { $in: ["scheduled", "live"] },
    });

    if (remainingOpenFixtures === 0) {
      await MegaMatchEnrollment.updateMany(
        { megaTournament: megaTourney._id, status: "bye_to_final" },
        { $set: { status: "finalist", assignedGroup: "Grand Finalist" } }
      );
      megaTourney.overflowStatus = "finalized";
      await megaTourney.save();
    }

    // Notify advancing & eliminated squads
    const affectedDocs = await MegaMatchEnrollment.find({
      _id: { $in: allParticipants.map((s) => new mongoose.Types.ObjectId(s)) },
    })
      .populate("user", "name email whatsappNumber")
      .lean();

    for (const enr of affectedDocs) {
      const u: any = enr.user;
      if (!u?._id) continue;
      const isAdvancing = advancingSet.has(enr._id.toString());
      const title = isAdvancing
        ? `Qualified for Mega Match Final!`
        : `Mega Match Qualifier Result`;
      const msg = isAdvancing
        ? `Congratulations! "${enr.teamName}" (${enr.seriesKeyCode}) advanced from ${match.groupLabel} into the Grand Final of "${megaTourney.title}".`
        : `"${enr.teamName}" (${enr.seriesKeyCode}) was eliminated in ${match.groupLabel} for "${megaTourney.title}".`;

      await Notification.create({
        recipient: u._id,
        title,
        message: msg,
        type: "tournament_update",
        link: `/tournaments/${megaTourney._id}`,
      }).catch(() => {});

      if (u.email) {
        await sendEmail({
          to: u.email,
          subject: `[${megaTourney.title}] ${title}`,
          type: "mega_series",
          templateParams: {
            campaignTitle: title,
            seriesKeyCode: enr.seriesKeyCode,
            matchesCounted: enr.seriesMatchesCounted,
            requiredMatches: megaTourney.seriesRequiredMatches || 7,
            seriesKills: enr.seriesKills,
            assignedGroup: isAdvancing ? "Grand Finalist" : "Eliminated",
            campaignBody: msg,
          },
        }).catch(() => {});
      }

      if (u.whatsappNumber) {
        await sendWhatsAppMessage({
          toPhone: u.whatsappNumber,
          type: "mega_fixture_update",
          templateParams: {
            playerName: u.name || enr.teamName,
            tournamentName: megaTourney.title,
            seriesKeyCode: enr.seriesKeyCode,
            assignedGroup: isAdvancing ? "Grand Finalist" : "Eliminated",
            fixtureNote: msg,
          },
        }).catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      message: `Advanced ${advancingSet.size} team(s) and eliminated ${eliminatedIds.length} team(s) from ${match.groupLabel}.`,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
