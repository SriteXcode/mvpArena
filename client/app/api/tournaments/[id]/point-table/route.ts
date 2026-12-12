import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import LeaderboardEntry from "@/models/LeaderboardEntry";
import ResultSubmission from "@/models/ResultSubmission";
import TournamentRegistration from "@/models/TournamentRegistration";

const DEFAULT_PLACEMENT_POINTS: Record<string, number> = {
  "1": 15,
  "2": 12,
  "3": 10,
  "4": 8,
  "5": 6,
  "6": 4,
  "7": 2,
  "8": 1,
};

interface PointTableAccumulator {
  teamName: string;
  squadToken?: string;
  gameIdTag?: string;
  leagueGroup?: string;
  leagueStatus?: string;
  matchesPlayed: number;
  wins: number;
  bestPlacement: number | null;
  latestPlacement: number | null;
  eliminations: number;
  placementPoints: number;
  eliminationPoints: number;
  totalPoints: number;
  hasResults: boolean;
}

// GET /api/tournaments/[id]/point-table
// Returns the live Point Table for a specific tournament, merging approved match results,
// computed LeaderboardEntry standings, and registered squads.
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await connectToDatabase();
    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, error: "Invalid tournament ID" },
        { status: 400 }
      );
    }

    const tournament = await Tournament.findById(id)
      .select(
        "_id title slug game matchType format status tournamentDate registrationStart registrationEnd maxSlots registeredSlots prizePool scoringRules isMegaMatch isLeagueTournament leagueConfig"
      )
      .lean();

    if (!tournament) {
      return NextResponse.json(
        { success: false, error: "Tournament not found" },
        { status: 404 }
      );
    }

    const placementPointsTable: Record<string, number> =
      tournament.scoringRules?.placementPoints &&
      typeof tournament.scoringRules.placementPoints === "object" &&
      Object.keys(tournament.scoringRules.placementPoints).length > 0
        ? (tournament.scoringRules.placementPoints as Record<string, number>)
        : DEFAULT_PLACEMENT_POINTS;
    const elimPointValue =
      typeof tournament.scoringRules?.eliminationPoints === "number"
        ? tournament.scoringRules.eliminationPoints
        : 1;

    const [leaderboardEntries, approvedResults, registrations] = await Promise.all([
      LeaderboardEntry.find({ tournament: id, match: { $exists: false } })
        .sort({ totalPoints: -1, placementPoints: -1, eliminationPoints: -1 })
        .lean(),
      ResultSubmission.find({ tournament: id, status: "approved" })
        .sort({ createdAt: 1 })
        .lean(),
      TournamentRegistration.find({
        tournament: id,
        paymentStatus: { $in: ["completed", "free"] },
      })
        .select("teamName squadToken leagueGroup leagueStatus members createdAt")
        .sort({ createdAt: 1 })
        .lean(),
    ]);

    const teamMap = new Map<string, PointTableAccumulator>();

    const getOrCreate = (rawName: string): PointTableAccumulator => {
      const normalized = rawName.trim().toLowerCase();
      const existing = teamMap.get(normalized);
      if (existing) return existing;
      const created: PointTableAccumulator = {
        teamName: rawName.trim(),
        matchesPlayed: 0,
        wins: 0,
        bestPlacement: null,
        latestPlacement: null,
        eliminations: 0,
        placementPoints: 0,
        eliminationPoints: 0,
        totalPoints: 0,
        hasResults: false,
      };
      teamMap.set(normalized, created);
      return created;
    };

    // 1. Seed all confirmed registered squads so awaiting squads appear on the Point Table
    for (const reg of registrations) {
      const entry = getOrCreate(reg.teamName);
      entry.squadToken = reg.squadToken;
      if (reg.leagueGroup) entry.leagueGroup = reg.leagueGroup;
      if (reg.leagueStatus) entry.leagueStatus = reg.leagueStatus;
      const captain = reg.members?.find((m) => m.role === "captain") || reg.members?.[0];
      if (captain && (captain.inGameName || captain.gameId)) {
        entry.gameIdTag = captain.inGameName || captain.gameId;
      }
    }

    // 2. Aggregate approved ResultSubmissions for accurate match counts, wins, kills, and fallback pts
    const distinctMatches = new Set<string>();
    for (const res of approvedResults) {
      distinctMatches.add(res.match.toString());
      const entry = getOrCreate(res.teamName);
      entry.hasResults = true;
      entry.matchesPlayed += 1;
      if (res.placement === 1) {
        entry.wins += 1;
      }
      entry.bestPlacement =
        entry.bestPlacement === null
          ? res.placement
          : Math.min(entry.bestPlacement, res.placement);
      entry.latestPlacement = res.placement;

      const kills = Number(res.eliminations) || 0;
      const pPts = Number(placementPointsTable[String(res.placement)] || 0);
      const ePts = kills * elimPointValue;

      entry.eliminations += kills;
      entry.placementPoints += pPts;
      entry.eliminationPoints += ePts;
      entry.totalPoints += pPts + ePts;
    }

    // 3. Authoritative overlay from LeaderboardEntry (produced by scoring engine)
    for (const lb of leaderboardEntries) {
      const entry = getOrCreate(lb.teamName);
      entry.hasResults = true;
      entry.placementPoints = lb.placementPoints ?? entry.placementPoints;
      entry.eliminationPoints = lb.eliminationPoints ?? entry.eliminationPoints;
      entry.totalPoints = lb.totalPoints ?? entry.totalPoints;
      if (lb.placement) {
        entry.bestPlacement =
          entry.bestPlacement === null
            ? lb.placement
            : Math.min(entry.bestPlacement, lb.placement);
      }
      if (lb.gameIdTag && !entry.gameIdTag) {
        entry.gameIdTag = lb.gameIdTag;
      }
      if (entry.matchesPlayed === 0) {
        entry.matchesPlayed = 1;
      }
      if (entry.eliminations === 0 && elimPointValue > 0 && lb.eliminationPoints) {
        entry.eliminations = Math.round(lb.eliminationPoints / elimPointValue);
      }
    }

    const rows = Array.from(teamMap.values())
      .sort((a, b) => {
        if (a.hasResults !== b.hasResults) return a.hasResults ? -1 : 1;
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        if (b.placementPoints !== a.placementPoints) return b.placementPoints - a.placementPoints;
        if (b.eliminations !== a.eliminations) return b.eliminations - a.eliminations;
        if (a.bestPlacement !== null && b.bestPlacement !== null) {
          if (a.bestPlacement !== b.bestPlacement) return a.bestPlacement - b.bestPlacement;
        }
        return a.teamName.localeCompare(b.teamName);
      })
      .map((row, idx) => ({
        rank: idx + 1,
        ...row,
      }));

    const groups = Array.from(
      new Set(
        rows
          .map((r) => r.leagueGroup)
          .filter((g): g is string => Boolean(g && g.trim()))
      )
    ).sort();

    return NextResponse.json({
      success: true,
      data: {
        tournament: {
          id: tournament._id.toString(),
          title: tournament.title,
          slug: tournament.slug,
          game: tournament.game,
          matchType: tournament.matchType,
          format: tournament.format,
          status: tournament.status,
          tournamentDate: tournament.tournamentDate,
          registrationStart: tournament.registrationStart,
          registrationEnd: tournament.registrationEnd,
          maxSlots: tournament.maxSlots,
          registeredSlots: tournament.registeredSlots,
          prizePool: tournament.prizePool,
          isMegaMatch: Boolean(tournament.isMegaMatch),
          isLeagueTournament: Boolean(tournament.isLeagueTournament),
          leagueConfig: tournament.leagueConfig || null,
          scoringRules: {
            placementPoints: placementPointsTable,
            eliminationPoints: elimPointValue,
          },
        },
        groups,
        rows,
        summary: {
          totalTeams: rows.length,
          scoredTeams: rows.filter((r) => r.hasResults).length,
          totalMatchesRecorded: distinctMatches.size,
        },
      },
    });
  } catch (error) {
    console.error("Point Table Fetch Error:", error);
    return NextResponse.json(
      { success: false, error: (error as Error).message || "Failed to fetch point table" },
      { status: 500 }
    );
  }
}
