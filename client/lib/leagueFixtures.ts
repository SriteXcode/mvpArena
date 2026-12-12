import mongoose from "mongoose";
import Tournament from "@/models/Tournament";
import TournamentRegistration from "@/models/TournamentRegistration";
import Match, { IMatch } from "@/models/Match";
import User from "@/models/User";
import Notification from "@/models/Notification";
import { sendEmail } from "@/lib/email";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

export interface LeagueFixtureGroupPlan {
  groupLabel: string;
  stage: "group_heat" | "play_in_eliminator";
  teamCount: number;
  advancingSlots: number;
  eliminationCount: number;
  eliminationRuleText: string;
  scheduledAt: string;
  teams: Array<{
    registrationId: string;
    teamName: string;
    squadToken: string;
    captainName: string;
  }>;
}

export interface LeagueFixturePlanPreview {
  tournamentId: string;
  tournamentTitle: string;
  format: string;
  totalRegistered: number;
  lobbySize: number;
  groupsCount: number;
  advancingSlotsTotal: number;
  totalEliminatedInLeagueStage: number;
  eliminationAndWinnerRule: string;
  registrationEnd: string;
  registrationClosed: boolean;
  finalMatchDate: string;
  fixtures: LeagueFixtureGroupPlan[];
}

export interface TeamScheduledMatchItem {
  matchId: string;
  matchNumber: number;
  stage: string;
  groupLabel: string;
  scheduledAt: string;
  status: string;
  eliminationRuleText: string;
}

export interface PublicTeamScheduleRow {
  registrationId: string;
  teamName: string;
  squadToken: string;
  captainName: string;
  leagueGroup: string;
  leagueStatus: string;
  isMyTeam: boolean;
  scheduledMatches: TeamScheduledMatchItem[];
}

export interface PublicLeagueScheduleResponse {
  tournamentId: string;
  tournamentTitle: string;
  format: string;
  status: string;
  registrationStart: string | null;
  registrationEnd: string | null;
  finalMatchDate: string;
  registrationClosed: boolean;
  fixturesGenerated: boolean;
  lobbySize: number;
  advancingSlots: number;
  eliminationRule: string;
  totalRegistered: number;
  matches: Array<{
    matchId: string;
    matchNumber: number;
    stage: string;
    groupLabel: string;
    scheduledAt: string;
    status: string;
    advancingSlots: number;
    eliminationCount: number;
    eliminationRuleText: string;
    teams: Array<{
      registrationId: string;
      teamName: string;
      squadToken: string;
      leagueStatus: string;
    }>;
  }>;
  teamSchedules: PublicTeamScheduleRow[];
}

