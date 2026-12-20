// ZecRecord — private notarization of records on Zcash.
// Salted leaf commitments -> Merkle tree -> one root in an encrypted Zcash memo.
// Pure JS (no dependencies, no network). Works in the browser and in Node 18+.
import { sha256, buildURI, parseURI, checkAddress, memoDecode } from './zcash.js';

export const VERSION = 'ZRV1';
const te = new TextEncoder();

// ---------- bytes / hex ----------
export const toHex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
export function fromHex(h) {
  if (typeof h !== 'string' || !/^([0-9a-f]{2})*$/i.test(h)) throw new Error('неверный hex');
  return Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
}
function concat(...parts) {
  const n = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Domain separation tags: a leaf can never be confused with an inner node.
const TAG_LEAF = te.encode('ZRV1/leaf');
const TAG_NODE = te.encode('ZRV1/node');

/** SHA-256 of a document (bytes or string). */
export function docHash(data) { return sha256(typeof data === 'string' ? te.encode(data) : data); }

/** A fresh 16-byte random salt (hides low-entropy records such as "present"). */
export function newSalt(rng = globalThis.crypto) {
  const s = new Uint8Array(16); rng.getRandomValues(s); return s;
}

/** Leaf commitment = SHA256("ZRV1/leaf" || salt || SHA256(document)). */
export function leafHash(salt, dHash) {
  if (salt.length !== 16) throw new Error('соль должна быть 16 байт');
  if (dHash.length !== 32) throw new Error('хэш документа должен быть 32 байта');
  return sha256(concat(TAG_LEAF, salt, dHash));
}
export const nodeHash = (l, r) => sha256(concat(TAG_NODE, l, r));

/** Build all tree levels. An odd last node is carried up unchanged (no duplication). */
export function buildTree(leaves) {
  if (!leaves.length) throw new Error('нет записей');
  const levels = [leaves];
  while (levels.at(-1).length > 1) {
    const cur = levels.at(-1), next = [];
    for (let i = 0; i < cur.length; i += 2) next.push(i + 1 < cur.length ? nodeHash(cur[i], cur[i + 1]) : cur[i]);
    levels.push(next);
  }
  return levels;
}
export const rootOf = levels => levels.at(-1)[0];

/** Inclusion proof for leaf #index: list of [side, siblingHex], side 'L' = sibling on the left. */
export function proofFor(levels, index) {
  const path = []; let i = index;
  for (let d = 0; d < levels.length - 1; d++) {
    const lvl = levels[d], sib = i ^ 1;
    if (sib < lvl.length) path.push([sib < i ? 'L' : 'R', toHex(lvl[sib])]);
    i >>= 1;
  }
  return path;
}
export function rootFromProof(leaf, path) {
  let h = leaf;
  for (const [side, hex] of path) {
    if (side !== 'L' && side !== 'R') throw new Error('неверная сторона в доказательстве');
    const s = fromHex(hex); if (s.length !== 32) throw new Error('неверный узел в доказательстве');
    h = side === 'L' ? nodeHash(s, h) : nodeHash(h, s);
  }
  return h;
}

// ---------- memo ----------
/** Memo text stored in the shielded note. Short label only; no personal data. */
export function anchorMemo(rootHex, count, label = '') {
  const clean = String(label).replace(/[\r\n|]/g, ' ').slice(0, 120);
  return `${VERSION}|root=${rootHex}|n=${count}${clean ? '|label=' + clean : ''}`;
}
export function parseMemo(text) {
  const t = String(text).trim();
  // Accept a ZIP-321 URI, a base64url memo, or the plain memo text from a wallet.
  if (t.startsWith('zcash:')) {
    const p = parseURI(t).find(x => x.memo != null); if (!p) throw new Error('в ссылке нет memo');
    return parseMemo(p.memo);
  }
  if (!t.startsWith(VERSION)) {
    try { return parseMemo(memoDecode(t)); } catch { throw new Error('это не memo ZecRecord (ожидается ZRV1|root=…)'); }
  }
  const out = {};
  for (const kv of t.split('|').slice(1)) { const i = kv.indexOf('='); if (i > 0) out[kv.slice(0, i)] = kv.slice(i + 1); }
  if (!/^[0-9a-f]{64}$/.test(out.root || '')) throw new Error('в memo нет корректного root');
  return { version: VERSION, root: out.root, n: Number(out.n), label: out.label || '' };
}

// ---------- batch registration (issuer) ----------
/**
 * records: [{ name, data (bytes|string) }]. Returns the batch with salts kept by the issuer,
 * the Merkle root, the memo, a ZIP-321 anchor URI and a function to issue receipts.
 */
export function createBatch(records, { label = '', address, amount = 10000n, rng } = {}) {
  const items = records.map((r, i) => {
    const salt = newSalt(rng), dh = docHash(r.data);
    return { index: i, name: r.name, salt: toHex(salt), docHash: toHex(dh), leaf: leafHash(salt, dh) };
  });
  const levels = buildTree(items.map(x => x.leaf));
  const root = toHex(rootOf(levels));
  const memo = anchorMemo(root, items.length, label);
  let uri = null;
  if (address) {
    const a = checkAddress(address);
    if (!a.valid) throw new Error('адрес: ' + a.reason);
    if (!a.shielded) throw new Error('нужен экранированный (shielded) адрес: memo шифруется только там');
    uri = buildURI([{ address, amount, memo, message: 'ZecRecord anchor' }]);
  }
  return { version: VERSION, label, createdAt: new Date().toISOString(), root, count: items.length, memo, uri, address: address || null,
    items: items.map(({ leaf, ...x }) => ({ ...x, leaf: toHex(leaf) })), levels };
}

/** Receipt for one record. anchor = { network, txid, address? }. Contains no other record's data. */
export function makeReceipt(batch, index, anchor = {}) {
  const it = batch.items[index]; if (!it) throw new Error('нет записи #' + index);
  return {
    v: VERSION, label: batch.label, name: it.name, index, count: batch.count,
    salt: it.salt, docHash: it.docHash, proof: proofFor(batch.levels, index), root: batch.root,
    anchor: { network: anchor.network || 'testnet', txid: anchor.txid || null, address: anchor.address || batch.address || null, time: anchor.time || null },
  };
}

// ---------- verification (anyone) ----------
/**
 * Verify a document against a receipt. Optional memoText = memo the verifier sees in the
 * issuer's transaction (through a viewing key). Returns a list of checks.
 */
export function verify(data, receipt, memoText) {
  const checks = [];
  const add = (ok, what, detail = '') => { checks.push({ ok, what, detail }); return ok; };
  if (receipt?.v !== VERSION) { add(false, 'формат квитанции', 'ожидается ' + VERSION); return result(checks); }
  const dh = toHex(docHash(data));
  add(dh === receipt.docHash, 'файл совпадает с зарегистрированным', dh === receipt.docHash ? 'SHA-256 ' + dh.slice(0, 16) + '…' : 'файл изменён: SHA-256 другой');
  let root;
  try { root = toHex(rootFromProof(leafHash(fromHex(receipt.salt), fromHex(dh)), receipt.proof)); }
  catch (e) { add(false, 'доказательство включения', e.message); return result(checks); }
  add(root === receipt.root, 'запись входит в пакет (Merkle-доказательство)', root === receipt.root ? `${receipt.proof.length} шаг(а) до корня` : 'корень не сходится');
  if (memoText != null && memoText !== '') {
    try {
      const m = parseMemo(memoText);
      add(m.root === receipt.root, 'корень записан в Zcash memo', m.root === receipt.root ? 'memo транзакции содержит этот корень' : 'в memo другой корень');
    } catch (e) { add(false, 'memo из Zcash', e.message); }
  }
  return result(checks);
}
function result(checks) { return { ok: checks.every(c => c.ok), checks }; }

/** Receipt as one compact line (for a QR code on a printed certificate). */
export function receiptToLine(r) {
  return [r.v, r.index, r.count, r.salt, r.docHash, r.root, r.proof.map(([s, h]) => s + h).join('.'), r.anchor?.txid || '', r.anchor?.network || 'testnet', encodeURIComponent(r.name || ''), encodeURIComponent(r.label || '')].join('~');
}
export function receiptFromLine(line) {
  const p = line.trim().split('~'); if (p[0] !== VERSION || p.length < 9) throw new Error('это не квитанция ZRV1');
  return { v: p[0], index: +p[1], count: +p[2], salt: p[3], docHash: p[4], root: p[5],
    proof: p[6] ? p[6].split('.').map(x => [x[0], x.slice(1)]) : [],
    anchor: { txid: p[7] || null, network: p[8] }, name: decodeURIComponent(p[9] || ''), label: decodeURIComponent(p[10] || '') };
}

// ---------- attendance helper (the college use case) ----------
/** One attendance row -> canonical text. Same input always gives the same bytes. */
export function attendanceRecord({ group, date, student, status }) {
  const norm = s => String(s).normalize('NFC').trim().replace(/\s+/g, ' ');
  return `ZRV-ATT|group=${norm(group)}|date=${norm(date)}|student=${norm(student)}|status=${norm(status)}`;
}
export function parseAttendanceCSV(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const head = lines.shift().split(/[;,]/).map(s => s.trim().toLowerCase());
  const col = n => head.indexOf(n);
  for (const n of ['group', 'date', 'student', 'status']) if (col(n) < 0) throw new Error('в CSV нет колонки ' + n);
  return lines.map(l => { const c = l.split(/[;,]/); return { group: c[col('group')], date: c[col('date')], student: c[col('student')], status: c[col('status')] }; });
}
