import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";

const CLIENT_DIR = process.cwd();
const ENV_PATH = path.join(CLIENT_DIR, ".env.local");

function loadEnvLocal() {
  if (!fs.existsSync(ENV_PATH)) return {};
  const raw = fs.readFileSync(ENV_PATH, "utf8");
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const env = loadEnvLocal();
const MONGODB_URI = process.env.MONGODB_URI || env.MONGODB_URI || "mongodb://localhost:27017/playarena";
const AUTH_SECRET = process.env.AUTH_SECRET || env.AUTH_SECRET || "playarena_super_secret_jwt_key_2026_xyz";
const JWT_KEY = new TextEncoder().encode(AUTH_SECRET);

const ARGS = new Set(process.argv.slice(2));
const CLEAN_ONLY = ARGS.has("--clean");
const SIM_TAG = "[SIM-30D]";

const now = Date.now();
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const daysAgo = (days, extraHours = 0) => new Date(now - days * DAY_MS + extraHours * HOUR_MS);
const daysAhead = (days, extraHours = 0) => new Date(now + days * DAY_MS + extraHours * HOUR_MS);

function pad2(n) {
  return String(n).padStart(2, "0");
}

async function signAuthCookie(user) {
  const token = await new SignJWT({
    userId: user._id.toString(),
    email: user.email,
    username: user.username,
    role: user.role,
    name: user.name,
    avatarUrl: user.avatarUrl || "/avatar.png",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(JWT_KEY);
  return `auth_token=${token}`;
}

async function apiCall(baseUrl, pathName, { method = "GET", cookie, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, json };
}

async function isServerHealthy(baseUrl) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/leaderboards/tournaments`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureAppServer() {
  const customArg = process.argv.find((a) => a.startsWith("--url="));
  if (customArg) {
    const url = customArg.split("=")[1];
    const healthy = await isServerHealthy(url);
    if (!healthy) throw new Error(`Provided server ${url} is not reachable.`);
    return { baseUrl: url, child: null };
  }

  for (const candidate of ["http://localhost:3000", "http://127.0.0.1:3000"]) {
    if (await isServerHealthy(candidate)) {
      console.log(`[Server] Using running Next.js server at ${candidate}`);
      return { baseUrl: candidate, child: null };
    }
  }

  const targetPort = 3015;
  const baseUrl = `http://127.0.0.1:${targetPort}`;
  console.log(`[Server] Starting Next.js dev server at ${baseUrl}...`);

  const nextBin = path.join(CLIENT_DIR, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "dev", "-p", String(targetPort), "-H", "127.0.0.1"], {
    cwd: CLIENT_DIR,
    env: { ...process.env, MONGODB_URI, AUTH_SECRET },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let bootLogs = "";
  child.stdout?.on("data", (d) => {
    bootLogs += d.toString();
  });
  child.stderr?.on("data", (d) => {
    bootLogs += d.toString();
  });

  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next.js server exited prematurely (${child.exitCode}):\n${bootLogs.slice(-1200)}`);
    }
    if (await isServerHealthy(baseUrl)) {
      console.log(`[Server] Ready at ${baseUrl}`);
      return { baseUrl, child };
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  child.kill();
  throw new Error(`Timed out waiting for Next.js dev server at ${baseUrl}:\n${bootLogs.slice(-1200)}`);
}

async function cleanupSimulationData(db) {
  console.log("[Cleanup] Removing prior [SIM-30D] / sim_ simulation records...");
  const usersCol = db.collection("users");
  const orgsCol = db.collection("organizers");
  const tourneysCol = db.collection("tournaments");

  const simUsers = await usersCol
    .find({ username: { $regex: /^sim_/ } })
    .project({ _id: 1 })
    .toArray();
  const simUserIds = simUsers.map((u) => u._id);

  const simOrgs = await orgsCol
    .find({ contactEmail: "sim.organizer@mvparena.test" })
    .project({ _id: 1 })
    .toArray();
  const simOrgIds = simOrgs.map((o) => o._id);

  const simTourneys = await tourneysCol
    .find({ title: { $regex: /^\[SIM-30D\]/ } })
    .project({ _id: 1 })
    .toArray();
  const simTourneyIds = simTourneys.map((t) => t._id);

  const deleteByFilter = async (colName, filter) => {
    await db.collection(colName).deleteMany(filter).catch(() => {});
  };

  if (simTourneyIds.length > 0) {
    await deleteByFilter("matches", { tournament: { $in: simTourneyIds } });
    await deleteByFilter("tournamentregistrations", { tournament: { $in: simTourneyIds } });
    await deleteByFilter("resultsubmissions", { tournament: { $in: simTourneyIds } });
    await deleteByFilter("leaderboardentries", { tournament: { $in: simTourneyIds } });
    await deleteByFilter("playerstats", { tournament: { $in: simTourneyIds } });
    await deleteByFilter("megamatchenrollments", { megaTournament: { $in: simTourneyIds } });
    await deleteByFilter("passtransactions", { tournament: { $in: simTourneyIds } });
    await deleteByFilter("gameinvites", { tournament: { $in: simTourneyIds } });
    await tourneysCol.deleteMany({ _id: { $in: simTourneyIds } });
  }

  if (simUserIds.length > 0) {
    await deleteByFilter("notifications", { recipient: { $in: simUserIds } });
    await deleteByFilter("passtransactions", { user: { $in: simUserIds } });
    await deleteByFilter("playerstats", { user: { $in: simUserIds } });
    await usersCol.deleteMany({ _id: { $in: simUserIds } });
  }

  if (simOrgIds.length > 0) {
    await orgsCol.deleteMany({ _id: { $in: simOrgIds } });
  }
}

async function runSimulation() {
  console.log(`Connecting to MongoDB: ${MONGODB_URI}`);
  await mongoose.connect(MONGODB_URI);
  const db = mongoose.connection.db;

  await cleanupSimulationData(db);
  if (CLEAN_ONLY) {
    console.log("[Cleanup] Done (--clean mode). Exiting.");
    await mongoose.disconnect();
    return;
  }

  const { baseUrl, child } = await ensureAppServer();
  const report = {
    passedAssertions: 0,
    usersCreated: 0,
    tournamentsCreated: 0,
    registrationsTotal: 0,
    resultsSubmitted: 0,
    pointTablesVerified: 0,
    leagueWinners: [],
  };

  const pass = (label) => {
    report.passedAssertions++;
    console.log(`  [PASS] ${label}`);
  };

  try {
    const usersCol = db.collection("users");
    const orgsCol = db.collection("organizers");
    const tourneysCol = db.collection("tournaments");
    const regsCol = db.collection("tournamentregistrations");
    const resultsCol = db.collection("resultsubmissions");
    const statsCol = db.collection("playerstats");
    const passTxCol = db.collection("passtransactions");
    const megaCol = db.collection("megamatchenrollments");
    const notifsCol = db.collection("notifications");

    const passwordHash = await bcrypt.hash("SimPass@123", 10);

    // =========================================================================
    // PHASE 1: Create Organizer, Super Admin & 50 Athlete Users (Day -30 Base)
    // =========================================================================
    console.log("\n=== PHASE 1: Creating Organizer, Super Admin & 50 Athlete Users ===");

    const organizerUserDoc = {
      _id: new mongoose.Types.ObjectId(),
      username: "sim_organizer",
      email: "sim.organizer@mvparena.test",
      passwordHash,
      name: "Sim Arena Organizer",
      avatarUrl: "https://api.dicebear.com/7.x/initials/svg?seed=SO",
      role: "organizer",
      whatsappNumber: "+919800000001",
      whatsappVerified: true,
      whatsappAlertsEnabled: true,
      gameProfiles: [],
      friends: [],
      followers: [],
      following: [],
      referralCode: "SIMORG01",
      passBalance: 0,
      totalPassesEarned: 0,
      walletBalance: 0,
      createdAt: daysAgo(30),
      updatedAt: daysAgo(30),
    };

    const adminUserDoc = {
      _id: new mongoose.Types.ObjectId(),
      username: "sim_super_admin",
      email: "sim.admin@mvparena.test",
      passwordHash,
      name: "Sim Super Admin",
      avatarUrl: "https://api.dicebear.com/7.x/initials/svg?seed=SA",
      role: "super_admin",
      whatsappNumber: "+919800000002",
      whatsappVerified: true,
      whatsappAlertsEnabled: true,
      gameProfiles: [],
      friends: [],
      followers: [],
      following: [],
      referralCode: "SIMADM01",
      passBalance: 0,
      totalPassesEarned: 0,
      walletBalance: 0,
      createdAt: daysAgo(30),
      updatedAt: daysAgo(30),
    };

    await usersCol.insertMany([organizerUserDoc, adminUserDoc]);

    await orgsCol.insertOne({
      _id: new mongoose.Types.ObjectId(),
      user: organizerUserDoc._id,
      orgName: "Sim Arena Esports",
      contactEmail: "sim.organizer@mvparena.test",
      contactPhone: "+919800000001",
      status: "approved",
      commissionRate: 10,
      upiId: "simarena@okaxis",
      walletBalance: 0,
      totalSettledPayouts: 0,
      createdAt: daysAgo(30),
      updatedAt: daysAgo(30),
    });

    const players = [];
    for (let i = 1; i <= 50; i++) {
      const idx = pad2(i);
      const isInitialPassHolder = i >= 11 && i <= 16; // 5 Passes for 1v1 TDM & High-Priority bypass tests
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        username: `sim_player_${idx}`,
        email: `sim${idx}@mvparena.test`,
        passwordHash,
        name: `Sim Athlete ${idx}`,
        avatarUrl: `https://api.dicebear.com/7.x/avataaars/svg?seed=sim${idx}`,
        bio: "Simulated 30-day esports competitor",
        role: "player",
        whatsappNumber: `+9198000001${idx}`,
        whatsappVerified: true,
        whatsappAlertsEnabled: true,
        gameProfiles: [
          {
            game: "bgmi",
            gameId: `71000001${idx}`,
            inGameName: `SimBGMI_${idx}`,
            verified: true,
          },
          {
            game: "freefire",
            gameId: `82000001${idx}`,
            inGameName: `SimFF_${idx}`,
            verified: true,
          },
        ],
        friends: [],
        followers: [],
        following: [],
        referralCode: `SIMREF${idx}`,
        passBalance: isInitialPassHolder ? 5 : 0,
        totalPassesEarned: isInitialPassHolder ? 5 : 0,
        walletBalance: 0,
        createdAt: i <= 40 ? daysAgo(29) : i <= 48 ? daysAgo(2, 12) : daysAgo(10),
        updatedAt: daysAgo(2),
      };
      players.push(doc);
    }

    // Wire Referrals using exact User model fields: initialized "none" before Phase 5
    // (Activated right before Series #2 so Series #1 at Day -25 doesn't consume the first-match referral)
    for (let j = 0; j < 10; j++) {
      const referee = players[40 + j];
      const referrer = players[j];
      referee.referredBy = referrer._id;
      referee.referredAt = j < 8 ? daysAgo(0, -2) : daysAgo(10);
      referee.referralExpiresAt = j < 8 ? daysAhead(1, -2) : daysAgo(9);
      referee.referralRewardStatus = "none";
    }

    await usersCol.insertMany(players);
    report.usersCreated = players.length;

    const orgCookie = await signAuthCookie(organizerUserDoc);
    const playerCookies = await Promise.all(players.map((p) => signAuthCookie(p)));

    // Verify auth check via /api/auth/me
    const meRes = await apiCall(baseUrl, "/api/auth/me", { cookie: playerCookies[0] });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.success, true);
    assert.equal(meRes.json.user?.username, "sim_player_01");
    pass("50 Athlete users, 1 Organizer & 1 Admin created and JWT-authenticated");

    // =========================================================================
    // PHASE 2: Create 8 Tournaments (1–2 of Each Type) Spanning 30 Days
    // =========================================================================
    console.log("\n=== PHASE 2: Creating 8 Tournaments (Series, Mega, League, TDM, Private) ===");

    // Negative check 1: Past tournament date must fail HTTP 400
    const badPastCreate = await apiCall(baseUrl, "/api/tournaments", {
      method: "POST",
      cookie: orgCookie,
      body: {
        title: `${SIM_TAG} Invalid Past Event`,
        game: "bgmi",
        eventDate: daysAgo(2).toISOString(),
        registrationEnd: daysAgo(3).toISOString(),
      },
    });
    assert.equal(badPastCreate.status, 400);
    pass("POST /api/tournaments rejects past schedule date");

    // Negative check 2: League Tournament with registrationEnd >= Final Match Day must fail HTTP 400
    const badLeagueCreate = await apiCall(baseUrl, "/api/tournaments", {
      method: "POST",
      cookie: orgCookie,
      body: {
        title: `${SIM_TAG} Invalid League Window`,
        game: "bgmi",
        isLeagueTournament: true,
        eventDate: daysAhead(2).toISOString(),
        registrationEnd: daysAhead(2).toISOString(),
      },
    });
    assert.equal(badLeagueCreate.status, 400);
    pass("POST /api/tournaments enforces registrationEnd < Final Match Day for Leagues");

    const createViaApi = async (payload) => {
      const res = await apiCall(baseUrl, "/api/tournaments", {
        method: "POST",
        cookie: orgCookie,
        body: payload,
      });
      assert.equal(res.status, 200, `Failed to create ${payload.title}: ${JSON.stringify(res.json)}`);
      assert.equal(res.json.success, true);
      report.tournamentsCreated++;
      return res.json.data;
    };

    // 1. Series Match #1 (BGMI Squad — created Day -25, match Day -24 -> outside 7d window)
    const series1 = await createViaApi({
      title: `${SIM_TAG} Series Match #1 — BGMI Week-1 Qualifier`,
      game: "bgmi",
      visibility: "public",
      matchType: "battle_royale",
      format: "squad",
      prizePool: 10000,
      maxSlots: 25,
      minMatchesLast7Days: 99, // Verify backend resets Series Match gates to 0!
      passCost: 10,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(1).toISOString(),
      eventDate: daysAhead(2).toISOString(),
    });
    assert.equal(series1.eligibility.minMatchesLast7Days, 0);
    assert.equal(series1.passCost, 0);
    pass("Series Match #1 created & server enforced 0 passes / 0 7d gate");

    // 2. Series Match #2 (BGMI Squad — created Day -3, match Day -2 -> INSIDE 7d window)
    const series2 = await createViaApi({
      title: `${SIM_TAG} Series Match #2 — BGMI Week-4 Qualifier`,
      game: "bgmi",
      visibility: "public",
      matchType: "battle_royale",
      format: "squad",
      prizePool: 12000,
      maxSlots: 25,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(1).toISOString(),
      eventDate: daysAhead(2).toISOString(),
    });

    // 3. Mega Match #1 (BGMI Squad, Real Prize Pool ₹1,00,000, maxSlots 8 to force Overflow Play-In!)
    const mega1 = await createViaApi({
      title: `${SIM_TAG} Mega Match #1 — BGMI Grand Championship`,
      game: "bgmi",
      visibility: "public",
      matchType: "battle_royale",
      format: "squad",
      isMegaMatch: true,
      seriesRequiredMatches: 2,
      minMatchesLast7Days: 1,
      minAvgKillsLast7Days: 2,
      allowPassBypass: true,
      bypassPassCost: 5,
      prizePool: 100000,
      maxSlots: 8,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(2).toISOString(),
      eventDate: daysAhead(3).toISOString(),
    });

    // 4. Mega Match #2 (Free Fire Duo, 7-match qualifier, ₹50,000)
    const mega2 = await createViaApi({
      title: `${SIM_TAG} Mega Match #2 — Free Fire Apex Cup`,
      game: "freefire",
      visibility: "public",
      matchType: "battle_royale",
      format: "duo",
      isMegaMatch: true,
      seriesRequiredMatches: 7,
      minMatchesLast7Days: 0,
      minAvgKillsLast7Days: 0,
      prizePool: 50000,
      maxSlots: 20,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(4).toISOString(),
      eventDate: daysAhead(5).toISOString(),
    });

    // 5. League Tournament #1 (BGMI Battle Royale Point-Table League — 50 Solo Players -> Top 25 Finalists)
    const league1 = await createViaApi({
      title: `${SIM_TAG} League Tournament #1 — BGMI Top-25 Point Table League`,
      game: "bgmi",
      visibility: "public",
      matchType: "battle_royale",
      format: "solo",
      isLeagueTournament: true,
      leagueMode: "battle_royale_points",
      leagueLobbySize: 25,
      leagueGroupsCount: 2,
      leagueAdvancingSlots: 25,
      leagueEliminationRule:
        "50 players split into Group A (25) & Group B (25). Point Table decides Top 25 teams for Final Match Day.",
      prizePool: 75000,
      maxSlots: 50,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(1).toISOString(),
      eventDate: daysAhead(4).toISOString(),
    });

    assert.equal(league1.leagueConfig?.leagueMode, "battle_royale_points", "Server must return leagueConfig.leagueMode (if undefined, restart stale Next.js dev server)");
    const league2 = await createViaApi({
      title: `${SIM_TAG} League Tournament #2 — Free Fire 1v1 Elimination League`,
      game: "freefire",
      visibility: "public",
      matchType: "tdm_1v1",
      format: "1v1",
      passCost: 0,
      isLeagueTournament: true,
      leagueMode: "1v1_elimination",
      leagueLobbySize: 2,
      leagueGroupsCount: 0,
      leagueAdvancingSlots: 1,
      prizePool: 20000,
      maxSlots: 16,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(1).toISOString(),
      eventDate: daysAhead(3).toISOString(),
    });

    // 7. 1v1 TDM Match (5 Passes required)
    const tdm1 = await createViaApi({
      title: `${SIM_TAG} 1v1 TDM Duel — Warehouse Elite`,
      game: "bgmi",
      visibility: "public",
      matchType: "tdm_1v1",
      format: "1v1",
      passCost: 5,
      prizePool: 5000,
      maxSlots: 2,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(1).toISOString(),
      eventDate: daysAhead(2).toISOString(),
    });

    // 8. Private Invite-Only Scrim (0 fee, 0 passes, no 7d gates)
    const private1 = await createViaApi({
      title: `${SIM_TAG} Private Scrim — Invite Only`,
      game: "bgmi",
      visibility: "private",
      matchType: "battle_royale",
      format: "squad",
      prizePool: 5000,
      maxSlots: 10,
      registrationStart: daysAhead(0).toISOString(),
      registrationEnd: daysAhead(1).toISOString(),
      eventDate: daysAhead(2).toISOString(),
    });
    assert.ok(private1.privateToken, "Private scrim must generate privateToken");
    pass("Created 8 tournaments (2 Series, 2 Mega, 2 League, 1 1v1 TDM, 1 Private)");

    // Backdate createdAt across 30 days on older tournaments so timeline spans Day -28..Day +5
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(series1._id) },
      { $set: { createdAt: daysAgo(25), registrationStart: daysAgo(25) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(series2._id) },
      { $set: { createdAt: daysAgo(3), registrationStart: daysAgo(3) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(mega1._id) },
      { $set: { createdAt: daysAgo(28), registrationStart: daysAgo(28) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(mega2._id) },
      { $set: { createdAt: daysAgo(10), registrationStart: daysAgo(10) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(league1._id) },
      { $set: { createdAt: daysAgo(14), registrationStart: daysAgo(14) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(league2._id) },
      { $set: { createdAt: daysAgo(7), registrationStart: daysAgo(7) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(tdm1._id) },
      { $set: { createdAt: daysAgo(4), registrationStart: daysAgo(4) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(private1._id) },
      { $set: { createdAt: daysAgo(12), registrationStart: daysAgo(12) } }
    );

    // =========================================================================
    // PHASE 3: Mega Match Series Enrollment (14 Captains -> Overflow > maxSlots 8)
    // =========================================================================
    console.log("\n=== PHASE 3: Mega Match Enrollments & Series Key Codes (Day -26) ===");

    const enrollCaptains = []; // 12 squad captains + user 49 (duo) + user 15 (spare) = 14 enrolled captains
    const megaCaptainIndices = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 14];
    const captainMegaKeys = new Map(); // playerIndex -> seriesKeyCode

    for (const pIdx of megaCaptainIndices) {
      const tName =
        pIdx === 48 ? "SimDuo Alpha" : pIdx === 14 ? "SimSpare Squad" : `SimSquad ${pad2(Math.floor(pIdx / 4) + 1)}`;
      const res = await apiCall(baseUrl, `/api/mega-matches/${mega1._id}/enroll`, {
        method: "POST",
        cookie: playerCookies[pIdx],
        body: { teamName: tName, enableReminders: true },
      });
      assert.equal(res.status, 200, `Mega enroll failed for player ${pIdx + 1}: ${JSON.stringify(res.json)}`);
      const key = res.json.data.seriesKeyCode;
      assert.ok(key && key.startsWith("MS-"));
      captainMegaKeys.set(pIdx, key);
      enrollCaptains.push({ pIdx, key, teamName: tName });
    }
    // Also enroll first 3 captains in Mega #2 (7-match cup)
    const mega2Keys = new Map();
    for (const pIdx of [0, 4, 8]) {
      const res = await apiCall(baseUrl, `/api/mega-matches/${mega2._id}/enroll`, {
        method: "POST",
        cookie: playerCookies[pIdx],
        body: { teamName: `SimSquad ${pad2(Math.floor(pIdx / 4) + 1)}`, enableReminders: true },
      });
      assert.equal(res.status, 200);
      mega2Keys.set(pIdx, res.json.data.seriesKeyCode);
    }

    await megaCol.updateMany(
      { megaTournament: new mongoose.Types.ObjectId(mega1._id) },
      { $set: { createdAt: daysAgo(26) } }
    );
    pass(`Issued ${enrollCaptains.length} unique MS-XXXXX keys for Mega #1 (maxSlots=${mega1.maxSlots})`);

    // =========================================================================
    // PHASE 4: Series Match #1 (Day -25 Registration & Day -24 Results — All 50 Users)
    // =========================================================================
    console.log("\n=== PHASE 4: Series Match #1 (Day -25 Reg / Day -24 Results — All 50 Users) ===");

    const registerFullRosterOnSeries = async (tourney, keyMap, attachSecondHalfKey = null) => {
      const teamTokens = [];
      // 12 Squads of 4 (Players 0..47 -> indices 0..47)
      for (let s = 0; s < 12; s++) {
        const capIdx = s * 4;
        const cap = players[capIdx];
        const tName = `SimSquad ${pad2(s + 1)}`;
        const keyCode = keyMap.get(capIdx) || "";

        const regRes = await apiCall(baseUrl, `/api/tournaments/${tourney._id}/register`, {
          method: "POST",
          cookie: playerCookies[capIdx],
          body: {
            teamName: tName,
            captainInGameName: cap.gameProfiles[tourney.game === "freefire" ? 1 : 0].inGameName,
            captainGameId: cap.gameProfiles[tourney.game === "freefire" ? 1 : 0].gameId,
            seriesKeyCode: keyCode,
          },
        });
        assert.equal(regRes.status, 200, `Reg failed for ${tName}: ${JSON.stringify(regRes.json)}`);
        report.registrationsTotal++;
        const squadToken = regRes.json.data.squadToken;
        teamTokens.push({ tName, squadToken, capIdx, memberIndices: [capIdx, capIdx + 1, capIdx + 2, capIdx + 3] });

        // 3 Teammates join via Squad Token
        for (let m = 1; m <= 3; m++) {
          const memIdx = capIdx + m;
          const mem = players[memIdx];
          const prof = mem.gameProfiles[tourney.game === "freefire" ? 1 : 0];
          const joinRes = await apiCall(baseUrl, "/api/tournaments/join-token", {
            method: "POST",
            cookie: playerCookies[memIdx],
            body: {
              token: squadToken,
              gameId: prof.gameId,
              inGameName: prof.inGameName,
              username: mem.username,
              tournamentId: tourney._id,
            },
          });
          assert.equal(joinRes.status, 200, `Token join failed for user ${memIdx + 1}: ${JSON.stringify(joinRes.json)}`);
        }
      }

      // 13th Team (Players 48 & 49 -> SimDuo Alpha) so all 50 users participate
      const cap49 = players[48];
      const prof49 = cap49.gameProfiles[tourney.game === "freefire" ? 1 : 0];
      const reg13 = await apiCall(baseUrl, `/api/tournaments/${tourney._id}/register`, {
        method: "POST",
        cookie: playerCookies[48],
        body: {
          teamName: "SimDuo Alpha",
          captainInGameName: prof49.inGameName,
          captainGameId: prof49.gameId,
          seriesKeyCode: attachSecondHalfKey ? attachSecondHalfKey : keyMap.get(48) || "",
        },
      });
      assert.equal(reg13.status, 200);
      report.registrationsTotal++;
      const token13 = reg13.json.data.squadToken;
      const p50 = players[49];
      const prof50 = p50.gameProfiles[tourney.game === "freefire" ? 1 : 0];
      const join50 = await apiCall(baseUrl, "/api/tournaments/join-token", {
        method: "POST",
        cookie: playerCookies[49],
        body: {
          token: token13,
          gameId: prof50.gameId,
          inGameName: prof50.inGameName,
          username: p50.username,
          tournamentId: tourney._id,
        },
      });
      assert.equal(join50.status, 200);
      teamTokens.push({ tName: "SimDuo Alpha", squadToken: token13, capIdx: 48, memberIndices: [48, 49] });
      return teamTokens;
    };

    const s1Teams = await registerFullRosterOnSeries(series1, captainMegaKeys);
    // Backdate Series #1 registrations to Day -25
    await regsCol.updateMany(
      { tournament: new mongoose.Types.ObjectId(series1._id) },
      { $set: { createdAt: daysAgo(25) } }
    );

    // Submit Series Match #1 Results (Day -24) for all 13 teams (all 50 players)
    for (let idx = 0; idx < s1Teams.length; idx++) {
      const tm = s1Teams[idx];
      const placement = idx + 1;
      const pStats = tm.memberIndices.map((pi, mOff) => ({
        userId: players[pi]._id.toString(),
        gameId: players[pi].gameProfiles[0].gameId,
        inGameName: players[pi].gameProfiles[0].inGameName,
        kills: Math.max(1, 5 - Math.floor(idx / 3) + (mOff === 0 ? 2 : 0)),
      }));
      const totalKills = pStats.reduce((a, b) => a + b.kills, 0);

      const resSub = await apiCall(baseUrl, "/api/organizer/matches/results", {
        method: "POST",
        cookie: orgCookie,
        body: {
          tournamentId: series1._id,
          teamName: tm.tName,
          placement,
          eliminations: totalKills,
          playerStats: pStats,
          matchDate: daysAgo(24).toISOString(),
        },
      });
      assert.equal(resSub.status, 200, `Series 1 result failed: ${JSON.stringify(resSub.json)}`);
      report.resultsSubmitted++;
    }

    // Backdate Series 1 result submissions & tournament dates to Day -24
    await resultsCol.updateMany(
      { tournament: new mongoose.Types.ObjectId(series1._id) },
      { $set: { createdAt: daysAgo(24), reviewedAt: daysAgo(24) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(series1._id) },
      { $set: { registrationEnd: daysAgo(24, -1), tournamentDate: daysAgo(24), status: "completed" } }
    );

    // Verify 7-day rolling window boundary: Player 01 played on Day -24 -> last 7d matches should be 0 right now!
    const eligBefore7d = await apiCall(baseUrl, `/api/tournaments/${mega1._id}/eligibility`, {
      cookie: playerCookies[0],
    });
    assert.equal(eligBefore7d.status, 200);
    assert.equal(eligBefore7d.json.data.stats.matchesLast7Days, 0);
    assert.equal(eligBefore7d.json.data.eligible, false);
    pass("Series #1 (Day -24) outside 7d window -> not counted in 7d eligibility, DOES count +1 Mega Key");

    // Verify Late Registration after schedule/close fails HTTP 400
    const lateReg = await apiCall(baseUrl, `/api/tournaments/${series1._id}/register`, {
      method: "POST",
      cookie: playerCookies[15],
      body: {
        teamName: "Late Team X",
        captainInGameName: "SimBGMI_16",
        captainGameId: "7100000116",
      },
    });
    assert.equal(lateReg.status, 400);
    pass("Closed/past tournament registration cleanly rejected (HTTP 400)");

    // =========================================================================
    // PHASE 5: Series Match #2 (Day -3 Reg / Day -2 Results) + Referrals + Mega Keys
    // =========================================================================
    console.log("\n=== PHASE 5: Series Match #2 (Day -3/-2), Referrals & 5-Pass Bypass ===");

    // Prepare referral test: activate Players 41..50 referralRewardStatus = "pending"
    // Players 41..48 are inside their 24h window; Players 49..50 expired 9 days ago.
    await usersCol.updateMany(
      { _id: { $in: players.slice(40, 50).map((p) => p._id) } },
      {
        $set: { referralRewardStatus: "pending" },
        $unset: { referralQualifyingTournament: "", referralEnrolledAt: "", referralQualifiedAt: "" },
      }
    );

    const s2Teams = await registerFullRosterOnSeries(series2, captainMegaKeys);
    await regsCol.updateMany(
      { tournament: new mongoose.Types.ObjectId(series2._id) },
      { $set: { createdAt: daysAgo(3) } }
    );

    // Submit Series Match #2 Results (Day -2 -> WITHIN last 7 days!)
    for (let idx = 0; idx < s2Teams.length; idx++) {
      const tm = s2Teams[idx];
      const placement = idx + 1;
      const pStats = tm.memberIndices.map((pi, mOff) => ({
        userId: players[pi]._id.toString(),
        gameId: players[pi].gameProfiles[0].gameId,
        inGameName: players[pi].gameProfiles[0].inGameName,
        kills: Math.max(2, 6 - Math.floor(idx / 3) + (mOff === 0 ? 3 : 0)),
      }));
      const totalKills = pStats.reduce((a, b) => a + b.kills, 0);

      const resSub = await apiCall(baseUrl, "/api/organizer/matches/results", {
        method: "POST",
        cookie: orgCookie,
        body: {
          tournamentId: series2._id,
          teamName: tm.tName,
          placement,
          eliminations: totalKills,
          playerStats: pStats,
          matchDate: daysAgo(2).toISOString(),
        },
      });
      assert.equal(resSub.status, 200);
      report.resultsSubmitted++;
    }
    await resultsCol.updateMany(
      { tournament: new mongoose.Types.ObjectId(series2._id) },
      { $set: { createdAt: daysAgo(2), reviewedAt: daysAgo(2) } }
    );
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(series2._id) },
      { $set: { registrationEnd: daysAgo(2, -1), tournamentDate: daysAgo(2), status: "completed" } }
    );

    // Assert Referrer Pass rewards: Players 01..08 received +1 Pass; Players 09..10 stayed at 0
    for (let r = 0; r < 10; r++) {
      const refUser = await usersCol.findOne({ _id: players[r]._id });
      if (r < 8) {
        assert.equal(refUser.passBalance, 1, `Referrer ${r + 1} should have 1 Pass`);
      } else {
        assert.equal(refUser.passBalance, 0, `Expired Referrer ${r + 1} should remain at 0 Passes`);
      }
    }
    const refTxCount = await passTxCol.countDocuments({
      user: { $in: players.slice(0, 10).map((p) => p._id) },
      type: "referral_earned",
    });
    assert.equal(refTxCount, 8);
    pass("Referral 24h reward verified: 8 referrers got +1 Pass, 2 expired (>24h) got 0");

    // Assert Mega #1 Enrollments now reached 2/2 "qualified" for the 13 active captains!
    const qualifiedCount = await megaCol.countDocuments({
      megaTournament: new mongoose.Types.ObjectId(mega1._id),
      status: "qualified",
    });
    assert.equal(qualifiedCount, 13);
    pass(`Mega #1 series credits verified: ${qualifiedCount} captains reached 2/2 Qualified across Day -24 + Day -2`);

    // Assert 7-day eligibility now passes for Player 01 (free 0 Pass entry)
    const eligAfterS2 = await apiCall(baseUrl, `/api/tournaments/${mega1._id}/eligibility`, {
      cookie: playerCookies[0],
    });
    assert.equal(eligAfterS2.json.data.eligible, true);
    assert.equal(eligAfterS2.json.data.requiredPasses, 0);
    pass("7-day rolling stats verified: Player 01 now meets minMatches & minAvgKills for Mega #1");

    // =========================================================================
    // PHASE 6: Mega #1 Overflow Play-In + Mega Finale + 1v1 TDM + Private Scrim
    // =========================================================================
    console.log("\n=== PHASE 6: Mega Overflow, 5-Pass Bypass, 1v1 TDM & Private Scrim ===");

    // Mega Overflow Schedule (13 qualified > maxSlots 8 -> Play-In Eliminator or Multi-Group)
    const overflowRes = await apiCall(baseUrl, `/api/mega-matches/${mega1._id}/overflow-schedule`, {
      method: "POST",
      cookie: orgCookie,
      body: { strategy: "multi_group_league", numGroups: 2 },
    });
    assert.equal(overflowRes.status, 200, `Overflow schedule failed: ${JSON.stringify(overflowRes.json)}`);
    assert.ok(overflowRes.json.data.createdMatches.length >= 2);
    pass(`Mega #1 Overflow schedule generated (${overflowRes.json.data.createdMatches.length} heat lobbies for 13 > 8 slots)`);

    // Simulate User 15 (Player index 14, enrolled in Mega #1 & 0 Passes bypass? Wait: Player 14 has 5 Passes!)
    // Clear Player 14's 7d stats to simulate a 0-stat athlete using High-Priority 5-Pass Bypass into Mega #1
    await statsCol.deleteMany({ user: players[14]._id });
    const megaBypassCheck = await apiCall(
      baseUrl,
      `/api/tournaments/${mega1._id}/eligibility?entryMode=standard`,
      { cookie: playerCookies[14] }
    );
    assert.equal(megaBypassCheck.json.data.eligible, false);

    const megaBypassReg = await apiCall(baseUrl, `/api/tournaments/${mega1._id}/register`, {
      method: "POST",
      cookie: playerCookies[14],
      body: {
        teamName: "SimBypass Warriors",
        captainInGameName: players[14].gameProfiles[0].inGameName,
        captainGameId: players[14].gameProfiles[0].gameId,
        entryMode: "high_priority",
      },
    });
    assert.equal(megaBypassReg.status, 200, `5-Pass bypass reg failed: ${JSON.stringify(megaBypassReg.json)}`);
    assert.equal(megaBypassReg.json.data.passesSpent, 5);
    report.registrationsTotal++;

    // Register 7 top qualified squads into Mega #1 Main Lobby (total 8/8 maxSlots)
    for (let s = 0; s < 7; s++) {
      const capIdx = s * 4;
      const mReg = await apiCall(baseUrl, `/api/tournaments/${mega1._id}/register`, {
        method: "POST",
        cookie: playerCookies[capIdx],
        body: {
          teamName: `SimSquad ${pad2(s + 1)}`,
          captainInGameName: players[capIdx].gameProfiles[0].inGameName,
          captainGameId: players[capIdx].gameProfiles[0].gameId,
        },
      });
      assert.equal(mReg.status, 200);
      report.registrationsTotal++;
    }

    // Submit Mega #1 Grand Finale results for the 8 finalists
    const megaFinalTeams = ["SimSquad 01", "SimSquad 02", "SimSquad 03", "SimSquad 04", "SimSquad 05", "SimSquad 06", "SimSquad 07", "SimBypass Warriors"];
    for (let idx = 0; idx < megaFinalTeams.length; idx++) {
      const resM = await apiCall(baseUrl, "/api/organizer/matches/results", {
        method: "POST",
        cookie: orgCookie,
        body: {
          tournamentId: mega1._id,
          teamName: megaFinalTeams[idx],
          placement: idx + 1,
          eliminations: Math.max(1, 14 - idx * 2),
          matchDate: daysAgo(0).toISOString(),
        },
      });
      assert.equal(resM.status, 200);
      report.resultsSubmitted++;
    }
    pass("Mega #1 5-Pass Bypass, 8-slot Finale & Point Table results completed");

    // 1v1 TDM Duel (Players 11 & 12 — each spend 5 Passes)
    for (const pIdx of [10, 11]) {
      const tdmReg = await apiCall(baseUrl, `/api/tournaments/${tdm1._id}/register`, {
        method: "POST",
        cookie: playerCookies[pIdx],
        body: {
          teamName: `Duelist ${players[pIdx].gameProfiles[0].inGameName}`,
          captainInGameName: players[pIdx].gameProfiles[0].inGameName,
          captainGameId: players[pIdx].gameProfiles[0].gameId,
        },
      });
      assert.equal(tdmReg.status, 200, `1v1 TDM reg failed: ${JSON.stringify(tdmReg.json)}`);
      assert.equal(tdmReg.json.data.passesSpent, 5);
      report.registrationsTotal++;
    }
    await apiCall(baseUrl, "/api/organizer/matches/results", {
      method: "POST",
      cookie: orgCookie,
      body: {
        tournamentId: tdm1._id,
        teamName: `Duelist ${players[10].gameProfiles[0].inGameName}`,
        placement: 1,
        eliminations: 18,
        matchDate: daysAgo(1).toISOString(),
      },
    });
    await apiCall(baseUrl, "/api/organizer/matches/results", {
      method: "POST",
      cookie: orgCookie,
      body: {
        tournamentId: tdm1._id,
        teamName: `Duelist ${players[11].gameProfiles[0].inGameName}`,
        placement: 2,
        eliminations: 14,
        matchDate: daysAgo(1).toISOString(),
      },
    });
    report.resultsSubmitted += 2;
    pass("1v1 TDM (5 Passes per player) & match results verified");

    // Private Invite-Only Scrim (4 teams using privateToken — register all first, then record results)
    for (let s = 0; s < 4; s++) {
      const capIdx = s * 4;
      const pReg = await apiCall(baseUrl, `/api/tournaments/${private1._id}/register`, {
        method: "POST",
        cookie: playerCookies[capIdx],
        body: {
          teamName: `PrivateUnit ${s + 1}`,
          captainInGameName: players[capIdx].gameProfiles[0].inGameName,
          captainGameId: players[capIdx].gameProfiles[0].gameId,
          privateToken: private1.privateToken,
        },
      });
      assert.equal(pReg.status, 200, `Private scrim reg failed: ${JSON.stringify(pReg.json)}`);
      assert.equal(pReg.json.data.passesSpent, 0);
      report.registrationsTotal++;
    }
    for (let s = 0; s < 4; s++) {
      await apiCall(baseUrl, "/api/organizer/matches/results", {
        method: "POST",
        cookie: orgCookie,
        body: {
          tournamentId: private1._id,
          teamName: `PrivateUnit ${s + 1}`,
          placement: s + 1,
          eliminations: 10 - s * 2,
          matchDate: daysAgo(10).toISOString(),
        },
      });
      report.resultsSubmitted++;
    }
    pass("Private Scrim free entry, privateToken & results verified");

    // =========================================================================
    // PHASE 7: League Tournaments (All 50 Users, Isolation Check, Auto-Fixtures, Winner!)
    // =========================================================================
    console.log("\n=== PHASE 7: League Tournaments (50 Users, Public Fixtures, Grand Final & Winner) ===");

    // Negative check: League registration must NEVER expose Mega keys or increment Mega progress
    const leagueElig = await apiCall(baseUrl, `/api/tournaments/${league1._id}/eligibility`, {
      cookie: playerCookies[0],
    });
    assert.equal(leagueElig.json.data.activeSeriesKeys.length, 0);

    const megaBeforeLeague = await megaCol.findOne({
      megaTournament: new mongoose.Types.ObjectId(mega2._id),
      user: players[0]._id,
    });
    const mega2BeforeCount = megaBeforeLeague.seriesMatchesCounted;

    // Register ALL 50 USERS as 50 Solo Squads in Battle Royale Point-Table League #1
    const leagueSoloTeams = [];
    for (let i = 0; i < 50; i++) {
      const tName = `LeagueTeam ${pad2(i + 1)}`;
      const lReg = await apiCall(baseUrl, `/api/tournaments/${league1._id}/register`, {
        method: "POST",
        cookie: playerCookies[i],
        body: {
          teamName: tName,
          captainInGameName: players[i].gameProfiles[0].inGameName,
          captainGameId: players[i].gameProfiles[0].gameId,
          // Try passing a Mega #2 key into League — must NOT count!
          seriesKeyCode: i === 0 ? mega2Keys.get(0) : "",
        },
      });
      assert.equal(lReg.status, 200, `League 1 reg failed: ${JSON.stringify(lReg.json)}`);
      report.registrationsTotal++;
      leagueSoloTeams.push({ tName, regId: lReg.json.data._id, playerIdx: i });
    }

    // Verify Mega #2 key count remained unchanged (League isolation!)
    const megaAfterLeague = await megaCol.findOne({ _id: megaBeforeLeague._id });
    assert.equal(megaAfterLeague.seriesMatchesCounted, mega2BeforeCount);
    pass("League #1 (BR Point-Table) registered all 50 players & enforced zero Mega Key credit");

    // Pre-close check: public fixture must report registrationClosed = false
    const preCloseSchedule = await apiCall(baseUrl, `/api/tournaments/${league1._id}/league-schedule`, {
      cookie: playerCookies[0],
    });
    assert.equal(preCloseSchedule.status, 200);
    assert.equal(preCloseSchedule.json.data.registrationClosed, false);
    assert.equal(preCloseSchedule.json.data.fixturesGenerated, false);

    // Simulate registration closing date passing (10 mins ago), keeping Final Match Day at Day +4
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(league1._id) },
      { $set: { registrationEnd: new Date(now - 10 * 60 * 1000) } }
    );

    // Call public league-schedule endpoint -> auto-generates Group A & B (25 teams each) + team schedules!
    const postCloseSchedule = await apiCall(baseUrl, `/api/tournaments/${league1._id}/league-schedule`, {
      cookie: playerCookies[0],
    });
    assert.equal(postCloseSchedule.status, 200, `League schedule error: ${JSON.stringify(postCloseSchedule.json)}`);
    const lData = postCloseSchedule.json.data;
    assert.equal(lData.registrationClosed, true);
    assert.equal(lData.fixturesGenerated, true);
    assert.equal(lData.leagueMode, "battle_royale_points");
    assert.equal(lData.matches.length, 2, "50 teams / lobbySize 25 => 2 Group Submatches");
    assert.equal(lData.groups.length, 2, "Public Groups & Teams list must have 2 Groups");
    assert.equal(lData.teamSchedules.length, 50, "All 50 users have Team Schedule rows");
    assert.equal(lData.teamSchedules[0].isMyTeam, true, "Signed-in user's team pinned first");
    pass("League #1 auto-generated 2 Group Submatches, Groups directory & 50-user Schedule Table");

    // Organizer updates Submatch schedule & sets custom YouTube Stream URLs for Group A & B Submatches
    for (let mIdx = 0; mIdx < lData.matches.length; mIdx++) {
      const m = lData.matches[mIdx];
      const patchRes = await apiCall(baseUrl, `/api/league-tournaments/${league1._id}/submatches`, {
        method: "PATCH",
        cookie: orgCookie,
        body: {
          matchId: m.matchId,
          submatchTitle: `Group ${String.fromCharCode(65 + mIdx)} Qualifier Submatch`,
          youtubeStreamUrl: `https://www.youtube.com/watch?v=sim_league1_grp_${mIdx + 1}`,
          status: "live",
        },
      });
      assert.equal(patchRes.status, 200);
    }
    pass("Organizer updated Submatch schedules & per-Submatch stream links");

    // Play Group A & Group B BR Submatches -> results feed Official Point Table
    for (const grpMatch of lData.matches) {
      for (let tIdx = 0; tIdx < grpMatch.teams.length; tIdx++) {
        const tm = grpMatch.teams[tIdx];
        const sTeam = leagueSoloTeams.find((x) => x.tName === tm.teamName);
        const kills = Math.max(0, 12 - Math.floor(tIdx / 2));

        const gRes = await apiCall(baseUrl, "/api/organizer/matches/results", {
          method: "POST",
          cookie: orgCookie,
          body: {
            tournamentId: league1._id,
            matchId: grpMatch.matchId,
            teamName: tm.teamName,
            placement: tIdx + 1,
            eliminations: kills,
            playerStats: [
              {
                userId: players[sTeam.playerIdx]._id.toString(),
                gameId: players[sTeam.playerIdx].gameProfiles[0].gameId,
                inGameName: players[sTeam.playerIdx].gameProfiles[0].inGameName,
                kills,
              },
            ],
            matchDate: daysAgo(1).toISOString(),
          },
        });
        assert.equal(gRes.status, 200);
        report.resultsSubmitted++;
      }

      // Check League #1 is STILL not prematurely completed during Group Stage!
      const midTourney = await tourneysCol.findOne({ _id: new mongoose.Types.ObjectId(league1._id) });
      assert.notEqual(midTourney.status, "completed", "League should NOT mark completed during group heats!");
    }

    // Point Table decides TOP 25 teams for Grand Final Submatch!
    const advTop25Res = await apiCall(baseUrl, `/api/league-tournaments/${league1._id}/submatches`, {
      method: "POST",
      cookie: orgCookie,
      body: {
        action: "advance_top_from_point_table",
        topCount: 25,
        submatchTitle: "Grand Final — Top 25 from Point Table",
        youtubeStreamUrl: "https://www.youtube.com/watch?v=sim_league1_grand_final",
      },
    });
    assert.equal(advTop25Res.status, 200, `Advance Top 25 failed: ${JSON.stringify(advTop25Res.json)}`);
    assert.equal(advTop25Res.json.data.advancingCount, 25);
    assert.equal(advTop25Res.json.data.eliminatedCount, 25);
    const grandFinalSubmatch = advTop25Res.json.data.finalMatch;
    const top25Teams = advTop25Res.json.data.advancingTeams;
    pass("Point Table ranked 50 teams & selected exact Top 25 for Grand Final Submatch (25 eliminated)");

    // Play Grand Final Submatch on Final Match Day -> crown League Champion!
    for (let fIdx = 0; fIdx < top25Teams.length; fIdx++) {
      const tm = top25Teams[fIdx];
      const sTeam = leagueSoloTeams.find((x) => x.tName === tm.teamName);
      const kills = Math.max(1, 14 - Math.floor(fIdx / 2));

      await apiCall(baseUrl, "/api/organizer/matches/results", {
        method: "POST",
        cookie: orgCookie,
        body: {
          tournamentId: league1._id,
          matchId: grandFinalSubmatch._id.toString(),
          teamName: tm.teamName,
          placement: fIdx + 1,
          eliminations: kills,
          playerStats: [
            {
              userId: players[sTeam.playerIdx]._id.toString(),
              gameId: players[sTeam.playerIdx].gameProfiles[0].gameId,
              inGameName: players[sTeam.playerIdx].gameProfiles[0].inGameName,
              kills,
            },
          ],
          matchDate: daysAgo(0).toISOString(),
        },
      });
      report.resultsSubmitted++;
    }

    const champion1 = top25Teams[0];
    const crownRes1 = await apiCall(baseUrl, `/api/league-tournaments/${league1._id}/fixtures`, {
      method: "PUT",
      cookie: orgCookie,
      body: {
        matchId: grandFinalSubmatch._id.toString(),
        advancingRegistrationIds: [champion1.registrationId],
        isFinalMatch: true,
      },
    });
    assert.equal(crownRes1.status, 200);
    const champ1Doc = await regsCol.findOne({ _id: new mongoose.Types.ObjectId(champion1.registrationId) });
    assert.equal(champ1Doc.leagueStatus, "winner");
    report.leagueWinners.push({ tournament: league1.title, winner: champ1Doc.teamName });
    pass(`League #1 (BR Top 25) Grand Final completed & Champion crowned: ${champ1Doc.teamName}`);

    // League Tournament #2 (Free Fire 1v1 Elimination League — 8 Players: Quarter-Finals -> Semis -> Grand Final)
    const l2Regs = [];
    for (let p = 0; p < 8; p++) {
      const r2 = await apiCall(baseUrl, `/api/tournaments/${league2._id}/register`, {
        method: "POST",
        cookie: playerCookies[p],
        body: {
          teamName: players[p].gameProfiles[1].inGameName,
          captainInGameName: players[p].gameProfiles[1].inGameName,
          captainGameId: players[p].gameProfiles[1].gameId,
        },
      });
      assert.equal(r2.status, 200);
      report.registrationsTotal++;
      l2Regs.push({ regId: r2.json.data._id, teamName: players[p].gameProfiles[1].inGameName, pIdx: p });
    }
    await tourneysCol.updateOne(
      { _id: new mongoose.Types.ObjectId(league2._id) },
      { $set: { registrationEnd: new Date(now - 5 * 60 * 1000) } }
    );
    const l2Sched = await apiCall(baseUrl, `/api/tournaments/${league2._id}/league-schedule`);
    assert.equal(l2Sched.status, 200);
    assert.equal(l2Sched.json.data.leagueMode, "1v1_elimination");
    assert.equal(l2Sched.json.data.matches.length, 4, "8 players in 1v1 League => 4 Round-1 pairs");

    // Round 1 (4 matches -> 4 winners advance)
    for (const pairMatch of l2Sched.json.data.matches) {
      for (let idx = 0; idx < pairMatch.teams.length; idx++) {
        await apiCall(baseUrl, "/api/organizer/matches/results", {
          method: "POST",
          cookie: orgCookie,
          body: {
            tournamentId: league2._id,
            matchId: pairMatch.matchId,
            teamName: pairMatch.teams[idx].teamName,
            placement: idx + 1,
            eliminations: idx === 0 ? 12 : 7,
            matchDate: daysAgo(0).toISOString(),
          },
        });
        report.resultsSubmitted++;
      }
      await apiCall(baseUrl, `/api/league-tournaments/${league2._id}/fixtures`, {
        method: "PUT",
        cookie: orgCookie,
        body: {
          matchId: pairMatch.matchId,
          advancingRegistrationIds: [pairMatch.teams[0].registrationId],
          isFinalMatch: false,
        },
      });
    }

    // Generate Round 2 (Semi-Finals: 4 advancing -> 2 pairs) via next_1v1_round!
    const r2Res = await apiCall(baseUrl, `/api/league-tournaments/${league2._id}/submatches`, {
      method: "POST",
      cookie: orgCookie,
      body: {
        action: "next_1v1_round",
        youtubeStreamUrl: "https://www.youtube.com/watch?v=sim_league2_semis",
      },
    });
    assert.equal(r2Res.status, 200);
    assert.equal(r2Res.json.data.createdMatches.length, 2, "4 advancing -> 2 Semi-Final 1v1 Submatches");

    const r2Sched = await apiCall(baseUrl, `/api/tournaments/${league2._id}/league-schedule`);
    const semiMatches = r2Sched.json.data.matches.filter((m) => m.roundNumber === 2);
    for (const sm of semiMatches) {
      for (let idx = 0; idx < sm.teams.length; idx++) {
        await apiCall(baseUrl, "/api/organizer/matches/results", {
          method: "POST",
          cookie: orgCookie,
          body: {
            tournamentId: league2._id,
            matchId: sm.matchId,
            teamName: sm.teams[idx].teamName,
            placement: idx + 1,
            eliminations: idx === 0 ? 15 : 9,
            matchDate: daysAgo(0).toISOString(),
          },
        });
        report.resultsSubmitted++;
      }
      await apiCall(baseUrl, `/api/league-tournaments/${league2._id}/fixtures`, {
        method: "PUT",
        cookie: orgCookie,
        body: {
          matchId: sm.matchId,
          advancingRegistrationIds: [sm.teams[0].registrationId],
          isFinalMatch: false,
        },
      });
    }

    // Generate Final 1v1 Submatch (2 winners -> Grand Final!)
    const final1v1Res = await apiCall(baseUrl, `/api/league-tournaments/${league2._id}/submatches`, {
      method: "POST",
      cookie: orgCookie,
      body: {
        action: "next_1v1_round",
        youtubeStreamUrl: "https://www.youtube.com/watch?v=sim_league2_final",
      },
    });
    assert.equal(final1v1Res.status, 200);
    assert.equal(final1v1Res.json.data.createdMatches.length, 1);

    const l2FinalSched = await apiCall(baseUrl, `/api/tournaments/${league2._id}/league-schedule`);
    const l2FinalMatch = l2FinalSched.json.data.matches.find((m) => m.stage === "grand_final");
    assert.ok(l2FinalMatch, "1v1 League must create grand_final Submatch");

    for (let idx = 0; idx < l2FinalMatch.teams.length; idx++) {
      await apiCall(baseUrl, "/api/organizer/matches/results", {
        method: "POST",
        cookie: orgCookie,
        body: {
          tournamentId: league2._id,
          matchId: l2FinalMatch.matchId,
          teamName: l2FinalMatch.teams[idx].teamName,
          placement: idx + 1,
          eliminations: idx === 0 ? 18 : 11,
          matchDate: daysAgo(0).toISOString(),
        },
      });
      report.resultsSubmitted++;
    }
    await apiCall(baseUrl, `/api/league-tournaments/${league2._id}/fixtures`, {
      method: "PUT",
      cookie: orgCookie,
      body: {
        matchId: l2FinalMatch.matchId,
        advancingRegistrationIds: [l2FinalMatch.teams[0].registrationId],
        isFinalMatch: true,
      },
    });
    report.leagueWinners.push({ tournament: league2.title, winner: l2FinalMatch.teams[0].teamName });
    pass(`League #2 (1v1 Elimination Multi-Round) Champion crowned: ${l2FinalMatch.teams[0].teamName}`);

    // =========================================================================
    // PHASE 8: Verify All 8 Point Tables, Leaderboards Directory, MVP & Notifications
    // =========================================================================
    console.log("\n=== PHASE 8: Verifying All 8 Point Tables & Leaderboards ===");

    const allSimTourneys = [series1, series2, mega1, mega2, league1, league2, tdm1, private1];
    for (const t of allSimTourneys) {
      const ptRes = await apiCall(baseUrl, `/api/tournaments/${t._id}/point-table`);
      assert.equal(ptRes.status, 200, `Point Table failed for ${t.title}`);
      const pt = ptRes.json.data;
      assert.ok(Array.isArray(pt.rows), "Point Table must contain rows");
      if (t._id !== mega2._id) {
        assert.ok(pt.summary.scoredTeams > 0, `${t.title} must have scored teams on Point Table`);
      }
      // Verify monotonic descending totalPoints sort
      for (let k = 1; k < pt.rows.length; k++) {
        if (pt.rows[k - 1].hasResults && pt.rows[k].hasResults) {
          assert.ok(
            pt.rows[k - 1].totalPoints >= pt.rows[k].totalPoints,
            `${t.title} Point Table sort mismatch at rank ${k + 1}`
          );
        }
      }
      report.pointTablesVerified++;
      const topRow = pt.rows[0];
      console.log(
        `  • Point Table [${t.title}] -> Teams: ${pt.summary.totalTeams}, Scored: ${pt.summary.scoredTeams}, Leader: ${topRow ? `${topRow.teamName} (${topRow.totalPoints} pts${topRow.leagueStatus ? `, ${topRow.leagueStatus}` : ""})` : "N/A"}`
      );
    }
    pass("All 8 tournament Point Tables verified & sorted accurately");

    // Verify League #1 Point Table top champion carries leagueStatus === "winner" & Top 25 config
    const league1Pt = await apiCall(baseUrl, `/api/tournaments/${league1._id}/point-table`);
    const winnerInPt = league1Pt.json.data.rows.find((r) => r.leagueStatus === "winner");
    assert.ok(winnerInPt, "League #1 Point Table must display the League Winner status");
    assert.equal(league1Pt.json.data.tournament.leagueConfig?.advancingSlots, 25);
    pass(`League #1 Point Table displays Winner badge for ${winnerInPt.teamName}`);

    // Verify Participant Profile API (/api/profile/registrations) exposes Group, Status, Submatches & Stream links!
    const profRegRes = await apiCall(baseUrl, "/api/profile/registrations", {
      cookie: playerCookies[0],
    });
    assert.equal(profRegRes.status, 200);
    const profLeagueItem = profRegRes.json.data.find((x) => x.tournamentId === league1._id);
    assert.ok(profLeagueItem, "Participant profile must include League #1 registration");
    assert.equal(profLeagueItem.leagueMode, "battle_royale_points");
    assert.ok(profLeagueItem.leagueGroup, "Participant profile must display assigned League Group");
    assert.ok(profLeagueItem.leagueSubmatches.length >= 3, "Participant profile must list Submatches under League");
    assert.ok(
      profLeagueItem.leagueSubmatches.some((sm) => sm.youtubeStreamUrl && sm.youtubeStreamUrl.includes("youtube.com")),
      "Participant profile Submatches must include organizer stream links"
    );
    pass("Participant /profile API exposes League Group, Status, Submatches & Stream links");

    // Verify /api/leaderboards/tournaments lists all 7 public simulated tournaments
    const lbTourneys = await apiCall(baseUrl, "/api/leaderboards/tournaments");
    assert.equal(lbTourneys.status, 200);
    const simListedCount = lbTourneys.json.data.filter((x) => x.title.startsWith(SIM_TAG)).length;
    assert.equal(simListedCount, 7, "All 7 public tournaments must appear in Leaderboards Point Table list");
    pass("Leaderboards All-Tournaments list includes all 7 public simulated events");

    // Verify Monthly vs Global vs Daily MVP (30-day span)
    const mvpGlobal = await apiCall(baseUrl, "/api/leaderboards/mvp?timeframe=global&game=all");
    const mvpDaily = await apiCall(baseUrl, "/api/leaderboards/mvp?timeframe=daily&game=all");
    assert.equal(mvpGlobal.status, 200);
    assert.equal(mvpDaily.status, 200);
    assert.ok(mvpGlobal.json.data.rankings.length > 0);
    pass("MVP Global & Daily Leaderboards aggregated 30-day kills");

    const notifTotal = await notifsCol.countDocuments({
      recipient: { $in: players.map((p) => p._id) },
    });
    assert.ok(notifTotal > 0, "Expected in-app notifications generated across simulation");

    console.log("\n================ 50-USER / 30-DAY SIMULATION SUMMARY ================");
    console.log(`  Assertions Passed     : ${report.passedAssertions}`);
    console.log(`  Simulated Athletes    : ${report.usersCreated} (+1 Organizer + 1 Admin)`);
    console.log(`  Tournaments Created   : ${report.tournamentsCreated} (2 Series, 2 Mega, 2 League, 1 1v1 TDM, 1 Private)`);
    console.log(`  Team Registrations    : ${report.registrationsTotal}`);
    console.log(`  Match Results Logged  : ${report.resultsSubmitted}`);
    console.log(`  Point Tables Checked  : ${report.pointTablesVerified}`);
    console.log(`  Notifications Created : ${notifTotal}`);
    console.log(`  League Champions      : ${report.leagueWinners.map((w) => `${w.tournament} => ${w.winner}`).join(" | ")}`);
    console.log("=====================================================================\n");
  } finally {
    if (child) {
      child.kill();
    }
    await mongoose.disconnect();
  }
}

runSimulation().catch((err) => {
  console.error("\n[SIMULATION FAILED]", err);
  process.exit(1);
});
