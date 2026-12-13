import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { connectDB } from '@/lib/mongodb';
import { User } from '@/models/User';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await getAuthUser();
  if (!auth) {
    return NextResponse.json(
      { user: null },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const fallbackUser = {
    id: auth.userId,
    name: auth.name,
    username: auth.email.split('@')[0] || auth.name,
    email: auth.email,
    phone: '',
    role: auth.role,
    avatarColor: '#0F9D8A',
    isVerifiedBadge: false,
    plan: 'free' as const,
    childProfiles: [],
    completedTasks: ['create-account'],
  };

  try {
    const dbUser = await Promise.race([
      (async () => {
        await connectDB();
        return User.findById(auth.userId).lean();
      })(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);

    if (!dbUser) {
      return NextResponse.json(
        { user: fallbackUser },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        user: {
          id: dbUser._id.toString(),
          name: dbUser.name,
          username: dbUser.username || dbUser.email.split('@')[0] || dbUser.name,
          email: dbUser.email,
          phone: dbUser.phone || '',
          role: dbUser.role,
          avatarColor: dbUser.avatarColor || '#0F9D8A',
          isVerifiedBadge: Boolean(dbUser.isVerifiedBadge),
          plan: dbUser.plan || 'free',
          childProfiles: dbUser.childProfiles || [],
          completedTasks: dbUser.completedTasks || ['create-account'],
          lastLogin: dbUser.lastLogin,
          createdAt: dbUser.createdAt,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { user: fallbackUser },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
