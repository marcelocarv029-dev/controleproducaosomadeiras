import { createInitialDatabase } from '../../public/js/seed.js';
import {
  applySyncOp,
  purgeDemoData,
  authenticateUser,
  sanitizeUserForClient,
  sanitizeStateForClient
} from '../../public/js/logic.js';

export { authenticateUser, sanitizeUserForClient, sanitizeStateForClient };

const STATE_ID = 'main';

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

async function mirrorNormalizedTables(state, fetchImpl = globalThis.fetch, env = process.env) {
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

  if (ops.length > 0) {
    await Promise.allSettled(ops);
  }
}

export async function syncOpsWithSupabase(ops, fetchImpl = globalThis.fetch, env = process.env) {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { state, version } = await loadSupabaseState(fetchImpl, env);
    const results = [];
    let changed = false;

    for (const op of ops) {
      const r = applySyncOp(state, op);
      results.push({ opId: op?.opId, ...r });
      if (r.ok && !r.duplicate) {
        changed = true;
      }
    }

    if (!changed) {
      return { ok: true, results, state };
    }

    try {
      const saved = await saveSupabaseState(state, version, fetchImpl, env);
      await mirrorNormalizedTables(saved.state, fetchImpl, env);
      return { ok: true, results, state: saved.state };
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
