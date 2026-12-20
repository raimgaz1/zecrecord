import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import * as Z from '../src/zrv.js';
import { parseURI } from '../src/zcash.js';

const ADDR = 'ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez';
const rec = n => Array.from({ length: n }, (_, i) => ({ name: 'doc' + i, data: 'record number ' + i }));

test('sha256 matches node:crypto', () => {
  for (const s of ['', 'abc', 'x'.repeat(1000), 'Привет']) assert.equal(Z.toHex(Z.docHash(s)), createHash('sha256').update(s).digest('hex'));
});

test('every record of every batch size verifies against the root', () => {
  for (let n = 1; n <= 17; n++) {
    const b = Z.createBatch(rec(n), { label: 't' });
    for (let i = 0; i < n; i++) {
      const r = Z.makeReceipt(b, i);
      const v = Z.verify('record number ' + i, r, b.memo);
      assert.ok(v.ok, `n=${n} i=${i} ${JSON.stringify(v.checks)}`);
      assert.ok(r.proof.length <= Math.ceil(Math.log2(n)));
    }
  }
});

test('changed file, wrong salt, tampered proof or other root are rejected', () => {
  const b = Z.createBatch(rec(5));
  const r = Z.makeReceipt(b, 2);
  assert.equal(Z.verify('record number 2!', r).ok, false);
  assert.equal(Z.verify('record number 2', { ...r, salt: '00'.repeat(16) }).ok, false);
  const bad = structuredClone(r); bad.proof[0][1] = 'ff'.repeat(32);
  assert.equal(Z.verify('record number 2', bad).ok, false);
  const other = Z.createBatch(rec(5));
  const v = Z.verify('record number 2', r, other.memo);
  assert.equal(v.ok, false); assert.equal(v.checks.at(-1).ok, false);
});

test('same record gets a different leaf each time (salt hides low-entropy rows)', () => {
  const a = Z.createBatch([{ name: 'a', data: 'present' }]), b = Z.createBatch([{ name: 'a', data: 'present' }]);
  assert.notEqual(a.root, b.root);
});

test('anchor URI is a valid ZIP-321 request with the memo, only to shielded addresses', () => {
  const b = Z.createBatch(rec(3), { label: 'БД 2-3 2026-12-20', address: ADDR });
  const p = parseURI(b.uri);
  assert.equal(p[0].address, ADDR); assert.equal(p[0].memo, b.memo); assert.equal(p[0].amount, 10000n);
  assert.equal(Z.parseMemo(b.uri).root, b.root);
  assert.ok(new TextEncoder().encode(b.memo).length <= 512);
  assert.throws(() => Z.createBatch(rec(1), { address: 'tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU' }), /shielded/);
});

test('memo parser accepts plain text, base64url and URIs; rejects junk', () => {
  const b = Z.createBatch(rec(2), { address: ADDR });
  const b64 = new URL(b.uri.replace('zcash:', 'http://x/')).searchParams.get('memo');
  assert.equal(Z.parseMemo(b.memo).root, b.root);
  assert.equal(Z.parseMemo(b64).root, b.root);
  assert.throws(() => Z.parseMemo('hello'));
});

test('compact receipt line round-trips', () => {
  const b = Z.createBatch(rec(9), { label: 'Сертификат' });
  const r = Z.makeReceipt(b, 7, { txid: 'ab'.repeat(32) });
  const back = Z.receiptFromLine(Z.receiptToLine(r));
  assert.ok(Z.verify('record number 7', back, b.memo).ok);
  assert.equal(back.label, 'Сертификат'); assert.equal(back.anchor.txid, 'ab'.repeat(32));
});

test('attendance rows are canonical and CSV parses', () => {
  assert.equal(Z.attendanceRecord({ group: ' БД 2-3', date: '2026-12-20', student: 'Иванов  Иван', status: 'присутствовал' }),
    'ZRV-ATT|group=БД 2-3|date=2026-12-20|student=Иванов Иван|status=присутствовал');
  const rows = Z.parseAttendanceCSV('group;date;student;status\nБД 2-3;2026-12-20;A;present\nБД 2-3;2026-12-20;B;absent');
  assert.equal(rows.length, 2); assert.equal(rows[1].status, 'absent');
});
