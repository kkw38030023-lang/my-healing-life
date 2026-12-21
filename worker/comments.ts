const MAX_INPUT = 2048;
const MAX_REPLY = 24_576;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export type CommentsSettings = { GAS_WEB_APP_URL?: string; GAS_SHARED_TOKEN?: string };

function json(body: object, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

async function readObject(input: Request | Response, limit: number) {
  if (Number(input.headers.get('content-length')) > limit || !input.body) throw new Error('size');
  const reader = input.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error('size');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return record(JSON.parse(text + decoder.decode()));
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function getEndpoint(value: string | undefined) {
  try {
    const url = new URL(value?.trim() ?? '');
    if (url.origin === 'https://script.google.com' && !url.username && !url.password && !url.search && !url.hash && /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/u.test(url.pathname)) return url;
  } catch { /* no connection yet */ }
  return null;
}

async function callAppsScript(url: URL, payload: object, send: typeof fetch) {
  const signal = AbortSignal.timeout(9000);
  let response = await send(url, {
    method: 'POST', redirect: 'manual', signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if ([301, 302, 303].includes(response.status)) {
    const location = response.headers.get('Location');
    await response.body?.cancel();
    if (!location) throw new Error('redirect');
    const target = new URL(location, url);
    if (target.origin !== 'https://script.googleusercontent.com' || target.username || target.password) throw new Error('redirect');
    // ContentService uses a one-time response URL. Never forward the POST body or token.
    response = await send(target, { method: 'GET', redirect: 'error', signal, headers: { Accept: 'application/json' } });
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('upstream');
  }
  return readObject(response, MAX_REPLY);
}

function publicComments(value: unknown) {
  if (!Array.isArray(value) || value.length > 30) return null;
  const result: Array<{ text: string }> = [];
  for (const raw of value) {
    const comment = record(raw);
    if (typeof comment?.text !== 'string' || !comment.text.trim() || comment.text.length > 120 || /[\r\n\u2028\u2029]/u.test(comment.text)) return null;
    result.push({ text: comment.text });
  }
  return result;
}

export async function handleComments(request: Request, settings: CommentsSettings, send: typeof fetch = fetch) {
  const method = request.method;
  if (method !== 'GET' && method !== 'POST') return json({ error: 'method' }, 405, { Allow: 'GET, POST' });
  const endpoint = getEndpoint(settings.GAS_WEB_APP_URL);
  const token = settings.GAS_SHARED_TOKEN?.trim();
  if (!endpoint || !token || !/^[\x21-\x7E]{32,256}$/u.test(token)) {
    return method === 'GET' ? json({ available: false, comments: [] }) : json({ error: 'not_configured' }, 503);
  }

  let submission: { requestId: string; text: string } | undefined;
  if (method === 'POST') {
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return json({ error: 'bad_comment' }, 415);
    try {
      const data = await readObject(request, MAX_INPUT);
      const text = typeof data?.text === 'string' ? data.text.trim() : '';
      const requestId = data?.requestId;
      if (!text || text.length > 120 || /[\r\n\u2028\u2029]/u.test(text) || typeof requestId !== 'string' || !UUID.test(requestId)) return json({ error: 'bad_comment' }, 400);
      submission = { requestId, text };
    } catch { return json({ error: 'bad_comment' }, 400); }
  }

  try {
    const reply = await callAppsScript(endpoint, { token, action: submission ? 'create' : 'list', ...submission }, send);
    if (reply?.ok !== true) {
      if (reply?.error === 'rate_limited') return json({ error: 'rate_limited' }, 429, { 'Retry-After': '60' });
      if (reply?.error === 'busy') return json({ error: 'busy' }, 503, { 'Retry-After': '5' });
      if (reply?.error === 'bad_comment') return json({ error: 'bad_comment' }, 400);
      return json({ error: 'unavailable' }, 502);
    }
    const comments = publicComments(reply.comments);
    if (!comments || (submission && reply.savedId !== submission.requestId)) return json({ error: 'unavailable' }, 502);
    return json({ available: true, comments, ...(submission ? { savedId: submission.requestId } : {}) }, submission ? 201 : 200);
  } catch {
    return json({ error: 'unavailable' }, 502);
  }
}
