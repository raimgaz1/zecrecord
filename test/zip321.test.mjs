import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAddress, buildURI, parseURI, parseAmount, formatAmount, memoEncode, memoDecode } from '../src/zcash.js';

const SAP = 'ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez';
const TADDR = 'tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU';

test('address checks (ZIP-321 example addresses)', () => {
  assert.deepEqual(checkAddress(SAP), { valid: true, kind: 'sapling', network: 'testnet', shielded: true });
  assert.deepEqual(checkAddress(TADDR), { valid: true, kind: 'transparent', network: 'testnet', shielded: false });
  assert.equal(checkAddress(SAP.slice(0, -1) + 'q').valid, false);
  assert.equal(checkAddress(TADDR.slice(0, -1) + 'V').valid, false);
});

test('ZIP-321 vector 1: single sapling payment', () => {
  const uri = `zcash:${SAP}?amount=1&memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg&message=Thank%20you%20for%20your%20purchase`;
  const [p] = parseURI(uri);
  assert.equal(p.amount, 100000000n);
  assert.equal(p.memo, 'This is a simple memo.');
  assert.equal(p.message, 'Thank you for your purchase');
  assert.equal(buildURI([{ address: SAP, amount: 100000000n, memo: p.memo, message: p.message }]), uri);
});

test('ZIP-321 vector 2: two payments, unicode memo', () => {
  const uri = `zcash:?address=${TADDR}&amount=123.456&address.1=${SAP}&amount.1=0.789&memo.1=VGhpcyBpcyBhIHVuaWNvZGUgbWVtbyDinKjwn6aE8J-PhvCfjok`;
  const ps = parseURI(uri);
  assert.equal(ps.length, 2);
  assert.equal(formatAmount(ps[0].amount), '123.456');
  assert.equal(ps[1].memo, 'This is a unicode memo ✨🦄🏆🎉');
});

test('ZIP-321 invalid cases are rejected', () => {
  for (const bad of [
    `zcash:?amount=3491405.05201255&address.1=${SAP}&amount.1=5740296.87793245`,
    `zcash:?address=${TADDR}&amount=1&amount.1=2&address.2=${SAP}`,
    `zcash:?address.0=${SAP}&amount.0=2`,
    `zcash:?amount=1.234&amount=2.345&address=${TADDR}`,
    `zcash://${SAP}?amount=1`,
    `zcash:${TADDR}?amount=1&memo=SGk`,
    `zcash:${SAP}?amount=1&memo=a@b`,
  ]) assert.throws(() => parseURI(bad), bad);
});

test('amount format rules', () => {
  assert.equal(parseAmount('50.00'), parseAmount('050'));
  assert.equal(parseAmount('00.500'), 50000000n);
  for (const bad of ['50,000.00', '50,00', '50.', '.5', '0.123456789', '21000000.00000001']) assert.throws(() => parseAmount(bad));
});

test('memo round trip and 512-byte limit', () => {
  assert.equal(memoDecode(memoEncode('Замена масла ✓')), 'Замена масла ✓');
  assert.throws(() => memoEncode('x'.repeat(513)));
});
