export interface GmailLabel {
  id: string;
  name: string;
  type?: 'system' | 'user';
  messagesUnread?: number;
  messagesTotal?: number;
}

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailMessagePart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: {
    size?: number;
    data?: string;
  };
  parts?: GmailMessagePart[];
}

export interface GmailMessageRaw {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailMessagePart;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  isUnread: boolean;
  isStarred: boolean;
  bodyText: string;
}

export class GmailAuthError extends Error {
  constructor(message = 'Gmail authorization expired. Please sign in with Google again.') {
    super(message);
    this.name = 'GmailAuthError';
  }
}

const GMAIL_BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';

function decodeBase64Url(input?: string): string {
  if (!input) return '';
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function stripHtmlTagsToText(html: string): string {
  if (!html) return '';
  // Parse safely with DOMParser in browser and read textContent (never inject into active DOM)
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
      return (doc.body?.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
    } catch {
      // fallback below
    }
  }
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBodyText(part?: GmailMessagePart): string {
  if (!part) return '';
  const mime = (part.mimeType || '').toLowerCase();

  if (mime === 'text/plain' && part.body?.data) {
    return decodeBase64Url(part.body.data).trim();
  }

  if (Array.isArray(part.parts) && part.parts.length > 0) {
    for (const child of part.parts) {
      const plain = extractBodyTextFromSubtree(child, 'text/plain');
      if (plain) return plain;
    }
    for (const child of part.parts) {
      const html = extractBodyTextFromSubtree(child, 'text/html');
      if (html) return stripHtmlTagsToText(html);
    }
  }

  if (mime === 'text/html' && part.body?.data) {
    return stripHtmlTagsToText(decodeBase64Url(part.body.data));
  }

  if (part.body?.data) {
    return decodeBase64Url(part.body.data).trim();
  }

  return '';
}

function extractBodyTextFromSubtree(
  part: GmailMessagePart,
  targetMime: 'text/plain' | 'text/html'
): string {
  const mime = (part.mimeType || '').toLowerCase();
  if (mime === targetMime && part.body?.data) {
    return decodeBase64Url(part.body.data).trim();
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      const found = extractBodyTextFromSubtree(child, targetMime);
      if (found) return found;
    }
  }
  return '';
}

function getHeaderValue(headers: GmailHeader[] | undefined, name: string): string {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  return headers.find((h) => h.name?.toLowerCase() === target)?.value || '';
}

function normalizeMessage(raw: GmailMessageRaw): GmailMessageSummary {
  const headers = raw.payload?.headers;
  const labelIds = Array.isArray(raw.labelIds) ? raw.labelIds : [];
  const internalMs = raw.internalDate ? Number(raw.internalDate) : NaN;
  const dateHeader = getHeaderValue(headers, 'Date');
  const displayDate =
    dateHeader ||
    (Number.isFinite(internalMs) ? new Date(internalMs).toLocaleString() : '');

  return {
    id: raw.id,
    threadId: raw.threadId,
    labelIds,
    snippet: raw.snippet || '',
    subject: getHeaderValue(headers, 'Subject') || '(No subject)',
    from: getHeaderValue(headers, 'From') || 'Unknown sender',
    to: getHeaderValue(headers, 'To'),
    date: displayDate,
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    bodyText: extractBodyText(raw.payload) || raw.snippet || '',
  };
}

function sanitizeHeaderField(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

function buildMimeRawEmail(params: { to: string; subject: string; body: string }): string {
  const safeTo = sanitizeHeaderField(params.to);
  const safeSubject = sanitizeHeaderField(params.subject);
  const safeBody = params.body.replace(/\r?\n/g, '\r\n');

  const lines = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    safeBody,
  ];
  return encodeBase64Url(lines.join('\r\n'));
}

async function gmailRequest<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${GMAIL_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    const errText = await res.text();
    let msg = '';
    try {
      const parsed = JSON.parse(errText);
      msg = parsed?.error?.message || '';
    } catch {}
    if (res.status === 401 || msg.toLowerCase().includes('insufficient authentication scopes')) {
      throw new GmailAuthError(
        res.status === 401
          ? 'Gmail session expired. Please sign in with Google again.'
          : 'Additional Gmail permissions are required. Please click Sign in with Google to grant Gmail access.'
      );
    }
    throw new Error(msg || `Gmail permission denied (HTTP ${res.status})`);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    throw new Error(json?.error?.message || `Gmail request failed (HTTP ${res.status})`);
  }

  return json as T;
}

export async function listLabels(accessToken: string): Promise<GmailLabel[]> {
  const data = await gmailRequest<{ labels?: GmailLabel[] }>(accessToken, '/labels');
  return Array.isArray(data?.labels) ? data.labels : [];
}

export async function createLabel(accessToken: string, name: string): Promise<GmailLabel> {
  return gmailRequest<GmailLabel>(accessToken, '/labels', {
    method: 'POST',
    body: JSON.stringify({
      name: sanitizeHeaderField(name),
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    }),
  });
}

export async function listMessages(
  accessToken: string,
  options: { labelId?: string; q?: string; maxResults?: number } = {}
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams();
  params.set('maxResults', String(options.maxResults ?? 20));
  if (options.labelId && options.labelId !== 'ALL') {
    params.append('labelIds', options.labelId);
  }
  if (options.q?.trim()) {
    params.set('q', options.q.trim());
  }

  const listData = await gmailRequest<{ messages?: Array<{ id: string; threadId: string }> }>(
    accessToken,
    `/messages?${params.toString()}`
  );

  const refs = Array.isArray(listData?.messages) ? listData.messages : [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.slice(0, 20).map((item) =>
      gmailRequest<GmailMessageRaw>(
        accessToken,
        `/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`
      )
    )
  );

  return details.map(normalizeMessage);
}

export async function getMessage(
  accessToken: string,
  messageId: string
): Promise<GmailMessageSummary> {
  const raw = await gmailRequest<GmailMessageRaw>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}?format=full`
  );
  return normalizeMessage(raw);
}

export async function sendMessage(
  accessToken: string,
  payload: { to: string; subject: string; body: string }
): Promise<{ id: string; threadId: string }> {
  const raw = buildMimeRawEmail(payload);
  return gmailRequest<{ id: string; threadId: string }>(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw }),
  });
}

export async function createDraft(
  accessToken: string,
  payload: { to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const raw = buildMimeRawEmail(payload);
  return gmailRequest<{ id: string }>(accessToken, '/drafts', {
    method: 'POST',
    body: JSON.stringify({ message: { raw } }),
  });
}

export async function modifyMessageLabels(
  accessToken: string,
  messageId: string,
  addLabelIds: string[],
  removeLabelIds: string[]
): Promise<GmailMessageRaw> {
  return gmailRequest<GmailMessageRaw>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}/modify`,
    {
      method: 'POST',
      body: JSON.stringify({ addLabelIds, removeLabelIds }),
    }
  );
}

export async function trashMessage(accessToken: string, messageId: string): Promise<void> {
  await gmailRequest<GmailMessageRaw>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}/trash`,
    {
      method: 'POST',
    }
  );
}
