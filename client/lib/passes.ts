import mongoose from "mongoose";
import User from "@/models/User";
import PassTransaction, { PassTransactionType } from "@/models/PassTransaction";
import TournamentRegistration from "@/models/TournamentRegistration";
import Notification from "@/models/Notification";

export const REFERRAL_WINDOW_HOURS = 24;
export const REFERRAL_PASS_REWARD = 1;
export const DEFAULT_HIGH_PRIORITY_PASS_COST = 5;

export async function generateUniqueReferralCode(seedUsername: string): Promise<string> {
  const prefix = (seedUsername || "MVP")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 4)
    .toUpperCase()
    .padEnd(3, "X");

  for (let i = 0; i < 8; i++) {
    const suffix = Math.floor(1000 + Math.random() * 9000);
    const candidate = `${prefix}${suffix}`;
    const exists = await User.exists({ referralCode: candidate });
    if (!exists) return candidate;
  }

  return `${prefix}${Date.now().toString().slice(-5)}`;
}

/**
 * Atomically deducts Arena Passes from a user's passBalance and logs a PassTransaction.
 */
export async function deductPassesForRegistration(params: {
  userId: string;
  tournamentId: string;
  passCost: number;
  type: Extract<PassTransactionType, "match_entry_spent" | "high_priority_bypass">;
  description: string;
}): Promise<{ success: boolean; balanceAfter: number; error?: string }> {
  const { userId, tournamentId, passCost, type, description } = params;
  if (passCost <= 0) {
    return { success: true, balanceAfter: 0 };
  }

  const updatedUser = await User.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(userId),
      passBalance: { $gte: passCost },
    },
    { $inc: { passBalance: -passCost } },
    { new: true }
  );

  if (!updatedUser) {
    return {
      success: false,
      balanceAfter: 0,
      error: `Insufficient Arena Passes. ${passCost} Passes required.`,
    };
  }

  await PassTransaction.create({
    user: updatedUser._id,
    type,
    amount: -passCost,
    balanceAfter: updatedUser.passBalance,
    tournament: mongoose.Types.ObjectId.isValid(tournamentId)
      ? new mongoose.Types.ObjectId(tournamentId)
      : undefined,
    description,
  });

  return { success: true, balanceAfter: updatedUser.passBalance };
}

/**
 * Refunds spent Arena Passes for a specific user when registration creation fails after deduction
 * or when a tournament is cancelled.
 */
export async function creditPasses(params: {
  userId: string;
  amount: number;
  type: PassTransactionType;
  description: string;
  tournamentId?: string;
  referredUserId?: string;
  incrementTotalEarned?: boolean;
}): Promise<number> {
  const {
    userId,
    amount,
    type,
    description,
    tournamentId,
    referredUserId,
    incrementTotalEarned = false,
  } = params;

  const incPayload: Record<string, number> = { passBalance: amount };
  if (incrementTotalEarned) {
    incPayload.totalPassesEarned = amount;
  }

  const updatedUser = await User.findByIdAndUpdate(
    userId,
    { $inc: incPayload },
    { new: true }
  );

  if (!updatedUser) return 0;

  await PassTransaction.create({
    user: updatedUser._id,
    type,
    amount,
    balanceAfter: updatedUser.passBalance,
    tournament:
      tournamentId && mongoose.Types.ObjectId.isValid(tournamentId)
        ? new mongoose.Types.ObjectId(tournamentId)
        : undefined,
    referredUser:
      referredUserId && mongoose.Types.ObjectId.isValid(referredUserId)
        ? new mongoose.Types.ObjectId(referredUserId)
        : undefined,
    description,
  });

  return updatedUser.passBalance;
}

/**
 * Refunds all spent passes for a cancelled tournament and resets any pending
 * referral enrollments tied to that tournament if still inside their 24h window.
 */
export async function refundPassesForCancelledTournament(
  tournamentId: string,
  tournamentTitle?: string
): Promise<number> {
  if (!mongoose.Types.ObjectId.isValid(tournamentId)) return 0;
  const tourneyObjId = new mongoose.Types.ObjectId(tournamentId);

  const registrations = await TournamentRegistration.find({
    tournament: tourneyObjId,
    passesSpent: { $gt: 0 },
    passesRefunded: { $ne: true },
  });

  let refundedCount = 0;

  for (const reg of registrations) {
    // Atomically mark refunded first so concurrent cancellation triggers cannot double-refund
    const lockedReg = await TournamentRegistration.findOneAndUpdate(
      { _id: reg._id, passesRefunded: { $ne: true } },
      { $set: { passesRefunded: true, passesRefundedAt: new Date() } },
      { new: true }
    );
    if (!lockedReg) continue;

    const captainId = lockedReg.captain?.toString();
    if (!captainId || !mongoose.Types.ObjectId.isValid(captainId)) continue;

    const newBalance = await creditPasses({
      userId: captainId,
      amount: lockedReg.passesSpent,
      type: "match_cancelled_refund",
      tournamentId,
      description: `Refunded ${lockedReg.passesSpent} Passes after "${tournamentTitle || "Match"}" was cancelled.`,
    });

    await Notification.create({
      recipient: new mongoose.Types.ObjectId(captainId),
      title: `Passes Refunded (+${lockedReg.passesSpent})`,
      message: `${lockedReg.passesSpent} Arena Passes were refunded to your wallet because "${tournamentTitle || "the match"}" was cancelled. Current balance: ${newBalance}.`,
      type: "tournament_update",
      link: "/profile",
    }).catch(() => {});

    refundedCount++;
  }

  // Restore 24h referral window if a referred user's qualifying match was cancelled
  const now = new Date();
  await User.updateMany(
    {
      referralRewardStatus: "enrolled_pending_verification",
      referralQualifyingTournament: tourneyObjId,
      referralExpiresAt: { $gte: now },
    },
    {
      $set: { referralRewardStatus: "pending" },
      $unset: { referralQualifyingTournament: 1, referralEnrolledAt: 1 },
    }
  );

  return refundedCount;
}

