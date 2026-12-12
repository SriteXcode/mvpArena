import mongoose from "mongoose";
import MegaMatchEnrollment, { IMegaMatchEnrollment } from "@/models/MegaMatchEnrollment";
import Tournament from "@/models/Tournament";
import Match, { IMatch } from "@/models/Match";
import Notification from "@/models/Notification";
import { sendEmail } from "@/lib/email";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

export async function generateSeriesKeyCode(): Promise<string> {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = "MS-";
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const exists = await MegaMatchEnrollment.exists({ seriesKeyCode: code });
    if (!exists) return code;
  }
  return `MS-${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

/**
 * Validates and attaches a user's Mega Match Series Key Code to a match registration,
 * automatically incrementing seriesMatchesCounted (+1) without requiring a 7-calendar-day expiry.
 */
export async function attachSeriesKeyCodeToRegistration(params: {
  userId: string;
  seriesKeyCode: string;
  tournamentId: string;
  registrationId?: string;
}): Promise<{
  attached: boolean;
  enrollment?: IMegaMatchEnrollment;
  message?: string;
}> {
  const { userId, seriesKeyCode, tournamentId, registrationId } = params;
  const cleanCode = seriesKeyCode.trim().toUpperCase();
  if (!cleanCode) return { attached: false };

  if (!mongoose.Types.ObjectId.isValid(userId) || !mongoose.Types.ObjectId.isValid(tournamentId)) {
    return { attached: false, message: "Invalid user or tournament identifier for Series Key Code." };
  }

  const enrollment = await MegaMatchEnrollment.findOne({ seriesKeyCode: cleanCode }).populate(
    "megaTournament"
  );
  if (!enrollment) {
    return { attached: false, message: `Series Key Code "${cleanCode}" was not found.` };
  }

  if (enrollment.user.toString() !== userId) {
    return {
      attached: false,
      message: `Series Key Code "${cleanCode}" belongs to another athlete account.`,
    };
  }

  const megaTourney = enrollment.megaTournament as any;
  if (!megaTourney || megaTourney.status === "cancelled" || megaTourney.status === "completed") {
    return { attached: false, message: "The linked Mega Match is no longer active." };
  }

  if (megaTourney._id.toString() === tournamentId) {
    return {
      attached: false,
      message: "You cannot count the Mega Match itself toward its own qualifier series.",
    };
  }

  const targetTourney = await Tournament.findById(tournamentId)
    .select("isLeagueTournament isMegaMatch visibility")
    .lean();

  if (!targetTourney) {
    return { attached: false, message: "Target tournament not found." };
  }

  if (targetTourney.visibility === "private") {
    return {
      attached: false,
      message: "Private tournaments do not count toward Mega Match Series Key Codes.",
    };
  }

  if (targetTourney.isLeagueTournament) {
    return {
      attached: false,
      message: "League matches do not collect anything or count toward Mega Matches.",
    };
  }

  if (targetTourney.isMegaMatch) {
    return {
      attached: false,
      message: "Mega Matches cannot be used to collect Series Matches for another Mega Match.",
    };
  }

  // Enforce 1-day-before lock if configured
  const lockDate = megaTourney.qualifierLockAt
    ? new Date(megaTourney.qualifierLockAt)
    : megaTourney.tournamentDate
    ? new Date(new Date(megaTourney.tournamentDate).getTime() - 24 * 60 * 60 * 1000)
    : null;

  if (lockDate && Date.now() >= lockDate.getTime()) {
    return {
      attached: false,
      message: "Mega Match qualifier list is already locked (1 day prior to kickoff).",
    };
  }

  const tourneyObjId = new mongoose.Types.ObjectId(tournamentId);
  const alreadyLinked = enrollment.linkedRegistrations?.some(
    (lr) => lr.tournament.toString() === tourneyObjId.toString()
  );
  if (alreadyLinked) {
    return {
      attached: false,
      message: `Series Key Code "${cleanCode}" has already been counted for this match.`,
    };
  }

  const requiredMatches = Number(megaTourney.seriesRequiredMatches || 7);

  const updated = await MegaMatchEnrollment.findOneAndUpdate(
    {
      _id: enrollment._id,
      "linkedRegistrations.tournament": { $ne: tourneyObjId },
    },
    {
      $inc: { seriesMatchesCounted: 1 },
      $push: {
        linkedRegistrations: {
          registration:
            registrationId && mongoose.Types.ObjectId.isValid(registrationId)
              ? new mongoose.Types.ObjectId(registrationId)
              : undefined,
          tournament: tourneyObjId,
          attachedAt: new Date(),
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    return {
      attached: false,
      message: `Series Key Code "${cleanCode}" could not be attached twice to the same match.`,
    };
  }

  const nextStatus =
    updated.seriesMatchesCounted >= requiredMatches ? "qualified" : "in_progress";
  if (updated.status === "interested" || updated.status === "in_progress") {
    updated.status = nextStatus;
    await updated.save();
  }

  return {
    attached: true,
    enrollment: updated,
    message: `Series Key Code ${cleanCode} counted (${updated.seriesMatchesCounted}/${requiredMatches} matches).`,
  };
}

export interface OverflowPlanPreview {
  totalQualified: number;
  maxSlots: number;
  extraTeamsToEliminate: number;
  strategy: "none_needed" | "play_in_eliminator" | "multi_group_league";
  directByes: Array<{ enrollmentId: string; teamName: string; seriesKeyCode: string; seriesPoints: number; seriesKills: number }>;
  fixtures: Array<{
    groupLabel: string;
    stage: "play_in_eliminator" | "group_heat";
    teamCount: number;
    advancingSlots: number;
    eliminationCount: number;
    teams: Array<{ enrollmentId: string; teamName: string; seriesKeyCode: string; seriesPoints: number; seriesKills: number }>;
  }>;
}

/**
 * Computes a deterministic Play-In Eliminator or Snake-Seeded Multi-Group League
 * schedule to eliminate exact E = N - maxSlots extra teams 1 day before the Mega Match.
 */
export async function computeOverflowPlan(
  megaTournamentId: string,
  options?: {
    strategy?: "play_in_eliminator" | "multi_group_league";
    playInSize?: number;
    numGroups?: number;
    includeInProgress?: boolean;
  }
): Promise<OverflowPlanPreview> {
  const megaTourney = await Tournament.findById(megaTournamentId).lean();
  if (!megaTourney) {
    throw new Error("Mega Match tournament not found.");
  }

  const requiredMatches = Number(megaTourney.seriesRequiredMatches || 7);
  const query: Record<string, unknown> = {
    megaTournament: megaTourney._id,
  };
  if (!options?.includeInProgress) {
    query.$or = [
      { seriesMatchesCounted: { $gte: requiredMatches } },
      { status: { $in: ["qualified", "bye_to_final", "assigned_play_in", "assigned_group", "finalist"] } },
    ];
  } else {
    query.status = { $ne: "eliminated" };
  }

  const enrollments = await MegaMatchEnrollment.find(query)
    .sort({
      seriesPoints: -1,
      seriesKills: -1,
      seriesMatchesCounted: -1,
      createdAt: 1,
    })
    .lean();

  const maxSlots = Math.max(2, Number(megaTourney.maxSlots || 25));
  const totalQualified = enrollments.length;
  const extraTeams = Math.max(0, totalQualified - maxSlots);

  const toTeamSummary = (e: any) => ({
    enrollmentId: e._id.toString(),
    teamName: e.teamName,
    seriesKeyCode: e.seriesKeyCode,
    seriesPoints: Number(e.seriesPoints || 0),
    seriesKills: Number(e.seriesKills || 0),
  });

  if (extraTeams === 0) {
    return {
      totalQualified,
      maxSlots,
      extraTeamsToEliminate: 0,
      strategy: "none_needed",
      directByes: enrollments.map(toTeamSummary),
      fixtures: [],
    };
  }

  // Decide strategy: Play-In Eliminator works cleanly when extraTeams <= floor(maxSlots / 2)
  const canUsePlayIn = extraTeams <= Math.floor(maxSlots / 2);
  const chosenStrategy: "play_in_eliminator" | "multi_group_league" =
    options?.strategy === "multi_group_league" || !canUsePlayIn
      ? "multi_group_league"
      : "play_in_eliminator";

  if (chosenStrategy === "play_in_eliminator") {
    const minPlayIn = extraTeams + 1;
    const defaultPlayIn = Math.min(maxSlots, Math.max(minPlayIn, extraTeams * 2));
    const playInSize = Math.min(
      maxSlots,
      Math.max(minPlayIn, Math.min(totalQualified, Number(options?.playInSize || defaultPlayIn)))
    );
    const advancingFromPlayIn = playInSize - extraTeams;
    const directByeCount = maxSlots - advancingFromPlayIn;

    const directByes = enrollments.slice(0, directByeCount).map(toTeamSummary);
    const playInTeams = enrollments.slice(directByeCount).map(toTeamSummary);

    return {
      totalQualified,
      maxSlots,
      extraTeamsToEliminate: extraTeams,
      strategy: "play_in_eliminator",
      directByes,
      fixtures: [
        {
          groupLabel: "Play-In Eliminator",
          stage: "play_in_eliminator",
          teamCount: playInTeams.length,
          advancingSlots: advancingFromPlayIn,
          eliminationCount: extraTeams,
          teams: playInTeams,
        },
      ],
    };
  }

  // Multi-Group League Heats (Snake-Seeded)
  const minGroups = Math.max(2, Math.ceil(totalQualified / maxSlots));
  const numGroups = Math.max(minGroups, Number(options?.numGroups || minGroups));
  const buckets: any[][] = Array.from({ length: numGroups }, () => []);

  enrollments.forEach((enr, idx) => {
    const cycle = Math.floor(idx / numGroups);
    const pos = idx % numGroups;
    const groupIdx = cycle % 2 === 0 ? pos : numGroups - 1 - pos;
    buckets[groupIdx].push(enr);
  });

  const baseAdvance = Math.floor(maxSlots / numGroups);
  let remainderAdvance = maxSlots % numGroups;

  const fixtures = buckets.map((bucket, idx) => {
    const adv = baseAdvance + (remainderAdvance > 0 ? 1 : 0);
    if (remainderAdvance > 0) remainderAdvance--;
    const elim = Math.max(0, bucket.length - adv);
    const letter = String.fromCharCode(65 + idx);
    return {
      groupLabel: `Group ${letter} Heat`,
      stage: "group_heat" as const,
      teamCount: bucket.length,
      advancingSlots: adv,
      eliminationCount: elim,
      teams: bucket.map(toTeamSummary),
    };
  });

  return {
    totalQualified,
    maxSlots,
    extraTeamsToEliminate: extraTeams,
    strategy: "multi_group_league",
    directByes: [],
    fixtures,
  };
}

/**
 * Persists the overflow Play-In / Multi-Group schedule as Match records, updates
 * MegaMatchEnrollment statuses, locks the Mega Match qualifier stage, and notifies teams.
 */
export async function generateAndPublishOverflowFixtures(
  megaTournamentId: string,
  options?: {
    strategy?: "play_in_eliminator" | "multi_group_league";
    playInSize?: number;
    numGroups?: number;
    firstMatchAt?: string;
    includeInProgress?: boolean;
  }
) {
  const megaTourney = await Tournament.findById(megaTournamentId);
  if (!megaTourney) throw new Error("Mega Match tournament not found.");

  const plan = await computeOverflowPlan(megaTournamentId, options);

  // Clear previously generated unplayed overflow fixtures for clean regeneration
  await Match.deleteMany({
    tournament: megaTourney._id,
    stage: { $in: ["play_in_eliminator", "group_heat"] },
    status: "scheduled",
  });

  const baseSchedule = options?.firstMatchAt
    ? new Date(options.firstMatchAt)
    : new Date(
        Math.max(
          Date.now() + 2 * 60 * 60 * 1000,
          new Date(megaTourney.tournamentDate).getTime() - 18 * 60 * 60 * 1000
        )
      );

  if (plan.strategy === "none_needed") {
    const ids = plan.directByes.map((t) => new mongoose.Types.ObjectId(t.enrollmentId));
    await MegaMatchEnrollment.updateMany(
      { _id: { $in: ids } },
      { $set: { status: "finalist", assignedGroup: "Direct Final" }, $unset: { assignedMatch: 1 } }
    );
    megaTourney.overflowStatus = "locked_direct";
    await megaTourney.save();
    return { plan, createdMatches: [] };
  }

  // Update Direct Byes if Play-In
  if (plan.directByes.length > 0) {
    const byeIds = plan.directByes.map((t) => new mongoose.Types.ObjectId(t.enrollmentId));
    await MegaMatchEnrollment.updateMany(
      { _id: { $in: byeIds } },
      { $set: { status: "bye_to_final", assignedGroup: "Direct Final (Bye)" }, $unset: { assignedMatch: 1 } }
    );
  }

  const createdMatches: IMatch[] = [];
  for (let i = 0; i < plan.fixtures.length; i++) {
    const fx = plan.fixtures[i];
    const scheduledAt = new Date(baseSchedule.getTime() + i * 60 * 60 * 1000);
    const enrollmentObjectIds = fx.teams.map((t) => new mongoose.Types.ObjectId(t.enrollmentId));

    const matchDoc = await Match.create({
      tournament: megaTourney._id,
      matchNumber: i + 1,
      scheduledAt,
      status: "scheduled",
      stage: fx.stage,
      groupLabel: fx.groupLabel,
      advancingSlots: fx.advancingSlots,
      eliminationCount: fx.eliminationCount,
      participatingEnrollments: enrollmentObjectIds,
    });
    createdMatches.push(matchDoc);

    await MegaMatchEnrollment.updateMany(
      { _id: { $in: enrollmentObjectIds } },
      {
        $set: {
          status: fx.stage === "play_in_eliminator" ? "assigned_play_in" : "assigned_group",
          assignedGroup: fx.groupLabel,
          assignedMatch: matchDoc._id,
        },
      }
    );
  }

  megaTourney.overflowStrategy = plan.strategy;
  megaTourney.overflowStatus =
    plan.strategy === "play_in_eliminator" ? "play_in_scheduled" : "groups_scheduled";
  await megaTourney.save();

  // Notify affected teams via In-App, Email, & WhatsApp
  const allAffected = [
    ...plan.directByes.map((t) => ({
      ...t,
      assignment: "Direct Final (Bye)",
      note: "Your squad earned a Direct Bye into the Mega Match Grand Final!",
    })),
    ...plan.fixtures.flatMap((fx, idx) => {
      const m = createdMatches[idx];
      const timeStr = m
        ? new Date(m.scheduledAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
        : "Upcoming";
      return fx.teams.map((t) => ({
        ...t,
        assignment: fx.groupLabel,
        note: `Assigned to ${fx.groupLabel} (${fx.advancingSlots} of ${fx.teamCount} advance, ${fx.eliminationCount} eliminated) at ${timeStr}.`,
      }));
    }),
  ];

  const enrollmentDocs = await MegaMatchEnrollment.find({
    _id: { $in: allAffected.map((a) => new mongoose.Types.ObjectId(a.enrollmentId)) },
  })
    .populate("user", "name email whatsappNumber")
    .lean();

  const userByEnrollment = new Map<string, any>();
  for (const doc of enrollmentDocs) {
    userByEnrollment.set(doc._id.toString(), doc.user);
  }

  for (const item of allAffected) {
    const u = userByEnrollment.get(item.enrollmentId);
    if (!u?._id) continue;

    await Notification.create({
      recipient: u._id,
      title: `Mega Match Schedule: ${item.assignment}`,
      message: `${megaTourney.title} — ${item.note}`,
      type: "tournament_update",
      link: `/tournaments/${megaTourney._id}`,
    }).catch(() => {});

    if (u.email) {
      await sendEmail({
        to: u.email,
        subject: `[${megaTourney.title}] Your Fixture: ${item.assignment}`,
        type: "campaign",
        templateParams: {
          campaignTitle: `${megaTourney.title} — ${item.assignment}`,
          campaignBody: `Hello ${u.name || item.teamName},\n\nSeries Key Code: ${item.seriesKeyCode}\nAssignment: ${item.assignment}\nDetails: ${item.note}`,
          ctaUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.gg"}/tournaments/${megaTourney._id}`,
          ctaText: "View Match Schedule",
        },
      }).catch(() => {});
    }

    if (u.whatsappNumber) {
      await sendWhatsAppMessage({
        toPhone: u.whatsappNumber,
        type: "mega_fixture_update",
        templateParams: {
          playerName: u.name || item.teamName,
          tournamentName: megaTourney.title,
          seriesKeyCode: item.seriesKeyCode,
          assignedGroup: item.assignment,
          fixtureNote: item.note,
        },
      }).catch(() => {});
    }
  }

  return { plan, createdMatches };
}
