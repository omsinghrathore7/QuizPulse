'use client';

import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { HomeDashboardView } from '@/components/HomeDashboardView';

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7]">
          <Loader2 className="h-9 w-9 animate-spin text-kahoot-purple" />
        </div>
      }
    >
      <HomeDashboardView />
    </Suspense>
  );
}
