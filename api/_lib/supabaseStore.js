import crypto from 'node:crypto';
import { createInitialDatabase } from '../../public/js/seed.js';
import {
  applySyncOp,
  purgeDemoData,
  authenticateUser,
  sanitizeUserForClient,
  sanitizeStateForClient,
  mergeUserSecretsOnRestore,
  canUserExecuteSyncOp,
  buildPublicTermPayload,
  applyPublicTermSignature
} from '../../public/js/logic.js';

export {
  authenticateUser,
  sanitizeUserForClient,
  sanitizeStateForClient,
  mergeUserSecretsOnRestore,
  canUserExecuteSyncOp,
  buildPublicTermPayload,
  applyPublicTermSignature
};

const STATE_ID = 'main';
const FALLBACK_LOCAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(env = process.env) {
  return String(
    env.SESSION_SECRET ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SECRET_KEY ||
    FALLBACK_LOCAL_SECRET
  );
}

export function issueSessionToken(user, env = process.env, ttlSeconds = 60 * 60 * 24 * 30) {
  const payload = {
    uid: user.id,
    usr: user.usuario,
    perfil: user.perfil,
    setor: user.setor || 'AMBOS',
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret(env)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token, env = process.env) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getSessionSecret(env)).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload?.uid || !payload?.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(req) {
  const auth = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookieHeader = req.headers?.cookie || req.headers?.Cookie || '';
  if (typeof cookieHeader === 'string' && cookieHeader.includes('cp_session=')) {
    const match = cookieHeader.match(/(?:^|;\s*)cp_session=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  return '';
}

export function getAuthenticatedSession(req, env = process.env) {
  const token = extractTokenFromRequest(req);
  if (!token) return null;
  return verifySessionToken(token, env);
}

export function buildSessionCookie(token) {
  return `cp_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;
}

export function clearSessionCookie() {
  return 'cp_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

export function getSupabaseConfig(env = process.env) {
  const url = String(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SECRET_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  );
  return {
    url,
    key,
    configured: Boolean(url && key)
  };
}

function sbHeaders(key, extra = {}) {
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    ...extra
  };
  // Chaves JWT legadas (eyJ...) usam Authorization: Bearer; novas chaves opacas (sb_secret_ / sb_publishable_) usam apenas apikey
  if (String(key).startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export async function loadSupabaseState(fetchImpl = globalThis.fetch, env = process.env) {
  const { url, key, configured } = getSupabaseConfig(env);
  if (!configured) {
    throw new Error('Variáveis SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY não configuradas.');
  }

  const res = await fetchImpl(`${url}/rest/v1/cp_state?id=eq.${STATE_ID}&select=id,data,version`, {
    method: 'GET',
    headers: sbHeaders(key)
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Erro ao consultar Supabase (${res.status}): ${txt}`);
  }

  const rows = await res.json();
  if (rows.length > 0 && rows[0].data) {
    const rawState = rows[0].data;
    const { state, changed } = purgeDemoData(rawState);
    const ver = Number(rows[0].version) || 1;
    if (changed) {
      try {
        await saveSupabaseState(state, ver, fetchImpl, env);
      } catch {
        // ignora concorrência
      }
    }
    return {
      state,
      version: ver
    };
  }

  // Inicializa banco na primeira execução
  const initial = createInitialDatabase();
  const insertRes = await fetchImpl(`${url}/rest/v1/cp_state`, {
    method: 'POST',
    headers: sbHeaders(key, {
      Prefer: 'resolution=ignore-duplicates,return=representation'
    }),
    body: JSON.stringify({
      id: STATE_ID,
      data: initial,
      version: 1,
      updated_at: new Date().toISOString()
    })
  });

  if (!insertRes.ok) {
    const txt = await insertRes.text();
    throw new Error(`Erro ao inicializar cp_state no Supabase (${insertRes.status}): ${txt}`);
  }

  const inserted = await insertRes.json();
  if (Array.isArray(inserted) && inserted.length > 0) {
    return {
      state: inserted[0].data,
      version: Number(inserted[0].version) || 1
    };
  }

  // Caso outro request tenha inserido simultaneamente, re-lê
  const retryRes = await fetchImpl(`${url}/rest/v1/cp_state?id=eq.${STATE_ID}&select=id,data,version`, {
    method: 'GET',
    headers: sbHeaders(key)
  });
  const retryRows = await retryRes.json();
  return {
    state: retryRows[0]?.data || initial,
    version: Number(retryRows[0]?.version) || 1
  };
}

