import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import Organizer from "@/models/Organizer";
import { requireRole } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await connectToDatabase();
    const { searchParams } = new URL(request.url);
    const game = searchParams.get("game");
    const matchType = searchParams.get("matchType");
    const passGate = searchParams.get("passGate");
    const visibility = searchParams.get("visibility"); // "all" | "public" | "private"
    const privateToken = searchParams.get("privateToken");

    const query: Record<string, unknown> = {};
    if (game && game !== "all") query.game = game;
    if (matchType && matchType !== "all") query.matchType = matchType;

    if (passGate === "open") {
      query.passCost = { $lte: 0 };
      query["eligibility.minMatchesLast7Days"] = { $lte: 0 };
      query["eligibility.minAvgKillsLast7Days"] = { $lte: 0 };
    } else if (passGate === "skill_gated") {
      query.$or = [
        { "eligibility.minMatchesLast7Days": { $gt: 0 } },
        { "eligibility.minAvgKillsLast7Days": { $gt: 0 } },
      ];
    } else if (passGate === "pass_required") {
      query.passCost = { $gt: 0 };
    } else if (passGate === "mega") {
      query.isMegaMatch = true;
    } else if (passGate === "league") {
      query.isLeagueTournament = true;
    }

    if (privateToken) {
      query.privateToken = privateToken;
    } else if (visibility === "private") {
      query.visibility = "private";
    } else if (visibility !== "all") {
      // By default for public marketplace, show only public tournaments
      query.visibility = { $ne: "private" };
    }

    const tournaments = await Tournament.find(query)
      .populate("organizer", "orgName logoUrl status upiId")
      .sort({ createdAt: -1 });

    return NextResponse.json({ success: true, data: tournaments });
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

    let organizer = await Organizer.findOne({ status: "approved" });
    if (!organizer) {
      organizer = await Organizer.findOne();
    }

    const slug =
      (body.title || "tournament")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") + `-${Date.now().toString().slice(-4)}`;

    const isPrivate = body.visibility === "private";
    const generatedPrivateToken = isPrivate
      ? body.privateToken || `PVT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`
      : undefined;

    const rawLeagueMode = body.leagueMode ?? body.leagueConfig?.leagueMode;
    const isLeagueRequested = !isPrivate && Boolean(body.isLeagueTournament);
    const leagueMode: "1v1_elimination" | "battle_royale_points" =
      rawLeagueMode === "1v1_elimination"
        ? "1v1_elimination"
        : rawLeagueMode === "battle_royale_points"
        ? "battle_royale_points"
        : body.matchType === "tdm_1v1" || body.format === "1v1"
        ? "1v1_elimination"
        : "battle_royale_points";

    const matchType: "battle_royale" | "tdm_1v1" | "tdm_4v4" =
      isLeagueRequested && leagueMode === "1v1_elimination"
        ? "tdm_1v1"
        : isLeagueRequested && leagueMode === "battle_royale_points"
        ? "battle_royale"
        : body.matchType === "tdm_1v1" || body.matchType === "tdm_4v4"
        ? body.matchType
        : "battle_royale";

    const format: "1v1" | "solo" | "duo" | "squad" = isPrivate
      ? body.format || "squad"
      : matchType === "tdm_1v1"
      ? "1v1"
      : body.format === "1v1"
      ? "squad"
      : body.format || "squad";

    const registrationStart = body.registrationStart
      ? new Date(body.registrationStart)
      : new Date();

    if (isNaN(registrationStart.getTime())) {
      return NextResponse.json(
        { success: false, error: "Invalid registration starting date & time." },
        { status: 400 }
      );
    }

    const tournamentDate = body.eventDate
      ? new Date(body.eventDate)
      : body.tournamentDate
      ? new Date(body.tournamentDate)
      : new Date(Date.now() + 172800000);

    if (isNaN(tournamentDate.getTime()) || tournamentDate.getTime() <= Date.now()) {
      return NextResponse.json(
        { success: false, error: "Scheduled match date & time must be in the future." },
        { status: 400 }
      );
    }

    const registrationEnd = body.registrationEnd
      ? new Date(body.registrationEnd)
      : new Date(tournamentDate.getTime() - 10 * 60 * 1000);

    if (isNaN(registrationEnd.getTime())) {
      return NextResponse.json(
        { success: false, error: "Invalid registration closing date & time." },
        { status: 400 }
      );
    }

    if (registrationEnd.getTime() <= registrationStart.getTime()) {
      return NextResponse.json(
        {
          success: false,
          error: "Registration closing date & time must be after registration starting date & time.",
        },
        { status: 400 }
      );
    }

    if (registrationEnd.getTime() > tournamentDate.getTime()) {
      return NextResponse.json(
        {
          success: false,
          error: "Registration closing date & time cannot be after the scheduled match date & time.",
        },
        { status: 400 }
      );
    }

    if (!isPrivate && Boolean(body.isLeagueTournament) && registrationEnd.getTime() >= tournamentDate.getTime()) {
      return NextResponse.json(
        {
          success: false,
          error: "For League Tournaments, registration closing date & time must be before the Final Match Day.",
        },
        { status: 400 }
      );
    }

    const isLeagueTournament = isPrivate ? false : Boolean(body.isLeagueTournament);
    const isMegaMatch = isPrivate || isLeagueTournament ? false : Boolean(body.isMegaMatch);
    const isSeriesMatch = !isPrivate && !isMegaMatch && !isLeagueTournament && matchType !== "tdm_1v1";

    // Private tournaments and open Series Matches stay 100% gate-free (0 7d matches, 0 7d kills, 0 passes)
    const minMatchesLast7Days =
      isPrivate || isSeriesMatch
        ? 0
        : Math.max(0, Number(body.minMatchesLast7Days ?? body.eligibility?.minMatchesLast7Days ?? 0));
    const minAvgKillsLast7Days =
      isPrivate || isSeriesMatch
        ? 0
        : Math.max(0, Number(body.minAvgKillsLast7Days ?? body.eligibility?.minAvgKillsLast7Days ?? 0));

    const passCost =
      isPrivate || isSeriesMatch
        ? 0
        : isLeagueTournament && leagueMode === "1v1_elimination"
        ? Math.max(0, Number(body.passCost ?? 0))
        : Math.max(
            0,
            Number(body.passCost ?? (matchType === "tdm_1v1" ? 5 : 0))
          );

    const allowPassBypass =
      isPrivate || isSeriesMatch
        ? false
        : body.allowPassBypass !== undefined
        ? Boolean(body.allowPassBypass)
        : minMatchesLast7Days > 0 || minAvgKillsLast7Days > 0;

    const bypassPassCost =
      isPrivate || isSeriesMatch ? 0 : Math.max(0, Number(body.bypassPassCost ?? 5));
    const seriesRequiredMatches = Math.max(1, Number(body.seriesRequiredMatches ?? 7));
    const qualifierLockAt = body.qualifierLockAt
      ? new Date(body.qualifierLockAt)
      : new Date(tournamentDate.getTime() - 24 * 60 * 60 * 1000);

    const defaultLobbySize =
      isLeagueTournament && leagueMode === "1v1_elimination"
        ? 2
        : matchType === "tdm_1v1"
        ? 2
        : body.game === "freefire"
        ? 12
        : 25;
    const defaultMaxSlots = isLeagueTournament ? 100 : matchType === "tdm_1v1" ? 2 : 25;
    const leagueLobbySize =
      isLeagueTournament && leagueMode === "1v1_elimination"
        ? 2
        : Math.max(2, Number(body.leagueLobbySize ?? body.leagueConfig?.lobbySize ?? defaultLobbySize));
    const leagueGroupsCount = Math.max(0, Number(body.leagueGroupsCount ?? body.leagueConfig?.groupsCount ?? 0));
    const defaultAdvancing =
      leagueMode === "1v1_elimination" ? 1 : body.game === "freefire" ? 12 : 25;
    const leagueAdvancingSlots = Math.max(
      1,
      Number(body.leagueAdvancingSlots ?? body.leagueConfig?.advancingSlots ?? defaultAdvancing)
    );
    const leagueEliminationRule = String(
      body.leagueEliminationRule ?? body.leagueConfig?.eliminationRule ?? ""
    ).trim();

    const newTournament = await Tournament.create({
      title: body.title,
      slug,
      game: body.game || "bgmi",
      matchType,
      format,
      organizer: organizer?._id,
      bannerUrl:
        body.bannerUrl || "https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800",
      streamUrl: body.streamUrl || body.youtubeStreamUrl || "",
      youtubeStreamUrl: body.youtubeStreamUrl || body.streamUrl || "",
      description: body.description || "Official free-entry tournament hosted on MVP Arena",
      // Legal compliance: entryFee is strictly 0 across all public and private tournaments
      entryFee: 0,
      prizePool: Number(body.prizePool) || 0,
      prizeDistribution:
        Array.isArray(body.prizeDistribution) && body.prizeDistribution.length > 0
          ? body.prizeDistribution
          : [
              {
                rank: "1st Place (Champion)",
                reward: Math.round((Number(body.prizePool) || 0) * 0.5),
                percentage: 50,
              },
              {
                rank: "2nd Place (Runner-Up)",
                reward: Math.round((Number(body.prizePool) || 0) * 0.3),
                percentage: 30,
              },
              {
                rank: "3rd Place (2nd Runner-Up)",
                reward: Math.round((Number(body.prizePool) || 0) * 0.2),
                percentage: 20,
              },
            ],
      maxSlots: Number(body.maxSlots) || defaultMaxSlots,
      registeredSlots: 0,
      registrationStart,
      registrationEnd,
      tournamentDate,
      status: "registration_open",
      visibility: isPrivate ? "private" : "public",
      privateToken: generatedPrivateToken,
      passCost,
      allowPassBypass,
      bypassPassCost,
      eligibility: {
        minMatchesLast7Days,
        minAvgKillsLast7Days,
      },
      isMegaMatch,
      seriesRequiredMatches,
      qualifierLockAt: isMegaMatch ? qualifierLockAt : undefined,
      overflowStatus: "not_locked",
      overflowStrategy: body.overflowStrategy || "play_in_eliminator",
      isLeagueTournament,
      leagueConfig: isLeagueTournament
        ? {
            leagueMode,
            lobbySize: leagueLobbySize,
            groupsCount: leagueGroupsCount,
            advancingSlots: leagueAdvancingSlots,
            eliminationRule: leagueEliminationRule,
            fixturesGenerated: false,
          }
        : undefined,
      commissionRateSnapshot: organizer?.commissionRate || 10.0,
      scoringRules: {
        placementPoints: {
          "1": Number(body.firstPlacePoints) || 15,
          "2": 12,
          "3": 10,
          "4": 8,
          "5": 6,
        },
        eliminationPoints: Number(body.killPoints) || 1.0,
      },
      matchRoomCredentials: {
        roomId: body.roomId || "",
        roomPassword: body.roomPassword || "",
        announcedAt: body.roomId ? new Date() : undefined,
      },
      rules:
        body.rules ||
        "Standard esports competitive guidelines apply. Mobile devices only. Emulators prohibited.",
      codeOfConduct:
        body.codeOfConduct ||
        "Esports fair play policy applies. Toxicity, abusive language, cheating, and falsified results lead to instant disqualification.",
    });

    return NextResponse.json({ success: true, data: newTournament });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
