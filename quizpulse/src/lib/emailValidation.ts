import dns from 'dns';
import disposableDomainsList from 'disposable-email-domains';

const EXTRA_DISPOSABLE_DOMAINS = [
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  '10minutemail.com',
  '10minutemail.net',
  'guerrillamail.com',
  'guerrillamailblock.com',
  'sharklasers.com',
  'yopmail.com',
  'yopmail.fr',
  'trashmail.com',
  'trashmail.net',
  'getnada.com',
  'nada.email',
  'fakeinbox.com',
  'dispostable.com',
  'maildrop.cc',
  'throwawaymail.com',
  'mintemail.com',
  'mohmal.com',
  'emailondeck.com',
  'burnermail.io',
  'tempail.com',
  'inboxkitten.com',
];

const DISPOSABLE_SET = new Set<string>([
  ...(Array.isArray(disposableDomainsList) ? disposableDomainsList : []),
  ...EXTRA_DISPOSABLE_DOMAINS,
]);

// Strict RFC-5322-aligned practical email regex
const EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isDisposableDomain(domain: string): boolean {
  const parts = domain.toLowerCase().split('.');
  for (let i = 0; i <= parts.length - 2; i++) {
    const candidate = parts.slice(i).join('.');
    if (DISPOSABLE_SET.has(candidate)) {
      return true;
    }
  }
  return false;
}

async function resolveMxWithTimeout(domain: string, timeoutMs = 7000) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await Promise.race([
        dns.promises.resolveMx(domain),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('DNS MX lookup timed out')), timeoutMs)
        ),
      ]);
    } catch (err) {
      if (attempt === 1) throw err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return [];
}

export async function validateRealEmail(rawEmail: string): Promise<{
  ok: boolean;
  email: string;
  domain?: string;
  error?: string;
}> {
  const email = normalizeEmail(rawEmail);

  if (!email || email.length > 254) {
    return { ok: false, email, error: 'Please enter a valid email address.' };
  }

  const [localPart, domain] = email.split('@');
  if (
    !localPart ||
    !domain ||
    localPart.length > 64 ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    !EMAIL_REGEX.test(email)
  ) {
    return {
      ok: false,
      email,
      error: 'Email format is invalid. Please enter a real email address.',
    };
  }

  if (isDisposableDomain(domain)) {
    return {
      ok: false,
      email,
      domain,
      error:
        'Disposable or temporary email addresses are not permitted. Use a permanent email address.',
    };
  }

  try {
    const mxRecords = await resolveMxWithTimeout(domain, 5000);
    const validMx = Array.isArray(mxRecords)
      ? mxRecords.filter((rec) => rec.exchange && rec.exchange.trim() !== '')
      : [];

    if (validMx.length === 0) {
      return {
        ok: false,
        email,
        domain,
        error: `Domain "${domain}" does not accept emails (no valid MX records found).`,
      };
    }

    return { ok: true, email, domain };
  } catch {
    return {
      ok: false,
      email,
      domain,
      error: `Unable to verify mail server (MX records) for "${domain}". Check the domain spelling.`,
    };
  }
}