export async function computeLeagueFixturePlan(
  tournamentId: string,
  options?: {
    groupsCount?: number;
    advancingSlots?: number;
    firstMatchAt?: string;
    intervalMinutes?: number;
    eliminationRule?: string;
  }
): Promise<LeagueFixturePlanPreview> {
  const tourney = await Tournament.findById(tournamentId).lean();
  if (!tourney) {
    throw new Error("League Tournament not found.");
  }

  const registrations = await TournamentRegistration.find({ tournament: tourney._id })
    .populate("captain", "name username")
    .sort({ createdAt: 1 })
    .lean();

  const totalRegistered = registrations.length;
  const is1v1 = tourney.format === "1v1" || tourney.matchType === "tdm_1v1";
  const defaultLobby = is1v1 ? 2 : tourney.game === "freefire" ? 12 : 25;
  const lobbySize = Math.max(2, Number(tourney.leagueConfig?.lobbySize || defaultLobby));

  const firstPlacePts =
    tourney.scoringRules?.placementPoints instanceof Map
      ? tourney.scoringRules.placementPoints.get("1") ?? 15
      : (tourney.scoringRules?.placementPoints as Record<string, number> | undefined)?.["1"] ?? 15;
  const killPts = Number(tourney.scoringRules?.eliminationPoints ?? 1);

  const finalMatchMs = new Date(tourney.tournamentDate).getTime();
  const regCloseMs = tourney.registrationEnd
    ? new Date(tourney.registrationEnd).getTime()
    : Date.now();

  // For League Tournaments, `tournamentDate` is the Final Match Day.
  // Schedule league/group matches after registrationEnd and before finalMatchDate.
  const defaultLeagueStartMs = Math.max(
    regCloseMs + 30 * 60 * 1000,
    Math.min(Date.now() + 30 * 60 * 1000, finalMatchMs - 60 * 60 * 1000)
  );
  const baseStart = options?.firstMatchAt
    ? new Date(options.firstMatchAt)
    : new Date(defaultLeagueStartMs);

  const requestedIntervalMs = options?.intervalMinutes
    ? Math.max(15, Number(options.intervalMinutes)) * 60 * 1000
    : null;

  const toTeamItem = (reg: any) => ({
    registrationId: reg._id.toString(),
    teamName: reg.teamName,
    squadToken: reg.squadToken,
    captainName: reg.captain?.name || reg.captain?.username || "Captain",
  });

  const regClosed = Boolean(
    tourney.registrationEnd && Date.now() >= new Date(tourney.registrationEnd).getTime()
  );

  if (totalRegistered === 0) {
    return {
      tournamentId: tourney._id.toString(),
      tournamentTitle: tourney.title,
      format: tourney.format,
      totalRegistered: 0,
      lobbySize,
      groupsCount: 0,
      advancingSlotsTotal: 0,
      totalEliminatedInLeagueStage: 0,
      eliminationAndWinnerRule:
        options?.eliminationRule ||
        tourney.leagueConfig?.eliminationRule ||
        "No registered teams yet.",
      registrationEnd: tourney.registrationEnd
        ? new Date(tourney.registrationEnd).toISOString()
        : new Date().toISOString(),
      registrationClosed: regClosed,
      finalMatchDate: new Date(tourney.tournamentDate).toISOString(),
      fixtures: [],
    };
  }

  // 1v1 Single-Elimination League Bracket
  if (is1v1) {
    const pairCount = Math.ceil(registrations.length / 2);
    const availableWindowMs = Math.max(0, finalMatchMs - 60 * 60 * 1000 - baseStart.getTime());
    const intervalMs1v1 =
      requestedIntervalMs ??
      (pairCount > 1 && availableWindowMs > 0
        ? Math.min(60 * 60 * 1000, Math.max(15 * 60 * 1000, Math.floor(availableWindowMs / pairCount)))
        : 30 * 60 * 1000);
    const fixtures: LeagueFixtureGroupPlan[] = [];
    let matchIndex = 0;

    for (let i = 0; i < registrations.length; i += 2) {
      const pair = registrations.slice(i, i + 2);
      const isBye = pair.length === 1;
      const rawMs = baseStart.getTime() + matchIndex * intervalMs1v1;
      const clampedMs =
        finalMatchMs > baseStart.getTime()
          ? Math.min(rawMs, finalMatchMs - 30 * 60 * 1000)
          : rawMs;
      const scheduledAt = new Date(clampedMs).toISOString();
      const ruleText = isBye
        ? "Direct Bye to Next Elimination Round (odd player count)."
        : "1v1 Single-Elimination Knockout: Winner advances to the next elimination round; loser is eliminated. Winner is decided by TDM score/kills.";

      fixtures.push({
        groupLabel: isBye
          ? `Round 1 — Match #${matchIndex + 1} (Direct Bye)`
          : `Round 1 — Match #${matchIndex + 1} (${pair[0].teamName} vs ${pair[1].teamName})`,
        stage: "play_in_eliminator",
        teamCount: pair.length,
        advancingSlots: 1,
        eliminationCount: isBye ? 0 : 1,
        eliminationRuleText: ruleText,
        scheduledAt,
        teams: pair.map(toTeamItem),
      });
      matchIndex++;
    }

    const totalAdvancing = fixtures.length;
    const totalElim = totalRegistered - totalAdvancing;
    const overallRule =
      options?.eliminationRule ||
      tourney.leagueConfig?.eliminationRule ||
      `1v1 Elimination League: ${totalRegistered} players paired into ${fixtures.length} Round-1 matches. Winners of each match advance; losers are eliminated until the final champion is crowned.`;

    return {
      tournamentId: tourney._id.toString(),
      tournamentTitle: tourney.title,
      format: tourney.format,
      totalRegistered,
      lobbySize: 2,
      groupsCount: fixtures.length,
      advancingSlotsTotal: totalAdvancing,
      totalEliminatedInLeagueStage: totalElim,
      eliminationAndWinnerRule: overallRule,
      registrationEnd: tourney.registrationEnd
        ? new Date(tourney.registrationEnd).toISOString()
        : new Date().toISOString(),
      registrationClosed: regClosed,
      finalMatchDate: new Date(tourney.tournamentDate).toISOString(),
      fixtures,
    };
  }

  // Battle Royale / 4v4 TDM Multi-Group League + Elimination Plan
  const minRequiredGroups = Math.max(1, Math.ceil(totalRegistered / lobbySize));
  const requestedGroups = Number(options?.groupsCount ?? tourney.leagueConfig?.groupsCount ?? 0);
  const groupsCount = Math.max(minRequiredGroups, requestedGroups || minRequiredGroups);

  const requestedAdvancing = Number(
    options?.advancingSlots ?? tourney.leagueConfig?.advancingSlots ?? lobbySize
  );
  const advancingSlotsTotal = Math.min(totalRegistered, Math.max(1, requestedAdvancing));

  const buckets: any[][] = Array.from({ length: groupsCount }, () => []);
  registrations.forEach((reg, idx) => {
    buckets[idx % groupsCount].push(reg);
  });

  const baseAdvance = Math.floor(advancingSlotsTotal / groupsCount);
  let remainder = advancingSlotsTotal % groupsCount;

  const customOrDefaultOverallRule =
    options?.eliminationRule?.trim() ||
    tourney.leagueConfig?.eliminationRule?.trim() ||
    `League Stage & Elimination: ${totalRegistered} squads split into ${groupsCount} balanced group(s). Top ${advancingSlotsTotal} total squads advance to the Elimination Grand Final; bottom ${Math.max(
      0,
      totalRegistered - advancingSlotsTotal
    )} squads are eliminated. Winner is ranked by Placement Points (#1 = ${firstPlacePts} pts) + ${killPts} pt per Elimination.`;

  const groupWindowMs = Math.max(0, finalMatchMs - 60 * 60 * 1000 - baseStart.getTime());
  const groupIntervalMs =
    requestedIntervalMs ??
    (groupsCount > 1 && groupWindowMs > 0
      ? Math.min(120 * 60 * 1000, Math.max(30 * 60 * 1000, Math.floor(groupWindowMs / groupsCount)))
      : 60 * 60 * 1000);

  const fixtures: LeagueFixtureGroupPlan[] = buckets.map((bucket, idx) => {
    const adv = Math.min(bucket.length, baseAdvance + (remainder > 0 ? 1 : 0));
    if (remainder > 0) remainder--;
    const elim = Math.max(0, bucket.length - adv);
    const letter = String.fromCharCode(65 + idx);
    const groupLabel = groupsCount === 1 ? "League Main Match" : `Group ${letter} League Match`;
    const rawGroupMs = baseStart.getTime() + idx * groupIntervalMs;
    const clampedGroupMs =
      finalMatchMs > baseStart.getTime()
        ? Math.min(rawGroupMs, finalMatchMs - 30 * 60 * 1000)
        : rawGroupMs;
    const scheduledAt = new Date(clampedGroupMs).toISOString();
    const groupRuleText =
      elim > 0
        ? `${groupLabel}: Top ${adv} of ${bucket.length} squads advance to the Grand Final; bottom ${elim} squad(s) are eliminated. Scoring: #1 = ${firstPlacePts} pts, ${killPts} pt/kill.`
        : `${groupLabel}: All ${bucket.length} squads compete for Championship Placement + Kill Points (#1 = ${firstPlacePts} pts, ${killPts} pt/kill).`;

    return {
      groupLabel,
      stage: "group_heat",
      teamCount: bucket.length,
      advancingSlots: adv,
      eliminationCount: elim,
      eliminationRuleText: groupRuleText,
      scheduledAt,
      teams: bucket.map(toTeamItem),
    };
  });

  return {
    tournamentId: tourney._id.toString(),
    tournamentTitle: tourney.title,
    format: tourney.format,
    totalRegistered,
    lobbySize,
    groupsCount,
    advancingSlotsTotal,
    totalEliminatedInLeagueStage: Math.max(0, totalRegistered - advancingSlotsTotal),
    eliminationAndWinnerRule: customOrDefaultOverallRule,
    registrationEnd: tourney.registrationEnd
      ? new Date(tourney.registrationEnd).toISOString()
      : new Date().toISOString(),
    registrationClosed: regClosed,
    finalMatchDate: new Date(tourney.tournamentDate).toISOString(),
    fixtures,
  };
}

