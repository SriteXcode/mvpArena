import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";

// GET /api/leaderboards/tournaments - Return all public tournaments for Standings & Point Table views
export async function GET() {
  try {
    await connectToDatabase();

    const tournaments = await Tournament.find({
      visibility: { $ne: "private" },
    })
      .select(
        "_id title slug game matchType format status tournamentDate registrationEnd maxSlots registeredSlots prizePool isMegaMatch isLeagueTournament"
      )
      .sort({ tournamentDate: -1, createdAt: -1 });

    interface TournamentDocItem {
      _id: { toString(): string };
      title: string;
      slug?: string;
      game: string;
      matchType?: string;
      format?: string;
      status: string;
      tournamentDate?: Date;
      registrationEnd?: Date;
      maxSlots?: number;
      registeredSlots?: number;
      prizePool?: number;
      isMegaMatch?: boolean;
      isLeagueTournament?: boolean;
    }

    return NextResponse.json({
      success: true,
      data: (tournaments as unknown as TournamentDocItem[]).map((t) => ({
        id: t._id.toString(),
        title: t.title,
        slug: t.slug || "",
        game: t.game,
        matchType: t.matchType || "battle_royale",
        format: t.format || "squad",
        status: t.status,
        tournamentDate: t.tournamentDate || null,
        registrationEnd: t.registrationEnd || null,
        maxSlots: t.maxSlots ?? 25,
        registeredSlots: t.registeredSlots ?? 0,
        prizePool: t.prizePool ?? 0,
        isMegaMatch: Boolean(t.isMegaMatch),
        isLeagueTournament: Boolean(t.isLeagueTournament),
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
