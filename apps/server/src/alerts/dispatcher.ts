import nodemailer from 'nodemailer';
import type { AppSecrets, AppSettings } from '../lib/settings';
import { assertSafeOutboundUrl, OutboundUrlError } from '../lib/outbound';

export interface AlertMessage {
  eventId?: string;
  title: string;
  body: string;
  severity: string;
  ruleType?: string;
  accountId?: string | null;
  bucketId?: string | null;
  to?: string;
  createdAt?: number;
}

export interface ChannelResult {
  ok: boolean;
  error?: string;
}

export interface DispatchResult {
  email?: ChannelResult;
  webhook?: ChannelResult;
  browser: 'sse';
  queued?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isEmailConfigured(settings: AppSettings, secrets: AppSecrets): boolean {
  if (settings.email.driver === 'resend') return !!secrets.resendApiKey && !!(settings.email.resendFrom || settings.email.from);
  return !!settings.email.host && !!settings.email.from;
}

/** Send an email through Nodemailer (SMTP) or Resend (HTTP). */
export async function sendEmail(
  settings: AppSettings,
  secrets: AppSecrets,
  subject: string,
  text: string,
  toOverride?: string,
): Promise<ChannelResult> {
  const to = (toOverride || settings.email.to || '').trim();
  if (!to) return { ok: false, error: 'No recipient email configured' };
  const html = `<div style="font-family:Roboto,Arial,sans-serif;background:#0d1117;color:#e6edf3;padding:20px;border:1px solid #30363d">
    <h2 style="margin:0 0 12px;font-size:16px;color:#e6edf3">${escapeHtml(subject)}</h2>
    <pre style="white-space:pre-wrap;font-family:'Noto Mono',monospace;font-size:13px;color:#c9d1d9;margin:0">${escapeHtml(text)}</pre>
    <p style="margin:16px 0 0;font-size:11px;color:#8b949e">Sent by QuotaWatch</p>
  </div>`;

  if (settings.email.driver === 'resend') {
    const apiKey = secrets.resendApiKey?.trim();
    const from = (settings.email.resendFrom || settings.email.from || '').trim();
    if (!apiKey) return { ok: false, error: 'Resend API key is not set' };
    if (!from) return { ok: false, error: 'Resend "from" address is not set' };
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: to.split(',').map((s) => s.trim()).filter(Boolean), subject, text, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        const body = await res.text();
        return { ok: false, error: `Resend ${res.status}: ${body.slice(0, 300)}` };
      }
      return { ok: true };
    } catch (error: any) {
      return { ok: false, error: `Resend error: ${String(error?.message || error)}` };
    }
  }

  if (!settings.email.host) return { ok: false, error: 'SMTP host is not set' };
  if (!settings.email.from) return { ok: false, error: 'SMTP "from" address is not set' };
  try {
    const transport = nodemailer.createTransport({
      host: settings.email.host,
      port: Number(settings.email.port) || 587,
      secure: !!settings.email.secure,
      auth: settings.email.user
        ? { user: settings.email.user, pass: secrets.smtpPass || '' }
        : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    await transport.sendMail({
      from: settings.email.from,
      to: to.split(',').map((s) => s.trim()).filter(Boolean),
      subject,
      text,
      html,
    });
    return { ok: true };
  } catch (error: any) {
    return { ok: false, error: `SMTP error: ${String(error?.message || error)}` };
  }
}

/** Send a generic webhook (also Slack/Discord compatible). */
export async function sendWebhook(settings: AppSettings, secrets: AppSecrets, alert: AlertMessage): Promise<ChannelResult> {
  if (!settings.webhook.enabled) return { ok: false, error: 'Webhook is disabled' };
  const url = (settings.webhook.url || '').trim();
  if (!url) return { ok: false, error: 'Webhook URL is not set' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: 'Webhook URL is invalid' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Webhook URL must be http(s)' };
  }
  try {
    await assertSafeOutboundUrl(url);
  } catch (error: any) {
    if (error instanceof OutboundUrlError) return { ok: false, error: `Webhook URL blocked: ${error.message}` };
    return { ok: false, error: `Webhook URL blocked: ${String(error?.message || error)}` };
  }

  const text = `[${alert.severity}] ${alert.title}\n${alert.body}`;
  let payload: Record<string, unknown>;
  if (settings.webhook.type === 'discord') {
    payload = { content: text, username: 'QuotaWatch' };
  } else if (settings.webhook.type === 'slack') {
    payload = { text, blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `*[${alert.severity}] ${alert.title}*\n${alert.body}` } }] };
  } else {
    payload = {
      event: 'quotawatch.alert',
      severity: alert.severity,
      title: alert.title,
      body: alert.body,
      text,
      content: text,
      ruleType: alert.ruleType || null,
      accountId: alert.accountId || null,
      bucketId: alert.bucketId || null,
      eventId: alert.eventId || null,
      createdAt: alert.createdAt || Date.now(),
    };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (secrets.webhookSecret) headers['X-QuotaWatch-Secret'] = secrets.webhookSecret;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, error: 'Webhook redirects are not allowed' };
    }
    if (!res.ok) {
      const body = await res.text();
      return { ok: false, error: `Webhook ${res.status}: ${body.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (error: any) {
    return { ok: false, error: `Webhook error: ${String(error?.message || error)}` };
  }
}

/** Dispatch an alert to email and/or webhook. Browser delivery happens through SSE. */
export async function dispatchAlert(
  settings: AppSettings,
  secrets: AppSecrets,
  alert: AlertMessage,
  opts: { silent?: boolean } = {},
): Promise<DispatchResult> {
  if (opts.silent) {
    return { browser: 'sse', queued: true };
  }
  const result: DispatchResult = { browser: 'sse' };
  const subject = `[QuotaWatch ${alert.severity}] ${alert.title}`;
  const recipients = (alert.to || settings.email.to || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (recipients.length > 0 && isEmailConfigured(settings, secrets)) {
    result.email = await sendEmail(settings, secrets, subject, alert.body, recipients.join(','));
  }
  if (settings.webhook.enabled && settings.webhook.url) {
    result.webhook = await sendWebhook(settings, secrets, alert);
  }
  return result;
}
