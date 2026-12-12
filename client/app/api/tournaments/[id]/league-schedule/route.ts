import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import { getCurrentUser } from "@/lib/auth";
import { getPublicLeagueSchedule } from "@/lib/leagueFixtures";

// GET /api/tournaments/[id]/league-schedule
// Publicly returns the League Tournament's fixture list and per-team scheduled match table.
// Automatically materializes fixtures once registrationEnd passes.
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await connectToDatabase();
    const { id } = await context.params;
    const currentUser = await getCurrentUser().catch(() => null);
    const data = await getPublicLeagueSchedule(id, currentUser?.userId || null);

    return NextResponse.json({ success: true, data });
  } catch (error) {
    const message = (error as Error).message || "Failed to load league fixture";
    const status = message.toLowerCase().includes("not found") ? 404 : 400;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
