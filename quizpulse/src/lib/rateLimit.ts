import { NextRequest } from 'next/server';
import { OtpRateLimit } from '@/models/OtpRateLimit';

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip') || 'unknown';
}

export async function checkAndIncrementRateLimit(
  key: string,
  maxRequests = 3,
  windowMs = 15 * 60 * 1000
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const now = new Date();
  const existing = await OtpRateLimit.findOne({ key });

  if (!existing || existing.expiresAt <= now) {
    await OtpRateLimit.findOneAndUpdate(
      { key },
      { $set: { count: 1, expiresAt: new Date(Date.now() + windowMs) } },
      { upsert: true, new: true }
    );
    return { allowed: true };
  }

  if (existing.count >= maxRequests) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((existing.expiresAt.getTime() - now.getTime()) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  await OtpRateLimit.updateOne({ _id: existing._id }, { $inc: { count: 1 } });
  return { allowed: true };
}

export function isEmailAllowedByPolicy(email: string): boolean {
  const allowEmails = (process.env.ALLOWED_HOST_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowEmails.length > 0 && !allowEmails.includes(email.toLowerCase())) {
    return false;
  }

  const allowDomains = (process.env.ALLOWED_EMAIL_DOMAINS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowDomains.length > 0) {
    const domain = email.toLowerCase().split('@')[1] || '';
    if (!allowDomains.includes(domain)) return false;
  }

  return true;
}