/**
 * Marks a newly referred user as having enrolled in their first public match within 24 hours of signup.
 * Private tournaments are excluded to prevent private-lobby referral farming.
 */
export async function markReferralEnrolled(params: {
  userId: string;
  tournamentId: string;
  visibility?: string;
}): Promise<void> {
  const { userId, tournamentId, visibility } = params;
  if (visibility === "private") return;
  if (!mongoose.Types.ObjectId.isValid(userId) || !mongoose.Types.ObjectId.isValid(tournamentId)) {
    return;
  }

  const user = await User.findById(userId)
    .select("referredBy referralRewardStatus referralExpiresAt")
    .lean();

  if (!user || !user.referredBy || user.referralRewardStatus !== "pending") {
    return;
  }

  const now = new Date();
  if (user.referralExpiresAt && now.getTime() > new Date(user.referralExpiresAt).getTime()) {
    await User.updateOne(
      { _id: user._id, referralRewardStatus: "pending" },
      { $set: { referralRewardStatus: "expired" } }
    );
    return;
  }

  await User.updateOne(
    { _id: user._id, referralRewardStatus: "pending" },
    {
      $set: {
        referralRewardStatus: "enrolled_pending_verification",
        referralQualifyingTournament: new mongoose.Types.ObjectId(tournamentId),
        referralEnrolledAt: now,
      },
    }
  );
}

/**
 * Credits +1 Arena Pass to the referrer ONLY after the referred user's first qualifying match
 * is verified via PlayerStat (played and result confirmed).
 */
export async function finalizeReferralOnMatchVerified(params: {
  userId?: string;
  gameId?: string;
  tournamentId?: string;
  tournamentTitle?: string;
}): Promise<boolean> {
  const { userId, gameId, tournamentId, tournamentTitle } = params;
  if (!tournamentId || !mongoose.Types.ObjectId.isValid(tournamentId)) return false;

  const tourneyObjId = new mongoose.Types.ObjectId(tournamentId);
  let targetUser = null;

  if (userId && mongoose.Types.ObjectId.isValid(userId)) {
    targetUser = await User.findOne({
      _id: new mongoose.Types.ObjectId(userId),
      referralRewardStatus: "enrolled_pending_verification",
      referralQualifyingTournament: tourneyObjId,
    });
  } else if (gameId) {
    targetUser = await User.findOne({
      "gameProfiles.gameId": gameId.trim(),
      referralRewardStatus: "enrolled_pending_verification",
      referralQualifyingTournament: tourneyObjId,
    });
  }

  if (!targetUser || !targetUser.referredBy) return false;

  // Atomically flip to "rewarded" so concurrent result submissions can never double-credit
  const lockedUser = await User.findOneAndUpdate(
    {
      _id: targetUser._id,
      referralRewardStatus: "enrolled_pending_verification",
      referralQualifyingTournament: tourneyObjId,
    },
    {
      $set: {
        referralRewardStatus: "rewarded",
        referralQualifiedAt: new Date(),
      },
    },
    { new: true }
  );

  if (!lockedUser || !lockedUser.referredBy) return false;

  const newBalance = await creditPasses({
    userId: lockedUser.referredBy.toString(),
    amount: REFERRAL_PASS_REWARD,
    type: "referral_earned",
    tournamentId,
    referredUserId: lockedUser._id.toString(),
    incrementTotalEarned: true,
    description: `Earned +1 Pass: @${lockedUser.username} enrolled within 24h and completed "${tournamentTitle || "Match"}".`,
  });

  await Notification.create({
    recipient: lockedUser.referredBy,
    title: "You Earned +1 Arena Pass! 🎫",
    message: `@${lockedUser.username} joined with your referral and completed their first verified match! You now have ${newBalance} Arena Passes.`,
    type: "system",
    link: "/profile",
  }).catch(() => {});

  return true;
}
