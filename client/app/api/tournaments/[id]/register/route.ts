import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import Tournament from "@/models/Tournament";
import TournamentRegistration from "@/models/TournamentRegistration";
import User from "@/models/User";
import Notification from "@/models/Notification";
import GameInvite from "@/models/GameInvite";
import MegaMatchEnrollment from "@/models/MegaMatchEnrollment";
import { getCurrentUser } from "@/lib/auth";
import { sendWhatsAppMessage } from "@/lib/whatsapp";
import { checkTournamentEligibility } from "@/lib/eligibility";
import {
  creditPasses,
  deductPassesForRegistration,
  markReferralEnrolled,
} from "@/lib/passes";
import { attachSeriesKeyCodeToRegistration } from "@/lib/megaSeries";

function generateSquadToken(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let token = "SQ-";
  for (let i = 0; i < 5; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return token;
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const currentUser = await getCurrentUser();
    if (!currentUser || !mongoose.Types.ObjectId.isValid(currentUser.userId)) {
      return NextResponse.json({
        success: true,
        data: null,
        message: "No active registration for this tournament.",
      });
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ success: true, data: null });
    }

    let tourneyDoc: any = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      tourneyDoc = await Tournament.findById(id)
        .select("_id tournamentDate matchRoomCredentials")
        .lean();
    } else {
      tourneyDoc = await Tournament.findOne({ slug: id })
        .select("_id tournamentDate matchRoomCredentials")
        .lean();
    }

    const targetTourneyId = tourneyDoc?._id || (mongoose.Types.ObjectId.isValid(id) ? id : null);
    if (!targetTourneyId) {
      return NextResponse.json({ success: true, data: null });
    }

    const queryConditions: any[] = [
      { captain: currentUser.userId },
      { "members.user": currentUser.userId },
    ];
    if (currentUser.username) {
      queryConditions.push({ "members.username": currentUser.username });
    }

    const reg = await TournamentRegistration.findOne({
      tournament: targetTourneyId,
      $or: queryConditions,
    })
      .populate("captain", "name username avatarUrl")
      .populate("leagueMatch", "matchNumber scheduledAt stage groupLabel advancingSlots eliminationCount eliminationRuleText status")
      .lean();

    if (!reg) {
      return NextResponse.json({
        success: true,
        data: null,
        message: "No active registration for this tournament.",
      });
    }

    const regObj: any = { ...reg };
    const matchTime = tourneyDoc?.tournamentDate
      ? new Date(tourneyDoc.tournamentDate).getTime()
      : 0;
    const tenMinCutoff = matchTime > 0 ? matchTime - 10 * 60 * 1000 : 0;
    const isWithinTenMinutes = matchTime === 0 || Date.now() >= tenMinCutoff;

    if (!isWithinTenMinutes) {
      regObj.roomCredentials = {
        roomId: "",
        roomPassword: "",
        revealed: false,
        revealsAt: tenMinCutoff > 0 ? new Date(tenMinCutoff).toISOString() : null,
      };
    } else if (tourneyDoc?.matchRoomCredentials?.roomId) {
      regObj.roomCredentials = {
        roomId: tourneyDoc.matchRoomCredentials.roomId,
        roomPassword: tourneyDoc.matchRoomCredentials.roomPassword,
        revealed: true,
      };
    }

    return NextResponse.json({
      success: true,
      data: regObj,
    });
  } catch (error) {
    console.error("Fetch registration error:", error);
    return NextResponse.json(
      { success: false, message: "Error fetching registration status." },
      { status: 500 }
    );
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let reservedSlotTourneyId: string | null = null;
  let deductedPasses = 0;
  let deductedUserId: string | null = null;

  try {
    const { id } = await params;
    const currentUser = await getCurrentUser();
    if (!currentUser || !mongoose.Types.ObjectId.isValid(currentUser.userId)) {
      return NextResponse.json(
        { success: false, message: "Please sign in to register for matches." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const {
      teamName,
      captainGameId,
      captainInGameName,
      invitedMembers = [],
      matchStartTime,
      entryMode: requestedEntryMode = "standard",
      seriesKeyCode,
    } = body;

    if (!teamName || !teamName.trim()) {
      return NextResponse.json(
        { success: false, message: "Team Name is required." },
        { status: 400 }
      );
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json(
        { success: false, message: "Database service unavailable. Please retry." },
        { status: 503 }
      );
    }

    let tourneyDoc: any = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      tourneyDoc = await Tournament.findById(id);
    } else {
      tourneyDoc = await Tournament.findOne({ slug: id });
    }

    if (!tourneyDoc) {
      return NextResponse.json(
        { success: false, message: "Tournament not found." },
        { status: 404 }
      );
    }

    if (tourneyDoc.status !== "registration_open") {
      return NextResponse.json(
        {
          success: false,
          message: `Registration is closed for this event (status: ${tourneyDoc.status}).`,
        },
        { status: 400 }
      );
    }

    const nowMs = Date.now();
    if (tourneyDoc.registrationStart && nowMs < new Date(tourneyDoc.registrationStart).getTime()) {
      return NextResponse.json(
        { success: false, message: "Registration has not opened yet." },
        { status: 400 }
      );
    }
    if (tourneyDoc.tournamentDate && nowMs >= new Date(tourneyDoc.tournamentDate).getTime()) {
      return NextResponse.json(
        {
          success: false,
          message: "Registration is closed because the scheduled match date & time has already passed.",
        },
        { status: 400 }
      );
    }
    if (tourneyDoc.registrationEnd && nowMs >= new Date(tourneyDoc.registrationEnd).getTime()) {
      return NextResponse.json(
        {
          success: false,
          message: "Registration closing deadline has passed for this match.",
        },
        { status: 400 }
      );
    }

    const captainId = currentUser.userId;
    const captainName = currentUser.name || captainInGameName || "Team Captain";
    const format = tourneyDoc.format || "squad";
    const maxMembers = format === "solo" || format === "1v1" ? 1 : format === "duo" ? 2 : 4;

    // Resolve captain's in-game profile from userDoc if missing
    let resolvedCaptainIgn = captainInGameName?.trim() || "";
    let resolvedCaptainGameId = captainGameId?.trim() || "";
    const userDoc = await User.findById(captainId).lean();
    if (userDoc && (userDoc as any).gameProfiles) {
      const matchProfile =
        ((userDoc as any).gameProfiles as any[]).find(
          (p: any) => p.game?.toLowerCase() === tourneyDoc.game?.toLowerCase()
        ) || (userDoc as any).gameProfiles[0];
      if (matchProfile) {
        if (!resolvedCaptainIgn) resolvedCaptainIgn = matchProfile.inGameName || "";
        if (!resolvedCaptainGameId) resolvedCaptainGameId = matchProfile.gameId || "";
      }
    }

    // Duplicate registration check (same user OR same Game UID in the same tournament)
    const dupConditions: any[] = [{ captain: captainId }, { "members.user": captainId }];
    if (resolvedCaptainGameId) {
      dupConditions.push({ "members.gameId": resolvedCaptainGameId });
    }
    const existingReg = await TournamentRegistration.findOne({
      tournament: tourneyDoc._id,
      $or: dupConditions,
    }).lean();

    if (existingReg) {
      return NextResponse.json(
        {
          success: false,
          message: "You or your linked Character UID are already registered in this tournament.",
        },
        { status: 409 }
      );
    }

    // Pre-validate Series Key Code before reserving slot or deducting passes
    const cleanSeriesKey =
      typeof seriesKeyCode === "string" && seriesKeyCode.trim().length > 0
        ? seriesKeyCode.trim().toUpperCase()
        : "";
    if (cleanSeriesKey && tourneyDoc.visibility !== "private") {
      const enrCheck = await MegaMatchEnrollment.findOne({ seriesKeyCode: cleanSeriesKey })
        .populate("megaTournament", "status qualifierLockAt tournamentDate")
        .lean();
      if (!enrCheck || enrCheck.user.toString() !== captainId) {
        return NextResponse.json(
          {
            success: false,
            message: `Series Key Code "${cleanSeriesKey}" is invalid or belongs to another athlete.`,
          },
          { status: 400 }
        );
      }
      const alreadyCounted = enrCheck.linkedRegistrations?.some(
        (lr: any) => lr.tournament?.toString() === tourneyDoc._id.toString()
      );
      if (alreadyCounted) {
        return NextResponse.json(
          {
            success: false,
            message: `Series Key Code "${cleanSeriesKey}" has already been counted for this tournament.`,
          },
          { status: 409 }
        );
      }
    }

    // Check 7-day eligibility & Pass balance (Private tournaments bypass automatically)
    const entryMode: "standard" | "high_priority" =
      requestedEntryMode === "high_priority" ? "high_priority" : "standard";
    const eligibility = await checkTournamentEligibility(captainId, tourneyDoc, entryMode);

    if (!eligibility.eligible) {
      return NextResponse.json(
        {
          success: false,
          message: eligibility.reasons[0] || "You do not meet the eligibility requirements for this match.",
          eligibility,
        },
        { status: 403 }
      );
    }

    // Atomically reserve a slot only if open, within schedule/closing deadline, and registeredSlots < maxSlots
    const nowDate = new Date();
    const reservedTourney = await Tournament.findOneAndUpdate(
      {
        _id: tourneyDoc._id,
        status: "registration_open",
        tournamentDate: { $gt: nowDate },
        $and: [
          { $or: [{ registrationEnd: { $exists: false } }, { registrationEnd: { $gt: nowDate } }] },
        ],
        $expr: { $lt: ["$registeredSlots", "$maxSlots"] },
      },
      { $inc: { registeredSlots: 1 } },
      { new: true }
    );

    if (!reservedTourney) {
      return NextResponse.json(
        { success: false, message: "All slots for this match are currently full." },
        { status: 409 }
      );
    }
    reservedSlotTourneyId = tourneyDoc._id.toString();

    // Atomically deduct Passes if required (1v1 TDM or High-Priority 5-Pass Bypass)
    if (eligibility.requiredPasses > 0) {
      const txType =
        eligibility.entryMode === "high_priority" ? "high_priority_bypass" : "match_entry_spent";
      const deductRes = await deductPassesForRegistration({
        userId: captainId,
        tournamentId: tourneyDoc._id.toString(),
        passCost: eligibility.requiredPasses,
        type: txType,
        description:
          txType === "high_priority_bypass"
            ? `High-Priority Entry (${eligibility.requiredPasses} Passes) for "${tourneyDoc.title}".`
            : `Entered "${tourneyDoc.title}" (${eligibility.requiredPasses} Passes).`,
      });

      if (!deductRes.success) {
        await Tournament.findByIdAndUpdate(tourneyDoc._id, { $inc: { registeredSlots: -1 } });
        reservedSlotTourneyId = null;
        return NextResponse.json(
          { success: false, message: deductRes.error, eligibility },
          { status: 403 }
        );
      }

      deductedPasses = eligibility.requiredPasses;
      deductedUserId = captainId;
    }

    const squadToken = generateSquadToken();
    const matchDate = tourneyDoc.tournamentDate
      ? new Date(tourneyDoc.tournamentDate)
      : matchStartTime
      ? new Date(matchStartTime)
      : new Date(Date.now() + 2 * 60 * 60 * 1000);
    const rosterLockedAt = new Date(matchDate.getTime() - 10 * 60 * 1000);
    const isWithinTenMinutes = Date.now() >= rosterLockedAt.getTime();

    const members: any[] = [
      {
        user: new mongoose.Types.ObjectId(captainId),
        username: currentUser.username || undefined,
        gameId: resolvedCaptainGameId,
        inGameName: resolvedCaptainIgn,
        role: "captain",
        status: "confirmed",
        joinedAt: new Date(),
      },
    ];

    if (Array.isArray(invitedMembers) && maxMembers > 1) {
      invitedMembers.slice(0, maxMembers - 1).forEach((im: any) => {
        if (im.role === "captain") return;
        const memberUserId = im.user || (im.id && mongoose.Types.ObjectId.isValid(im.id) ? im.id : undefined);
        members.push({
          user: memberUserId && mongoose.Types.ObjectId.isValid(memberUserId)
            ? new mongoose.Types.ObjectId(memberUserId)
            : undefined,
          username: im.username || undefined,
          gameId: im.gameId || "",
          inGameName: im.inGameName || "",
          role: "member",
          status: im.status || "invited_pending",
          joinedAt: new Date(),
        });
      });
    }

    const initialCredentials =
      isWithinTenMinutes && tourneyDoc.matchRoomCredentials?.roomId
        ? {
            roomId: tourneyDoc.matchRoomCredentials.roomId,
            roomPassword: tourneyDoc.matchRoomCredentials.roomPassword,
            deliveredAt: new Date(),
          }
        : undefined;

    const createdReg = await TournamentRegistration.create({
      tournament: tourneyDoc._id,
      teamName: teamName.trim(),
      format,
      captain: new mongoose.Types.ObjectId(captainId),
      squadToken,
      members,
      maxMembers,
      isEarlyLocked: true,
      rosterLockedAt,
      paymentStatus: "free",
      entryMode: eligibility.entryMode,
      passesSpent: eligibility.requiredPasses,
      passesRefunded: false,
      seriesKeyCode:
        !tourneyDoc.isLeagueTournament && !tourneyDoc.isMegaMatch && tourneyDoc.visibility !== "private"
          ? cleanSeriesKey || undefined
          : undefined,
      credentialsDelivered: Boolean(initialCredentials),
      roomCredentials: initialCredentials,
    });

    // Clear rollback flags now that registration succeeded
    reservedSlotTourneyId = null;
    deductedPasses = 0;
    deductedUserId = null;

    // Attach Mega Match Series Key Code (+1 match count) only for eligible public non-League, non-Mega Series Matches
    let seriesResult = null;
    if (
      cleanSeriesKey &&
      tourneyDoc.visibility !== "private" &&
      !tourneyDoc.isLeagueTournament &&
      !tourneyDoc.isMegaMatch
    ) {
      seriesResult = await attachSeriesKeyCodeToRegistration({
        userId: captainId,
        seriesKeyCode: cleanSeriesKey,
        tournamentId: tourneyDoc._id.toString(),
        registrationId: createdReg._id.toString(),
      });
      if (seriesResult.enrollment?.megaTournament) {
        createdReg.megaTournament = seriesResult.enrollment.megaTournament._id || seriesResult.enrollment.megaTournament;
        await createdReg.save();
      }
    }

    // Track 24-hour first-match referral qualification (public tournaments only)
    await markReferralEnrolled({
      userId: captainId,
      tournamentId: tourneyDoc._id.toString(),
      visibility: tourneyDoc.visibility,
    });

    // Dispatch notifications & game invites for invited teammates
    for (const m of members) {
      if (m.role === "captain") continue;
      let targetUserId = m.user;
      let targetUser = null;

      if (targetUserId && mongoose.Types.ObjectId.isValid(targetUserId)) {
        targetUser = await User.findById(targetUserId);
      } else if (m.username) {
        targetUser = await User.findOne({
          username: { $regex: `^${m.username.replace(/^@/, "")}$`, $options: "i" },
        });
        if (targetUser) {
          targetUserId = targetUser._id;
        }
      }

      if (targetUser && targetUserId) {
        try {
          await Notification.create({
            recipient: targetUserId,
            title: `Squad Invitation: ${teamName.trim()}`,
            message: `${captainName} invited you to join squad "${teamName.trim()}" for ${tourneyDoc.title}!`,
            type: "game_invite",
            link: `/tournaments/${tourneyDoc._id}`,
          });

          await GameInvite.create({
            sender: new mongoose.Types.ObjectId(captainId),
            receiver: targetUserId,
            targetGameId: m.gameId || targetUser.gameProfiles?.[0]?.gameId || "N/A",
            game: tourneyDoc.game || "bgmi",
            tournament: tourneyDoc._id,
            teamName: teamName.trim(),
            message: `${captainName} invited you to join squad "${teamName.trim()}"!`,
            status: "pending",
          });
        } catch (notifyErr) {
          console.warn("Failed to dispatch invite notification for member:", notifyErr);
        }
      }
    }

    // Dispatch WhatsApp tournament confirmation message
    try {
      const targetPhone = (userDoc as any)?.whatsappNumber || body.whatsappNumber;
      if (targetPhone) {
        await sendWhatsAppMessage({
          toPhone: targetPhone,
          type: "registration_confirmed",
          templateParams: {
            playerName: captainName,
            teamName: teamName.trim(),
            tournamentName: tourneyDoc.title || "MVP Arena Scrims",
            gameTitle: tourneyDoc.game || "bgmi",
            squadToken,
            matchStartTime: matchDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        });
      }
    } catch (waErr) {
      console.warn("[WhatsApp Notification] Registration dispatch skipped:", waErr);
    }

    return NextResponse.json({
      success: true,
      message: seriesResult?.attached
        ? `Slot locked & ${seriesResult.message}`
        : "Tournament roster registration completed and slot locked successfully!",
      data: createdReg,
      seriesUpdate: seriesResult,
    });
  } catch (error) {
    // Compensating rollback if slot/passes were deducted before an unexpected failure
    if (reservedSlotTourneyId) {
      await Tournament.findByIdAndUpdate(reservedSlotTourneyId, {
        $inc: { registeredSlots: -1 },
      }).catch(() => {});
    }
    if (deductedPasses > 0 && deductedUserId) {
      await creditPasses({
        userId: deductedUserId,
        amount: deductedPasses,
        type: "match_cancelled_refund",
        description: "Automatic rollback refund after registration failure.",
      }).catch(() => {});
    }

    console.error("Tournament registration error:", error);
    return NextResponse.json(
      { success: false, message: "Error processing tournament registration." },
      { status: 500 }
    );
  }
}
