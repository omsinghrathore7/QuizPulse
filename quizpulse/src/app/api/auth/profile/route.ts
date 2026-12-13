import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { connectDB } from '@/lib/mongodb';
import { requireAuth } from '@/lib/auth';
import { User } from '@/models/User';

const profilePatchSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  username: z.string().trim().min(1).max(40).optional(),
  phone: z.string().trim().max(25).optional(),
  avatarColor: z.string().trim().max(20).optional(),
  isVerifiedBadge: z.boolean().optional(),
  plan: z.enum(['free', 'plus', 'gold']).optional(),
  addChildProfile: z
    .object({
      name: z.string().trim().min(1).max(40),
      avatarColor: z.string().trim().max(20).optional(),
    })
    .optional(),
  removeChildProfileId: z.string().optional(),
  toggleTaskId: z.string().trim().max(60).optional(),
  completeTaskId: z.string().trim().max(60).optional(),
});

function serializeUser(doc: {
  _id: { toString(): string };
  name: string;
  username?: string;
  email: string;
  phone?: string;
  role: string;
  avatarColor?: string;
  isVerifiedBadge?: boolean;
  plan?: string;
  childProfiles?: Array<{
    id: string;
    name: string;
    avatarColor: string;
    createdAt?: Date;
  }>;
  completedTasks?: string[];
}) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    username: doc.username || doc.email.split('@')[0] || doc.name,
    email: doc.email,
    phone: doc.phone || '',
    role: doc.role,
    avatarColor: doc.avatarColor || '#0F9D8A',
    isVerifiedBadge: Boolean(doc.isVerifiedBadge),
    plan: (doc.plan as 'free' | 'plus' | 'gold') || 'free',
    childProfiles: doc.childProfiles || [],
    completedTasks: doc.completedTasks || ['create-account'],
  };
}

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    await connectDB();
    const doc = await User.findById(user.userId).lean();
    if (!doc) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }
    return NextResponse.json({ user: serializeUser(doc) });
  } catch (err) {
    console.error('GET /api/auth/profile error:', err);
    return NextResponse.json({ error: 'Failed to load profile' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const parsed = profilePatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid profile update' },
        { status: 400 }
      );
    }

    await connectDB();
    const doc = await User.findById(user.userId);
    if (!doc) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    const d = parsed.data;
    if (d.name !== undefined) doc.name = d.name;
    if (d.username !== undefined) doc.username = d.username;
    if (d.phone !== undefined) doc.phone = d.phone;
    if (d.avatarColor !== undefined) doc.avatarColor = d.avatarColor;
    if (d.isVerifiedBadge !== undefined) doc.isVerifiedBadge = d.isVerifiedBadge;
    if (d.plan !== undefined) doc.plan = d.plan;

    if (d.addChildProfile) {
      doc.childProfiles.push({
        id: uuidv4(),
        name: d.addChildProfile.name,
        avatarColor: d.addChildProfile.avatarColor || '#1368CE',
        createdAt: new Date(),
      });
    }

    if (d.removeChildProfileId) {
      doc.childProfiles = doc.childProfiles.filter(
        (c) => c.id !== d.removeChildProfileId
      );
    }

    if (d.toggleTaskId) {
      const exists = doc.completedTasks.includes(d.toggleTaskId);
      if (exists) {
        doc.completedTasks = doc.completedTasks.filter((t) => t !== d.toggleTaskId);
      } else {
        doc.completedTasks.push(d.toggleTaskId);
      }
    }

    if (d.completeTaskId && !doc.completedTasks.includes(d.completeTaskId)) {
      doc.completedTasks.push(d.completeTaskId);
    }

    await doc.save();
    return NextResponse.json({ user: serializeUser(doc) });
  } catch (err) {
    console.error('PATCH /api/auth/profile error:', err);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
