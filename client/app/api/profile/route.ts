import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import User from "@/models/User";
import TournamentRegistration from "@/models/TournamentRegistration";
import PlayerStat from "@/models/PlayerStat";
import PassTransaction from "@/models/PassTransaction";
import MegaMatchEnrollment from "@/models/MegaMatchEnrollment";
import { getCurrentUser } from "@/lib/auth";
import { getUserLast7DaysStats } from "@/lib/eligibility";
import { generateUniqueReferralCode } from "@/lib/passes";
import { assertUniqueGameProfile } from "@/lib/gameProfiles";

// GET /api/profile - Fetch real authenticated athlete profile, 7-day stats, passes & referrals
export async function GET() {
  try {
    await connectToDatabase();
    const auth = await getCurrentUser();
    if (!auth) {
      return NextResponse.json(
        { success: false, error: "Authentication required" },
        { status: 401 }
      );
    }

    const user = await User.findById(auth.userId).select("-passwordHash");
    if (!user) {
      return NextResponse.json(
        { success: false, error: "User account not found" },
        { status: 404 }
      );
    }

    if (!user.referralCode) {
      user.referralCode = await generateUniqueReferralCode(user.username);
      await user.save();
    }

    const tournamentsCount = await TournamentRegistration.countDocuments({
      $or: [{ captain: user._id }, { "members.user": user._id }],
    });

    const userGameIds = user.gameProfiles?.map((p) => p.gameId) || [];
    let stats = {
      tournamentsPlayed: tournamentsCount,
      matchesPlayed: tournamentsCount,
      totalEliminations: 0,
      winCount: 0,
      bestRank: tournamentsCount > 0 ? 1 : 0,
      squadMembersCount: user.friends?.length || 0,
    };

    const statQuery =
      userGameIds.length > 0
        ? { $or: [{ user: user._id }, { gameId: { $in: userGameIds } }] }
        : { user: user._id };

    const statsAgg = await PlayerStat.aggregate([
      { $match: statQuery },
      {
        $group: {
          _id: null,
          totalKills: { $sum: "$kills" },
          matchesPlayed: { $sum: 1 },
          wins: {
            $sum: {
              $cond: [{ $eq: ["$placement", 1] }, 1, 0],
            },
          },
          bestRank: { $min: "$placement" },
        },
      },
    ]);

    if (statsAgg.length > 0) {
      const item = statsAgg[0];
      stats = {
        tournamentsPlayed: tournamentsCount,
        matchesPlayed: item.matchesPlayed || tournamentsCount,
        totalEliminations: item.totalKills || 0,
        winCount: item.wins || 0,
        bestRank: item.bestRank || (tournamentsCount > 0 ? 1 : 0),
        squadMembersCount: user.friends?.length || 0,
      };
    }

    const [last7DaysStats, referrals, passTransactions, megaEnrollments] = await Promise.all([
      getUserLast7DaysStats(user._id.toString()),
      User.find({ referredBy: user._id })
        .select("username name createdAt referralRewardStatus referralExpiresAt referralEnrolledAt referralQualifiedAt")
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
      PassTransaction.find({ user: user._id })
        .populate("tournament", "title")
        .populate("referredUser", "username")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      MegaMatchEnrollment.find({ user: user._id })
        .populate("megaTournament", "title game format tournamentDate qualifierLockAt seriesRequiredMatches status maxSlots")
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        ...user.toObject(),
        stats,
        last7DaysStats,
        referrals,
        passTransactions,
        megaEnrollments,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}

// PUT /api/profile - Athlete edits their own profile (name, username, bio, whatsapp, upi, gameProfiles)
export async function PUT(request: Request) {
  try {
    await connectToDatabase();
    const auth = await getCurrentUser();
    if (!auth) {
      return NextResponse.json(
        { success: false, error: "Authentication required" },
        { status: 401 }
      );
    }

    const user = await User.findById(auth.userId);
    if (!user) {
      return NextResponse.json(
        { success: false, error: "User not found" },
        { status: 404 }
      );
    }

    const body = await request.json();

    if (typeof body.name === "string" && body.name.trim().length >= 2) {
      user.name = body.name.trim();
    }

    if (typeof body.username === "string" && body.username.trim().length >= 3) {
      const cleanUsername = body.username.toLowerCase().trim().replace(/[^a-z0-9_]/g, "");
      if (cleanUsername !== user.username) {
        const existing = await User.findOne({ username: cleanUsername, _id: { $ne: user._id } });
        if (existing) {
          return NextResponse.json(
            { success: false, error: "Username is already claimed by another athlete." },
            { status: 409 }
          );
        }
        user.username = cleanUsername;
      }
    }

    if (typeof body.bio === "string") {
      user.bio = body.bio.trim().slice(0, 250);
    }

    if (typeof body.whatsappNumber === "string") {
      user.whatsappNumber = body.whatsappNumber.trim();
    }

    if (typeof body.upiId === "string") {
      user.upiId = body.upiId.trim();
    }

    if (typeof body.avatarUrl === "string" && body.avatarUrl.trim().length > 0) {
      user.avatarUrl = body.avatarUrl.trim();
    }

    // Game Profile Upsert with global UID uniqueness lock
    if (body.gameProfile && body.gameProfile.game && body.gameProfile.gameId) {
      const cleanGame = String(body.gameProfile.game).toLowerCase().trim() as
        | "bgmi"
        | "freefire"
        | "valorant"
        | "codm";
      const cleanGameId = String(body.gameProfile.gameId).trim();

      try {
        await assertUniqueGameProfile(user._id.toString(), cleanGame, cleanGameId);
      } catch (uidErr) {
        return NextResponse.json(
          { success: false, error: (uidErr as Error).message },
          { status: 409 }
        );
      }

      const existingIdx = user.gameProfiles.findIndex((g: { game: string }) => g.game === cleanGame);
      const updatedProfile = {
        game: cleanGame,
        gameId: cleanGameId,
        inGameName: String(body.gameProfile.inGameName || "").trim(),
        verified: true,
      };
      if (existingIdx >= 0) {
        user.gameProfiles[existingIdx] = updatedProfile;
      } else {
        user.gameProfiles.push(updatedProfile);
      }
    }

    await user.save();
    return NextResponse.json({
      success: true,
      message: "Profile updated successfully.",
      data: user,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
