import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import MegaMatchEnrollment from "@/models/MegaMatchEnrollment";
import { getCurrentUser } from "@/lib/auth";
import { checkTournamentEligibility } from "@/lib/eligibility";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const entryMode = searchParams.get("entryMode") === "high_priority" ? "high_priority" : "standard";

    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { success: false, error: "Sign in to check your 7-day eligibility and Arena Pass balance." },
        { status: 401 }
      );
    }

    await connectToDatabase();

    let tourneyDoc: any = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      tourneyDoc = await Tournament.findById(id).lean();
    } else {
      tourneyDoc = await Tournament.findOne({ slug: id }).lean();
    }

    if (!tourneyDoc) {
      return NextResponse.json(
        { success: false, error: "Tournament not found." },
        { status: 404 }
      );
    }

    const eligibility = await checkTournamentEligibility(currentUser.userId, tourneyDoc, entryMode);

    // Also include active Mega Match Series Key Codes owned by this user (only for eligible public Series Matches; never League/Mega/Private)
    let activeSeriesKeys: Array<{ seriesKeyCode: string; megaTournamentTitle: string; progress: string }> = [];
    if (
      !tourneyDoc.isMegaMatch &&
      !tourneyDoc.isLeagueTournament &&
      tourneyDoc.visibility !== "private" &&
      mongoose.Types.ObjectId.isValid(currentUser.userId)
    ) {
      const enrollments = await MegaMatchEnrollment.find({
        user: new mongoose.Types.ObjectId(currentUser.userId),
        megaTournament: { $ne: tourneyDoc._id },
        status: { $in: ["interested", "in_progress", "qualified"] },
      })
        .populate("megaTournament", "title seriesRequiredMatches status")
        .lean();

      activeSeriesKeys = enrollments
        .filter((e: any) => e.megaTournament && !["cancelled", "completed"].includes(e.megaTournament.status))
        .map((e: any) => ({
          seriesKeyCode: e.seriesKeyCode,
          megaTournamentTitle: e.megaTournament.title,
          progress: `${e.seriesMatchesCounted}/${e.megaTournament.seriesRequiredMatches || 7}`,
        }));
    }

    return NextResponse.json({
      success: true,
      data: {
        ...eligibility,
        activeSeriesKeys,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
