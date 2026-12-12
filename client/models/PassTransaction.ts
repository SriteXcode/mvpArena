import mongoose, { Schema, Document, Model } from "mongoose";

export type PassTransactionType =
  | "referral_earned"
  | "match_entry_spent"
  | "high_priority_bypass"
  | "match_cancelled_refund"
  | "admin_adjustment";

export interface IPassTransaction extends Document {
  user: mongoose.Types.ObjectId;
  type: PassTransactionType;
  amount: number;
  balanceAfter: number;
  tournament?: mongoose.Types.ObjectId;
  referredUser?: mongoose.Types.ObjectId;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const PassTransactionSchema = new Schema<IPassTransaction>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: {
      type: String,
      enum: [
        "referral_earned",
        "match_entry_spent",
        "high_priority_bypass",
        "match_cancelled_refund",
        "admin_adjustment",
      ],
      required: true,
      index: true,
    },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    tournament: { type: Schema.Types.ObjectId, ref: "Tournament", index: true },
    referredUser: { type: Schema.Types.ObjectId, ref: "User" },
    description: { type: String, required: true },
  },
  { timestamps: true }
);

export const PassTransaction: Model<IPassTransaction> =
  mongoose.models.PassTransaction ||
  mongoose.model<IPassTransaction>("PassTransaction", PassTransactionSchema);

export default PassTransaction;
