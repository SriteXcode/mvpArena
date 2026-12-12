import mongoose, { Schema, Document, Model } from "mongoose";

export type MegaEnrollmentStatus =
  | "interested"
  | "in_progress"
  | "qualified"
  | "bye_to_final"
  | "assigned_play_in"
  | "assigned_group"
  | "eliminated"
  | "finalist";

export interface ILinkedSeriesRegistration {
  registration?: mongoose.Types.ObjectId;
  tournament: mongoose.Types.ObjectId;
  attachedAt: Date;
}

export interface IMegaMatchEnrollment extends Document {
  megaTournament: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId;
  teamName: string;
  seriesKeyCode: string;
  seriesMatchesCounted: number;
  seriesKills: number;
  seriesPoints: number;
  linkedRegistrations: ILinkedSeriesRegistration[];
  status: MegaEnrollmentStatus;
  assignedGroup?: string;
  assignedMatch?: mongoose.Types.ObjectId;
  emailRemindersEnabled: boolean;
  whatsappRemindersEnabled: boolean;
  lastReminderSentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const LinkedSeriesRegistrationSchema = new Schema<ILinkedSeriesRegistration>(
  {
    registration: { type: Schema.Types.ObjectId, ref: "TournamentRegistration" },
    tournament: { type: Schema.Types.ObjectId, ref: "Tournament", required: true },
    attachedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const MegaMatchEnrollmentSchema = new Schema<IMegaMatchEnrollment>(
  {
    megaTournament: { type: Schema.Types.ObjectId, ref: "Tournament", required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    teamName: { type: String, required: true, trim: true },
    seriesKeyCode: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    seriesMatchesCounted: { type: Number, default: 0, min: 0 },
    seriesKills: { type: Number, default: 0, min: 0 },
    seriesPoints: { type: Number, default: 0, min: 0 },
    linkedRegistrations: { type: [LinkedSeriesRegistrationSchema], default: [] },
    status: {
      type: String,
      enum: [
        "interested",
        "in_progress",
        "qualified",
        "bye_to_final",
        "assigned_play_in",
        "assigned_group",
        "eliminated",
        "finalist",
      ],
      default: "interested",
      index: true,
    },
    assignedGroup: { type: String, default: "" },
    assignedMatch: { type: Schema.Types.ObjectId, ref: "Match" },
    emailRemindersEnabled: { type: Boolean, default: true },
    whatsappRemindersEnabled: { type: Boolean, default: true },
    lastReminderSentAt: { type: Date },
  },
  { timestamps: true }
);

MegaMatchEnrollmentSchema.index({ megaTournament: 1, user: 1 }, { unique: true });

export const MegaMatchEnrollment: Model<IMegaMatchEnrollment> =
  mongoose.models.MegaMatchEnrollment ||
  mongoose.model<IMegaMatchEnrollment>("MegaMatchEnrollment", MegaMatchEnrollmentSchema);

export default MegaMatchEnrollment;
