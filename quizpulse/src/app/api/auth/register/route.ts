import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/mongodb';
import { validateRealEmail } from '@/lib/emailValidation';
import {
  checkAndIncrementRateLimit,
  getClientIp,
  isEmailAllowedByPolicy,
} from '@/lib/rateLimit';
import { User } from '@/models/User';

const registerSchema = z.object({
  email: z.string().trim().min(3, 'Email is required').max(254),
  name: z.string().trim().min(2, 'Full name is required (min 2 chars)').max(60),
});

const AVATAR_COLORS = ['#0F4C81', '#0284C7', '#E11D48', '#059669', '#D97706'];

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid registration input.' },
        { status: 400 }
      );
    }

    const emailCheck = await validateRealEmail(parsed.data.email);
    if (!emailCheck.ok) {
      return NextResponse.json({ error: emailCheck.error }, { status: 400 });
    }

    const email = emailCheck.email;
    if (!isEmailAllowedByPolicy(email)) {
      return NextResponse.json(
        { error: 'This email domain or address is not authorized to register.' },
        { status: 403 }
      );
    }

    await connectDB();

    const ip = getClientIp(req);
    const ipLimit = await checkAndIncrementRateLimit(`reg_ip:${ip}`, 5, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many registration attempts from your IP. Try again later.' },
        { status: 429 }
      );
    }

    const existing = await User.findOne({ email });
    if (existing) {
      if (existing.emailVerified !== false) {
        return NextResponse.json(
          {
            error:
              'This email is already registered. Switch to Host Sign In to request your OTP.',
          },
          { status: 409 }
        );
      }
      // Update pending unverified account's display name cleanly
      existing.name = parsed.data.name;
      await existing.save();
      return NextResponse.json({
        ok: true,
        registered: true,
        email: existing.email,
      });
    }

    const emailPrefix = email.split('@')[0].slice(0, 40) || 'host';
    const created = await User.create({
      email,
      name: parsed.data.name,
      username: emailPrefix,
      role: 'host',
      emailVerified: false,
      avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
      completedTasks: ['create-account'],
      lastLogin: new Date(),
    });

    return NextResponse.json(
      {
        ok: true,
        registered: true,
        email: created.email,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Register error:', err);
    return NextResponse.json(
      { error: 'Registration failed. Please try again.' },
      { status: 500 }
    );
  }
}
