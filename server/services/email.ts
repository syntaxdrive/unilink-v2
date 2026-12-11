import crypto from 'node:crypto';

export type EmailProvider = 'resend' | 'ses' | 'preview';

export interface EmailSendResult {
  delivered: boolean;
  provider: EmailProvider;
  messageId?: string;
}

const AWS_REGION_REGEX = /^[a-z]{2}-[a-z]+-\d+$/;
const RESEND_API_ENDPOINT = 'https://api.resend.com/emails';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getResendConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? '';
  const fromEmail =
    process.env.EMAIL_FROM?.trim() ||
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.SES_FROM_EMAIL?.trim() ||
    '';

  if (!apiKey || !fromEmail) {
    return null;
  }
  return { apiKey, fromEmail };
}

function getSesConfig() {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim() ?? '';
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim() ?? '';
  const sessionToken = process.env.AWS_SESSION_TOKEN?.trim() ?? '';
  const region = process.env.AWS_REGION?.trim() ?? '';
  const fromEmail =
    process.env.SES_FROM_EMAIL?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    '';

  if (!accessKeyId || !secretAccessKey || !region || !fromEmail) {
    return null;
  }
  if (!AWS_REGION_REGEX.test(region)) {
    throw new Error('Invalid AWS_REGION format for Amazon SES.');
  }
  return { accessKeyId, secretAccessKey, sessionToken, region, fromEmail };
}

export function getActiveEmailProvider(): EmailProvider {
  if (getResendConfig()) return 'resend';
  try {
    if (getSesConfig()) return 'ses';
  } catch {
    return 'preview';
  }
  return 'preview';
}

export function isEmailProviderConfigured(): boolean {
  return getActiveEmailProvider() !== 'preview';
}

export function isSesConfigured(): boolean {
  try {
    return getSesConfig() !== null;
  } catch {
    return false;
  }
}

