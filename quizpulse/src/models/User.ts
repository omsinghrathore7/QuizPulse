import mongoose, { Schema, Document, Model } from 'mongoose';

export type UserRole = 'host' | 'admin';
export type UserPlan = 'free' | 'plus' | 'gold';

export interface IChildProfile {
  id: string;
  name: string;
  avatarColor: string;
  createdAt: Date;
}

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  username?: string;
  email: string;
  phone?: string;
  role: UserRole;
  avatarColor: string;
  emailVerified?: boolean;
  isVerifiedBadge: boolean;
  plan: UserPlan;
  childProfiles: IChildProfile[];
  completedTasks: string[];
  lastLogin: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ChildProfileSchema = new Schema<IChildProfile>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    avatarColor: { type: String, default: '#1368CE' },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: false }
);

const UserSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 60,
      default: 'Host',
    },
    username: {
      type: String,
      trim: true,
      maxlength: 40,
      default: '',
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 25,
      default: '',
    },
    role: {
      type: String,
      enum: ['host', 'admin'],
      default: 'host',
      required: true,
    },
    avatarColor: {
      type: String,
      default: '#0F9D8A',
    },
    emailVerified: {
      type: Boolean,
      default: true,
    },
    isVerifiedBadge: {
      type: Boolean,
      default: false,
    },
    plan: {
      type: String,
      enum: ['free', 'plus', 'gold'],
      default: 'free',
    },
    childProfiles: {
      type: [ChildProfileSchema],
      default: [],
    },
    completedTasks: {
      type: [String],
      default: ['create-account'],
    },
    lastLogin: {
      type: Date,
      default: () => new Date(),
    },
  },
  {
    timestamps: true,
  }
);

export const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