/**
 * Persists League & Elimination fixtures after registrationEnd and sends Email + WhatsApp +
 * In-App Notifications to ALL registered players with their schedule and elimination/winner rules.
 */
export async function generateAndNotifyLeagueFixtures(
  tournamentId: string,
  options?: {
    groupsCount?: number;
    advancingSlots?: number;
    firstMatchAt?: string;
    intervalMinutes?: number;
    eliminationRule?: string;
    forceBeforeEnd?: boolean;
  }
): Promise<{
  plan: LeagueFixturePlanPreview;
  createdMatches: IMatch[];
  notifiedUsersCount: number;
}> {
  const tourney = await Tournament.findById(tournamentId);
  if (!tourney) {
    throw new Error("League Tournament not found.");
  }
  if (!tourney.isLeagueTournament) {
    throw new Error("This tournament is not configured as a League Tournament.");
  }

  if (
    !options?.forceBeforeEnd &&
    tourney.registrationEnd &&
    Date.now() < new Date(tourney.registrationEnd).getTime()
  ) {
    throw new Error(
      `Registration is still open until ${new Date(tourney.registrationEnd).toLocaleString(
        "en-IN"
      )}. Generate league fixtures after the registration closing date (or enable override).`
    );
  }

  const plan = await computeLeagueFixturePlan(tournamentId, options);
  if (plan.totalRegistered === 0) {
    throw new Error("Cannot generate league fixtures with 0 registered teams.");
  }

  // Clear previously generated unplayed league fixtures
  await Match.deleteMany({
    tournament: tourney._id,
    stage: { $in: ["group_heat", "play_in_eliminator"] },
    status: "scheduled",
  });

  const createdMatches: IMatch[] = [];
  const regAssignmentMap = new Map<
    string,
    { groupLabel: string; scheduledAt: string; ruleText: string; matchId: string }
  >();

  for (let i = 0; i < plan.fixtures.length; i++) {
    const fx = plan.fixtures[i];
    const regObjectIds = fx.teams.map((t) => new mongoose.Types.ObjectId(t.registrationId));

    const matchDoc = await Match.create({
      tournament: tourney._id,
      matchNumber: i + 1,
      scheduledAt: new Date(fx.scheduledAt),
      status: "scheduled",
      stage: fx.stage,
      groupLabel: fx.groupLabel,
      advancingSlots: fx.advancingSlots,
      eliminationCount: fx.eliminationCount,
      eliminationRuleText: fx.eliminationRuleText,
      participatingRegistrations: regObjectIds,
    });

    createdMatches.push(matchDoc);

    await TournamentRegistration.updateMany(
      { _id: { $in: regObjectIds } },
      {
        $set: {
          leagueGroup: fx.groupLabel,
          leagueMatch: matchDoc._id,
          leagueStatus: "scheduled",
        },
      }
    );

    for (const tm of fx.teams) {
      regAssignmentMap.set(tm.registrationId, {
        groupLabel: fx.groupLabel,
        scheduledAt: fx.scheduledAt,
        ruleText: `${fx.eliminationRuleText}\n\n${plan.eliminationAndWinnerRule}`,
        matchId: matchDoc._id.toString(),
      });
    }
  }

  tourney.status = "registration_closed";
  tourney.leagueConfig = {
    lobbySize: plan.lobbySize,
    groupsCount: plan.groupsCount,
    advancingSlots: plan.advancingSlotsTotal,
    eliminationRule: plan.eliminationAndWinnerRule,
    fixturesGenerated: true,
    fixturesGeneratedAt: new Date(),
  };
  await tourney.save();

  // Notify ALL registered users (captains and linked squad members) via In-App, Email, and WhatsApp
  const registrations = await TournamentRegistration.find({ tournament: tourney._id }).lean();
  const userIdsSet = new Set<string>();
  const userAssignment = new Map<string, { teamName: string; assignment: any }>();

  for (const reg of registrations) {
    const assignment = regAssignmentMap.get(reg._id.toString());
    if (!assignment) continue;

    if (reg.captain) {
      const cid = reg.captain.toString();
      userIdsSet.add(cid);
      userAssignment.set(cid, { teamName: reg.teamName, assignment });
    }
    for (const mem of reg.members || []) {
      if (mem.user) {
        const mid = mem.user.toString();
        userIdsSet.add(mid);
        if (!userAssignment.has(mid)) {
          userAssignment.set(mid, { teamName: reg.teamName, assignment });
        }
      }
    }
  }

  const users = await User.find({
    _id: { $in: Array.from(userIdsSet).map((s) => new mongoose.Types.ObjectId(s)) },
  })
    .select("name username email whatsappNumber")
    .lean();

  let notifiedUsersCount = 0;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.gg";

  for (const u of users) {
    const info = userAssignment.get(u._id.toString());
    if (!info) continue;
    const { teamName, assignment } = info;
    const timeStr = new Date(assignment.scheduledAt).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const finalDayStr = new Date(tourney.tournamentDate).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });

    await Notification.create({
      recipient: u._id,
      title: `League Schedule: ${assignment.groupLabel}`,
      message: `${tourney.title} — Team "${teamName}" is scheduled in ${assignment.groupLabel} at ${timeStr}. Final Match Day: ${finalDayStr}. ${assignment.ruleText}`,
      type: "tournament_update",
      link: `/tournaments/${tourney._id}`,
    }).catch(() => {});

    if (u.email) {
      await sendEmail({
        to: u.email,
        subject: `[${tourney.title}] League Schedule & Elimination Rules — ${assignment.groupLabel}`,
        type: "campaign",
        templateParams: {
          campaignTitle: `${tourney.title} — Official League & Elimination Fixture`,
          campaignBody: `Hello ${u.name || teamName},\n\nRegistration has closed and your official League fixture is ready!\n\nTeam: ${teamName}\nAssigned Group / Match: ${assignment.groupLabel}\nYour Scheduled Match Time: ${timeStr}\n🏆 Final Match Day (Finale): ${finalDayStr}\n\nElimination & Winner Rules:\n${assignment.ruleText}`,
          ctaUrl: `${appUrl}/tournaments/${tourney._id}`,
          ctaText: "View Public Fixture & Team Table",
        },
      }).catch(() => {});
    }

    if (u.whatsappNumber) {
      await sendWhatsAppMessage({
        toPhone: u.whatsappNumber,
        type: "league_fixture_schedule",
        templateParams: {
          playerName: u.name || u.username,
          teamName,
          tournamentName: tourney.title,
          assignedGroup: assignment.groupLabel,
          matchStartTime: timeStr,
          fixtureNote: assignment.ruleText,
          lobbyUrl: `${appUrl}/tournaments/${tourney._id}`,
        },
      }).catch(() => {});
    }

    notifiedUsersCount++;
  }

  return { plan, createdMatches, notifiedUsersCount };
}

