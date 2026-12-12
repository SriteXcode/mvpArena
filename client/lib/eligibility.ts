import mongoose from "mongoose";
import PlayerStat from "@/models/PlayerStat";
import User from "@/models/User";
import Tournament, { ITournament } from "@/models/Tournament";

export interface Last7DaysStats {
  matchesLast7Days: number;
  totalKillsLast7Days: number;
  avgKillsLast7Days: number;
}

export interface EligibilityResult {
  eligible: boolean;
  isPrivateBypass: boolean;
  meets7DayStats: boolean;
  canBypassWithPass: boolean;
  entryMode: "standard" | "high_priority";
  requiredPasses: number;
  bypassPassCost: number;
  reasons: string[];
  stats: Last7DaysStats & { passBalance: number };
  requirements: {
    minMatchesLast7Days: number;
    minAvgKillsLast7Days: number;
    passCost: number;
    allowPassBypass: boolean;
  };
}

/**
 * Computes verified match count and average kills for the trailing 7 days
 * from PlayerStat documents linked to the athlete's user ID or verified Game UIDs.
 */
export async function getUserLast7DaysStats(
  userId: string,
  game?: "bgmi" | "freefire"
): Promise<Last7DaysStats> {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return { matchesLast7Days: 0, totalKillsLast7Days: 0, avgKillsLast7Days: 0 };
  }

  const user = await User.findById(userId).select("gameProfiles").lean();
  const userObjId = new mongoose.Types.ObjectId(userId);

  const gameIds = (user?.gameProfiles || [])
    .filter((p) => !game || p.game === game)
    .map((p) => p.gameId)
    .filter(Boolean);

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  // League matches and private matches do not collect 7-day kills/matches for Mega/Series qualification
  const excludedTourneyIds = await Tournament.find({
    $or: [{ isLeagueTournament: true }, { visibility: "private" }],
  }).distinct("_id");

  const matchOr: Record<string, unknown>[] = [{ user: userObjId }];
  if (gameIds.length > 0) {
    matchOr.push({ gameId: { $in: gameIds } });
  }

  const matchFilter: Record<string, unknown> = {
    matchDate: { $gte: sevenDaysAgo },
    $or: matchOr,
  };
  if (excludedTourneyIds.length > 0) {
    matchFilter.tournament = { $nin: excludedTourneyIds };
  }
  if (game) {
    matchFilter.game = game;
  }

  const agg = await PlayerStat.aggregate([
    { $match: matchFilter },
    {
      $group: {
        _id: null,
        matchesLast7Days: { $sum: 1 },
        totalKillsLast7Days: { $sum: "$kills" },
      },
    },
  ]);

  if (!agg.length) {
    return { matchesLast7Days: 0, totalKillsLast7Days: 0, avgKillsLast7Days: 0 };
  }

  const matchesLast7Days = Number(agg[0].matchesLast7Days || 0);
  const totalKillsLast7Days = Number(agg[0].totalKillsLast7Days || 0);
  const avgKillsLast7Days =
    matchesLast7Days > 0
      ? Math.round((totalKillsLast7Days / matchesLast7Days) * 100) / 100
      : 0;

  return {
    matchesLast7Days,
    totalKillsLast7Days,
    avgKillsLast7Days,
  };
}

/**
 * Evaluates whether a registering captain is eligible to enroll in a tournament/match.
 * Private tournaments remain unchanged (always free, 0 passes, no 7-day gates).
 * Public tournaments enforce optional 7-day thresholds, with optional 5-Pass High-Priority bypass
 * and Pass ticket cost (e.g. 5 Passes for 1v1 TDM).
 */
export async function checkTournamentEligibility(
  userId: string,
  tournament: Partial<ITournament> & {
    visibility?: string;
    matchType?: string;
    passCost?: number;
    allowPassBypass?: boolean;
    bypassPassCost?: number;
    eligibility?: { minMatchesLast7Days?: number; minAvgKillsLast7Days?: number };
    game?: "bgmi" | "freefire";
  },
  requestedEntryMode: "standard" | "high_priority" = "standard"
): Promise<EligibilityResult> {
  const user = mongoose.Types.ObjectId.isValid(userId)
    ? await User.findById(userId).select("passBalance").lean()
    : null;
  const passBalance = Number(user?.passBalance || 0);
  const stats = await getUserLast7DaysStats(userId, tournament.game);

  // Private tournaments: no 7-day requirements and no pass charges, free entry only
  if (tournament.visibility === "private") {
    return {
      eligible: true,
      isPrivateBypass: true,
      meets7DayStats: true,
      canBypassWithPass: false,
      entryMode: "standard",
      requiredPasses: 0,
      bypassPassCost: 0,
      reasons: [],
      stats: { ...stats, passBalance },
      requirements: {
        minMatchesLast7Days: 0,
        minAvgKillsLast7Days: 0,
        passCost: 0,
        allowPassBypass: false,
      },
    };
  }

  const minMatchesLast7Days = Number(tournament.eligibility?.minMatchesLast7Days || 0);
  const minAvgKillsLast7Days = Number(tournament.eligibility?.minAvgKillsLast7Days || 0);
  const basePassCost = Number(
    tournament.passCost ?? (tournament.matchType === "tdm_1v1" ? 5 : 0)
  );
  const allowPassBypass = tournament.allowPassBypass ?? true;
  const bypassPassCost = Number(tournament.bypassPassCost ?? 5);

  const statReasons: string[] = [];
  if (minMatchesLast7Days > 0 && stats.matchesLast7Days < minMatchesLast7Days) {
    statReasons.push(
      `Requires at least ${minMatchesLast7Days} verified matches in the last 7 days (you have ${stats.matchesLast7Days}).`
    );
  }
  if (minAvgKillsLast7Days > 0 && stats.avgKillsLast7Days < minAvgKillsLast7Days) {
    statReasons.push(
      `Requires at least ${minAvgKillsLast7Days} avg kills/match in the last 7 days (you have ${stats.avgKillsLast7Days}).`
    );
  }

  const meets7DayStats = statReasons.length === 0;
  const hasStatGate = minMatchesLast7Days > 0 || minAvgKillsLast7Days > 0;
  const canBypassWithPass = !meets7DayStats && hasStatGate && allowPassBypass && bypassPassCost > 0;

  let entryMode: "standard" | "high_priority" = "standard";
  let requiredPasses = basePassCost;
  const reasons = [...statReasons];

  if (!meets7DayStats && canBypassWithPass && requestedEntryMode === "high_priority") {
    entryMode = "high_priority";
    requiredPasses = Math.max(basePassCost, bypassPassCost);
    reasons.length = 0; // Bypass clears 7-day stat failure if pass check succeeds
  }

  if (requiredPasses > 0 && passBalance < requiredPasses) {
    reasons.push(
      `Requires ${requiredPasses} Arena Passes (your current balance is ${passBalance}). Invite friends via your referral link to earn Passes!`
    );
  }

  const eligible =
    (meets7DayStats || (canBypassWithPass && requestedEntryMode === "high_priority")) &&
    passBalance >= requiredPasses;

  return {
    eligible,
    isPrivateBypass: false,
    meets7DayStats,
    canBypassWithPass,
    entryMode,
    requiredPasses,
    bypassPassCost,
    reasons,
    stats: { ...stats, passBalance },
    requirements: {
      minMatchesLast7Days,
      minAvgKillsLast7Days,
      passCost: basePassCost,
      allowPassBypass,
    },
  };
}