export async function saveSupabaseState(nextState, expectedVersion = null, fetchImpl = globalThis.fetch, env = process.env) {
  const { url, key, configured } = getSupabaseConfig(env);
  if (!configured) {
    throw new Error('Variáveis SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY não configuradas.');
  }

  const nextVersion = expectedVersion !== null ? expectedVersion + 1 : Date.now();
  const filter = expectedVersion !== null
    ? `id=eq.${STATE_ID}&version=eq.${expectedVersion}`
    : `id=eq.${STATE_ID}`;

  const res = await fetchImpl(`${url}/rest/v1/cp_state?${filter}`, {
    method: 'PATCH',
    headers: sbHeaders(key, { Prefer: 'return=representation' }),
    body: JSON.stringify({
      data: nextState,
      version: nextVersion,
      updated_at: new Date().toISOString()
    })
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Erro ao salvar no Supabase (${res.status}): ${txt}`);
  }

  const rows = await res.json();
  if (expectedVersion !== null && (!Array.isArray(rows) || rows.length === 0)) {
    const err = new Error('Conflito de versão simultânea');
    err.code = 'CONFLICT';
    throw err;
  }

  return {
    state: rows[0]?.data || nextState,
    version: Number(rows[0]?.version) || nextVersion
  };
}

export async function uploadPhotoToSupabaseStorage(dataUrl, prefix = 'prod', fetchImpl = globalThis.fetch, env = process.env) {
  const { url, key, configured } = getSupabaseConfig(env);
  if (!configured || !dataUrl.startsWith('data:image/')) {
    return { url: dataUrl, storage: 'inline' };
  }

  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) {
    return { url: dataUrl, storage: 'inline' };
  }

  const mime = m[1].toLowerCase();
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  const fileName = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const buffer = Buffer.from(m[2], 'base64');

  try {
    const uploadHeaders = {
      apikey: key,
      'Content-Type': mime,
      'x-upsert': 'true'
    };
    if (String(key).startsWith('eyJ')) {
      uploadHeaders.Authorization = `Bearer ${key}`;
    }

    const res = await fetchImpl(`${url}/storage/v1/object/product-photos/${fileName}`, {
      method: 'POST',
      headers: uploadHeaders,
      body: buffer
    });

    if (!res.ok) {
      return { url: dataUrl, storage: 'inline' };
    }

    return {
      url: `${url}/storage/v1/object/public/product-photos/${fileName}`,
      storage: 'supabase'
    };
  } catch {
    return { url: dataUrl, storage: 'inline' };
  }
}

async function mirrorNormalizedTables(state, deletedInfo = null, fetchImpl = globalThis.fetch, env = process.env) {
  const { url, key, configured } = getSupabaseConfig(env);
  if (!configured || env.SUPABASE_SKIP_MIRROR === 'true') return;

  const headers = sbHeaders(key, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  const ops = [];

  if (Array.isArray(state.producoes) && state.producoes.length > 0) {
    const rows = state.producoes.slice(0, 200).map((r) => ({
      id: r.id,
      produto_id: r.produtoId || null,
      setor: r.setor,
      quantidade: Number(r.quantidade) || 0,
      quantidade_quebrada: Number(r.quantidadeQuebrada) || 0,
      quantidade_aproveitavel: Number(r.quantidadeAproveitavel) || 0,
      quantidade_conferida: r.quantidadeConferida !== null && r.quantidadeConferida !== undefined ? Number(r.quantidadeConferida) : null,
      tipo_destino: r.tipoDestino || 'ESTOQUE',
      numero_pedido: r.numeroPedido || null,
      status: r.status,
      data: r.data,
      hora: r.hora,
      usuario_id: r.usuarioId || null
    }));
    ops.push(fetchImpl(`${url}/rest/v1/cp_producoes`, { method: 'POST', headers, body: JSON.stringify(rows) }));
  }

  if (Array.isArray(state.saidas) && state.saidas.length > 0) {
    const rows = state.saidas.slice(0, 200).map((s) => ({
      id: s.id,
      produto_id: s.produtoId || null,
      quantidade: Number(s.quantidade) || 0,
      destino: s.destino || '',
      numero_pedido: s.numeroPedido || null,
      motivo: s.motivo || '',
      data: s.data,
      hora: s.hora,
      usuario_id: s.usuarioId || null
    }));
    ops.push(fetchImpl(`${url}/rest/v1/cp_saidas`, { method: 'POST', headers, body: JSON.stringify(rows) }));
  }

  const delHeaders = sbHeaders(key);
  for (const prodId of deletedInfo?.producaoIds || []) {
    ops.push(fetchImpl(`${url}/rest/v1/cp_producoes?id=eq.${encodeURIComponent(prodId)}`, { method: 'DELETE', headers: delHeaders }));
  }
  for (const saidaId of deletedInfo?.saidaIds || []) {
    ops.push(fetchImpl(`${url}/rest/v1/cp_saidas?id=eq.${encodeURIComponent(saidaId)}`, { method: 'DELETE', headers: delHeaders }));
  }

  if (ops.length > 0) {
    await Promise.allSettled(ops);
  }
}

export async function syncOpsWithSupabase(ops, fetchImpl = globalThis.fetch, env = process.env, authUser = null) {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { state, version } = await loadSupabaseState(fetchImpl, env);
    const liveUser = authUser ? (state.usuarios || []).find((u) => u.id === authUser.uid) : null;
    const results = [];
    const deletedInfo = { producaoIds: [], saidaIds: [] };
    let changed = false;

    for (const op of ops) {
      if (authUser) {
        if (!liveUser || liveUser.ativo === false || !canUserExecuteSyncOp(liveUser, op?.type)) {
          results.push({ opId: op?.opId, ok: false, error: 'Sem permissão para executar esta operação.' });
          continue;
        }
      }
      const r = applySyncOp(state, op);
      results.push({ opId: op?.opId, ...r });
      if (r.ok && !r.duplicate) {
        changed = true;
        if (op?.type === 'DELETE_PRODUCTION' && r.deletedId) deletedInfo.producaoIds.push(r.deletedId);
        if (op?.type === 'DELETE_ORDER' && Array.isArray(r.deletedProducaoIds)) {
          deletedInfo.producaoIds.push(...r.deletedProducaoIds);
        }
        if (op?.type === 'DELETE_STOCK_EXIT' && r.deletedId) deletedInfo.saidaIds.push(r.deletedId);
      }
    }

    if (!changed) {
      return { ok: true, results, state };
    }

    try {
      const saved = await saveSupabaseState(state, version, fetchImpl, env);
      await mirrorNormalizedTables(saved.state, deletedInfo, fetchImpl, env);
      return { ok: true, results, state: saved.state };
    } catch (err) {
      if (err.code === 'CONFLICT' && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }
}

export async function signPublicTermWithSupabase(payload, fetchImpl = globalThis.fetch, env = process.env) {
  const token = String(payload?.token || '').trim();
  const nomeAssinante = String(payload?.nomeAssinante || '').trim();
  const rawImg = String(payload?.imagemDataUrl || payload?.imagemUrl || '').trim();
  if (!token) return { ok: false, status: 400, error: 'Token do termo não informado.' };
  if (nomeAssinante.length < 2) return { ok: false, status: 400, error: 'Informe seu nome completo para assinar.' };
  if (!rawImg.startsWith('data:image/') && !rawImg.startsWith('https://') && !rawImg.startsWith('http://')) {
    return { ok: false, status: 400, error: 'Desenhe sua assinatura no quadro antes de confirmar.' };
  }

  let finalImgUrl = rawImg;
  if (rawImg.startsWith('data:image/')) {
    const uploaded = await uploadPhotoToSupabaseStorage(rawImg, 'assinatura', fetchImpl, env);
    finalImgUrl = uploaded?.url || rawImg;
  }

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { state, version } = await loadSupabaseState(fetchImpl, env);
    const r = applyPublicTermSignature(state, {
      token,
      nomeAssinante,
      imagemUrl: finalImgUrl,
      ip: payload?.ip || '',
      userAgent: payload?.userAgent || ''
    });
    if (!r.ok) {
      return r;
    }
    try {
      const saved = await saveSupabaseState(state, version, fetchImpl, env);
      const updatedTermo = (saved.state?.termosProducao || []).find((t) => t.id === r.termo.id) || r.termo;
      return { ok: true, termo: updatedTermo };
    } catch (err) {
      if (err.code === 'CONFLICT' && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }
}

export async function readBodyJson(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return req.body ? JSON.parse(req.body) : {};
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

export function sendApiJson(res, statusCode, payload, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}
