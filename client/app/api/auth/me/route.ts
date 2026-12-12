import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import connectToDatabase from "@/lib/mongodb";
import User from "@/models/User";
import { generateUniqueReferralCode } from "@/lib/passes";

export async function GET() {
  const auth = await getCurrentUser();
  if (!auth) {
    return NextResponse.json(
      { success: false, authenticated: false, user: null },
      { status: 200 }
    );
  }

  try {
    await connectToDatabase();
    const dbUser = await User.findById(auth.userId).select("-passwordHash");
    if (dbUser) {
      if (!dbUser.referralCode) {
        dbUser.referralCode = await generateUniqueReferralCode(dbUser.username);
        await dbUser.save();
      }
      return NextResponse.json({
        success: true,
        user: {
          userId: dbUser._id.toString(),
          email: dbUser.email,
          username: dbUser.username,
          name: dbUser.name,
          role: dbUser.role,
          avatarUrl: dbUser.avatarUrl,
          whatsappNumber: dbUser.whatsappNumber || "",
          whatsappVerified: Boolean(dbUser.whatsappVerified),
          upiId: dbUser.upiId || "",
          gameProfiles: dbUser.gameProfiles || [],
          hasGameId: Boolean(dbUser.gameProfiles && dbUser.gameProfiles.length > 0),
          referralCode: dbUser.referralCode,
          passBalance: Number(dbUser.passBalance || 0),
          totalPassesEarned: Number(dbUser.totalPassesEarned || 0),
          referralRewardStatus: dbUser.referralRewardStatus || "none",
          referralExpiresAt: dbUser.referralExpiresAt || null,
        },
      });
    }
  } catch {
    // Fall back to token auth payload
  }

  return NextResponse.json({
    success: true,
    user: {
      ...auth,
      upiId: "",
      gameProfiles: [],
      hasGameId: false,
      passBalance: 0,
    },
  });
}
