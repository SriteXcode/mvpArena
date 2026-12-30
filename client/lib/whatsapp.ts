export interface WhatsAppMessagePayload {
  toPhone: string; // e.g. "+919876543210" or "9876543210"
  type: 
    | "otp_registration"
    | "otp_password_reset"
    | "registration_confirmed"
    | "room_credentials"
    | "game_invite"
    | "winning_message"
    | "result_verified"
    | "mega_series_enrolled"
    | "mega_series_reminder"
    | "mega_fixture_update"
    | "league_fixture_schedule"
    | "template_test"
    | "custom_text";
  templateParams: {
    otp?: string;
    playerName?: string;
    teamName?: string;
    tournamentName?: string;
    gameTitle?: string;
    matchNumber?: number;
    matchStartTime?: string;
    squadToken?: string;
    roomId?: string;
    roomPassword?: string;
    placement?: number;
    eliminations?: number;
    totalPoints?: number;
    prizeAmount?: number | string;
    lobbyUrl?: string;
    inviteUrl?: string;
    seriesKeyCode?: string;
    matchesCounted?: number;
    requiredMatches?: number;
    seriesKills?: number;
    assignedGroup?: string;
    fixtureNote?: string;
    templateName?: string;
    templateLanguage?: string;
    templateBodyParameters?: string[];
    customText?: string;
  };
}

export function formatWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits;
  }
  return digits;
}

