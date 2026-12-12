import React from "react";
import Link from "next/link";
import { Users, Clock, ShieldCheck, ArrowUpRight } from "lucide-react";
import { MockTournament } from "@/lib/mockData";
import { formatINR } from "@/lib/utils";

function YoutubeIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
    </svg>
  );
}

interface TournamentCardProps {
  tournament: MockTournament;
}

export default function TournamentCard({ tournament }: TournamentCardProps) {
  const isBGMI = tournament.game === "bgmi";
  const isMegaMatch = Boolean(tournament.isMegaMatch);
  const isLeagueTournament = Boolean(tournament.isLeagueTournament);
  const isSeriesQualifierMatch =
    !isMegaMatch && !isLeagueTournament && tournament.matchType !== "tdm_1v1";
  const isOpenEntryForStats =
    (tournament.eligibility?.minMatchesLast7Days || 0) === 0 &&
    (tournament.eligibility?.minAvgKillsLast7Days || 0) === 0;
  const slotPercentage = Math.round((tournament.registeredSlots / tournament.maxSlots) * 100);

  return (
    <div
      className={`group relative flex flex-col rounded-xl border bg-white overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg ${
        isMegaMatch
          ? "border-amber-300 ring-1 ring-amber-200/80 hover:border-amber-400"
          : isLeagueTournament
          ? "border-indigo-300 ring-1 ring-indigo-200/80 hover:border-indigo-400"
          : isSeriesQualifierMatch
          ? "border-cyan-200/90 hover:border-cyan-400"
          : "border-slate-200 hover:border-slate-300"
      }`}
    >
      {/* Banner */}
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-100">
        <img
          src={tournament.bannerUrl}
          alt={tournament.title}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-900/60 via-transparent to-transparent"></div>

        {/* Top Badges */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap max-w-[65%]">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider ${
              isBGMI
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-xs"
                : "bg-rose-50 text-rose-800 border border-rose-200 shadow-xs"
            }`}
          >
            {isBGMI ? "BGMI" : "FREE FIRE MAX"}
          </span>

          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/95 border border-slate-200 text-[10px] font-mono font-medium text-slate-700 uppercase shadow-xs">
            {tournament.format}
          </span>

          {isMegaMatch && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 text-white border border-amber-400 text-[10px] font-mono font-extrabold uppercase tracking-wider shadow-sm">
              🏆 MEGA MATCH • PRIZE FINALE
            </span>
          )}

          {isSeriesQualifierMatch && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-600 text-white border border-cyan-500 text-[10px] font-mono font-extrabold uppercase tracking-wider shadow-sm">
              ⚡ SERIES MATCH • COLLECT KILLS
            </span>
          )}

          {isLeagueTournament && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 text-white border border-indigo-500 text-[10px] font-mono font-extrabold uppercase tracking-wider shadow-sm">
              🏟️ LEAGUE TOURNAMENT
            </span>
          )}
        </div>

        {/* Top Actions & Entry Tag */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
          {(tournament.youtubeStreamUrl || tournament.streamUrl) ? (
            <a
              href={tournament.youtubeStreamUrl || tournament.streamUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-red-600 hover:bg-red-700 text-white shadow-sm transition-transform hover:scale-105 cursor-pointer"
              title="Watch Live Stream on YouTube"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping"></span>
              <YoutubeIcon className="h-3 w-3 fill-white" />
              <span>STREAM</span>
            </a>
          ) : tournament.isLiveStreamed ? (
            <Link
              href={`/tournaments/${tournament.id}#official-stream`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-red-600 hover:bg-red-700 text-white shadow-sm transition-transform hover:scale-105 cursor-pointer"
              title="Watch Live Stream Broadcast"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping"></span>
              <YoutubeIcon className="h-3 w-3 fill-white" />
              <span>STREAM</span>
            </Link>
          ) : null}
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
              (tournament.passCost || 0) > 0
                ? "bg-amber-50 text-amber-900 border border-amber-200 shadow-xs"
                : "bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-xs"
            }`}
          >
            {(tournament.passCost || 0) > 0
              ? `FREE • ${tournament.passCost} PASSES`
              : "FREE ENTRY"}
          </span>
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col p-4">
        {/* Organizer & Feature Badges */}
        <div className="flex items-center justify-between gap-1.5 mb-1.5">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 min-w-0">
            <span className="truncate">{tournament.organizerName}</span>
            {tournament.organizerVerified && (
              <ShieldCheck className="h-3.5 w-3.5 text-cyan-600 shrink-0" />
            )}
          </div>

          {tournament.isMegaMatch ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
              🏆 Real Prize Pool ({tournament.seriesRequiredMatches || 7}M Req)
            </span>
          ) : tournament.matchType === "tdm_1v1" ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 shrink-0">
              ⚔️ 1v1 TDM
            </span>
          ) : isSeriesQualifierMatch ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-cyan-50 text-cyan-800 border border-cyan-200 shrink-0">
              🎯 Counts for 7d Kills &amp; Key
            </span>
          ) : tournament.tag === "weekend_mega" && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
              🔥 Weekend Mega
            </span>
          )}
          {tournament.tag === "mega_prize" && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 shrink-0">
              💎 Mega Prize
            </span>
          )}
          {tournament.tag === "daily" && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
              📅 Daily
            </span>
          )}
        </div>

        {/* Title */}
        <h3 className="text-sm font-bold text-slate-900 group-hover:text-emerald-600 transition-colors line-clamp-1 mb-2">
          {tournament.title}
        </h3>

        {/* Mega / Series / League Match Highlight Strip */}
        {isMegaMatch && (
          <div className="mb-2.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-[10px] font-mono text-amber-900">
            <span className="font-bold">🏆 MEGA MATCH • GET KEY CODE</span>
            <span className="font-semibold text-amber-700">
              Need {tournament.seriesRequiredMatches || 7} Series Matches
            </span>
          </div>
        )}
        {isSeriesQualifierMatch && (
          <div className="mb-2.5 px-2.5 py-1.5 rounded-lg bg-cyan-50 border border-cyan-200 flex items-center justify-between gap-2 text-[10px] font-mono text-cyan-950">
            <span className="font-bold">⚡ SERIES MATCH • KILLS + STATS</span>
            <span className="font-semibold text-cyan-700">
              {isOpenEntryForStats ? "Open • Start Collecting" : "Counts +1 Mega Key"}
            </span>
          </div>
        )}
        {isLeagueTournament && (
          <div className="mb-2.5 px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 text-[10px] font-mono text-indigo-950">
            <span className="font-bold">🏟️ LEAGUE + ELIMINATION</span>
            <span className="font-semibold text-indigo-700">
              Standalone League • No Mega Key
            </span>
          </div>
        )}

        {/* Eligibility Requirements Chip Row */}
        {((tournament.eligibility?.minMatchesLast7Days || 0) > 0 ||
          (tournament.eligibility?.minAvgKillsLast7Days || 0) > 0) && (
          <div className="flex flex-wrap items-center gap-1 mb-2.5 text-[10px] font-mono">
            {(tournament.eligibility?.minMatchesLast7Days || 0) > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                7d: {tournament.eligibility?.minMatchesLast7Days}+ Matches
              </span>
            )}
            {(tournament.eligibility?.minAvgKillsLast7Days || 0) > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                7d: {tournament.eligibility?.minAvgKillsLast7Days}+ Avg Kills
              </span>
            )}
          </div>
        )}

        {/* Prize Pool Panel */}
        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200/80 mb-3">
          <div className="flex flex-col">
            <span className="text-[9px] uppercase font-mono text-slate-500 tracking-wider">
              Prize Pool
            </span>
            <span className="text-sm font-bold text-amber-600 font-mono">
              {formatINR(tournament.prizePool)}
            </span>
          </div>

          <div className="flex flex-col text-right">
            <span className="text-[9px] uppercase font-mono text-slate-500 tracking-wider">
              1st Place
            </span>
            <span className="text-xs font-semibold text-slate-700 font-mono">
              {formatINR(tournament.prizePool * 0.5)}
            </span>
          </div>
        </div>

        {/* Slots Metric */}
        <div className="space-y-1 mb-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-600 flex items-center gap-1">
              <Users className="h-3 w-3 text-slate-400" />
              Slots
            </span>
            <span className="font-mono text-xs text-slate-800 font-medium">
              {tournament.registeredSlots}/{tournament.maxSlots}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200/60">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                slotPercentage > 85 ? "bg-rose-500" : "bg-emerald-500"
              }`}
              style={{ width: `${slotPercentage}%` }}
            ></div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-600 font-mono min-w-0">
            <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="font-semibold text-slate-700 truncate">{tournament.tournamentDate}</span>
          </div>

          <Link
            href={`/tournaments/${tournament.id}`}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-semibold text-white hover:bg-emerald-600 hover:border-emerald-600 transition-all shadow-xs shrink-0"
          >
            <span>View Event</span>
            <ArrowUpRight className="h-3 w-3 opacity-80" />
          </Link>
        </div>
      </div>
    </div>
  );
}
