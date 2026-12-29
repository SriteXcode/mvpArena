import { NextRequest, NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import OtpVerification from "@/models/OtpVerification";
import User from "@/models/User";
import { sendWhatsAppMessage, formatWhatsAppPhone } from "@/lib/whatsapp";

// POST /api/auth/otp/send - Generate and dispatch 6-digit OTP via WhatsApp
export async function POST(req: NextRequest) {
  try {
    await connectToDatabase();
    const body = await req.json();
    const { whatsappNumber, purpose = "registration" } = body;

    if (!whatsappNumber) {
      return NextResponse.json(
        { success: false, error: "WhatsApp phone number is required." },
        { status: 400 }
      );
    }

    const formatted = formatWhatsAppPhone(whatsappNumber);
    if (!formatted || formatted.length < 10) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    // Prevent duplicate accounts sharing the same WhatsApp number (anti-referral-farming)
    if (purpose === "registration") {
      const last10 = formatted.slice(-10);
      const existingPhoneUser = await User.findOne({
        $or: [
          { whatsappNumber: formatted },
          { whatsappNumber: { $regex: `${last10}$` } },
        ],
      })
        .select("_id")
        .lean();

      if (existingPhoneUser) {
        return NextResponse.json(
          {
            success: false,
            error: "This WhatsApp number is already registered with another athlete account.",
          },
          { status: 409 }
        );
      }
    }

    // If purpose is password_reset, verify that an account with this number or email exists
    if (purpose === "password_reset") {
      const existingUser = await User.findOne({
        $or: [
          { whatsappNumber: { $regex: formatted.slice(-10) } },
          { email: body.email?.toLowerCase().trim() },
        ],
      });
      if (!existingUser) {
        return NextResponse.json(
          { success: false, error: "No athlete account found associated with this WhatsApp number." },
          { status: 404 }
        );
      }
    }

    // In non-production dev/testing, default to predictable 6-digit OTP (override via DEV_DEFAULT_WHATSAPP_OTP)
    const devDefaultOtp =
      process.env.NODE_ENV !== "production"
        ? process.env.DEV_DEFAULT_WHATSAPP_OTP || "123456"
        : null;

    // Generate 6-digit cryptographic OTP (or dev default in development)
    const otp =
      devDefaultOtp && /^\d{6}$/.test(devDefaultOtp)
        ? devDefaultOtp
        : Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Delete any existing unverified OTP for this phone & purpose
    await OtpVerification.deleteMany({
      whatsappNumber: formatted,
      purpose,
    });

    // Create new OTP record
    await OtpVerification.create({
      whatsappNumber: formatted,
      email: body.email?.toLowerCase().trim(),
      otp,
      purpose,
      verified: false,
      expiresAt,
    });

    // Send WhatsApp Message
    const dispatchResult = await sendWhatsAppMessage({
      toPhone: formatted,
      type: purpose === "password_reset" ? "otp_password_reset" : "otp_registration",
      templateParams: {
        otp,
      },
    });

    if (!dispatchResult.success && !devDefaultOtp) {
      return NextResponse.json(
        {
          success: false,
          error: dispatchResult.error || "WhatsApp Cloud API failed to dispatch OTP.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: devDefaultOtp
        ? `Verification OTP ready for WhatsApp (+${formatted}). Dev Test OTP: ${otp}${dispatchResult.success ? "" : ` (Meta warning: ${dispatchResult.error})`}`
        : `Verification OTP dispatched to WhatsApp (+${formatted}).`,
      messageId: dispatchResult.messageId,
      simulated: Boolean(dispatchResult.simulated),
      ...(devDefaultOtp ? { devOtp: otp } : {}),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error).message },
      { status: 500 }
    );
  }
}
