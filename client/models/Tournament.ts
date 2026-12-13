import mongoose, { Schema, Document, Model } from "mongoose";

export interface IScoringRules {
  placementPoints: Record<string, number>; // e.g. {"1": 15, "2": 12, "3": 10, ...}
  eliminationPoints: number; // e.g. 1
}

export interface IRankPrize {
  rank: string; // e.g. "1st Place (Champion)", "2nd Place", "3rd Place"
  reward: number; // e.g. 7500
  percentage?: number; // e.g. 50
}

export interface ITournamentEligibility {
  minMatchesLast7Days: number;
  minAvgKillsLast7Days: number;
}

export interface ITournament extends Document {
  title: string;
  slug: string;
  game: "bgmi" | "freefire";
  matchType: "battle_royale" | "tdm_1v1" | "tdm_4v4";
  format: "1v1" | "solo" | "duo" | "squad";
  organizer: mongoose.Types.ObjectId;
  bannerUrl: string;
  streamUrl?: string;
  youtubeStreamUrl?: string;
  description: string;
  entryFee: number; // Always 0 (free-entry compliance)
  prizePool: number; // In INR
  prizeDistribution?: IRankPrize[];
  maxSlots: number;
  registeredSlots: number;
  registrationStart: Date;
  registrationEnd: Date;
  tournamentDate: Date;
  status: "draft" | "registration_open" | "registration_closed" | "live" | "completed" | "cancelled";
  commissionRateSnapshot: number; // Snapshot of organizer commission at publish time
  scoringRules: IScoringRules;
  rules: string;
  codeOfConduct?: string;
  visibility: "public" | "private";
  privateToken?: string;
  passCost: number; // e.g. 5 for 1v1 TDM, 0 for free BR
  allowPassBypass: boolean; // Allow 5-pass High-Priority bypass when 7d stats not met
  bypassPassCost: number;
  eligibility: ITournamentEligibility;
  isMegaMatch: boolean;
  seriesRequiredMatches: number;
  qualifierLockAt?: Date;
  overflowStatus: "not_locked" | "locked_direct" | "play_in_scheduled" | "groups_scheduled" | "finalized";
  overflowStrategy: "play_in_eliminator" | "multi_group_league";
  isLeagueTournament: boolean;
  leagueConfig?: {
    leagueMode?: "1v1_elimination" | "battle_royale_points";
    lobbySize: number;
    groupsCount: number;
    advancingSlots: number;
    eliminationRule: string;
    fixturesGenerated: boolean;
    fixturesGeneratedAt?: Date;
  };
  matchRoomCredentials?: {
    roomId: string;
    roomPassword: string;
    announcedAt?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const TournamentSchema = new Schema<ITournament>(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, index: true },
    game: { type: String, enum: ["bgmi", "freefire"], required: true, index: true },
    matchType: {
      type: String,
      enum: ["battle_royale", "tdm_1v1", "tdm_4v4"],
      default: "battle_royale",
      index: true,
    },
    format: { type: String, enum: ["1v1", "solo", "duo", "squad"], default: "squad" },
    organizer: { type: Schema.Types.ObjectId, ref: "Organizer", required: true, index: true },
    bannerUrl: { type: String, default: "" },
    streamUrl: { type: String, default: "" },
    youtubeStreamUrl: { type: String, default: "" },
    description: { type: String, default: "" },
    entryFee: { type: Number, default: 0 },
    prizePool: { type: Number, default: 0 },
    prizeDistribution: [
      {
        rank: { type: String, required: true },
        reward: { type: Number, required: true },
        percentage: { type: Number },
      },
    ],
    maxSlots: { type: Number, default: 25 }, // e.g. 25 squads = 100 players
    registeredSlots: { type: Number, default: 0 },
    registrationStart: { type: Date, required: true },
    registrationEnd: { type: Date, required: true },
    tournamentDate: { type: Date, required: true },
    status: {
      type: String,
      enum: ["draft", "registration_open", "registration_closed", "live", "completed", "cancelled"],
      default: "registration_open",
      index: true,
    },
    commissionRateSnapshot: { type: Number, default: 10.0 },
    scoringRules: {
      placementPoints: {
        type: Map,
        of: Number,
        default: {
          "1": 15,
          "2": 12,
          "3": 10,
          "4": 8,
          "5": 6,
          "6": 4,
          "7": 2,
          "8": 1,
          "9": 1,
          "10": 1,
          "11": 0,
        },
      },
      eliminationPoints: { type: Number, default: 1.0 },
    },
    rules: { type: String, default: "Standard esports competitive guidelines apply. Mobile devices only. Emulators prohibited." },
    codeOfConduct: { type: String, default: "Esports fair play policy applies. Toxicity, abusive language, cheating, and falsified results lead to instant disqualification." },
    visibility: { type: String, enum: ["public", "private"], default: "public", index: true },
    privateToken: { type: String, sparse: true, index: true },
    passCost: { type: Number, default: 0, min: 0 },
    allowPassBypass: { type: Boolean, default: true },
    bypassPassCost: { type: Number, default: 5, min: 0 },
    eligibility: {
      minMatchesLast7Days: { type: Number, default: 0, min: 0 },
      minAvgKillsLast7Days: { type: Number, default: 0, min: 0 },
    },
    isMegaMatch: { type: Boolean, default: false, index: true },
    seriesRequiredMatches: { type: Number, default: 7, min: 1 },
    qualifierLockAt: { type: Date },
    overflowStatus: {
      type: String,
      enum: ["not_locked", "locked_direct", "play_in_scheduled", "groups_scheduled", "finalized"],
      default: "not_locked",
    },
    overflowStrategy: {
      type: String,
      enum: ["play_in_eliminator", "multi_group_league"],
      default: "play_in_eliminator",
    },
    isLeagueTournament: { type: Boolean, default: false, index: true },
    leagueConfig: {
      leagueMode: {
        type: String,
        enum: ["1v1_elimination", "battle_royale_points"],
        default: "battle_royale_points",
      },
      lobbySize: { type: Number, default: 25, min: 2 },
      groupsCount: { type: Number, default: 0, min: 0 },
      advancingSlots: { type: Number, default: 25, min: 1 },
      eliminationRule: { type: String, default: "" },
      fixturesGenerated: { type: Boolean, default: false },
      fixturesGeneratedAt: { type: Date },
    },
    matchRoomCredentials: {
      roomId: { type: String, default: "" },
      roomPassword: { type: String, default: "" },
      announcedAt: { type: Date },
    },
  },
  { timestamps: true }
);

if (process.env.NODE_ENV !== "production" && mongoose.models.Tournament) {
  delete mongoose.models.Tournament;
}

export const Tournament: Model<ITournament> =
  mongoose.models.Tournament || mongoose.model<ITournament>("Tournament", TournamentSchema);

export default Tournament;
