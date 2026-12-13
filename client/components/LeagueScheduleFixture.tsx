"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Clock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trophy,
  Users,
  Table,
  LayoutGrid,
  Tv,
  ExternalLink,
  Layers,
} from "lucide-react";

interface TeamScheduledMatchItem {
  matchId: string;
  matchNumber: number;
  submatchTitle: string;
  roundNumber: number;
  stage: string;
  groupLabel: string;
  scheduledAt: string;
  status: string;
  streamUrl: string;
  youtubeStreamUrl: string;
  eliminationRuleText: string;
}

interface PublicLeagueGroupInfo {
  groupLabel: string;
  roundNumber: number;
  stage: string;
  submatchTitle: string;
  scheduledAt: string;
  streamUrl: string;
  youtubeStreamUrl: string;
  teams: Array<{
    registrationId: string;
    teamName: string;
    squadToken: string;
    captainName: string;
    leagueStatus: string;
  }>;
}

interface PublicTeamScheduleRow {
  registrationId: string;
  teamName: string;
  squadToken: string;
  captainName: string;
  leagueGroup: string;
  leagueStatus: string;
  isMyTeam: boolean;
  scheduledMatches: TeamScheduledMatchItem[];
}

interface PublicLeagueMatchItem {
  matchId: string;
  matchNumber: number;
  submatchTitle: string;
  roundNumber: number;
  stage: string;
  groupLabel: string;
  scheduledAt: string;
  status: string;
  streamUrl: string;
  youtubeStreamUrl: string;
  advancingSlots: number;
  eliminationCount: number;
  eliminationRuleText: string;
  teams: Array<{
    registrationId: string;
    teamName: string;
    squadToken: string;
    leagueStatus: string;
  }>;
}

interface LeagueScheduleData {
  tournamentId: string;
  tournamentTitle: string;
  leagueMode: "1v1_elimination" | "battle_royale_points";
  format: string;
  status: string;
  registrationStart: string | null;
  registrationEnd: string | null;
  finalMatchDate: string;
  registrationClosed: boolean;
  fixturesGenerated: boolean;
  lobbySize: number;
  advancingSlots: number;
  eliminationRule: string;
  totalRegistered: number;
  groups: PublicLeagueGroupInfo[];
  matches: PublicLeagueMatchItem[];
  teamSchedules: PublicTeamScheduleRow[];
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "TBA";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "TBA";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function LeagueScheduleFixture({
  tournamentId,
}: {
  tournamentId: string;
}) {
  const [data, setData] = useState<LeagueScheduleData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"submatches" | "groups" | "team_table">("submatches");
  const [searchQuery, setSearchQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");

  const fetchSchedule = useCallback(async () => {
    if (!tournamentId) return;
    setLoading(true);
    setError(null);
    setGroupFilter("all");
    try {
      const res = await fetch(`/api/tournaments/${tournamentId}/league-schedule`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setError(json.error || "Unable to load public league schedule.");
      } else {
        setData(json.data);
      }
    } catch {
      setError("Network error while loading league schedule.");
    } finally {
      setLoading(false);
    }
  }, [tournamentId]);

  useEffect(() => {
    void fetchSchedule();
  }, [fetchSchedule]);

  const groups = useMemo(() => {
    if (!data) return [];
    return Array.from(
      new Set(data.teamSchedules.map((t) => t.leagueGroup).filter(Boolean))
    ).sort();
  }, [data]);

  const filteredTeams = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.teamSchedules.filter((team) => {
      const matchesGroup = groupFilter === "all" || team.leagueGroup === groupFilter;
      const matchesQuery =
        !q ||
        team.teamName.toLowerCase().includes(q) ||
        team.squadToken.toLowerCase().includes(q) ||
        team.captainName.toLowerCase().includes(q);
      return matchesGroup && matchesQuery;
    });
  }, [data, searchQuery, groupFilter]);

  const myTeams = useMemo(
    () => (data ? data.teamSchedules.filter((t) => t.isMyTeam) : []),
    [data]
  );

  const is1v1 = data?.leagueMode === "1v1_elimination";

