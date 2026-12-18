import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/mongodb';
import { User } from '@/models/User';
import { OtpToken } from '@/models/OtpToken';
import { OtpRateLimit } from '@/models/OtpRateLimit';
import { validateRealEmail } from '@/lib/emailValidation';
import { hashOtp } from '@/lib/auth';
import { sendOtpEmail } from '@/lib/mailer';
import {
  checkAndIncrementRateLimit,
  getClientIp,
  isEmailAllowedByPolicy,
} from '@/lib/rateLimit';

const requestSchema = z.object({
  email: z.string().trim().min(3, 'Email is required').max(254),
});

const OTP_TTL_MS = 5 * 60 * 1000;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Valid email is required.' },
        { status: 400 }
      );
    }

    // 1. Strict syntax, disposable domain blocklist, and DNS MX check
    const emailCheck = await validateRealEmail(parsed.data.email);
    if (!emailCheck.ok) {
      return NextResponse.json({ error: emailCheck.error }, { status: 400 });
    }

    const email = emailCheck.email;
    if (!isEmailAllowedByPolicy(email)) {
      return NextResponse.json(
        { error: 'Unauthorized email address.' },
        { status: 403 }
      );
    }

    const ip = getClientIp(req);
    await connectDB();

    // 2. CRITICAL: Prevent sending OTP mail to ANY unregistered / unauthorized email
    const registeredUser = await User.findOne({ email }).select('_id email').lean();
    if (!registeredUser) {
      return NextResponse.json(
        {
          error:
            'This email is not registered. Only registered emails can receive OTP codes — please use the Register tab first.',
          code: 'EMAIL_NOT_REGISTERED',
        },
        { status: 403 }
      );
    }

    // 3. Enforce max 3 OTP emails per 15 min per email & per IP
    const emailLimit = await checkAndIncrementRateLimit(`email:${email}`);
    if (!emailLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many OTP requests for this email. Try again in ${Math.ceil(
            (emailLimit.retryAfterSec || 60) / 60
          )} minute(s).`,
        },
        { status: 429 }
      );
    }

    const ipLimit = await checkAndIncrementRateLimit(`ip:${ip}`);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error:
            'Rate limit reached from your IP (max 3 OTP requests per 15 minutes). Try again shortly.',
        },
        { status: 429 }
      );
    }

    // 4. Generate cryptographically random 6-digit OTP & store hashed with 5-min TTL
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashOtp(email, otp);

    await OtpToken.deleteMany({ email });
    await OtpToken.create({
      email,
      otpHash,
      attempts: 0,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });

    // 5. Send real transactional OTP email strictly to the registered address
    try {
      await sendOtpEmail(email, otp);
    } catch (mailErr) {
      await OtpToken.deleteMany({ email });
      await OtpRateLimit.updateMany(
        { key: { $in: [`email:${email}`, `ip:${ip}`] }, count: { $gt: 0 } },
        { $inc: { count: -1 } }
      );

      const message =
        mailErr instanceof Error
          ? mailErr.message
          : 'Unable to deliver verification email.';
      return NextResponse.json({ error: message }, { status: 502 });
    }

    return NextResponse.json({
      ok: true,
      email,
      expiresInSeconds: OTP_TTL_MS / 1000,
      message: `A 6-digit verification code has been sent to ${email}.`,
    });
  } catch (err) {
    console.error('OTP request error:', err);
    return NextResponse.json(
      { error: 'Failed to process OTP request.' },
      { status: 500 }
    );
  }
}
