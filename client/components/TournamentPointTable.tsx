"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Table,
  Trophy,
  Crosshair,
  RefreshCw,
  ArrowUpRight,
  Users,
  CheckCircle2,
  Info,
} from "lucide-react";

export interface PointTableRow {
  rank: number;
  teamName: string;
  squadToken?: string;
  gameIdTag?: string;
  leagueGroup?: string;
  leagueStatus?: string;
  matchesPlayed: number;
  wins: number;
  bestPlacement: number | null;
  latestPlacement: number | null;
  eliminations: number;
  placementPoints: number;
  eliminationPoints: number;
  totalPoints: number;
  hasResults: boolean;
}

export interface PointTableTournamentMeta {
  id: string;
  title: string;
  slug: string;
  game: string;
  matchType: string;
  format: string;
  status: string;
  tournamentDate: string;
  registrationEnd: string;
  maxSlots: number;
  registeredSlots: number;
  prizePool: number;
  isMegaMatch: boolean;
  isLeagueTournament: boolean;
  leagueConfig: {
    leagueMode?: "1v1_elimination" | "battle_royale_points";
    lobbySize?: number;
    groupsCount?: number;
    advancingSlots?: number;
    eliminationRule?: string;
    fixturesGenerated?: boolean;
  } | null;
  scoringRules: {
    placementPoints: Record<string, number>;
    eliminationPoints: number;
  };
}

interface PointTableApiResponse {
  success: boolean;
  data?: {
    tournament: PointTableTournamentMeta;
    groups: string[];
    rows: PointTableRow[];
    summary: {
      totalTeams: number;
      scoredTeams: number;
      totalMatchesRecorded: number;
    };
  };
  error?: string;
}

interface TournamentPointTableProps {
  tournamentId: string;
  showTournamentLink?: boolean;
  showLeaderboardsLink?: boolean;
}

