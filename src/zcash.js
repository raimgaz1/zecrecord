// ZecBonus — Zcash helpers: address checks (bech32 / bech32m / base58check)
// and ZIP-321 payment request URIs. Pure JS, no network, works in browser and Node.

// ---------- SHA-256 (for base58check of transparent addresses) ----------
const K = new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256(data) {
  const l = data.length, bl = ((l + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(bl); m.set(data); m[l] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(bl - 4, (l * 8) >>> 0); dv.setUint32(bl - 8, Math.floor(l / 0x20000000));
  const h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const w = new Uint32Array(64); const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < bl; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i-15],7) ^ r(w[i-15],18) ^ (w[i-15] >>> 3), s1 = r(w[i-2],17) ^ r(w[i-2],19) ^ (w[i-2] >>> 10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let [a,b,c,d,e,f,g,hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e,6) ^ r(e,11) ^ r(e,25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((r(a,2) ^ r(a,13) ^ r(a,22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0]+=a; h[1]+=b; h[2]+=c; h[3]+=d; h[4]+=e; h[5]+=f; h[6]+=g; h[7]+=hh;
  }
  const out = new Uint8Array(32); const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i]); return out;
}

// ---------- base58check (transparent t-addresses) ----------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58decode(s) {
  let n = 0n; for (const ch of s) { const v = B58.indexOf(ch); if (v < 0) return null; n = n * 58n + BigInt(v); }
  const bytes = []; while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const ch of s) { if (ch === '1') bytes.unshift(0); else break; }
  return new Uint8Array(bytes);
}
const T_PREFIX = { '1cb8': ['mainnet','p2pkh'], '1cbd': ['mainnet','p2sh'], '1d25': ['testnet','p2pkh'], '1cba': ['testnet','p2sh'] };

// ---------- bech32 / bech32m (Sapling, Unified) ----------
const CS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(v) { const G = [0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3]; let c = 1;
  for (const x of v) { const b = c >>> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >>> i) & 1) c ^= G[i]; } return c >>> 0; }
function bech32check(str) {
  if (str !== str.toLowerCase() && str !== str.toUpperCase()) return null;
  const s = str.toLowerCase(), p = s.lastIndexOf('1'); if (p < 1 || p + 7 > s.length) return null;
  const hrp = s.slice(0, p), data = [];
  for (const ch of s.slice(p + 1)) { const v = CS.indexOf(ch); if (v < 0) return null; data.push(v); }
  const exp = [...[...hrp].map(c => c.charCodeAt(0) >> 5), 0, ...[...hrp].map(c => c.charCodeAt(0) & 31)];
  const pm = polymod([...exp, ...data]);
  const variant = pm === 1 ? 'bech32' : pm === 0x2bc830a3 ? 'bech32m' : null;
  if (!variant) return null;
  return { hrp, variant, words: data.slice(0, -6) };
}

/** Detect and validate a Zcash address. Returns {valid, kind, network, shielded, reason}. */
export function checkAddress(addr) {
  const a = (addr || '').trim();
  if (!a) return { valid: false, reason: 'пустой адрес' };
  if (a[0] === 't') {
    const raw = base58decode(a);
    if (!raw || raw.length !== 26) return { valid: false, reason: 'неверная длина base58' };
    const sum = sha256(sha256(raw.slice(0, 22)));
    for (let i = 0; i < 4; i++) if (sum[i] !== raw[22 + i]) return { valid: false, reason: 'неверная контрольная сумма' };
    const pre = [...raw.slice(0, 2)].map(b => b.toString(16).padStart(2, '0')).join('');
    const t = T_PREFIX[pre]; if (!t) return { valid: false, reason: 'неизвестный префикс' };
    return { valid: true, kind: 'transparent', network: t[0], shielded: false };
  }
  const b = bech32check(a);
  if (!b) return { valid: false, reason: 'неверная контрольная сумма bech32' };
  const map = {
    zs: ['sapling', 'mainnet', 'bech32'], ztestsapling: ['sapling', 'testnet', 'bech32'],
    u: ['unified', 'mainnet', 'bech32m'], utest: ['unified', 'testnet', 'bech32m'],
  };
  const m = map[b.hrp]; if (!m) return { valid: false, reason: 'неизвестный HRP ' + b.hrp };
  if (m[2] !== b.variant) return { valid: false, reason: 'неверный вариант контрольной суммы' };
  return { valid: true, kind: m[0], network: m[1], shielded: true };
}

