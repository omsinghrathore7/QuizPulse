'use client';

import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { OtpAuthCard } from '@/components/OtpAuthCard';

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F2F2F2]">
          <Loader2 className="h-8 w-8 animate-spin text-kahoot-purple" />
        </div>
      }
    >
      <OtpAuthCard initialMode="signup" />
    </Suspense>
  );
}
