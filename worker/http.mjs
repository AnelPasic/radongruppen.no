export class HttpError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};
export const json = (value, status = 200) => Response.json(value, { status, headers: privateHeaders });
export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const referencePattern = /^rg-[a-f0-9]{32}$/;

export async function readBody(request, limit) {
  const size = request.headers.get('Content-Length');
  if (size && (!/^\d+$/.test(size) || Number(size) > limit)) throw new HttpError(413, 'Forespørselen er for stor.');
  const stream = request.body?.getReader();
  if (!stream) throw new HttpError(400, 'Forespørselen mangler innhold.');
  const bytes = new Uint8Array(limit);
  let count = 0;
  try {
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      if (value.length + count > limit) {
        await stream.cancel();
        throw new HttpError(413, 'Forespørselen er for stor.');
      }
      bytes.set(value, count);
      count += value.length;
    }
    return bytes.subarray(0, count);
  } finally {
    stream.releaseLock();
  }
}

export function requireOrigin(request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    throw new HttpError(403, 'Ugyldig opprinnelse.');
  }
}

export async function readJson(request, limit = 4096) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    throw new HttpError(415, 'Forventer JSON.');
  }
  const body = await readBody(request, limit);
  try { return JSON.parse(new TextDecoder().decode(body)); }
  catch { throw new HttpError(400, 'Ugyldig forespørsel.'); }
}
