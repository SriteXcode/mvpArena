import { NextRequest, NextResponse } from "next/server";
import { sendWhatsAppMessage } from "@/lib/whatsapp";
import { requireRole } from "@/lib/auth";

// POST /api/admin/whatsapp/test
// Test Meta WhatsApp Cloud API endpoint directly
export async function POST(req: NextRequest) {
  try {
    await requireRole(["super_admin"]);
    const body = await req.json();
    const { toPhone, token, phoneId, templateName, parameters } = body;

    if (!toPhone) {
      return NextResponse.json(
        { success: false, error: "Recipient phone number ('toPhone') is required. e.g. '919876543210'" },
        { status: 400 }
      );
    }

    // Allow overriding token and phoneId dynamically for on-the-fly testing
    if (token) {
      process.env.WHATSAPP_API_TOKEN = token;
    }
    if (phoneId) {
      process.env.WHATSAPP_PHONE_ID = phoneId;
    }

    const result = await sendWhatsAppMessage({
      toPhone,
      type: templateName ? "template_test" : "custom_text",
      templateParams: templateName
        ? {
            templateName,
            templateLanguage: "en_US",
            templateBodyParameters:
              Array.isArray(parameters) && parameters.length > 0
                ? parameters
                : ["Athlete Commander", "MVP-99821", new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })],
          }
        : {
            customText: "MVP Arena WhatsApp Cloud API live test successful.",
          },
    });

    return NextResponse.json({
      success: result.success,
      endpoint: `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || "v25.0"}/${process.env.WHATSAPP_PHONE_ID || "UNSET"}/messages`,
      messageId: result.messageId,
      simulated: Boolean(result.simulated),
      error: result.error,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
