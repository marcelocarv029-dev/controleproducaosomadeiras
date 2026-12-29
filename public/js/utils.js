/**
 * Utilitários compartilhados (puros, sem dependência de DOM)
 */

export function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

function getBrazilDateParts(date = new Date()) {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
    const parts = {};
    for (const part of fmt.formatToParts(date)) {
      if (part.type !== 'literal') parts[part.type] = part.value;
    }
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      hour: parts.hour === '24' ? '00' : parts.hour,
      minute: parts.minute
    };
  } catch {
    return {
      year: String(date.getFullYear()),
      month: String(date.getMonth() + 1).padStart(2, '0'),
      day: String(date.getDate()).padStart(2, '0'),
      hour: String(date.getHours()).padStart(2, '0'),
      minute: String(date.getMinutes()).padStart(2, '0')
    };
  }
}

export function getLocalDateStr(date = new Date()) {
  const p = getBrazilDateParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function getLocalTimeStr(date = new Date()) {
  const p = getBrazilDateParts(date);
  return `${p.hour}:${p.minute}`;
}

export function formatDateBR(isoDate) {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatShortDateBR(isoDate) {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function getMonthBounds(date = new Date(), offsetMonths = 0) {
  const p = getBrazilDateParts(date);
  const y = Number(p.year);
  const m = Number(p.month);
  const startDt = new Date(Date.UTC(y, m - 1 + offsetMonths, 1, 12, 0, 0));
  const endDt = new Date(Date.UTC(y, m + offsetMonths, 0, 12, 0, 0));
  return {
    start: `${startDt.getUTCFullYear()}-${String(startDt.getUTCMonth() + 1).padStart(2, '0')}-${String(startDt.getUTCDate()).padStart(2, '0')}`,
    end: `${endDt.getUTCFullYear()}-${String(endDt.getUTCMonth() + 1).padStart(2, '0')}-${String(endDt.getUTCDate()).padStart(2, '0')}`
  };
}

export function formatNumber(n) {
  const num = Number(n) || 0;
  return num.toLocaleString('pt-BR');
}

export function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.,\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PT_UNITS = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4,
  cinco: 5, seis: 6, meia: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14,
  quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19
};

const PT_TENS = {
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50,
  sessenta: 60, setenta: 70, oitenta: 80, noventa: 90
};

const PT_HUNDREDS = {
  cem: 100, cento: 100, duzentos: 200, duzentas: 200,
  trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,
  quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600,
  setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800,
  novecentos: 900, novecentas: 900
};

/**
 * Converte palavras numéricas em português para dígitos antes da extração de quantidade.
 * Ex: "cento e vinte canaletas 14" -> "120 canaletas 14"
 */
export function replacePortugueseNumbers(normalizedText) {
  const tokens = normalizedText.split(' ');
  const out = [];
  let i = 0;

  while (i < tokens.length) {
    let acc = 0;
    let consumed = 0;
    let hasWordNum = false;

    // Look ahead for compound Portuguese number words like "cento e vinte e cinco" or "mil e duzentos"
    let j = i;
    while (j < tokens.length) {
      const t = tokens[j];
      if (t === 'e' && hasWordNum) {
        j++;
        continue;
      }
      if (t === 'mil') {
        acc = (acc || 1) * 1000;
        hasWordNum = true;
        consumed = j - i + 1;
        j++;
      } else if (PT_HUNDREDS[t] !== undefined) {
        acc += PT_HUNDREDS[t];
        hasWordNum = true;
        consumed = j - i + 1;
        j++;
      } else if (PT_TENS[t] !== undefined) {
        acc += PT_TENS[t];
        hasWordNum = true;
        consumed = j - i + 1;
        j++;
      } else if (PT_UNITS[t] !== undefined) {
        acc += PT_UNITS[t];
        hasWordNum = true;
        consumed = j - i + 1;
        j++;
      } else {
        break;
      }
    }

    if (hasWordNum && consumed > 0) {
      out.push(String(acc));
      i += consumed;
    } else {
      out.push(tokens[i]);
      i++;
    }
  }

  return out.join(' ');
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

export function sha256Hex(str) {
  const bytes = new TextEncoder().encode(String(str ?? ''));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
}

function randomHex(len = 16) {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(Math.ceil(len / 2));
    crypto.getRandomValues(arr);
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, len);
  }
  return Math.random().toString(36).slice(2).padEnd(len, '0').slice(0, len);
}

export function generateSecureToken(len = 32) {
  return randomHex(len);
}

function hashWithRounds(plain, salt, rounds) {
  let digest = `${salt}:${String(plain ?? '')}`;
  for (let i = 0; i < rounds; i++) {
    digest = sha256Hex(`${salt}:${digest}`);
  }
  return digest;
}

export function isStrongPasswordHash(hash) {
  return typeof hash === 'string' && hash.startsWith('sha256v2$');
}

export function hashPassword(plain, salt = null) {
  const s = salt || randomHex(16);
  const digest = hashWithRounds(plain, s, 5000);
  return `sha256v2$${s}$${digest}`;
}

export function verifyPassword(plain, userOrHash) {
  const candidate = String(plain ?? '');
  if (!userOrHash) return false;
  if (typeof userOrHash === 'string') {
    if (userOrHash.startsWith('sha256v2$')) {
      const parts = userOrHash.split('$');
      if (parts.length !== 3) return false;
      return `sha256v2$${parts[1]}$${hashWithRounds(candidate, parts[1], 5000)}` === userOrHash;
    }
    if (userOrHash.startsWith('sha256$')) {
      const parts = userOrHash.split('$');
      if (parts.length !== 3) return false;
      return `sha256$${parts[1]}$${hashWithRounds(candidate, parts[1], 200)}` === userOrHash;
    }
    return candidate === userOrHash;
  }
  if (userOrHash.senhaHash && (String(userOrHash.senhaHash).startsWith('sha256v2$') || String(userOrHash.senhaHash).startsWith('sha256$'))) {
    return verifyPassword(candidate, userOrHash.senhaHash);
  }
  if (userOrHash.senha !== undefined && userOrHash.senha !== null) {
    return verifyPassword(candidate, String(userOrHash.senha));
  }
  return false;
}