/**
 * Finalizes a League match by marking advancing teams (or Final Winner) and eliminated teams,
 * then sends Email + WhatsApp + In-App notifications to every participant.
 */
export async function finalizeLeagueMatchResult(params: {
  tournamentId: string;
  matchId: string;
  advancingRegistrationIds: string[];
  isFinalMatch?: boolean;
}): Promise<{ advancedCount: number; eliminatedCount: number }> {
  const { tournamentId, matchId, advancingRegistrationIds, isFinalMatch = false } = params;

  const tourney = await Tournament.findById(tournamentId);
  if (!tourney) throw new Error("Tournament not found.");

  const match = await Match.findOne({ _id: matchId, tournament: tourney._id });
  if (!match) throw new Error("League match fixture not found.");

  const advancingSet = new Set(advancingRegistrationIds.map(String));
  const allParticipantIds = (match.participatingRegistrations || []).map((id) => id.toString());
  const eliminatedIds = allParticipantIds.filter((id) => !advancingSet.has(id));

  await Promise.all([
    TournamentRegistration.updateMany(
      { _id: { $in: Array.from(advancingSet).map((s) => new mongoose.Types.ObjectId(s)) } },
      { $set: { leagueStatus: isFinalMatch ? "winner" : "advanced" } }
    ),
    TournamentRegistration.updateMany(
      { _id: { $in: eliminatedIds.map((s) => new mongoose.Types.ObjectId(s)) } },
      { $set: { leagueStatus: "eliminated" } }
    ),
  ]);

  match.status = "completed";
  await match.save();

  if (isFinalMatch) {
    tourney.status = "completed";
    await tourney.save();
  }

  const regs = await TournamentRegistration.find({
    _id: { $in: allParticipantIds.map((s) => new mongoose.Types.ObjectId(s)) },
  })
    .populate("captain", "name email whatsappNumber")
    .lean();

  for (const reg of regs) {
    const captain: any = reg.captain;
    if (!captain?._id) continue;
    const isAdv = advancingSet.has(reg._id.toString());
    const headline = isAdv
      ? isFinalMatch
        ? `🏆 League Champion: ${reg.teamName}!`
        : `✅ Qualified from ${match.groupLabel}!`
      : `Eliminated in ${match.groupLabel}`;
    const bodyText = isAdv
      ? isFinalMatch
        ? `Congratulations! "${reg.teamName}" won the "${tourney.title}" League Championship!`
        : `"${reg.teamName}" advanced from ${match.groupLabel} into the next Elimination Stage of "${tourney.title}".`
      : `"${reg.teamName}" did not advance past ${match.groupLabel} in "${tourney.title}".`;

    await Notification.create({
      recipient: captain._id,
      title: headline,
      message: bodyText,
      type: "tournament_update",
      link: `/tournaments/${tourney._id}`,
    }).catch(() => {});

    if (captain.email) {
      await sendEmail({
        to: captain.email,
        subject: `[${tourney.title}] ${headline}`,
        type: "campaign",
        templateParams: {
          campaignTitle: headline,
          campaignBody: bodyText,
          ctaUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.gg"}/tournaments/${tourney._id}`,
          ctaText: "View Standings",
        },
      }).catch(() => {});
    }

    if (captain.whatsappNumber) {
      await sendWhatsAppMessage({
        toPhone: captain.whatsappNumber,
        type: "league_fixture_schedule",
        templateParams: {
          playerName: captain.name || reg.teamName,
          teamName: reg.teamName,
          tournamentName: tourney.title,
          assignedGroup: isAdv ? (isFinalMatch ? "Champion" : "Advanced") : "Eliminated",
          matchStartTime: "Completed",
          fixtureNote: bodyText,
        },
      }).catch(() => {});
    }
  }

  return { advancedCount: advancingSet.size, eliminatedCount: eliminatedIds.length };
}

