import { NextRequest, NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import User from "@/models/User";
import OtpVerification from "@/models/OtpVerification";
import { hashPassword, signJWT, TokenPayload } from "@/lib/auth";
import { formatWhatsAppPhone } from "@/lib/whatsapp";
import { generateUniqueReferralCode, REFERRAL_WINDOW_HOURS } from "@/lib/passes";

export async function POST(req: NextRequest) {
  try {
    const { name, username, email, password, whatsappNumber, referralCode } = await req.json();

    if (!name || !username || !email || !password || !whatsappNumber) {
      return NextResponse.json(
        {
          success: false,
          error: "Name, username, email, password, and verified WhatsApp number are required.",
        },
        { status: 400 }
      );
    }

    const normalizedEmail = email.toLowerCase().trim();
    const normalizedUsername = username.toLowerCase().trim().replace(/[^a-z0-9_]/g, "");
    const formattedPhone = formatWhatsAppPhone(String(whatsappNumber));

    if (!/^[a-z0-9_]{3,20}$/.test(normalizedUsername)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Username must be 3 to 20 characters and contain only lowercase letters, numbers, and underscores.",
        },
        { status: 400 }
      );
    }

    if (!formattedPhone || formattedPhone.length < 10) {
      return NextResponse.json(
        { success: false, error: "Please provide a valid 10-digit WhatsApp mobile number." },
        { status: 400 }
      );
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json(
        { success: false, error: "Database service unavailable. Please retry shortly." },
        { status: 503 }
      );
    }

    // Enforce verified WhatsApp OTP for registration (prevents fake multi-account pass farming)
    const verifiedOtp = await OtpVerification.findOne({
      whatsappNumber: formattedPhone,
      purpose: "registration",
      verified: true,
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    if (!verifiedOtp) {
      return NextResponse.json(
        {
          success: false,
          error: "Please verify your WhatsApp number via OTP before completing registration.",
        },
        { status: 400 }
      );
    }

    const last10 = formattedPhone.slice(-10);
    const existingUser = await User.findOne({
      $or: [
        { email: normalizedEmail },
        { username: normalizedUsername },
        { whatsappNumber: formattedPhone },
        { whatsappNumber: { $regex: `${last10}$` } },
      ],
    });

    if (existingUser) {
      if (existingUser.username === normalizedUsername) {
        return NextResponse.json(
          { success: false, error: "This username is already taken. Please choose a different handle." },
          { status: 409 }
        );
      }
      if (existingUser.email === normalizedEmail) {
        return NextResponse.json(
          { success: false, error: "An account with that email already exists." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        {
          success: false,
          error: "This WhatsApp number is already linked to another athlete account.",
        },
        { status: 409 }
      );
    }

    // Optional referral code attribution
    let referrerUser = null;
    if (typeof referralCode === "string" && referralCode.trim().length > 0) {
      const cleanRef = referralCode.trim().toUpperCase();
      referrerUser = await User.findOne({ referralCode: cleanRef });
      if (!referrerUser) {
        return NextResponse.json(
          { success: false, error: `Referral code "${cleanRef}" is invalid or does not exist.` },
          { status: 400 }
        );
      }
    }

    const assignedRole: "player" = "player";
    const ownRefCode = await generateUniqueReferralCode(normalizedUsername);
    const passwordHash = await hashPassword(password);
    const now = new Date();
    const referralExpiresAt = referrerUser
      ? new Date(now.getTime() + REFERRAL_WINDOW_HOURS * 60 * 60 * 1000)
      : undefined;

    const newUser = await User.create({
      name: name.trim(),
      username: normalizedUsername,
      email: normalizedEmail,
      passwordHash,
      role: assignedRole,
      whatsappNumber: formattedPhone,
      whatsappVerified: true,
      avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${normalizedUsername}`,
      referralCode: ownRefCode,
      referredBy: referrerUser?._id,
      referredAt: referrerUser ? now : undefined,
      referralExpiresAt,
      referralRewardStatus: referrerUser ? "pending" : "none",
      passBalance: 0,
      totalPassesEarned: 0,
      gameProfiles: [],
      upiId: "",
    });

    // Consume verified registration OTP
    await OtpVerification.deleteMany({
      whatsappNumber: formattedPhone,
      purpose: "registration",
    }).catch(() => {});

    const userPayload: TokenPayload = {
      userId: newUser._id.toString(),
      email: newUser.email,
      username: newUser.username,
      role: newUser.role,
      name: newUser.name,
      avatarUrl: newUser.avatarUrl,
    };

    const token = await signJWT(userPayload);

    const response = NextResponse.json({
      success: true,
      user: {
        ...userPayload,
        whatsappNumber: newUser.whatsappNumber,
        whatsappVerified: true,
        referralCode: newUser.referralCode,
        passBalance: newUser.passBalance,
        referralRewardStatus: newUser.referralRewardStatus,
        referralExpiresAt: newUser.referralExpiresAt,
      },
    });

    response.cookies.set("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: (error as Error).message || "Registration failed" },
      { status: 500 }
    );
  }
}
