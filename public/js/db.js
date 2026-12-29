import { createInitialDatabase } from './seed.js';
import { applySyncOp, purgeDemoData } from './logic.js';
import { generateId, generateSecureToken, getLocalDateStr, getLocalTimeStr, hashPassword, verifyPassword } from './utils.js';

const IDB_NAME = 'controle_producao_somadeiras';
const IDB_VERSION = 1;
const STORE_STATE = 'app_state';
const STORE_OUTBOX = 'sync_outbox';
const LS_FALLBACK_KEY = 'cp_somadeiras_state_v1';
const LS_OUTBOX_KEY = 'cp_somadeiras_outbox_v1';
const LS_SESSION_KEY = 'cp_somadeiras_session_v1';
const LS_TOKEN_KEY = 'cp_somadeiras_token_v1';
const LS_AUTH_CACHE_KEY = 'cp_somadeiras_auth_cache_v1';

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE);
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        db.createObjectStore(STORE_OUTBOX, { keyPath: 'opId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(storeName, key) {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, value, key = undefined) {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = key !== undefined ? store.put(value, key) : store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll(storeName) {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName, key) {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function loadLocalState() {
  let state = null;
  try {
    const data = await idbGet(STORE_STATE, 'main');
    if (data && Array.isArray(data.usuarios)) {
      state = data;
    }
  } catch {
    // fallback to localStorage
  }

  if (!state) {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.usuarios)) {
          state = parsed;
        }
      }
    } catch {
      // ignore
    }
  }

  if (!state) {
    state = createInitialDatabase();
  }

  // Garante campos novos em bancos antigos
  if (!Array.isArray(state.saidas)) state.saidas = [];
  if (!Array.isArray(state.termosProducao)) state.termosProducao = [];
  if (!state.pedidosStatus || typeof state.pedidosStatus !== 'object') state.pedidosStatus = {};
  if (!state.config || typeof state.config !== 'object') {
    state.config = { metasDiarias: { PRE_MOLDADOS: 0, MARCENARIA: 0 }, servicosPersonalizados: [], produtosFavoritosMoveis: [] };
  } else {
    if (!state.config.metasDiarias) state.config.metasDiarias = { PRE_MOLDADOS: 0, MARCENARIA: 0 };
    if (!Array.isArray(state.config.servicosPersonalizados)) state.config.servicosPersonalizados = [];
    if (!Array.isArray(state.config.produtosFavoritosMoveis)) state.config.produtosFavoritosMoveis = [];
  }

  // Purga dados de demonstração/fake automaticamente
  const { changed } = purgeDemoData(state);
  if (changed || !state.version || state.version < 2) {
    state.version = 2;
    await saveLocalState(state);
  }

  return state;
}

export async function saveLocalState(state) {
  if (state) {
    purgeDemoData(state);
  }
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(state));
  } catch {
    // localStorage quota may be tight if many large photos; IndexedDB handles larger blobs
  }
  try {
    await idbPut(STORE_STATE, state, 'main');
  } catch {
    // ignore if unavailable
  }
}

export async function getOutboxOps() {
  try {
    return await idbGetAll(STORE_OUTBOX);
  } catch {
    try {
      return JSON.parse(localStorage.getItem(LS_OUTBOX_KEY) || '[]');
    } catch {
      return [];
    }
  }
}

export async function enqueueOutboxOp(op) {
  try {
    await idbPut(STORE_OUTBOX, op);
  } catch {
    const list = JSON.parse(localStorage.getItem(LS_OUTBOX_KEY) || '[]');
    if (!list.some((item) => item.opId === op.opId)) {
      list.push(op);
      localStorage.setItem(LS_OUTBOX_KEY, JSON.stringify(list));
    }
  }
}

export async function removeOutboxOps(opIds) {
  for (const id of opIds) {
    try {
      await idbDelete(STORE_OUTBOX, id);
    } catch {
      // fallback below
    }
  }
  try {
    const list = JSON.parse(localStorage.getItem(LS_OUTBOX_KEY) || '[]');
    const filtered = list.filter((item) => !opIds.includes(item.opId));
    localStorage.setItem(LS_OUTBOX_KEY, JSON.stringify(filtered));
  } catch {
    // ignore
  }
}

