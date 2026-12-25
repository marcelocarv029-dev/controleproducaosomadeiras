import { getAuthenticatedSession, loadSupabaseState, sanitizeStateForClient, sendApiJson } from './_lib/supabaseStore.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendApiJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  const session = getAuthenticatedSession(req);
  if (!session) {
    return sendApiJson(res, 401, { ok: false, error: 'Sessão expirada ou não autenticada. Faça login novamente.' });
  }
  try {
    const { state } = await loadSupabaseState();
    return sendApiJson(res, 200, { ok: true, state: sanitizeStateForClient(state) });
  } catch (err) {
    return sendApiJson(res, 500, { ok: false, error: err.message });
  }
}
