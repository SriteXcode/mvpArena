import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import Match from "@/models/Match";
import { requireRole } from "@/lib/auth";
import {
  computeLeagueFixturePlan,
  generateAndNotifyLeagueFixtures,
  finalizeLeagueMatchResult,
} from "@/lib/leagueFixtures";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const { searchParams } = new URL(req.url);

    const tourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id).lean()
      : await Tournament.findOne({ slug: id }).lean();

    if (!tourney) {
      return NextResponse.json({ success: false, error: "Tournament not found." }, { status: 404 });
    }

    const groupsCount = searchParams.get("groupsCount")
      ? Number(searchParams.get("groupsCount"))
      : undefined;
    const advancingSlots = searchParams.get("advancingSlots")
      ? Number(searchParams.get("advancingSlots"))
      : undefined;
    const firstMatchAt = searchParams.get("firstMatchAt") || undefined;
    const intervalMinutes = searchParams.get("intervalMinutes")
      ? Number(searchParams.get("intervalMinutes"))
      : undefined;

    const preview = await computeLeagueFixturePlan(tourney._id.toString(), {
      groupsCount,
      advancingSlots,
      firstMatchAt,
      intervalMinutes,
    });

    const existingMatches = await Match.find({
      tournament: tourney._id,
      stage: { $in: ["group_heat", "play_in_eliminator", "grand_final", "standard"] },
    })
      .sort({ roundNumber: 1, matchNumber: 1, scheduledAt: 1 })
      .lean();

    return NextResponse.json({
      success: true,
      data: {
        preview,
        existingMatches,
        fixturesGenerated: Boolean(tourney.leagueConfig?.fixturesGenerated),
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

    const tourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id).lean()
      : await Tournament.findOne({ slug: id }).lean();

    if (!tourney) {
      return NextResponse.json({ success: false, error: "Tournament not found." }, { status: 404 });
    }

    const result = await generateAndNotifyLeagueFixtures(tourney._id.toString(), {
      groupsCount: body.groupsCount ? Number(body.groupsCount) : undefined,
      advancingSlots: body.advancingSlots ? Number(body.advancingSlots) : undefined,
      firstMatchAt: body.firstMatchAt || undefined,
      intervalMinutes: body.intervalMinutes ? Number(body.intervalMinutes) : undefined,
      eliminationRule: body.eliminationRule || undefined,
      forceBeforeEnd: Boolean(body.forceBeforeEnd),
    });

    return NextResponse.json({
      success: true,
      message: `Generated ${result.createdMatches.length} League/Elimination fixture(s) and sent Email + WhatsApp schedule & rules to ${result.notifiedUsersCount} registered user(s).`,
      data: result,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 400 }
    );
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const { id } = await params;
    const body = await req.json();

    if (!body.matchId || !Array.isArray(body.advancingRegistrationIds)) {
      return NextResponse.json(
        { success: false, error: "matchId and advancingRegistrationIds are required." },
        { status: 400 }
      );
    }

    const tourney = mongoose.Types.ObjectId.isValid(id)
      ? await Tournament.findById(id).lean()
      : await Tournament.findOne({ slug: id }).lean();

    if (!tourney) {
      return NextResponse.json({ success: false, error: "Tournament not found." }, { status: 404 });
    }

    const result = await finalizeLeagueMatchResult({
      tournamentId: tourney._id.toString(),
      matchId: body.matchId,
      advancingRegistrationIds: body.advancingRegistrationIds,
      isFinalMatch: Boolean(body.isFinalMatch),
    });

    return NextResponse.json({
      success: true,
      message: `Finalized fixture: ${result.advancedCount} advanced, ${result.eliminatedCount} eliminated. Players notified via Email & WhatsApp.`,
      data: result,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 400 }
    );
  }
}
