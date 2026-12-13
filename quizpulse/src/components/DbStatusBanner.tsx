'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink } from 'lucide-react';

export function DbStatusBanner() {
  const [issue, setIssue] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/health/db')
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setIssue(
            data.error ||
              'Database is unreachable. Check your MongoDB Atlas Network Access whitelist.'
          );
        }
      })
      .catch(() => {
        // Ignore transient client abort
      });
  }, []);

  if (!issue) return null;

  return (
    <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-left text-xs text-amber-950 shadow-sm">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div className="space-y-1.5">
          <p className="font-extrabold">Database Connection Required</p>
          <p className="leading-relaxed text-amber-900">{issue}</p>
          <a
            href="https://cloud.mongodb.com/v2/6b1a95e7a33c46fed62571cd#/security/network/accessList"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-extrabold text-kahoot-purple hover:underline"
          >
            <span>Allow 0.0.0.0/0 in Atlas Network Access</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