export function buildResendPayload(params: {
  from: string;
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}) {
  return {
    from: params.from,
    to: [params.to],
    subject: params.subject,
    text: params.textBody,
    html: params.htmlBody,
  };
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export function signAwsSigV4Request(params: {
  method: 'POST';
  host: string;
  path: string;
  region: string;
  service: string;
  body: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body);

  const canonicalHeadersMap: Record<string, string> = {
    'content-type': 'application/json',
    host: params.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.sessionToken) {
    canonicalHeadersMap['x-amz-security-token'] = params.sessionToken;
  }

  const sortedHeaderNames = Object.keys(canonicalHeadersMap).sort();
  const canonicalHeaders = sortedHeaderNames.map((k) => `${k}:${canonicalHeadersMap[k]}\n`).join('');
  const signedHeaders = sortedHeaderNames.join(';');

  const canonicalRequest = [
    params.method,
    params.path,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/${params.service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, params.service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Amz-Date': amzDate,
    'X-Amz-Content-Sha256': payloadHash,
    Authorization: authorization,
  };
  if (params.sessionToken) {
    headers['X-Amz-Security-Token'] = params.sessionToken;
  }
  return headers;
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): Promise<EmailSendResult> {
  const cfg = getResendConfig();
  if (!cfg) {
    return { delivered: false, provider: 'preview' };
  }

  const res = await fetch(RESEND_API_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(
      buildResendPayload({
        from: cfg.fromEmail,
        to: params.to,
        subject: params.subject,
        textBody: params.textBody,
        htmlBody: params.htmlBody,
      }),
    ),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Resend email delivery failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json().catch(() => ({}))) as { id?: string };
  return {
    delivered: true,
    provider: 'resend',
    messageId: data.id,
  };
}

async function sendViaSes(params: {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): Promise<EmailSendResult> {
  const cfg = getSesConfig();
  if (!cfg) {
    return { delivered: false, provider: 'preview' };
  }

  const host = `email.${cfg.region}.amazonaws.com`;
  const endpointPath = '/v2/email/outbound-emails';
  const payload = JSON.stringify({
    FromEmailAddress: cfg.fromEmail,
    Destination: {
      ToAddresses: [params.to],
    },
    Content: {
      Simple: {
        Subject: { Data: params.subject, Charset: 'UTF-8' },
        Body: {
          Text: { Data: params.textBody, Charset: 'UTF-8' },
          Html: { Data: params.htmlBody, Charset: 'UTF-8' },
        },
      },
    },
  });

  const headers = signAwsSigV4Request({
    method: 'POST',
    host,
    path: endpointPath,
    region: cfg.region,
    service: 'ses',
    body: payload,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    sessionToken: cfg.sessionToken || undefined,
  });

  const res = await fetch(`https://${host}${endpointPath}`, {
    method: 'POST',
    headers,
    body: payload,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Amazon SES delivery failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json().catch(() => ({}))) as { MessageId?: string };
  return {
    delivered: true,
    provider: 'ses',
    messageId: data.MessageId,
  };
}

async function dispatchEmail(params: {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): Promise<EmailSendResult> {
  if (getResendConfig()) {
    return sendViaResend(params);
  }
  if (getSesConfig()) {
    return sendViaSes(params);
  }
  return { delivered: false, provider: 'preview' };
}

export async function sendVerificationEmail(params: {
  to: string;
  displayName: string;
  code: string;
  universityName: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(params.displayName);
  const safeUni = escapeHtml(params.universityName);
  const safeCode = escapeHtml(params.code);

  return dispatchEmail({
    to: params.to,
    subject: `Verify your UniLink email (${params.code})`,
    textBody: [
      `Hello ${params.displayName},`,
      '',
      `Welcome to UniLink (${params.universityName}).`,
      `Your email verification code is: ${params.code}`,
      '',
      'This code expires in 30 minutes. If you did not create a UniLink account, you can ignore this email.',
    ].join('\n'),
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; color: #171717;">
        <h2 style="color: #065f46; margin-bottom: 8px;">Verify your UniLink account</h2>
        <p style="font-size: 14px; line-height: 1.5;">Hello ${safeName},</p>
        <p style="font-size: 14px; line-height: 1.5;">Use the 6-digit code below to verify your email address for <strong>${safeUni}</strong>:</p>
        <div style="margin: 20px 0; padding: 14px 18px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; font-family: monospace; font-size: 24px; font-weight: 700; letter-spacing: 6px; color: #065f46; text-align: center;">
          ${safeCode}
        </div>
        <p style="font-size: 12px; color: #525252;">This code expires in 30 minutes. If you did not request this, you can safely ignore this email.</p>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  displayName: string;
  code: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(params.displayName);
  const safeCode = escapeHtml(params.code);

  return dispatchEmail({
    to: params.to,
    subject: `UniLink password recovery code (${params.code})`,
    textBody: [
      `Hello ${params.displayName},`,
      '',
      `Your UniLink password recovery code is: ${params.code}`,
      '',
      'This code expires in 20 minutes. If you did not request a password reset, please secure your account.',
    ].join('\n'),
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; color: #171717;">
        <h2 style="color: #065f46; margin-bottom: 8px;">Reset your UniLink password</h2>
        <p style="font-size: 14px; line-height: 1.5;">Hello ${safeName},</p>
        <p style="font-size: 14px; line-height: 1.5;">Enter this 6-digit recovery code to set a new password:</p>
        <div style="margin: 20px 0; padding: 14px 18px; background: #f5f5f5; border: 1px solid #d4d4d4; border-radius: 10px; font-family: monospace; font-size: 24px; font-weight: 700; letter-spacing: 6px; color: #171717; text-align: center;">
          ${safeCode}
        </div>
        <p style="font-size: 12px; color: #525252;">This code expires in 20 minutes. Completing a reset signs out all active devices.</p>
      </div>
    `,
  });
}
