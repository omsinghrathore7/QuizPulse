import nodemailer from 'nodemailer';

function isConfiguredValue(val?: string): boolean {
  return Boolean(val && val.trim() && !val.trim().startsWith('your-'));
}

interface MailPayload {
  toEmail: string;
  subject: string;
  text: string;
  html: string;
  fromAddress: string;
}

async function sendViaResend(p: MailPayload): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: p.fromAddress,
      to: [p.toEmail],
      subject: p.subject,
      html: p.html,
      text: p.text,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    if (errBody.includes('only send testing emails to your own email address')) {
      throw new Error(
        'Resend sandbox sender (onboarding@resend.dev) only allows your own account email. To let other users log in, configure Gmail SMTP (SMTP_HOST/SMTP_USER/SMTP_PASS), Brevo (BREVO_API_KEY), or verify a domain in Resend.'
      );
    }
    throw new Error(`Resend email delivery failed: ${errBody}`);
  }
}

async function sendViaBrevo(p: MailPayload): Promise<void> {
  const senderMatch = p.fromAddress.match(/^(.*)<(.+)>$/);
  const sender = senderMatch
    ? { name: senderMatch[1].trim(), email: senderMatch[2].trim() }
    : { name: 'QuizPulse', email: p.fromAddress.trim() };

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY!.trim(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: [{ email: p.toEmail }],
      subject: p.subject,
      htmlContent: p.html,
      textContent: p.text,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Brevo email delivery failed: ${errBody}`);
  }
}

async function sendViaSmtp(p: MailPayload): Promise<void> {
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  const smtpFrom =
    isConfiguredValue(process.env.SMTP_FROM)
      ? process.env.SMTP_FROM!.trim()
      : p.fromAddress.includes('onboarding@resend.dev') &&
        isConfiguredValue(process.env.SMTP_USER)
      ? `QuizPulse <${process.env.SMTP_USER!.trim()}>`
      : p.fromAddress;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST!.trim(),
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER!.trim(),
      pass: process.env.SMTP_PASS!.trim(),
    },
  });

  await transporter.sendMail({
    from: smtpFrom,
    to: p.toEmail,
    subject: p.subject,
    text: p.text,
    html: p.html,
  });
}

export async function sendOtpEmail(toEmail: string, otp: string): Promise<void> {
  const fromAddress =
    process.env.EMAIL_FROM ||
    process.env.SMTP_USER ||
    'QuizPulse <no-reply@quizpulse.app>';

  const subject = `${otp} is your QuizPulse verification code`;
  const text = `Your QuizPulse 6-digit login code is: ${otp}\n\nThis code expires in 5 minutes and allows up to 3 verification attempts.\nIf you did not request this code, you can safely ignore this email.`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #f7f6fa; border-radius: 16px;">
      <div style="background: #46178f; color: #ffffff; padding: 20px 24px; border-radius: 12px 12px 0 0; text-align: center;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">QuizPulse Verification</h1>
      </div>
      <div style="background: #ffffff; padding: 28px 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
        <p style="margin: 0 0 16px; color: #334155; font-size: 15px;">Use this one-time 6-digit code to sign in to your QuizPulse host account:</p>
        <div style="background: #f1f5f9; border: 2px dashed #46178f; border-radius: 12px; padding: 16px; text-align: center; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #1e293b;">
          ${otp}
        </div>
        <p style="margin: 18px 0 0; color: #64748b; font-size: 13px; line-height: 1.5;">
          This code expires in <strong>5 minutes</strong> and allows up to <strong>3 attempts</strong>. If you did not request this login, ignore this email.
        </p>
      </div>
    </div>
  `;

  const payload: MailPayload = { toEmail, subject, text, html, fromAddress };

  const hasSmtp =
    isConfiguredValue(process.env.SMTP_HOST) &&
    isConfiguredValue(process.env.SMTP_USER) &&
    isConfiguredValue(process.env.SMTP_PASS);
  const hasBrevo = isConfiguredValue(process.env.BREVO_API_KEY);
  const hasResend = isConfiguredValue(process.env.RESEND_API_KEY);

  const providers: Array<{ name: string; send: () => Promise<void> }> = [];
  const preferred = (process.env.EMAIL_PROVIDER || '').toLowerCase();

  if (preferred === 'smtp' && hasSmtp) providers.push({ name: 'smtp', send: () => sendViaSmtp(payload) });
  if (preferred === 'brevo' && hasBrevo) providers.push({ name: 'brevo', send: () => sendViaBrevo(payload) });
  if (preferred === 'resend' && hasResend) providers.push({ name: 'resend', send: () => sendViaResend(payload) });

  // Default order prefers SMTP/Brevo (which allow any recipient) before sandbox Resend
  if (hasSmtp && !providers.some((p) => p.name === 'smtp')) {
    providers.push({ name: 'smtp', send: () => sendViaSmtp(payload) });
  }
  if (hasBrevo && !providers.some((p) => p.name === 'brevo')) {
    providers.push({ name: 'brevo', send: () => sendViaBrevo(payload) });
  }
  if (hasResend && !providers.some((p) => p.name === 'resend')) {
    providers.push({ name: 'resend', send: () => sendViaResend(payload) });
  }

  if (providers.length === 0) {
    throw new Error(
      'Transactional email provider not configured. Set SMTP_HOST/SMTP_USER/SMTP_PASS/EMAIL_FROM, RESEND_API_KEY, or BREVO_API_KEY in environment variables.'
    );
  }

  let lastError: unknown;
  for (const provider of providers) {
    try {
      await provider.send();
      return;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError;
}
