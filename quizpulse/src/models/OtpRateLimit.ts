import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IOtpRateLimit extends Document {
  key: string;
  count: number;
  expiresAt: Date;
}

const OtpRateLimitSchema = new Schema<IOtpRateLimit>({
  key: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  count: {
    type: Number,
    default: 1,
  },
  expiresAt: {
    type: Date,
    required: true,
    default: () => new Date(Date.now() + 15 * 60 * 1000),
    index: { expires: 0 },
  },
});

export const OtpRateLimit: Model<IOtpRateLimit> =
  mongoose.models.OtpRateLimit ||
  mongoose.model<IOtpRateLimit>('OtpRateLimit', OtpRateLimitSchema);