  return (
    <div id="league-fixtures" className="rounded-xl border-2 border-indigo-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="p-5 border-b border-indigo-100 bg-gradient-to-r from-indigo-50/70 via-white to-slate-50 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Calendar className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 font-mono uppercase tracking-wider">
                  Public League Submatches, Groups &amp; Teams
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-mono font-bold uppercase">
                  {data?.registrationClosed ? "Fixtures Live" : "Opens After Reg Close"}
                </span>
                {data && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                      is1v1
                        ? "bg-amber-100 text-amber-900 border-amber-300"
                        : "bg-emerald-100 text-emerald-800 border-emerald-200"
                    }`}
                  >
                    {is1v1
                      ? "⚔️ 1v1 Elimination League"
                      : `🎯 BR Point-Table • Top ${data.advancingSlots} Finalists`}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {is1v1
                  ? "Round-by-round 1v1 knockout submatches with public schedule & live stream links."
                  : `Groups & submatches feed the Official Point Table; top ${data?.advancingSlots || 25} teams advance to Final Match Day.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchSchedule}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-mono font-semibold text-slate-700 cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* League Timeline Strip */}
        {data && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] font-mono">
            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
              <span className="text-[10px] uppercase text-slate-400 block">
                Registration Closes
              </span>
              <strong className="text-slate-900">
                {formatDateTime(data.registrationEnd)}
              </strong>
            </div>
            <div className="p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-200">
              <span className="text-[10px] uppercase text-indigo-700 block">
                Submatches &amp; Groups
              </span>
              <strong className="text-indigo-950">
                {data.fixturesGenerated
                  ? `${data.matches.length} Submatch(es) • ${data.groups.length} Group(s) • ${data.totalRegistered} Teams`
                  : `Pending Close (${data.totalRegistered} Registered)`}
              </strong>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
              <span className="text-[10px] uppercase text-amber-800 block">
                🏆 Final Match Day
              </span>
              <strong className="text-amber-950">
                {formatDateTime(data.finalMatchDate)}
              </strong>
            </div>
          </div>
        )}
      </div>

      {/* Body */}
      {loading ? (
        <div className="p-8 space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-10 w-full rounded-lg bg-slate-100 animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="p-8 text-center text-xs text-rose-600">{error}</div>
      ) : !data ? null : !data.registrationClosed ? (
        <div className="p-6 text-center space-y-3 bg-slate-50/50">
          <Clock className="h-7 w-7 text-indigo-500 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900">
              Public Groups, Teams &amp; Submatch Schedules Unlock After Registration Closes
            </p>
            <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
              Currently <strong>{data.totalRegistered}</strong> squad(s) enrolled. As soon as registration closes on{" "}
              <strong>{formatDateTime(data.registrationEnd)}</strong>, balanced League Groups, Submatch schedules &amp; Stream links will be publicly visible here and on each participant&apos;s profile leading up to Final Match Day on{" "}
              <strong>{formatDateTime(data.finalMatchDate)}</strong>.
            </p>
          </div>
          {data.eliminationRule && (
            <div className="max-w-xl mx-auto p-3 rounded-lg bg-white border border-indigo-200 text-left text-[11px] text-slate-700">
              <strong className="text-indigo-900 font-mono uppercase block mb-0.5">
                League &amp; Elimination Rules:
              </strong>
              <span>{data.eliminationRule}</span>
            </div>
          )}
        </div>
      ) : !data.fixturesGenerated || data.matches.length === 0 ? (
        <div className="p-8 text-center space-y-2">
          <Users className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">
            Registration closed with {data.totalRegistered} team(s)
          </p>
          <p className="text-xs text-slate-500">
            No scheduled submatches published yet. Refresh in a moment or check back shortly.
          </p>
        </div>
      ) : (
        <div className="p-5 space-y-4">
          {/* Pinned My Team Scheduled Submatches */}
          {myTeams.length > 0 && (
            <div className="p-4 rounded-xl border-2 border-emerald-300 bg-emerald-50/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold font-mono uppercase text-emerald-900 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Your Team&apos;s Scheduled Submatches
                </span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                  Final Match Day: {formatDateTime(data.finalMatchDate)}
                </span>
              </div>
              {myTeams.map((team) => (
                <div
                  key={team.registrationId}
                  className="bg-white rounded-lg border border-emerald-200 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <strong className="text-slate-900">{team.teamName}</strong>{" "}
                      <span className="font-mono text-[10px] text-slate-500">
                        ({team.squadToken})
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-mono font-bold">
                      {team.leagueGroup || "Scheduled"} • {team.leagueStatus}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-mono uppercase text-[10px]">
                          <th className="py-1.5 pr-3">Submatch</th>
                          <th className="py-1.5 pr-3">Round / Group</th>
                          <th className="py-1.5 pr-3">Scheduled Time</th>
                          <th className="py-1.5 pr-3">Stream</th>
                          <th className="py-1.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {team.scheduledMatches.map((m) => {
                          const streamHref = m.youtubeStreamUrl || m.streamUrl;
                          return (
                            <tr key={m.matchId}>
                              <td className="py-1.5 pr-3 font-bold text-slate-900">
                                #{m.matchNumber} · {m.submatchTitle}
                              </td>
                              <td className="py-1.5 pr-3 font-semibold text-indigo-800">
                                R{m.roundNumber} · {m.groupLabel}
                              </td>
                              <td className="py-1.5 pr-3 font-mono text-slate-700">
                                {formatDateTime(m.scheduledAt)}
                              </td>
                              <td className="py-1.5 pr-3">
                                {streamHref ? (
                                  <a
                                    href={streamHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white font-mono text-[10px] font-bold"
                                  >
                                    <Tv className="h-3 w-3" />
                                    <span>Watch Stream</span>
                                  </a>
                                ) : (
                                  <span className="text-slate-400 font-mono text-[10px]">TBA</span>
                                )}
                              </td>
                              <td className="py-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] uppercase">
                                  {m.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* View Switcher + Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold self-start gap-1">
              <button
                type="button"
                onClick={() => setViewMode("submatches")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                  viewMode === "submatches"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5 text-indigo-600" />
                <span>Submatches &amp; Streams ({data.matches.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("groups")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                  viewMode === "groups"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Layers className="h-3.5 w-3.5 text-indigo-600" />
                <span>Groups &amp; Teams ({data.groups.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("team_table")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                  viewMode === "team_table"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Table className="h-3.5 w-3.5 text-indigo-600" />
                <span>Team Schedule Table ({data.teamSchedules.length})</span>
              </button>
            </div>

            {viewMode === "team_table" && (
              <div className="flex flex-wrap items-center gap-2">
                {groups.length > 1 && (
                  <select
                    value={groupFilter}
                    onChange={(e) => setGroupFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  >
                    <option value="all">All Groups ({groups.length})</option>
                    {groups.map((grp) => (
                      <option key={grp} value={grp}>
                        {grp}
                      </option>
                    ))}
                  </select>
                )}

                <div className="relative">
                  <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Find your team or token..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 w-48"
                  />
                </div>
              </div>
            )}
          </div>

          {viewMode === "submatches" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {data.matches.map((m) => {
                const streamHref = m.youtubeStreamUrl || m.streamUrl;
                const isFinal = m.stage === "grand_final";
                return (
                  <div
                    key={m.matchId}
                    className={`p-4 rounded-xl border space-y-2.5 ${
                      isFinal
                        ? "border-2 border-amber-300 bg-gradient-to-br from-amber-50/80 to-white md:col-span-2"
                        : "border-slate-200 bg-slate-50/70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono font-bold uppercase text-indigo-700">
                          Submatch #{m.matchNumber} · Round {m.roundNumber} · {m.stage.replace(/_/g, " ")}
                        </span>
                        <h4 className="text-xs font-bold text-slate-900">{m.submatchTitle}</h4>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono font-semibold text-slate-700 uppercase">
                        {m.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-700">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-indigo-600" />
                        <span>{formatDateTime(m.scheduledAt)}</span>
                      </span>

                      {streamHref ? (
                        <a
                          href={streamHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold shadow-2xs"
                        >
                          <Tv className="h-3 w-3" />
                          <span>Watch Submatch Stream</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ) : (
                        <span className="text-[10px] text-slate-400">Stream Link TBA</span>
                      )}
                    </div>

                    {m.eliminationRuleText && (
                      <p className="text-[11px] text-slate-600 bg-white p-2 rounded border border-slate-200/80">
                        {m.eliminationRuleText}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {m.teams.map((tm) => (
                        <span
                          key={tm.registrationId}
                          className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-800"
                        >
                          {tm.teamName}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}

              {/* Final Match Day Anchor */}
              {!data.matches.some((m) => m.stage === "grand_final") && (
                <div className="p-4 rounded-xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 to-white space-y-2 md:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold font-mono uppercase text-amber-950 flex items-center gap-1.5">
                      <Trophy className="h-4 w-4 text-amber-600" />
                      <span>League Finale (Final Match Day)</span>
                    </h4>
                    <span className="text-[11px] font-mono font-bold text-amber-900">
                      {formatDateTime(data.finalMatchDate)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700">
                    {is1v1
                      ? "Finalist winners from the 1v1 elimination bracket compete on Final Match Day for the Championship."
                      : `Top ${data.advancingSlots} teams ranked by the Official Point Table qualify for the Grand Final Submatch on Final Match Day.`}
                  </p>
                </div>
              )}
            </div>
          )}

          {viewMode === "groups" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {data.groups.map((grp) => {
                const streamHref = grp.youtubeStreamUrl || grp.streamUrl;
                return (
                  <div
                    key={grp.groupLabel}
                    className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/30 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-indigo-100 pb-2">
                      <div>
                        <span className="text-[10px] font-mono font-bold uppercase text-indigo-700">
                          Round {grp.roundNumber} · {grp.teams.length} Teams
                        </span>
                        <h4 className="text-xs font-bold text-slate-900">{grp.groupLabel}</h4>
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          {formatDateTime(grp.scheduledAt)}
                        </div>
                      </div>
                      {streamHref && (
                        <a
                          href={streamHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-mono font-bold shrink-0"
                        >
                          <Tv className="h-3 w-3" />
                          <span>Stream</span>
                        </a>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      {grp.teams.map((tm, idx) => (
                        <div
                          key={tm.registrationId}
                          className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-[10px] text-slate-400 mr-1.5">
                              #{idx + 1}
                            </span>
                            <strong className="text-slate-900">{tm.teamName}</strong>
                            <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                              ({tm.squadToken})
                            </span>
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                              tm.leagueStatus === "winner"
                                ? "bg-amber-100 text-amber-800"
                                : tm.leagueStatus === "advanced"
                                ? "bg-emerald-100 text-emerald-800"
                                : tm.leagueStatus === "eliminated"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {tm.leagueStatus}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {viewMode === "team_table" && (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3.5">Team / Squad</th>
                    <th className="py-2.5 px-3.5">Assigned Group</th>
                    <th className="py-2.5 px-3.5">Scheduled Submatches &amp; Streams</th>
                    <th className="py-2.5 px-3.5">Final Match Day</th>
                    <th className="py-2.5 px-3.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredTeams.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        No teams match your filter.
                      </td>
                    </tr>
                  ) : (
                    filteredTeams.map((team) => (
                      <tr
                        key={team.registrationId}
                        className={team.isMyTeam ? "bg-emerald-50/50" : "hover:bg-slate-50"}
                      >
                        <td className="py-2.5 px-3.5">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{team.teamName}</span>
                            {team.isMyTeam && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-600 text-white text-[9px] font-mono uppercase">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {team.squadToken} · Capt: {team.captainName}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 font-mono font-semibold text-indigo-800">
                          {team.leagueGroup || "Pending"}
                        </td>
                        <td className="py-2.5 px-3.5">
                          {team.scheduledMatches.length === 0 ? (
                            <span className="text-slate-400 font-mono">TBA</span>
                          ) : (
                            <div className="space-y-1">
                              {team.scheduledMatches.map((m) => {
                                const streamHref = m.youtubeStreamUrl || m.streamUrl;
                                return (
                                  <div key={m.matchId} className="font-mono text-[11px] flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-slate-800">
                                      M#{m.matchNumber} ({m.submatchTitle})
                                    </span>
                                    <span className="text-slate-600">
                                      {formatDateTime(m.scheduledAt)}
                                    </span>
                                    {streamHref && (
                                      <a
                                        href={streamHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-red-600 text-white text-[9px] font-bold"
                                      >
                                        <Tv className="h-2.5 w-2.5" />
                                        Stream
                                      </a>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono text-[11px] text-amber-800">
                          {formatDateTime(data.finalMatchDate)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${
                              team.leagueStatus === "winner"
                                ? "bg-amber-100 text-amber-800 border-amber-300"
                                : team.leagueStatus === "advanced"
                                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                                : team.leagueStatus === "eliminated"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-indigo-50 text-indigo-800 border-indigo-200"
                            }`}
                          >
                            {team.leagueStatus}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {data.eliminationRule && (
            <div className="p-3 rounded-lg bg-indigo-50/70 border border-indigo-200 text-[11px] text-indigo-950">
              <strong>Elimination &amp; Winner Rules:</strong> {data.eliminationRule}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