export async function sendWhatsAppMessage(
  payload: WhatsAppMessagePayload
): Promise<{ success: boolean; messageId?: string; simulated?: boolean; error?: string }> {
  const { toPhone, type, templateParams } = payload;
  const token = process.env.WHATSAPP_API_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_ID;

  const formattedPhone = formatWhatsAppPhone(toPhone);
  if (!formattedPhone || formattedPhone.length < 10) {
    return { success: false, error: "Invalid WhatsApp phone number format." };
  }

  let messageText = "";

  switch (type) {
    case "otp_registration":
      messageText = 
        `🔐 *MVP ARENA VERIFICATION OTP* 🔐\n\n` +
        `Welcome to MVP Arena! Your registration verification code is:\n\n` +
        `👉 *${templateParams.otp}*\n\n` +
        `⏳ Valid for 10 minutes.\n` +
        `🛡️ Do not share this OTP with anyone. Institutional anti-cheat standard.`;
      break;

    case "otp_password_reset":
      messageText = 
        `🔑 *MVP ARENA PASSWORD RESET* 🔑\n\n` +
        `We received a password reset request for your athlete account.\n\n` +
        `Your verification OTP is:\n` +
        `👉 *${templateParams.otp}*\n\n` +
        `⏳ Valid for 10 minutes.\n` +
        `⚠️ If you did not request this, please secure your account immediately.`;
      break;

    case "registration_confirmed":
      messageText = 
        `✅ *TOURNAMENT REGISTRATION CONFIRMED* ✅\n\n` +
        `Player/Captain: *${templateParams.playerName || "Athlete"}*\n` +
        `Squad: *${templateParams.teamName || "Solo Athlete"}*\n` +
        `Tournament: *${templateParams.tournamentName || "Championship"}*\n` +
        `Title: *${(templateParams.gameTitle || "BGMI").toUpperCase()}*\n` +
        (templateParams.squadToken ? `🔑 Squad Token: *${templateParams.squadToken}*\n` : "") +
        (templateParams.matchStartTime ? `⏰ Kickoff: *${templateParams.matchStartTime}*\n\n` : "\n") +
        `Your slot has been secured. Room ID & Password will be delivered right here on WhatsApp 10-15 minutes prior to match start!`;
      break;

    case "room_credentials":
      messageText = 
        `🚨 *MVP ARENA MATCH LOBBY CREDENTIALS* 🚨\n\n` +
        `🏆 Tournament: *${templateParams.tournamentName || "Esports Championship"}*\n` +
        `⚔️ Match: *#${templateParams.matchNumber || 1}*\n\n` +
        `🔑 *Room ID:* *${templateParams.roomId}*\n` +
        `🔒 *Password:* *${templateParams.roomPassword}*\n\n` +
        `⏰ *ENTRY WINDOW:* Room is LIVE! Join within 10 minutes.\n` +
        `📲 Direct Match Lobby: ${templateParams.lobbyUrl || "https://mvparena.gg"}`;
      break;

    case "game_invite":
      messageText = 
        `🎮 *MVP ARENA SQUAD INVITATION* 🎮\n\n` +
        `*${templateParams.playerName || "Team Captain"}* has formally invited you to join squad *"${templateParams.teamName || "Lineup"}"* for *${templateParams.tournamentName || "Upcoming Scrims"}*!\n\n` +
        (templateParams.squadToken ? `🔑 Squad Access Token: *${templateParams.squadToken}*\n\n` : "") +
        `📲 Claim your slot and verify roster: ${templateParams.inviteUrl || "https://mvparena.gg/social"}`;
      break;

    case "winning_message":
      messageText = 
        `🏆 *CONGRATULATIONS CHAMPION!* 🏆\n\n` +
        `Squad: *${templateParams.teamName || "Your Squad"}*\n` +
        `Tournament: *${templateParams.tournamentName || "Championship"}*\n` +
        `🎖️ Final Placement: *#${templateParams.placement || 1}*\n` +
        `🎯 Confirmed Kills: *${templateParams.eliminations || 0}*\n` +
        `⭐ Total Points: *${templateParams.totalPoints || 0}*\n` +
        (templateParams.prizeAmount ? `💰 Prize Payout: *₹${templateParams.prizeAmount}*\n\n` : "\n") +
        `Your placement has been certified on the official MVP Arena Leaderboard! Winnings are queued for automated UPI settlement.`;
      break;

    case "result_verified":
      messageText = 
        `📊 *MATCH RESULT CERTIFIED* 📊\n\n` +
        `Tournament: *${templateParams.tournamentName}*\n` +
        `🎖️ Placement: *#${templateParams.placement}*\n` +
        `🎯 Eliminations: *${templateParams.eliminations}*\n` +
        `⭐ Points Awarded: *${templateParams.totalPoints}*\n\n` +
        `Standings have been officially updated on MVP Arena.`;
      break;

    case "mega_series_enrolled":
      messageText =
        `🔥 *MEGA MATCH SERIES ENROLLED* 🔥\n\n` +
        `Athlete: *${templateParams.playerName || "Player"}*\n` +
        `Mega Event: *${templateParams.tournamentName || "Mega Championship"}*\n` +
        `🔑 *Your Series Key Code:* *${templateParams.seriesKeyCode}*\n` +
        `🎯 Target Matches: *0 / ${templateParams.requiredMatches || 7}*\n\n` +
        `Attach this Series Key Code before starting any match so organizers & admins can count your matches toward qualification!`;
      break;

    case "mega_series_reminder":
      messageText =
        `⏰ *DAILY MEGA MATCH REMINDER* ⏰\n\n` +
        `Event: *${templateParams.tournamentName || "Mega Championship"}*\n` +
        `🔑 Series Key Code: *${templateParams.seriesKeyCode}*\n` +
        `📈 Matches Counted: *${templateParams.matchesCounted ?? 0} / ${templateParams.requiredMatches ?? 7}*\n` +
        `🎯 Confirmed Series Kills: *${templateParams.seriesKills ?? 0}*\n` +
        (templateParams.assignedGroup ? `🏟️ Assigned Bracket: *${templateParams.assignedGroup}*\n` : "") +
        (templateParams.matchStartTime ? `📅 Final Lock / Kickoff: *${templateParams.matchStartTime}*\n\n` : "\n") +
        `${templateParams.fixtureNote || "Use your Series Key Code when enrolling in today's matches!"}`;
      break;

    case "mega_fixture_update":
      messageText =
        `🏟️ *MEGA MATCH FIXTURE SCHEDULED* 🏟️\n\n` +
        `Event: *${templateParams.tournamentName || "Mega Championship"}*\n` +
        `🔑 Series Key Code: *${templateParams.seriesKeyCode}*\n` +
        `📋 Assignment: *${templateParams.assignedGroup || "Qualified Bracket"}*\n\n` +
        `${templateParams.fixtureNote || "Check your tournament lobby on MVP Arena for match timings and Room ID."}`;
      break;

    case "league_fixture_schedule":
      messageText =
        `🏟️ *LEAGUE & ELIMINATION SCHEDULE* 🏟️\n\n` +
        `Athlete/Team: *${templateParams.teamName || templateParams.playerName || "Player"}*\n` +
        `Tournament: *${templateParams.tournamentName || "League Championship"}*\n` +
        `📋 Group / Match: *${templateParams.assignedGroup || "League Fixture"}*\n` +
        `⏰ Scheduled Kickoff: *${templateParams.matchStartTime || "Check Dashboard"}*\n\n` +
        `📜 *Elimination & Winner Rules:*\n${templateParams.fixtureNote || "Top teams advance to Grand Final based on placement + kill points."}\n\n` +
        `📲 Lobby Link: ${templateParams.lobbyUrl || "https://mvparena.gg/tournaments"}`;
      break;

    case "custom_text":
      messageText = templateParams.customText || "";
      break;
  }

  // 1. If Meta WhatsApp Cloud API credentials exist in environment:
  const apiVersion = process.env.WHATSAPP_API_VERSION || "v25.0";
  const activePhoneId = phoneId;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://mvparena.onrender.com";

  if (token && activePhoneId) {
    try {
      const otpTemplateName =
        type === "otp_registration" || type === "otp_password_reset"
          ? process.env.WHATSAPP_OTP_TEMPLATE_NAME
          : undefined;
      const credsTemplateName =
        type === "room_credentials"
          ? process.env.WHATSAPP_CREDENTIALS_TEMPLATE_NAME
          : undefined;
      const gameCodeTemplateName =
        type === "registration_confirmed" ||
        type === "game_invite" ||
        type === "mega_series_enrolled"
          ? process.env.WHATSAPP_GAME_CODE_TEMPLATE_NAME
          : undefined;
      const resolvedTemplateName =
        templateParams.templateName ||
        otpTemplateName ||
        credsTemplateName ||
        gameCodeTemplateName;

      // Determine if template message should be sent (required by Meta outside 24h customer window)
      const isTemplate = type === "template_test" || Boolean(resolvedTemplateName);

      let defaultBodyParams: string[] = [
        templateParams.playerName || "Athlete",
        templateParams.otp || templateParams.squadToken || "123456",
        new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
      ];
      if (otpTemplateName && templateParams.otp) {
        defaultBodyParams = [String(templateParams.otp)];
      } else if (credsTemplateName) {
        defaultBodyParams = [
          String(templateParams.tournamentName || "MVP Arena Match"),
          String(templateParams.roomId || "TBA"),
          String(templateParams.roomPassword || "TBA"),
        ];
      } else if (gameCodeTemplateName) {
        defaultBodyParams = [
          String(templateParams.tournamentName || "MVP Arena Event"),
          String(templateParams.teamName || templateParams.playerName || "Athlete"),
          String(templateParams.seriesKeyCode || templateParams.squadToken || "CONFIRMED"),
        ];
      }

      const templateComponents: Array<Record<string, unknown>> = [
        {
          type: "body",
          parameters: (
            templateParams.templateBodyParameters || defaultBodyParams
          ).map((text) => ({ type: "text", text: String(text) })),
        },
      ];

      // Meta Authentication templates using "Copy code" button require an extra url button component
      if (
        otpTemplateName &&
        templateParams.otp &&
        process.env.WHATSAPP_OTP_COPY_BUTTON === "true"
      ) {
        templateComponents.push({
          type: "button",
          sub_type: "url",
          index: "0",
          parameters: [{ type: "text", text: String(templateParams.otp) }],
        });
      }

      let resolvedLanguageCode =
        templateParams.templateLanguage ||
        process.env.WHATSAPP_TEMPLATE_LANGUAGE ||
        "en_US";

      if (!templateParams.templateLanguage) {
        if (otpTemplateName) {
          resolvedLanguageCode =
            process.env.WHATSAPP_OTP_TEMPLATE_LANGUAGE ||
            process.env.WHATSAPP_TEMPLATE_LANGUAGE ||
            "en_US";
        } else if (credsTemplateName) {
          resolvedLanguageCode =
            process.env.WHATSAPP_CREDENTIALS_TEMPLATE_LANGUAGE ||
            process.env.WHATSAPP_UTILITY_TEMPLATE_LANGUAGE ||
            process.env.WHATSAPP_TEMPLATE_LANGUAGE ||
            "en";
        } else if (gameCodeTemplateName) {
          resolvedLanguageCode =
            process.env.WHATSAPP_GAME_CODE_TEMPLATE_LANGUAGE ||
            process.env.WHATSAPP_UTILITY_TEMPLATE_LANGUAGE ||
            process.env.WHATSAPP_TEMPLATE_LANGUAGE ||
            "en";
        }
      }

      const requestBody = isTemplate
        ? {
            messaging_product: "whatsapp",
            to: formattedPhone,
            type: "template",
            template: {
              name: resolvedTemplateName || "jaspers_market_order_confirmation_v1",
              language: {
                code: resolvedLanguageCode,
              },
              components: templateComponents,
            },
          }
        : {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: formattedPhone,
            type: "text",
            text: { preview_url: true, body: messageText.replaceAll("https://mvparena.gg", appUrl) },
          };

      const response = await fetch(`https://graph.facebook.com/${apiVersion}/${activePhoneId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      const data = await response.json();
      if (response.ok) {
        return { success: true, messageId: data.messages?.[0]?.id };
      }
      console.warn("[WhatsApp Cloud API Error]:", data);
      const baseErr = data?.error?.code
        ? `[Meta #${data.error.code}] ${data.error.message || "WhatsApp API request failed"}`
        : data?.error?.message || "WhatsApp API request failed";
      const errDetail = isTemplate
        ? `${baseErr} (template="${resolvedTemplateName || "jaspers_market_order_confirmation_v1"}", lang="${resolvedLanguageCode}")`
        : baseErr;
      return { success: false, error: errDetail };
    } catch (err) {
      console.warn("[WhatsApp API] Live dispatch error:", (err as Error).message);
      return { success: false, error: (err as Error).message };
    }
  }

  // 2. Production Fallback / Simulation Logger:
  console.log(`\n======================================================`);
  console.log(`📱 [WhatsApp Simulation ONLY (missing WHATSAPP_API_TOKEN or WHATSAPP_PHONE_ID) to +${formattedPhone}] [Type: ${type}]`);
  console.log(messageText);
  console.log(`======================================================\n`);

  return { success: true, simulated: true, messageId: `wa_msg_${Date.now()}` };
}

export async function sendWhatsAppText(
  toPhone: string,
  text: string
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  return sendWhatsAppMessage({
    toPhone,
    type: "custom_text",
    templateParams: {
      customText: text,
    },
  });
}
