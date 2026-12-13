import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      error:
        'Password login is disabled. Use Email + 6-digit OTP via /api/auth/otp/request and /api/auth/otp/verify.',
    },
    { status: 410 }
  );
}
