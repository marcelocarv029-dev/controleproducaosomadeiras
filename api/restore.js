import {
  getAuthenticatedSession,
  loadSupabaseState,
  mergeUserSecretsOnRestore,
  readBodyJson,
  sanitizeStateForClient,
  saveSupabaseState,
  sendApiJson
} from './_lib/supabaseStore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendApiJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  const session = getAuthenticatedSession(req);
  if (!session || session.perfil !== 'ADMIN') {
    return sendApiJson(res, 403, { ok: false, error: 'Apenas Administradores podem restaurar backup.' });
  }
  try {
    const body = await readBodyJson(req);
    const candidate = body.state || body;
    if (!candidate || !Array.isArray(candidate.usuarios) || !Array.isArray(candidate.produtos) || !Array.isArray(candidate.producoes)) {
      return sendApiJson(res, 400, { ok: false, error: 'Arquivo de backup inválido' });
    }
    const { state: existingState } = await loadSupabaseState();
    mergeUserSecretsOnRestore(candidate, existingState);
    candidate.updatedAt = new Date().toISOString();
    const saved = await saveSupabaseState(candidate, null);
    return sendApiJson(res, 200, { ok: true, state: sanitizeStateForClient(saved.state) });
  } catch (err) {
    return sendApiJson(res, 500, { ok: false, error: err.message });
  }
}