/**
 * Returns the public League Fixture & per-team Scheduled Matches Table.
 * If registration has closed and fixtures have not been generated yet (and >=1 team registered),
 * automatically generates & persists fixtures so the public schedule is immediately available.
 */
export async function getPublicLeagueSchedule(
  tournamentIdOrSlug: string,
  viewerUserId?: string | null
): Promise<PublicLeagueScheduleResponse> {
  const tourney = mongoose.Types.ObjectId.isValid(tournamentIdOrSlug)
    ? await Tournament.findById(tournamentIdOrSlug)
    : await Tournament.findOne({ slug: tournamentIdOrSlug });

  if (!tourney) {
    throw new Error("League Tournament not found.");
  }
  if (!tourney.isLeagueTournament) {
    throw new Error("This tournament is not a League Tournament.");
  }

  const regClosed = Boolean(
    (tourney.registrationEnd && Date.now() >= new Date(tourney.registrationEnd).getTime()) ||
      tourney.status === "registration_closed" ||
      tourney.status === "live" ||
      tourney.status === "completed" ||
      tourney.leagueConfig?.fixturesGenerated
  );

  // Auto-generate public fixture immediately once registration closes if not yet created
  if (regClosed && !tourney.leagueConfig?.fixturesGenerated) {
    const regCount = await TournamentRegistration.countDocuments({ tournament: tourney._id });
    if (regCount > 0) {
      await generateAndNotifyLeagueFixtures(tourney._id.toString()).catch(() => {});
    }
  }

  const refreshed = await Tournament.findById(tourney._id).lean();
  const activeTourney = refreshed || tourney.toObject();

  const [matches, registrations] = await Promise.all([
    Match.find({
      tournament: activeTourney._id,
      stage: { $in: ["group_heat", "play_in_eliminator", "grand_final"] },
    })
      .sort({ matchNumber: 1, scheduledAt: 1 })
      .lean(),
    TournamentRegistration.find({ tournament: activeTourney._id })
      .populate("captain", "name username")
      .sort({ createdAt: 1 })
      .lean(),
  ]);

  const regMap = new Map<string, any>();
  for (const reg of registrations) {
    regMap.set(reg._id.toString(), reg);
  }

  const teamMatchesMap = new Map<string, TeamScheduledMatchItem[]>();
  const formattedMatches = matches.map((m) => {
    const partIds = (m.participatingRegistrations || []).map((id) => id.toString());
    const teams = partIds
      .map((rid) => regMap.get(rid))
      .filter(Boolean)
      .map((reg) => ({
        registrationId: reg._id.toString(),
        teamName: reg.teamName,
        squadToken: reg.squadToken,
        leagueStatus: reg.leagueStatus || "scheduled",
      }));

    const item: TeamScheduledMatchItem = {
      matchId: m._id.toString(),
      matchNumber: m.matchNumber,
      stage: m.stage || "group_heat",
      groupLabel: m.groupLabel || `Match #${m.matchNumber}`,
      scheduledAt: m.scheduledAt ? new Date(m.scheduledAt).toISOString() : new Date().toISOString(),
      status: m.status,
      eliminationRuleText: m.eliminationRuleText || "",
    };

    for (const rid of partIds) {
      const list = teamMatchesMap.get(rid) || [];
      list.push(item);
      teamMatchesMap.set(rid, list);
    }

    return {
      matchId: m._id.toString(),
      matchNumber: m.matchNumber,
      stage: m.stage || "group_heat",
      groupLabel: m.groupLabel || `Match #${m.matchNumber}`,
      scheduledAt: item.scheduledAt,
      status: m.status,
      advancingSlots: Number(m.advancingSlots || 0),
      eliminationCount: Number(m.eliminationCount || 0),
      eliminationRuleText: m.eliminationRuleText || "",
      teams,
    };
  });

  const teamSchedules: PublicTeamScheduleRow[] = registrations.map((reg: any) => {
    const rid = reg._id.toString();
    const isCaptain = viewerUserId ? reg.captain?._id?.toString() === viewerUserId : false;
    const isMember = viewerUserId
      ? (reg.members || []).some((mem: any) => mem.user?.toString() === viewerUserId)
      : false;

    return {
      registrationId: rid,
      teamName: reg.teamName,
      squadToken: reg.squadToken,
      captainName: reg.captain?.name || reg.captain?.username || "Captain",
      leagueGroup: reg.leagueGroup || "",
      leagueStatus: reg.leagueStatus || "registered",
      isMyTeam: isCaptain || isMember,
      scheduledMatches: teamMatchesMap.get(rid) || [],
    };
  });

  // Sort viewer's team(s) first, then alphabetically/by group
  teamSchedules.sort((a, b) => {
    if (a.isMyTeam !== b.isMyTeam) return a.isMyTeam ? -1 : 1;
    return a.leagueGroup.localeCompare(b.leagueGroup) || a.teamName.localeCompare(b.teamName);
  });

  return {
    tournamentId: activeTourney._id.toString(),
    tournamentTitle: activeTourney.title,
    format: activeTourney.format,
    status: activeTourney.status,
    registrationStart: activeTourney.registrationStart
      ? new Date(activeTourney.registrationStart).toISOString()
      : null,
    registrationEnd: activeTourney.registrationEnd
      ? new Date(activeTourney.registrationEnd).toISOString()
      : null,
    finalMatchDate: new Date(activeTourney.tournamentDate).toISOString(),
    registrationClosed: regClosed,
    fixturesGenerated: Boolean(activeTourney.leagueConfig?.fixturesGenerated || formattedMatches.length > 0),
    lobbySize: Number(activeTourney.leagueConfig?.lobbySize || 25),
    advancingSlots: Number(activeTourney.leagueConfig?.advancingSlots || 25),
    eliminationRule: activeTourney.leagueConfig?.eliminationRule || "",
    totalRegistered: registrations.length,
    matches: formattedMatches,
    teamSchedules,
  };
}
