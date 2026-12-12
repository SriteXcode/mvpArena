import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import ResultSubmission from "@/models/ResultSubmission";
import Tournament from "@/models/Tournament";
import PlayerStat from "@/models/PlayerStat";
import { recalculateTournamentLeaderboard } from "@/lib/scoring/engine";
import { sendWhatsAppMessage } from "@/lib/whatsapp";
import User from "@/models/User";
import { requireRole } from "@/lib/auth";
import { finalizeReferralOnMatchVerified } from "@/lib/passes";

export async function GET() {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const pending = await ResultSubmission.find({ status: "pending" })
      .populate("tournament", "title game")
      .populate("submittedBy", "name username whatsappNumber gameProfiles")
      .sort({ createdAt: -1 });

    return NextResponse.json({ success: true, data: pending });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    await requireRole(["organizer", "super_admin"]);
    await connectToDatabase();
    const body = await request.json();
    const { submissionId, action, rejectionReason } = body;

    const submission = await ResultSubmission.findById(submissionId);
    if (!submission) {
      return NextResponse.json({ success: false, error: "Submission not found" }, { status: 404 });
    }

    if (action === "approve") {
      submission.status = "approved";
      submission.reviewedAt = new Date();
      await submission.save();

      // Recalculate official tournament leaderboard
      if (submission.tournament) {
        await recalculateTournamentLeaderboard(submission.tournament.toString());
      }

      const user = await User.findById(submission.submittedBy);
      const tourney = submission.tournament
        ? await Tournament.findById(submission.tournament).select("title game").lean()
        : null;

      if (user) {
        const game = (tourney?.game || "bgmi") as "bgmi" | "freefire";
        const matchedProfile =
          user.gameProfiles?.find((gp) => gp.game === game) || user.gameProfiles?.[0];
        const gameId = matchedProfile?.gameId || `USR-${user._id.toString().slice(-6)}`;

        await PlayerStat.create({
          user: user._id,
          gameId,
          inGameName: matchedProfile?.inGameName || user.username,
          teamName: submission.teamName,
          game,
          tournament: submission.tournament,
          match: submission.match,
          kills: Number(submission.eliminations) || 0,
          placement: Number(submission.placement) || 1,
          matchDate: new Date(),
        });

        if (submission.tournament) {
          await finalizeReferralOnMatchVerified({
            userId: user._id.toString(),
            gameId,
            tournamentId: submission.tournament.toString(),
            tournamentTitle: tourney?.title,
          }).catch(() => {});
        }
      }

      // Send WhatsApp verified alert to the player
      if (user?.whatsappNumber) {
        await sendWhatsAppMessage({
          toPhone: user.whatsappNumber,
          type: "result_verified",
          templateParams: {
            tournamentName: tourney?.title || "MVP Arena Scrims",
            placement: submission.placement,
            eliminations: submission.eliminations,
            totalPoints: 15 + submission.eliminations,
          },
        });
      }
    } else if (action === "reject") {
      submission.status = "rejected";
      submission.rejectionReason = rejectionReason || "Evidence does not match claimed score.";
      submission.reviewedAt = new Date();
      await submission.save();
    }

    return NextResponse.json({ success: true, data: submission });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
