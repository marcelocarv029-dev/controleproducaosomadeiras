import { getAuthenticatedSession, readBodyJson, sanitizeStateForClient, sendApiJson, syncOpsWithSupabase } from './_lib/supabaseStore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendApiJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  const session = getAuthenticatedSession(req);
  if (!session) {
    return sendApiJson(res, 401, { ok: false, error: 'Sessão expirada ou não autenticada. Faça login novamente.' });
  }
  try {
    const body = await readBodyJson(req);
    const ops = Array.isArray(body.ops) ? body.ops : [];
    const result = await syncOpsWithSupabase(ops, globalThis.fetch, process.env, session);
    if (result?.state) {
      result.state = sanitizeStateForClient(result.state);
    }
    return sendApiJson(res, 200, result);
  } catch (err) {
    return sendApiJson(res, 500, { ok: false, error: err.message });
  }
}
