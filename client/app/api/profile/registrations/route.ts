import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/mongodb";
import TournamentRegistration from "@/models/TournamentRegistration";
import Match from "@/models/Match";
import { getCurrentUser } from "@/lib/auth";
import { resolveLeagueMode } from "@/lib/leagueFixtures";

export async function GET() {
  try {
    await connectToDatabase();
    const auth = await getCurrentUser();
    if (!auth) {
      return NextResponse.json({ success: true, data: [] });
    }

    const queryConditions: Record<string, unknown>[] = [
      { user: auth.userId },
      { captain: auth.userId },
      { members: { $elemMatch: { user: auth.userId, status: "confirmed" } } },
    ];
    if (auth.username) {
      queryConditions.push({
        members: { $elemMatch: { username: auth.username, status: "confirmed" } },
      });
    }

    const registrations = await TournamentRegistration.find({
      $or: queryConditions,
    })
      .populate(
        "tournament",
        "title game format matchType prizePool bannerUrl tournamentDate registrationEnd status isLeagueTournament leagueConfig streamUrl youtubeStreamUrl matchRoomCredentials"
      )
      .sort({ createdAt: -1 })
      .limit(25);

    interface PopulatedTournamentDoc {
      _id: { toString(): string };
      title?: string;
      game?: "bgmi" | "freefire";
      format?: string;
      matchType?: string;
      prizePool?: number;
      tournamentDate?: string;
      registrationEnd?: string;
      status?: string;
      isLeagueTournament?: boolean;
      leagueConfig?: {
        leagueMode?: string;
        advancingSlots?: number;
        fixturesGenerated?: boolean;
      };
      streamUrl?: string;
      youtubeStreamUrl?: string;
      matchRoomCredentials?: { roomId?: string };
    }

    // Fetch all League Submatches in a single batched query for League tournaments the participant is in
    const leagueTourneyIds = registrations
      .map((r) => r.tournament as unknown as PopulatedTournamentDoc | null)
      .filter((t) => Boolean(t?._id && t?.isLeagueTournament))
      .map((t) => new mongoose.Types.ObjectId(t!._id.toString()));

    const submatchesByTourney = new Map<
      string,
      Array<{
        matchId: string;
        matchNumber: number;
        submatchTitle: string;
        roundNumber: number;
        stage: string;
        groupLabel: string;
        scheduledAt: string;
        status: string;
        streamUrl: string;
        youtubeStreamUrl: string;
        roomId: string;
        roomPassword: string;
        participatingRegIds: string[];
      }>
    >();

    if (leagueTourneyIds.length > 0) {
      const allLeagueMatches = await Match.find({
        tournament: { $in: leagueTourneyIds },
      })
        .sort({ roundNumber: 1, matchNumber: 1, scheduledAt: 1 })
        .lean();

      for (const m of allLeagueMatches) {
        const tid = m.tournament.toString();
        const list = submatchesByTourney.get(tid) || [];
        list.push({
          matchId: m._id.toString(),
          matchNumber: m.matchNumber,
          submatchTitle: (m.submatchTitle || "").trim() || m.groupLabel || `Submatch #${m.matchNumber}`,
          roundNumber: Number(m.roundNumber || 1),
          stage: m.stage || "group_heat",
          groupLabel: m.groupLabel || `Match #${m.matchNumber}`,
          scheduledAt: m.scheduledAt ? new Date(m.scheduledAt).toISOString() : new Date().toISOString(),
          status: m.status,
          streamUrl: m.streamUrl || m.youtubeStreamUrl || "",
          youtubeStreamUrl: m.youtubeStreamUrl || m.streamUrl || "",
          roomId: m.roomId || "",
          roomPassword: m.roomPassword || "",
          participatingRegIds: (m.participatingRegistrations || []).map((id) => id.toString()),
        });
        submatchesByTourney.set(tid, list);
      }
    }

    const formatted = registrations.map((reg, idx) => {
      const tour = reg.tournament as unknown as PopulatedTournamentDoc | null;
      const tourIdStr = tour?._id?.toString() || "";
      const regIdStr = reg._id.toString();
      const matchTime = tour?.tournamentDate ? new Date(tour.tournamentDate).getTime() : 0;
      const tenMinutesBefore = matchTime > 0 ? matchTime - 10 * 60 * 1000 : 0;
      const isWithinTenMinutes = matchTime === 0 || Date.now() >= tenMinutesBefore;
      const hasCredentials = Boolean(reg.credentialsDelivered || tour?.matchRoomCredentials?.roomId);

      const isLeague = Boolean(tour?.isLeagueTournament);
      const leagueSubmatches = isLeague
        ? (submatchesByTourney.get(tourIdStr) || []).map((sm) => {
            const isMyMatch = sm.participatingRegIds.includes(regIdStr);
            return {
              matchId: sm.matchId,
              matchNumber: sm.matchNumber,
              submatchTitle: sm.submatchTitle,
              roundNumber: sm.roundNumber,
              stage: sm.stage,
              groupLabel: sm.groupLabel,
              scheduledAt: sm.scheduledAt,
              status: sm.status,
              streamUrl: sm.streamUrl || tour?.streamUrl || tour?.youtubeStreamUrl || "",
              youtubeStreamUrl: sm.youtubeStreamUrl || tour?.youtubeStreamUrl || tour?.streamUrl || "",
              isMyMatch,
              // Only expose private Room ID & Password to teams participating in this submatch
              ...(isMyMatch && sm.roomId
                ? { roomId: sm.roomId, roomPassword: sm.roomPassword || "" }
                : {}),
            };
          })
        : [];

      return {
        id: regIdStr,
        tournamentId: tourIdStr,
        title: tour?.title || "MVP Tournament",
        game: tour?.game || "bgmi",
        format: tour?.format || "squad",
        teamName: reg.teamName || "My Squad",
        assignedSlot: idx + 1,
        scheduledTime: tour?.tournamentDate || "Upcoming",
        startsInText: isWithinTenMinutes && hasCredentials ? "LOBBY READY" : (isWithinTenMinutes ? "STARTING SOON" : "CONFIRMED"),
        isNearest: true,
        credentialsAvailable: Boolean(isWithinTenMinutes && hasCredentials),
        matchLobbyUrl: `/matches/${tourIdStr}`,
        tournamentUrl: `/tournaments/${tourIdStr}`,
        prizePool: tour?.prizePool ? `₹${tour.prizePool.toLocaleString()}` : "₹5,000",
        mapName: "Erangel",
        isLeagueTournament: isLeague,
        leagueMode: isLeague ? resolveLeagueMode(tour || {}) : undefined,
        leagueGroup: reg.leagueGroup || "",
        leagueStatus: reg.leagueStatus || "registered",
        advancingSlots: tour?.leagueConfig?.advancingSlots || 25,
        finalMatchDate: tour?.tournamentDate || null,
        registrationEnd: tour?.registrationEnd || null,
        leagueSubmatches,
      };
    });

    return NextResponse.json({ success: true, data: formatted });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
