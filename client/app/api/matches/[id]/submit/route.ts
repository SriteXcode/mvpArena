import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import ResultSubmission from "@/models/ResultSubmission";
import Match from "@/models/Match";
import { getCurrentUser } from "@/lib/auth";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser || !mongoose.Types.ObjectId.isValid(currentUser.userId)) {
      return NextResponse.json(
        { success: false, error: "Authentication required to submit match results." },
        { status: 401 }
      );
    }

    await connectToDatabase();
    const { id } = await params;
    const body = await request.json();

    const match = mongoose.Types.ObjectId.isValid(id)
      ? await Match.findById(id).catch(() => null)
      : null;

    const submission = await ResultSubmission.create({
      match: match?._id || new mongoose.Types.ObjectId(),
      tournament: body.tournamentId || match?.tournament,
      teamName: body.teamName || "Squad Roster",
      submittedBy: new mongoose.Types.ObjectId(currentUser.userId),
      submitterRole: "player",
      placement: Number(body.placement) || 1,
      eliminations: Number(body.eliminations) || 0,
      evidenceUrl:
        body.evidenceUrl || "https://images.unsplash.com/photo-1542751371-adc38448a05e?w=1200",
      notes: body.notes || "End-game summary screenshot uploaded via Cloudinary.",
      status: "pending",
    });

    return NextResponse.json({ success: true, data: submission });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