// ---------- base64url memo ----------
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });
export function memoEncode(text) {
  const bytes = enc.encode(text); if (bytes.length > 512) throw new Error('memo больше 512 байт');
  let bin = ''; for (const x of bytes) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function memoDecode(b64u) {
  if (!/^[A-Za-z0-9_-]*$/.test(b64u)) throw new Error('memo: недопустимые символы base64url');
  const pad = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(pad); const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  if (bytes.length > 512) throw new Error('memo больше 512 байт');
  return dec.decode(bytes);
}

// ---------- amounts (zatoshi as BigInt, no floats) ----------
export function parseAmount(s) {
  if (!/^[0-9]+(\.[0-9]{1,8})?$/.test(s)) throw new Error('неверная сумма: ' + s);
  const [w, f = ''] = s.split('.'); const z = BigInt(w) * 100000000n + BigInt((f + '00000000').slice(0, 8));
  if (z > 2100000000000000n) throw new Error('сумма больше 21 000 000 ZEC'); return z;
}
export function formatAmount(z) {
  const w = z / 100000000n, f = (z % 100000000n).toString().padStart(8, '0').replace(/0+$/, '');
  return f ? `${w}.${f}` : `${w}`;
}

// ---------- ZIP-321 ----------
/** payments: [{address, amount (zatoshi BigInt), memo (text), label, message}] */
export function buildURI(payments) {
  if (!payments.length) throw new Error('нет платежей');
  const q = []; let path = '';
  payments.forEach((p, i) => {
    const c = checkAddress(p.address); if (!c.valid) throw new Error('адрес: ' + c.reason);
    if (p.memo && !c.shielded) throw new Error('memo нельзя на прозрачный адрес');
    const idx = i === 0 ? '' : '.' + i;
    if (i === 0 && payments.length === 1) path = p.address; else q.push(`address${idx}=${p.address}`);
    if (p.amount != null) q.push(`amount${idx}=${formatAmount(p.amount)}`);
    if (p.memo) q.push(`memo${idx}=${memoEncode(p.memo)}`);
    if (p.label) q.push(`label${idx}=${encodeURIComponent(p.label)}`);
    if (p.message) q.push(`message${idx}=${encodeURIComponent(p.message)}`);
  });
  return 'zcash:' + path + (q.length ? '?' + q.join('&') : '');
}

export function parseURI(uri) {
  if (!uri.startsWith('zcash:')) throw new Error('нет схемы zcash:');
  const rest = uri.slice(6); if (rest.startsWith('//')) throw new Error('// не допускается');
  const qi = rest.indexOf('?'); const path = qi < 0 ? rest : rest.slice(0, qi); const query = qi < 0 ? '' : rest.slice(qi + 1);
  const pays = new Map(); const get = k => { if (!pays.has(k)) pays.set(k, {}); return pays.get(k); };
  if (path) get('').address = path;
  for (const part of query ? query.split('&') : []) {
    const eq = part.indexOf('='); if (eq < 0) throw new Error('параметр без значения: ' + part);
    const key = part.slice(0, eq), val = part.slice(eq + 1);
    const m = /^([a-zA-Z][a-zA-Z0-9+-]*)(\.([1-9][0-9]{0,3}))?$/.exec(key); if (!m) throw new Error('неверное имя параметра: ' + key);
    const name = m[1], idx = m[3] || '', p = get(idx);
    const seen = (p._seen ||= new Set()); if (seen.has(name)) throw new Error('повтор параметра ' + key); seen.add(name);
    if (name === 'address') { if (idx === '' && path) throw new Error('адрес задан дважды'); p.address = val; }
    else if (name === 'amount') p.amount = parseAmount(val);
    else if (name === 'memo') p.memo = memoDecode(val);
    else if (name === 'label') p.label = decodeURIComponent(val);
    else if (name === 'message') p.message = decodeURIComponent(val);
    else if (name.startsWith('req-')) throw new Error('неподдерживаемый обязательный параметр ' + name);
  }
  const out = [];
  for (const [idx, p] of [...pays.entries()].sort((a, b) => (+a[0] || 0) - (+b[0] || 0))) {
    if (!p.address) throw new Error(`нет адреса для платежа "${idx}"`);
    const c = checkAddress(p.address); if (!c.valid) throw new Error('адрес: ' + c.reason);
    if (p.memo != null && !c.shielded) throw new Error('memo на прозрачном адресе');
    delete p._seen; out.push({ index: idx, ...p, addressInfo: c });
  }
  return out;
}
