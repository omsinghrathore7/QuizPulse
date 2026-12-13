import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/mongodb';
import { OtpToken } from '@/models/OtpToken';
import { OtpRateLimit } from '@/models/OtpRateLimit';
import { validateRealEmail } from '@/lib/emailValidation';
import { hashOtp } from '@/lib/auth';
import { sendOtpEmail } from '@/lib/mailer';

const requestSchema = z.object({
  email: z.string().trim().min(3, 'Email is required').max(254),
});

const MAX_REQUESTS_PER_WINDOW = 3;
const WINDOW_MS = 15 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip') || 'unknown';
}

async function checkAndIncrementRateLimit(key: string): Promise<{
  allowed: boolean;
  retryAfterSec?: number;
}> {
  const now = new Date();
  const existing = await OtpRateLimit.findOne({ key });

  if (!existing || existing.expiresAt <= now) {
    await OtpRateLimit.findOneAndUpdate(
      { key },
      { $set: { count: 1, expiresAt: new Date(Date.now() + WINDOW_MS) } },
      { upsert: true, new: true }
    );
    return { allowed: true };
  }

  if (existing.count >= MAX_REQUESTS_PER_WINDOW) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((existing.expiresAt.getTime() - now.getTime()) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  await OtpRateLimit.updateOne({ _id: existing._id }, { $inc: { count: 1 } });
  return { allowed: true };
}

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
    const ip = getClientIp(req);

    await connectDB();

    // 2. Enforce max 3 OTP emails per 15 min per email & per IP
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
          error: `Rate limit reached from your IP (max 3 OTP requests per 15 minutes). Try again shortly.`,
        },
        { status: 429 }
      );
    }

    // 3. Generate cryptographically random 6-digit OTP & store hashed with 5-min TTL
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashOtp(email, otp);

    await OtpToken.deleteMany({ email });
    await OtpToken.create({
      email,
      otpHash,
      attempts: 0,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });

    // 4. Send real transactional OTP email
    try {
      await sendOtpEmail(email, otp);
    } catch (mailErr) {
      // Roll back unused token and rate limit if email delivery itself failed
      await OtpToken.deleteMany({ email });
      await OtpRateLimit.updateMany(
        { key: { $in: [`email:${email}`, `ip:${ip}`] }, count: { $gt: 0 } },
        { $inc: { count: -1 } }
      );
      throw mailErr;
    }

    return NextResponse.json({
      ok: true,
      email,
      expiresInSeconds: 300,
      message: `A 6-digit verification code was sent to ${email}.`,
    });
  } catch (err) {
    console.error('POST /api/auth/otp/request error:', err);
    const msg = err instanceof Error ? err.message : '';
    const isConfig =
      msg.includes('MONGODB_URI') ||
      msg.includes('Atlas') ||
      msg.includes('email provider not configured') ||
      msg.includes('Resend') ||
      msg.includes('Brevo');
    return NextResponse.json(
      {
        error: isConfig
          ? msg
          : 'Failed to send verification OTP. Please check email/SMTP configuration.',
      },
      { status: isConfig ? 503 : 500 }
    );
  }
}