export default function TournamentPointTable({
  tournamentId,
  showTournamentLink = false,
  showLeaderboardsLink = false,
}: TournamentPointTableProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tournament, setTournament] = useState<PointTableTournamentMeta | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [rows, setRows] = useState<PointTableRow[]>([]);
  const [summary, setSummary] = useState({
    totalTeams: 0,
    scoredTeams: 0,
    totalMatchesRecorded: 0,
  });
  const [selectedGroup, setSelectedGroup] = useState<string>("all");

  const fetchPointTable = useCallback(async () => {
    if (!tournamentId) return;
    setLoading(true);
    setError(null);
    setSelectedGroup("all");
    try {
      const res = await fetch(`/api/tournaments/${tournamentId}/point-table`, {
        cache: "no-store",
      });
      const json: PointTableApiResponse = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setError(json.error || "Unable to load point table");
        setRows([]);
      } else {
        setTournament(json.data.tournament);
        setGroups(json.data.groups || []);
        setRows(json.data.rows || []);
        setSummary(
          json.data.summary || {
            totalTeams: json.data.rows.length,
            scoredTeams: 0,
            totalMatchesRecorded: 0,
          }
        );
      }
    } catch {
      setError("Network error while loading point table");
    } finally {
      setLoading(false);
    }
  }, [tournamentId]);

  useEffect(() => {
    void fetchPointTable();
  }, [fetchPointTable]);

  const filteredRows = useMemo(() => {
    if (selectedGroup === "all") return rows;
    return rows
      .filter((r) => r.leagueGroup === selectedGroup)
      .map((r, idx) => ({ ...r, rank: idx + 1 }));
  }, [rows, selectedGroup]);

  const placementEntries = useMemo(() => {
    const table = tournament?.scoringRules?.placementPoints || {};
    return Object.entries(table).sort((a, b) => Number(a[0]) - Number(b[0]));
  }, [tournament]);

  const advancingThreshold =
    tournament?.isLeagueTournament && tournament.leagueConfig?.advancingSlots
      ? tournament.leagueConfig.advancingSlots
      : 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="p-5 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-indigo-50/40">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200 shadow-2xs">
              <Table className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 font-mono uppercase tracking-wider">
                  Official Point Table
                </h3>
                {tournament && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-mono font-semibold text-slate-700 uppercase">
                    {tournament.game === "bgmi" ? "BGMI" : "Free Fire"} · {tournament.format.toUpperCase()}
                  </span>
                )}
                {tournament?.isLeagueTournament && (
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 border border-indigo-200 text-[10px] font-mono font-bold text-indigo-700 uppercase">
                    League Standings
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {tournament ? tournament.title : "Live placement, kill, and total standings"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={fetchPointTable}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-mono font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            {showTournamentLink && tournament && (
              <Link
                href={`/tournaments/${tournament.id}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-mono font-semibold transition-colors"
              >
                <span>Open Tournament</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}

            {showLeaderboardsLink && tournament && (
              <Link
                href={`/leaderboards?tab=point-table&tournamentId=${tournament.id}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-mono font-semibold transition-colors"
              >
                <span>All Point Tables</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>

        {/* Summary Stats + Group Filter */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
              <Users className="h-3 w-3 text-slate-500" />
              <span>{summary.totalTeams} Registered Teams</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
              <span>{summary.scoredTeams} Scored</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
              <Trophy className="h-3 w-3 text-amber-600" />
              <span>{summary.totalMatchesRecorded} Matches Verified</span>
            </span>
            {tournament?.isLeagueTournament &&
              tournament.leagueConfig?.leagueMode !== "1v1_elimination" &&
              advancingThreshold > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                  🎯 Top {advancingThreshold} Qualify for Final
                </span>
              )}
          </div>

          {groups.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setSelectedGroup("all")}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                  selectedGroup === "all"
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                }`}
              >
                All Groups
              </button>
              {groups.map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setSelectedGroup(grp)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                    selectedGroup === grp
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {grp}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Body */}
      {loading ? (
        <div className="p-8 space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-11 w-full rounded-lg bg-slate-100 animate-pulse border border-slate-200/60"
            />
          ))}
        </div>
      ) : error ? (
        <div className="p-8 text-center">
          <p className="text-xs font-medium text-rose-600">{error}</p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <Table className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">
            No teams registered on the Point Table yet
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Squads appear here automatically as soon as they enroll, and scores update live once organizers verify match results.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4 w-16">#</th>
                <th className="py-3 px-4">Squad / Player</th>
                <th className="py-3 px-3 text-center">M</th>
                <th className="py-3 px-3 text-center">Wins</th>
                <th className="py-3 px-3 text-center">Best</th>
                <th className="py-3 px-3 text-center">Place Pts</th>
                <th className="py-3 px-3 text-center">Kills</th>
                <th className="py-3 px-4 text-right">Total Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRows.map((row, idx) => {
                const isPointTableBrLeague =
                  tournament?.isLeagueTournament &&
                  tournament.leagueConfig?.leagueMode !== "1v1_elimination";
                const isAdvancing =
                  isPointTableBrLeague &&
                  selectedGroup === "all" &&
                  advancingThreshold > 0 &&
                  row.rank <= advancingThreshold;

                let rankBadgeClass =
                  "bg-slate-100 text-slate-600 border-slate-200";
                if (row.hasResults) {
                  if (row.rank === 1) {
                    rankBadgeClass =
                      "bg-amber-100 text-amber-800 border-amber-300 font-extrabold";
                  } else if (row.rank === 2) {
                    rankBadgeClass =
                      "bg-slate-200 text-slate-800 border-slate-300 font-bold";
                  } else if (row.rank === 3) {
                    rankBadgeClass =
                      "bg-orange-100 text-orange-800 border-orange-300 font-bold";
                  }
                }

                return (
                  <tr
                    key={`${row.teamName}-${row.rank}-${idx}`}
                    className={`transition-colors hover:bg-slate-50/80 ${
                      isAdvancing ? "bg-emerald-50/30" : ""
                    }`}
                  >
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex h-6 min-w-6 px-1.5 items-center justify-center rounded-md border text-[11px] font-mono ${rankBadgeClass}`}
                      >
                        #{row.rank}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900">
                          {row.teamName}
                        </span>
                        {row.leagueGroup && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-mono font-semibold">
                            {row.leagueGroup}
                          </span>
                        )}
                        {row.leagueStatus && row.leagueStatus !== "registered" && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase border ${
                              row.leagueStatus === "winner"
                                ? "bg-amber-100 text-amber-800 border-amber-300"
                                : row.leagueStatus === "advanced"
                                  ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                                  : row.leagueStatus === "eliminated"
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : "bg-slate-100 text-slate-700 border-slate-200"
                            }`}
                          >
                            {row.leagueStatus}
                          </span>
                        )}
                      </div>
                      {(row.gameIdTag || row.squadToken) && (
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex items-center gap-2">
                          {row.gameIdTag && <span>Lead: {row.gameIdTag}</span>}
                          {row.squadToken && <span>Token: {row.squadToken}</span>}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-slate-700">
                      {row.matchesPlayed}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-slate-700">
                      {row.wins}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-slate-700">
                      {row.bestPlacement !== null ? `#${row.bestPlacement}` : "—"}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold text-slate-800">
                      {row.placementPoints}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-slate-700">
                      <span className="inline-flex items-center gap-1 justify-center">
                        <Crosshair className="h-3 w-3 text-rose-500" />
                        <span>{row.eliminations}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      <span className="inline-flex items-center justify-end px-2.5 py-1 rounded-md bg-slate-900 text-white text-xs font-extrabold">
                        {row.totalPoints}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Scoring Rules Footer */}
      {tournament && (
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-600">
            <span className="inline-flex items-center gap-1 font-bold text-slate-700 mr-1">
              <Info className="h-3 w-3 text-indigo-600" />
              Scoring Matrix:
            </span>
            {placementEntries.map(([rank, pts]) => (
              <span
                key={rank}
                className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700"
              >
                #{rank}: {pts}pts
              </span>
            ))}
            <span className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              1 Kill: {tournament.scoringRules.eliminationPoints}pt
            </span>
          </div>
          {summary.scoredTeams === 0 && summary.totalTeams > 0 && (
            <p className="text-[11px] text-slate-500">
              Match results have not been verified yet. Registered squads are seeded in the Point Table and will rank live once results are approved.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
