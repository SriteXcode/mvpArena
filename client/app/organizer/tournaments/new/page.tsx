"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  Trophy, 
  Upload, 
  Calendar, 
  CreditCard, 
  Check, 
  ArrowRight, 
  ArrowLeft,
  Flame,
  FileImage,
  Link as LinkIcon,
  Loader2,
  Video,
  Plus,
  Trash2
} from "lucide-react";
import ImageDropzone from "@/components/ImageDropzone";

function toLocalDateTimeInput(offsetMs: number): string {
  const d = new Date(Date.now() + offsetMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function NewTournamentWizardPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [game, setGame] = useState<"bgmi" | "freefire">("bgmi");
  const [matchType, setMatchType] = useState<"battle_royale" | "tdm_1v1" | "tdm_4v4">("battle_royale");
  const [format, setFormat] = useState<"1v1" | "solo" | "duo" | "squad">("squad");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [bannerUrl, setBannerUrl] = useState(
    "https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&auto=format&fit=crop&q=80"
  );
  const [youtubeStreamUrl, setYoutubeStreamUrl] = useState("");
  const [minMatchesLast7Days, setMinMatchesLast7Days] = useState(0);
  const [minAvgKillsLast7Days, setMinAvgKillsLast7Days] = useState(0);
  const [passCost, setPassCost] = useState(0);
  const [allowPassBypass, setAllowPassBypass] = useState(true);
  const [isMegaMatch, setIsMegaMatch] = useState(false);
  const [seriesRequiredMatches, setSeriesRequiredMatches] = useState(7);
  const [isLeagueTournament, setIsLeagueTournament] = useState(false);
  const [leagueMode, setLeagueMode] = useState<"1v1_elimination" | "battle_royale_points">("battle_royale_points");
  const [leagueLobbySize, setLeagueLobbySize] = useState(25);
  const [leagueGroupsCount, setLeagueGroupsCount] = useState(0);
  const [leagueAdvancingSlots, setLeagueAdvancingSlots] = useState(25);
  const [leagueEliminationRule, setLeagueEliminationRule] = useState(
    "Registered teams are split into balanced League Groups after registration closes. Top squads per group advance to the Elimination Grand Final; remaining squads are eliminated. Winner is decided by Placement + Kill Points."
  );
  const [prizePool, setPrizePool] = useState(15000);
  const [prizeRanks, setPrizeRanks] = useState([
    { rank: "1st Place (Champion)", reward: 7500, percentage: 50 },
    { rank: "2nd Place (Runner-Up)", reward: 4500, percentage: 30 },
    { rank: "3rd Place (2nd Runner-Up)", reward: 3000, percentage: 20 },
  ]);
  const [maxSlots, setMaxSlots] = useState(25);
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [registrationStart, setRegistrationStart] = useState(() => toLocalDateTimeInput(0));
  const [registrationEnd, setRegistrationEnd] = useState(() => toLocalDateTimeInput(23 * 60 * 60 * 1000));
  const [eventDate, setEventDate] = useState(() => toLocalDateTimeInput(24 * 60 * 60 * 1000));
  const [firstPlacePoints, setFirstPlacePoints] = useState(15);
  const [killPoints, setKillPoints] = useState(1);
  const [rules, setRules] = useState(
    "1. Device Policy: Mobile phones only (iOS / Android). Emulators, triggers, and iPad/tablets are strictly forbidden.\n2. Integrity: Cheating, teaming, hacking, or third-party config files will result in an immediate lifetime ban.\n3. Punctuality: Room credentials are dispatched 15 minutes before kick-off. Matches start on schedule."
  );
  const [codeOfConduct, setCodeOfConduct] = useState(
    "1. Fair Play: All participants must maintain esports integrity and respect referees and fellow competitors.\n2. Non-Toxic Environment: Abusive language, harassment, hate speech, or toxicity in lobbies will lead to disqualification.\n3. Disqualification & Forfeiture: Failing to verify results, submitting falsified screenshots, or intentional disconnects will forfeit prize entitlements."
  );
  const [published, setPublished] = useState(false);

  const [bannerMode, setBannerMode] = useState<"upload" | "url">("upload");
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const applyPrizePreset = (preset: "top3" | "top5" | "winner") => {
    const total = Number(prizePool) || 0;
    if (preset === "top3") {
      setPrizeRanks([
        { rank: "1st Place (Champion)", reward: Math.round(total * 0.5), percentage: 50 },
        { rank: "2nd Place (Runner-Up)", reward: Math.round(total * 0.3), percentage: 30 },
        { rank: "3rd Place (2nd Runner-Up)", reward: Math.round(total * 0.2), percentage: 20 },
      ]);
    } else if (preset === "top5") {
      setPrizeRanks([
        { rank: "1st Place (Champion)", reward: Math.round(total * 0.4), percentage: 40 },
        { rank: "2nd Place (Runner-Up)", reward: Math.round(total * 0.25), percentage: 25 },
        { rank: "3rd Place", reward: Math.round(total * 0.15), percentage: 15 },
        { rank: "4th Place", reward: Math.round(total * 0.1), percentage: 10 },
        { rank: "5th Place", reward: Math.round(total * 0.1), percentage: 10 },
      ]);
    } else if (preset === "winner") {
      setPrizeRanks([
        { rank: "1st Place (Winner Takes All)", reward: total, percentage: 100 },
      ]);
    }
  };

  const handleRankRewardChange = (index: number, newReward: number) => {
    const updated = [...prizeRanks];
    const total = Number(prizePool) || 1;
    updated[index].reward = newReward;
    updated[index].percentage = Math.round((newReward / total) * 100);
    setPrizeRanks(updated);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError(null);

    const startMs = new Date(registrationStart).getTime();
    const matchMs = new Date(eventDate).getTime();
    const closeMs = new Date(registrationEnd).getTime();
    if (isNaN(startMs)) {
      setPublishError("Registration starting date & time is invalid.");
      return;
    }
    if (isNaN(matchMs) || matchMs <= Date.now()) {
      setPublishError("Scheduled match date & time must be in the future.");
      return;
    }
    if (isNaN(closeMs) || closeMs <= startMs) {
      setPublishError("Registration closing date & time must be after registration starting date & time.");
      return;
    }
    if (closeMs > matchMs) {
      setPublishError("Registration closing date & time cannot be after the scheduled match date & time.");
      return;
    }
    if (isLeagueTournament && closeMs >= matchMs) {
      setPublishError("For League Tournaments, registration must close before the Final Match Day.");
      return;
    }

    const isPlainSeriesMatch =
      visibility === "public" && !isMegaMatch && !isLeagueTournament && matchType !== "tdm_1v1";

    setPublishing(true);
    try {
      const res = await fetch("/api/tournaments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          game,
          visibility,
          matchType,
          format,
          description: description || "Official free-entry competitive tournament with automated standings.",
          bannerUrl,
          youtubeStreamUrl,
          streamUrl: youtubeStreamUrl,
          entryFee: 0,
          minMatchesLast7Days: isPlainSeriesMatch ? 0 : minMatchesLast7Days,
          minAvgKillsLast7Days: isPlainSeriesMatch ? 0 : minAvgKillsLast7Days,
          passCost: isPlainSeriesMatch ? 0 : passCost,
          allowPassBypass: isPlainSeriesMatch ? false : allowPassBypass,
          bypassPassCost: isPlainSeriesMatch ? 0 : 5,
          isMegaMatch,
          seriesRequiredMatches,
          isLeagueTournament,
          leagueMode,
          leagueLobbySize,
          leagueGroupsCount,
          leagueAdvancingSlots,
          leagueEliminationRule,
          prizePool,
          prizeDistribution: prizeRanks,
          maxSlots,
          registrationStart,
          registrationEnd,
          eventDate,
          firstPlacePoints,
          killPoints,
          rules,
          codeOfConduct,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setPublished(true);
        setTitle("");
        setDescription("");
        setYoutubeStreamUrl("");
        setMinMatchesLast7Days(0);
        setMinAvgKillsLast7Days(0);
        setPassCost(0);
        setIsMegaMatch(false);
        setPrizePool(15000);
        setMaxSlots(25);
        setStep(1);
        setTimeout(() => {
          router.push("/organizer/dashboard");
        }, 1500);
      } else {
        setPublishError(data.error || "Failed to publish tournament event.");
      }
    } catch {
      setPublishError("Network error while creating tournament.");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      {/* Header */}
      <div>
        <Link
          href="/organizer/dashboard"
          className="text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1 mb-2 font-mono"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
        </Link>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Create Tournament Event
        </h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Configure title, format, slots, prize distribution, and official scoring matrix.
        </p>
      </div>

      {/* Step Indicators */}
      <div className="grid grid-cols-4 gap-2 border-b border-slate-200 pb-3">
        {[
          { num: 1, label: "Title & Format" },
          { num: 2, label: "Event Artwork" },
          { num: 3, label: "Fees & Roster" },
          { num: 4, label: "Scoring Model" },
        ].map((s) => (
          <div
            key={s.num}
            className={`flex flex-col border-t-2 pt-2 transition-all ${
              step >= s.num ? "border-emerald-600" : "border-slate-200"
            }`}
          >
            <span
              className={`text-[9px] font-mono uppercase font-bold ${
                step >= s.num ? "text-emerald-700" : "text-slate-400"
              }`}
            >
              Step 0{s.num}
            </span>
            <span className="text-xs font-semibold text-slate-800 truncate">{s.label}</span>
          </div>
        ))}
      </div>

      {/* Wizard Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
        {published ? (
          <div className="text-center py-8 space-y-3">
            <div className="h-12 w-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200 shadow-xs">
              <Check className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Tournament Published Successfully</h3>
            <p className="text-xs text-slate-600">
              Your tournament is live on the discovery marketplace. Redirecting to your dashboard...
            </p>
          </div>
        ) : (
          <form onSubmit={handlePublish} className="space-y-5">
            {/* Step 1 */}
            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-slate-500 mb-2 font-semibold">
                    Select Game Title
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setGame("bgmi")}
                      className={`p-3.5 rounded-lg border text-left flex items-center justify-between transition-all ${
                        game === "bgmi"
                          ? "border-emerald-600 bg-emerald-50/50 text-slate-900 shadow-xs"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <div>
                        <div className="font-bold text-xs text-slate-900">BGMI</div>
                        <div className="text-[10px] text-slate-500">Battlegrounds Mobile India</div>
                      </div>
                      {game === "bgmi" && <span className="text-emerald-700 font-bold">✓</span>}
                    </button>

                    <button
                      type="button"
                      onClick={() => setGame("freefire")}
                      className={`p-3.5 rounded-lg border text-left flex items-center justify-between transition-all ${
                        game === "freefire"
                          ? "border-rose-600 bg-rose-50/50 text-slate-900 shadow-xs"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <div>
                        <div className="font-bold text-xs text-slate-900">Free Fire MAX</div>
                        <div className="text-[10px] text-slate-500">Garena Free Fire</div>
                      </div>
                      {game === "freefire" && <span className="text-rose-700 font-bold">✓</span>}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-slate-500 mb-2 font-semibold">
                    Tournament Type *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMegaMatch(false);
                        setIsLeagueTournament(false);
                        setMinMatchesLast7Days(0);
                        setMinAvgKillsLast7Days(0);
                        setPassCost(matchType === "tdm_1v1" ? 5 : 0);
                        setAllowPassBypass(false);
                      }}
                      className={`p-3 rounded-lg border text-left transition-all ${
                        !isMegaMatch && !isLeagueTournament
                          ? "border-emerald-600 bg-emerald-50/50 text-slate-900 shadow-xs"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-slate-900">⚡ Series / Standard Match</span>
                        {!isMegaMatch && !isLeagueTournament && <span className="text-emerald-700 font-bold">✓</span>}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        Collect kills &amp; matches (counts for 7d stats &amp; Mega Match keys) or 1v1 TDM.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMegaMatch(true);
                        setIsLeagueTournament(false);
                      }}
                      className={`p-3 rounded-lg border text-left transition-all ${
                        isMegaMatch
                          ? "border-amber-500 bg-amber-50/70 text-slate-900 shadow-xs"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-amber-950">🏆 Mega Match</span>
                        {isMegaMatch && <span className="text-amber-700 font-bold">✓</span>}
                      </div>
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        Real prize pool finale: Series Key Codes, {seriesRequiredMatches}-match qualifier &amp; reminders.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMegaMatch(false);
                        setIsLeagueTournament(true);
                        if (maxSlots < 50) setMaxSlots(100);
                        if (
                          new Date(eventDate).getTime() <=
                          new Date(registrationEnd).getTime() + 2 * 60 * 60 * 1000
                        ) {
                          setEventDate(toLocalDateTimeInput(48 * 60 * 60 * 1000));
                        }
                      }}
                      className={`p-3 rounded-lg border text-left transition-all ${
                        isLeagueTournament
                          ? "border-indigo-600 bg-indigo-50/70 text-slate-900 shadow-xs"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-indigo-950">🏟️ League Tournament</span>
                        {isLeagueTournament && <span className="text-indigo-700 font-bold">✓</span>}
                      </div>
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        Every player registers; after closing date create League + Elimination fixtures &amp; mail/msg all.
                      </div>
                    </button>
                  </div>

                  {isMegaMatch && (
                    <div className="p-3 rounded-lg bg-amber-50/60 border border-amber-200 flex items-center justify-between gap-3 text-xs">
                      <span className="font-semibold text-amber-950">
                        Qualifying Matches Required in Series:
                      </span>
                      <input
                        type="number"
                        min="1"
                        max="30"
                        value={seriesRequiredMatches}
                        onChange={(e) => setSeriesRequiredMatches(Number(e.target.value))}
                        className="w-20 rounded border border-amber-300 bg-white px-2.5 py-1 text-xs font-mono font-bold text-slate-900"
                      />
                    </div>
                  )}

                  {isLeagueTournament && (
                    <div className="p-3.5 rounded-lg bg-indigo-50/60 border border-indigo-200 space-y-3 text-xs">
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-indigo-900 font-bold mb-1.5">
                          League Elimination Style *
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setLeagueMode("battle_royale_points");
                              setMatchType("battle_royale");
                              if (format === "1v1") setFormat("squad");
                              setPassCost(0);
                              const defAdv = game === "freefire" ? 12 : 25;
                              setLeagueLobbySize(defAdv);
                              setLeagueAdvancingSlots(defAdv);
                            }}
                            className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                              leagueMode === "battle_royale_points"
                                ? "border-indigo-600 bg-white text-indigo-950 shadow-2xs"
                                : "border-indigo-200 bg-indigo-50/40 text-slate-600"
                            }`}
                          >
                            <div className="font-bold text-xs">🎯 Battle Royale Point-Table</div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              Groups play BR submatches; Point Table picks Top 25 teams for Final Match Day.
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setLeagueMode("1v1_elimination");
                              setMatchType("tdm_1v1");
                              setFormat("1v1");
                              setPassCost(0);
                              setLeagueLobbySize(2);
                              setLeagueAdvancingSlots(1);
                            }}
                            className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                              leagueMode === "1v1_elimination"
                                ? "border-indigo-600 bg-white text-indigo-950 shadow-2xs"
                                : "border-indigo-200 bg-indigo-50/40 text-slate-600"
                            }`}
                          >
                            <div className="font-bold text-xs">⚔️ 1v1 Elimination League</div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              1v1 head-to-head knockout submatches round-by-round until 1 Champion wins.
                            </div>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-mono uppercase text-indigo-900 font-bold mb-1">
                            Lobby Size / Submatch
                          </label>
                          <input
                            type="number"
                            min="2"
                            max="100"
                            disabled={leagueMode === "1v1_elimination"}
                            value={leagueMode === "1v1_elimination" ? 2 : leagueLobbySize}
                            onChange={(e) => setLeagueLobbySize(Number(e.target.value))}
                            className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono uppercase text-indigo-900 font-bold mb-1">
                            Groups (0 = Auto)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="32"
                            disabled={leagueMode === "1v1_elimination"}
                            value={leagueMode === "1v1_elimination" ? 0 : leagueGroupsCount}
                            onChange={(e) => setLeagueGroupsCount(Number(e.target.value))}
                            className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono uppercase text-indigo-900 font-bold mb-1">
                            {leagueMode === "1v1_elimination" ? "Final Winners" : "Top N for Final (Point Table)"}
                          </label>
                          <input
                            type="number"
                            min="1"
                            max="100"
                            value={leagueAdvancingSlots}
                            onChange={(e) => setLeagueAdvancingSlots(Number(e.target.value))}
                            className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-indigo-900 font-bold mb-1">
                          Elimination &amp; Winner Rules (Emailed/Messaged with Fixture)
                        </label>
                        <textarea
                          rows={2}
                          value={leagueEliminationRule}
                          onChange={(e) => setLeagueEliminationRule(e.target.value)}
                          className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-slate-500 mb-2 font-semibold">
                    Match Mode &amp; Format
                  </label>
                  <div className="grid grid-cols-3 gap-2 mb-3">
                    {([
                      { key: "battle_royale", label: "Battle Royale" },
                      { key: "tdm_1v1", label: "1v1 TDM (5 Passes)" },
                      { key: "tdm_4v4", label: "4v4 TDM" },
                    ] as const).map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => {
                          setMatchType(m.key);
                          if (m.key === "tdm_1v1") {
                            setFormat("1v1");
                            setPassCost(5);
                            setMaxSlots(2);
                          } else if (format === "1v1") {
                            setFormat("squad");
                            setPassCost(0);
                            setMaxSlots(25);
                          }
                        }}
                        className={`py-2 px-2 rounded-lg border text-[11px] font-bold font-mono transition-all ${
                          matchType === m.key
                            ? "border-indigo-600 bg-indigo-600 text-white shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(["1v1", "solo", "duo", "squad"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setFormat(fmt)}
                        className={`py-2 rounded-lg border text-xs font-bold uppercase font-mono transition-all ${
                          format === fmt
                            ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tournament Title
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. BGMI Pro Scrims Season 4"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 shadow-xs"
                  />
                </div>

                {/* Visibility + Registration Opening/Closing + Match Schedule */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700">
                      Registration Window &amp; Schedule *
                    </span>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setVisibility("public")}
                        className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          visibility === "public"
                            ? "bg-emerald-600 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Public Event
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibility("private")}
                        className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          visibility === "private"
                            ? "bg-purple-600 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Private (Invite Only)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Registration Start Date *
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={registrationStart}
                        onChange={(e) => setRegistrationStart(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                      />
                      <span className="text-[10px] text-slate-500 mt-0.5 block">
                        Defaults to creation date/time
                      </span>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Registration Close Date *
                      </label>
                      <input
                        type="datetime-local"
                        required
                        min={registrationStart}
                        max={eventDate}
                        value={registrationEnd}
                        onChange={(e) => setRegistrationEnd(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        {isLeagueTournament
                          ? "Final Match Date & Time * (League Finale)"
                          : "Scheduled Match Date *"}
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={eventDate}
                        onChange={(e) => {
                          setEventDate(e.target.value);
                          if (registrationEnd && new Date(registrationEnd) > new Date(e.target.value)) {
                            setRegistrationEnd(e.target.value);
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                      />
                      {isLeagueTournament && (
                        <span className="text-[10px] text-indigo-700 mt-0.5 block">
                          League fixtures unlock publicly after close &amp; end on Final Match Day
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                      <Video className="h-3.5 w-3.5 text-rose-600" />
                      <span>YouTube Live Stream Link</span>
                    </label>
                    <span className="text-[10px] font-mono uppercase text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded font-semibold">Optional</span>
                  </div>
                  <input
                    type="url"
                    placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                    value={youtubeStreamUrl}
                    onChange={(e) => setYoutubeStreamUrl(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 shadow-xs"
                  />
                  <span className="text-[11px] text-slate-500 mt-1 block">
                    Optional link to YouTube live broadcast or tournament stream.
                  </span>
                </div>
              </div>
            )}

            {/* Step 2 */}
            {step === 2 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Event Cover Banner (16:9 Recommended)
                  </label>
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => setBannerMode("upload")}
                      className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 ${
                        bannerMode === "upload"
                          ? "bg-white text-emerald-700 shadow-xs font-semibold"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Upload className="h-3 w-3" />
                      <span>Upload Image</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerMode("url")}
                      className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 ${
                        bannerMode === "url"
                          ? "bg-white text-emerald-700 shadow-xs font-semibold"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <LinkIcon className="h-3 w-3" />
                      <span>Image URL</span>
                    </button>
                  </div>
                </div>

                {bannerMode === "upload" ? (
                  <ImageDropzone
                    value={bannerUrl}
                    onChange={setBannerUrl}
                    aspectRatio="video"
                    label=""
                    hint="Drag & drop custom artwork, click to browse, or paste from clipboard (Ctrl+V)"
                  />
                ) : (
                  <div className="space-y-2">
                    <input
                      type="url"
                      placeholder="https://images.unsplash.com/..."
                      value={bannerUrl}
                      onChange={(e) => setBannerUrl(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                    />
                    {bannerUrl && (
                      <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-50 max-h-48 flex items-center justify-center">
                        <img
                          src={bannerUrl}
                          alt="Banner Preview"
                          className="max-h-48 w-full object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = "none";
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Step 3 */}
            {step === 3 && (
              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
                  <span>
                    <strong>Free Entry (₹0 — India Compliant):</strong> No monetary entry fee is charged to players.
                  </span>
                  <span className="font-mono font-bold text-emerald-700">₹0 ENTRY</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {(isMegaMatch || isLeagueTournament || matchType === "tdm_1v1") ? (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Min Matches (Last 7 Days) — 0 = No Requirement
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={minMatchesLast7Days}
                          onChange={(e) => setMinMatchesLast7Days(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Min Avg Kills (Last 7 Days) — 0 = No Requirement
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={minAvgKillsLast7Days}
                          onChange={(e) => setMinAvgKillsLast7Days(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Required Arena Passes (e.g. 5 for 1v1 TDM)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={passCost}
                          onChange={(e) => setPassCost(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-amber-800 font-bold focus:outline-none focus:border-emerald-600 shadow-xs"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="sm:col-span-2 p-3 rounded-xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-950 font-medium">
                      ⚡ <strong>Series Match:</strong> Open free entry (0 Passes, no 7-day matches or kill gates) so players can collect kills &amp; Mega Match Series Key credits.
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Total Prize Pool (₹ INR)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={prizePool}
                      onChange={(e) => setPrizePool(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-amber-700 font-bold focus:outline-none focus:border-emerald-600 shadow-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Maximum Slots
                    </label>
                    <input
                      type="number"
                      min="2"
                      max="100"
                      value={maxSlots}
                      onChange={(e) => setMaxSlots(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Registration Start Date &amp; Time *
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={registrationStart}
                      onChange={(e) => setRegistrationStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      Defaults to creation date &amp; time.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Registration Close Date &amp; Time *
                    </label>
                    <input
                      type="datetime-local"
                      required
                      min={registrationStart}
                      max={eventDate}
                      value={registrationEnd}
                      onChange={(e) => setRegistrationEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5 text-xs">
                  {(isMegaMatch || isLeagueTournament || matchType === "tdm_1v1") && (
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowPassBypass}
                        onChange={(e) => setAllowPassBypass(e.target.checked)}
                      />
                      <span>Allow High-Priority 5-Pass Bypass if player doesn&apos;t meet 7-day requirements</span>
                    </label>
                  )}
                  <div className="text-[11px] font-mono text-slate-600">
                    Selected Tournament Type (configured in Step 1):{" "}
                    <strong className="text-slate-900">
                      {isMegaMatch
                        ? `🏆 Mega Match (${seriesRequiredMatches} Series Matches Required)`
                        : isLeagueTournament
                        ? "🏟️ League Tournament"
                        : "⚡ Series / Standard Match"}
                    </strong>
                  </div>
                </div>

                {/* Prize Pool Breakdown & Rank Rewards */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <Trophy className="h-4 w-4 text-amber-500" />
                        <span className="text-xs font-bold text-slate-900 uppercase font-mono tracking-wider">
                          Prize Pool Breakdown by Rank
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Allocated: ₹{prizeRanks.reduce((sum, r) => sum + (Number(r.reward) || 0), 0).toLocaleString("en-IN")} of ₹{Number(prizePool).toLocaleString("en-IN")}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-slate-500">Presets:</span>
                      <button
                        type="button"
                        onClick={() => applyPrizePreset("top3")}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:border-emerald-600 text-slate-700 font-medium"
                      >
                        Top 3 (50/30/20)
                      </button>
                      <button
                        type="button"
                        onClick={() => applyPrizePreset("top5")}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:border-emerald-600 text-slate-700 font-medium"
                      >
                        Top 5
                      </button>
                      <button
                        type="button"
                        onClick={() => applyPrizePreset("winner")}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:border-emerald-600 text-slate-700 font-medium"
                      >
                        Winner 100%
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {prizeRanks.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-2 bg-white p-2 rounded-lg border border-slate-200">
                        <div className="w-8 h-8 rounded-md bg-amber-50 text-amber-800 font-mono font-bold text-xs flex items-center justify-center shrink-0 border border-amber-200">
                          #{idx + 1}
                        </div>
                        <input
                          type="text"
                          required
                          value={item.rank}
                          onChange={(e) => {
                            const updated = [...prizeRanks];
                            updated[idx].rank = e.target.value;
                            setPrizeRanks(updated);
                          }}
                          placeholder="e.g. 1st Place (Champion)"
                          className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 text-xs text-slate-800"
                        />
                        <div className="relative w-32 shrink-0">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-xs">₹</span>
                          <input
                            type="number"
                            min={0}
                            required
                            value={item.reward}
                            onChange={(e) => handleRankRewardChange(idx, Number(e.target.value))}
                            className="w-full pl-6 pr-2.5 py-1.5 rounded border border-slate-200 text-xs font-mono font-bold text-amber-700"
                          />
                        </div>
                        {item.percentage !== undefined && (
                          <span className="text-[11px] font-mono text-slate-400 w-12 text-right shrink-0">
                            {item.percentage}%
                          </span>
                        )}
                        {prizeRanks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setPrizeRanks(prizeRanks.filter((_, i) => i !== idx))}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded transition-colors"
                            title="Remove tier"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const nextNum = prizeRanks.length + 1;
                      setPrizeRanks([...prizeRanks, { rank: `${nextNum}th Place`, reward: 0, percentage: 0 }]);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-emerald-700 font-semibold hover:underline pt-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Rank Tier</span>
                  </button>
                </div>
              </div>
            )}

            {/* Step 4 */}
            {step === 4 && (
              <div className="space-y-4">
                <h4 className="text-xs font-mono uppercase tracking-wider text-slate-500 font-semibold">
                  Scoring Model Configuration
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      1st Place Points
                    </label>
                    <input
                      type="number"
                      value={firstPlacePoints}
                      onChange={(e) => setFirstPlacePoints(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Points Per Elimination
                    </label>
                    <input
                      type="number"
                      value={killPoints}
                      onChange={(e) => setKillPoints(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                    />
                  </div>
                </div>

                {/* Rules & Code of Conduct */}
                <div className="space-y-3 pt-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center justify-between">
                      <span>Tournament Official Rules *</span>
                      <span className="text-[10px] text-slate-400 font-normal">Devices, Punctuality, Emulators</span>
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={rules}
                      onChange={(e) => setRules(e.target.value)}
                      placeholder="1. Mobile devices only. Emulators prohibited..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 leading-relaxed font-sans"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center justify-between">
                      <span>Code of Conduct &amp; Fair Play Policy *</span>
                      <span className="text-[10px] text-slate-400 font-normal">Integrity, Anti-Harassment</span>
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={codeOfConduct}
                      onChange={(e) => setCodeOfConduct(e.target.value)}
                      placeholder="1. Respect arbiters and opponents..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 leading-relaxed font-sans"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  Platform Commission: <strong className="text-emerald-700 font-mono">10%</strong>. Applied automatically upon registration collection.
                </div>
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep(step - 1)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 shadow-xs"
                >
                  Previous
                </button>
              ) : (
                <div></div>
              )}

              {step < 4 ? (
                <button
                  type="button"
                  onClick={() => setStep(step + 1)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold uppercase tracking-wider hover:bg-emerald-500 flex items-center gap-1 shadow-md shadow-emerald-600/20"
                >
                  Continue <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={publishing}
                  className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold uppercase tracking-wider hover:bg-emerald-500 shadow-md shadow-emerald-600/20 disabled:opacity-50 flex items-center gap-1.5"
                >
                  {publishing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Publishing...</span>
                    </>
                  ) : (
                    <span>Publish Tournament Event</span>
                  )}
                </button>
              )}
            </div>

            {publishError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {publishError}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
