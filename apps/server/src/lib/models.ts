/** Simple wildcard / substring matching for model patterns. */
export function modelMatches(pattern: string | null | undefined, model: string | null | undefined): boolean {
  const p = (pattern || '*').trim();
  const m = model || '';
  if (!p || p === '*') return true;
  if (p.startsWith('@')) return false; // special pseudo buckets are not model-matched
  if (p.includes('*')) {
    const escaped = p
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`, 'i').test(m);
  }
  return m.toLowerCase().includes(p.toLowerCase());
}

/** Extract a model id from a request/response JSON body or URL path. */
export function extractModelFromRequest(
  body: any,
  path: string,
  adapterId: string,
): string {
  const bodyModel = body?.model ?? body?.model_id ?? body?.modelId;
  if (typeof bodyModel === 'string' && bodyModel.trim()) return bodyModel.trim();

  const gemini = /\/models\/([^/:?]+)/.exec(path);
  if (gemini) return decodeURIComponent(gemini[1]);

  if (adapterId === 'cohere') {
    const seg = path.split('?')[0].split('/').filter(Boolean).pop();
    if (seg) return seg === 'embed' ? 'embed_text' : seg;
  }
  return '';
}

/** Extract a model id from a response JSON body when the request had none. */
export function extractModelFromResponse(json: any): string {
  const candidates = [json?.model, json?.response?.model, json?.data?.model];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}