export function getSavedSessionUserId() {
  try {
    return sessionStorage.getItem(LS_SESSION_KEY) || localStorage.getItem(LS_SESSION_KEY) || null;
  } catch {
    return null;
  }
}

export function setSavedSessionUserId(userId, remember = false) {
  try {
    sessionStorage.removeItem(LS_SESSION_KEY);
    localStorage.removeItem(LS_SESSION_KEY);
    if (userId) {
      if (remember) {
        localStorage.setItem(LS_SESSION_KEY, userId);
      } else {
        sessionStorage.setItem(LS_SESSION_KEY, userId);
      }
    }
  } catch {
    // ignore
  }
}

export function getSavedSessionToken() {
  try {
    return sessionStorage.getItem(LS_TOKEN_KEY) || localStorage.getItem(LS_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedSessionToken(token, remember = false) {
  try {
    sessionStorage.removeItem(LS_TOKEN_KEY);
    localStorage.removeItem(LS_TOKEN_KEY);
    if (token) {
      if (remember) {
        localStorage.setItem(LS_TOKEN_KEY, token);
      } else {
        sessionStorage.setItem(LS_TOKEN_KEY, token);
      }
    }
  } catch {
    // ignore
  }
}

export function getAuthHeaders(extra = {}) {
  const token = getSavedSessionToken();
  const headers = { ...extra };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function saveOfflineAuthVerifier(userId, plainPassword) {
  try {
    const cache = JSON.parse(localStorage.getItem(LS_AUTH_CACHE_KEY) || '{}');
    cache[userId] = hashPassword(plainPassword);
    localStorage.setItem(LS_AUTH_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore
  }
}

export function verifyOfflineAuth(db, username, plainPassword) {
  const uname = String(username || '').trim().toLowerCase();
  const match = (db?.usuarios || []).find((u) => String(u.usuario || '').toLowerCase() === uname);
  if (!match) return { ok: false, error: 'Usuário ou senha incorretos.' };
  if (match.ativo === false) return { ok: false, error: 'Este usuário está inativo. Fale com o Administrador.' };

  if (match.senhaHash || match.senha !== undefined) {
    if (!verifyPassword(plainPassword, match)) {
      return { ok: false, error: 'Usuário ou senha incorretos.' };
    }
    return { ok: true, user: match };
  }

  try {
    const cache = JSON.parse(localStorage.getItem(LS_AUTH_CACHE_KEY) || '{}');
    const cachedHash = cache[match.id];
    if (cachedHash && verifyPassword(plainPassword, cachedHash)) {
      return { ok: true, user: match };
    }
  } catch {
    // ignore
  }

  return { ok: false, error: 'Sem conexão com o servidor para validar este login pela primeira vez.' };
}

/**
 * Executa uma mutação localmente de imediato (offline-first) e enfileira para sincronização.
 */
export async function mutateAndQueue(currentState, type, payload, actor) {
  const now = new Date();
  const stampedPayload = {
    ...(payload || {}),
    data: payload?.data || getLocalDateStr(now),
    hora: payload?.hora || getLocalTimeStr(now)
  };

  // Garante IDs e tokens determinísticos entre navegador offline-first e servidor (/api/sync)
  if (type === 'SAVE_PRODUCTION_TERM') {
    if (!stampedPayload.id) {
      stampedPayload.id = generateId('trm');
    }
    if (!stampedPayload.assinaturaToken) {
      stampedPayload.assinaturaToken = generateSecureToken(32);
    }
    if (Array.isArray(stampedPayload.itens)) {
      stampedPayload.itens = stampedPayload.itens.map((it) => ({
        ...it,
        id: it?.id || generateId('it')
      }));
    }
  } else if (type === 'ENSURE_TERM_SIGNATURE_TOKEN' || type === 'RESET_TERM_SIGNATURE') {
    if (!stampedPayload.assinaturaToken) {
      stampedPayload.assinaturaToken = generateSecureToken(32);
    }
  }

  const op = {
    opId: generateId('op'),
    type,
    payload: stampedPayload,
    actorId: actor?.id || 'usr_admin',
    actorName: actor?.nome || 'Sistema',
    createdAt: now.toISOString()
  };

  const result = applySyncOp(currentState, op);
  if (!result.ok) {
    return result;
  }

  await saveLocalState(currentState);
  await enqueueOutboxOp(op);
  return { ...result, op };
}
