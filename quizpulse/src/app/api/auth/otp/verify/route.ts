import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/mongodb';
import { User } from '@/models/User';
import { OtpToken } from '@/models/OtpToken';
import {
  AUTH_COOKIE_NAME,
  signAuthToken,
  verifyOtpHash,
} from '@/lib/auth';
import { normalizeEmail } from '@/lib/emailValidation';

const verifySchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  name: z.string().trim().min(1).max(60).optional(),
});

const AVATAR_COLORS = ['#46178F', '#1368CE', '#E21B3C', '#26890C', '#D89E00'];
const MAX_VERIFY_ATTEMPTS = 3;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid verification input.' },
        { status: 400 }
      );
    }

    const email = normalizeEmail(parsed.data.email);
    const otp = parsed.data.otp;

    await connectDB();

    const tokenDoc = await OtpToken.findOne({ email }).sort({ createdAt: -1 });
    if (!tokenDoc || tokenDoc.expiresAt <= new Date()) {
      if (tokenDoc) {
        await OtpToken.deleteOne({ _id: tokenDoc._id });
      }
      return NextResponse.json(
        { error: 'OTP expired or not found. Please request a new 6-digit code.' },
        { status: 401 }
      );
    }

    if (tokenDoc.attempts >= MAX_VERIFY_ATTEMPTS) {
      await OtpToken.deleteOne({ _id: tokenDoc._id });
      return NextResponse.json(
        {
          error:
            'Maximum 3 attempts exceeded for this OTP. Please request a new code.',
        },
        { status: 429 }
      );
    }

    const valid = verifyOtpHash(email, otp, tokenDoc.otpHash);
    if (!valid) {
      const nextAttempts = tokenDoc.attempts + 1;
      if (nextAttempts >= MAX_VERIFY_ATTEMPTS) {
        await OtpToken.deleteOne({ _id: tokenDoc._id });
        return NextResponse.json(
          {
            error:
              'Invalid code. Maximum 3 attempts exceeded — please request a new OTP.',
          },
          { status: 429 }
        );
      }

      await OtpToken.updateOne(
        { _id: tokenDoc._id },
        { $set: { attempts: nextAttempts } }
      );

      const remaining = MAX_VERIFY_ATTEMPTS - nextAttempts;
      return NextResponse.json(
        {
          error: `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        },
        { status: 401 }
      );
    }

    // Single-use OTP: consume immediately upon verification
    await OtpToken.deleteMany({ email });

    const emailPrefix = email.split('@')[0].slice(0, 40) || 'host';
    const defaultName =
      parsed.data.name?.trim() || emailPrefix;

    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({
        email,
        name: defaultName,
        username: emailPrefix,
        role: 'host',
        avatarColor:
          AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
        completedTasks: ['create-account'],
        lastLogin: new Date(),
      });
    } else {
      user.lastLogin = new Date();
      if (!user.username) {
        user.username = emailPrefix;
      }
      if (parsed.data.name?.trim()) {
        user.name = parsed.data.name.trim();
      }
      await user.save();
    }

    const jwt = await signAuthToken({
      userId: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
    });

    const isHttps =
      req.nextUrl.protocol === 'https:' ||
      (req.headers.get('x-forwarded-proto') || '').toLowerCase().includes('https');

    const response = NextResponse.json({
      token: jwt,
      user: {
        id: user._id.toString(),
        name: user.name,
        username: user.username || emailPrefix,
        email: user.email,
        phone: user.phone || '',
        role: user.role,
        avatarColor: user.avatarColor || '#0F9D8A',
        isVerifiedBadge: Boolean(user.isVerifiedBadge),
        plan: user.plan || 'free',
        childProfiles: user.childProfiles || [],
        completedTasks: user.completedTasks || ['create-account'],
      },
    });

    response.cookies.set(AUTH_COOKIE_NAME, jwt, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (err) {
    console.error('POST /api/auth/otp/verify error:', err);
    return NextResponse.json(
      { error: 'OTP verification failed.' },
      { status: 500 }
    );
  }
}
