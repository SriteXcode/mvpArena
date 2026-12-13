import mongoose, { Schema, Document, Model } from "mongoose";

export interface IMatch extends Document {
  tournament: mongoose.Types.ObjectId;
  matchNumber: number;
  submatchTitle?: string;
  roundNumber?: number;
  scheduledAt: Date;
  roomId?: string;
  roomPassword?: string;
  streamUrl?: string;
  youtubeStreamUrl?: string;
  credentialsReleasedAt?: Date;
  status: "scheduled" | "live" | "completed" | "cancelled";
  stage: "standard" | "play_in_eliminator" | "group_heat" | "grand_final";
  groupLabel?: string;
  advancingSlots?: number;
  eliminationCount?: number;
  eliminationRuleText?: string;
  participatingEnrollments?: mongoose.Types.ObjectId[];
  participatingRegistrations?: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const MatchSchema = new Schema<IMatch>(
  {
    tournament: { type: Schema.Types.ObjectId, ref: "Tournament", required: true, index: true },
    matchNumber: { type: Number, required: true },
    submatchTitle: { type: String, default: "" },
    roundNumber: { type: Number, default: 1 },
    scheduledAt: { type: Date, required: true },
    roomId: { type: String, default: "" },
    roomPassword: { type: String, default: "" },
    streamUrl: { type: String, default: "" },
    youtubeStreamUrl: { type: String, default: "" },
    credentialsReleasedAt: { type: Date },
    status: {
      type: String,
      enum: ["scheduled", "live", "completed", "cancelled"],
      default: "scheduled",
      index: true,
    },
    stage: {
      type: String,
      enum: ["standard", "play_in_eliminator", "group_heat", "grand_final"],
      default: "standard",
      index: true,
    },
    groupLabel: { type: String, default: "" },
    advancingSlots: { type: Number, default: 0 },
    eliminationCount: { type: Number, default: 0 },
    eliminationRuleText: { type: String, default: "" },
    participatingEnrollments: [{ type: Schema.Types.ObjectId, ref: "MegaMatchEnrollment" }],
    participatingRegistrations: [{ type: Schema.Types.ObjectId, ref: "TournamentRegistration" }],
  },
  { timestamps: true }
);

if (process.env.NODE_ENV !== "production" && mongoose.models.Match) {
  delete mongoose.models.Match;
}

export const Match: Model<IMatch> =
  mongoose.models.Match || mongoose.model<IMatch>("Match", MatchSchema);

export default Match;
