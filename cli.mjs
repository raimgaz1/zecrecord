#!/usr/bin/env node
// ZecRecord CLI — same library as the web app.
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import * as Z from './src/zrv.js';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const [cmd, ...a] = process.argv.slice(2);
const save = (f, o) => { fs.writeFileSync(f, JSON.stringify(o, null, 2)); console.log('  записано:', f); };
const loadBatch = f => { const b = JSON.parse(fs.readFileSync(f, 'utf8')); b.levels = Z.buildTree(b.items.map(x => Z.fromHex(x.leaf))); return b; };
const out = b => { const { levels, ...rest } = b; return rest; };
const show = b => {
  console.log(`Пакет «${b.label}»: ${b.count} записей`);
  console.log('  Merkle root:', b.root);
  console.log('  memo       :', b.memo);
  if (b.uri) console.log('  ZIP-321    :', b.uri);
};

try {
  if (cmd === 'register') {          // register <label> <shielded-address> <files...>
    const [label, address, ...files] = a; if (!files.length) throw new Error('нужны файлы');
    const b = Z.createBatch(files.map(f => ({ name: path.basename(f), data: fs.readFileSync(f) })), { label, address });
    show(b); save('batch.json', out(b));
    console.log('Отправьте ZIP-321 запрос со своего testnet-кошелька, затем: node cli.mjs receipt batch.json all <txid>');
  } else if (cmd === 'attendance') { // attendance <csv> <shielded-address>
    const [csv, address] = a;
    const rows = Z.parseAttendanceCSV(fs.readFileSync(csv, 'utf8'));
    const label = `${rows[0].group} ${rows[0].date} посещаемость`;
    const b = Z.createBatch(rows.map(r => ({ name: `${r.student}.txt`, data: Z.attendanceRecord(r) })), { label, address });
    fs.mkdirSync('records', { recursive: true });
    rows.forEach(r => fs.writeFileSync(path.join('records', `${r.student}.txt`), Z.attendanceRecord(r)));
    show(b); save('batch.json', out(b));
  } else if (cmd === 'receipt') {    // receipt <batch.json> <index|all> [txid]
    const [bf, which, txid] = a; const b = loadBatch(bf);
    const idx = which === 'all' ? b.items.map((_, i) => i) : [+which];
    fs.mkdirSync('receipts', { recursive: true });
    for (const i of idx) save(path.join('receipts', `${b.items[i].name}.receipt.json`), Z.makeReceipt(b, i, { txid, network: 'testnet' }));
  } else if (cmd === 'verify') {     // verify <file> <receipt.json> [memo-text|base64url|zcash-uri]
    const [file, rf, memo] = a;
    const r = JSON.parse(fs.readFileSync(rf, 'utf8'));
    const v = Z.verify(fs.readFileSync(file), r, memo);
    for (const c of v.checks) console.log(c.ok ? '  ✔' : '  ✘', c.what, '—', c.detail);
    console.log(v.ok ? 'ИТОГ: подлинно и не изменено' : 'ИТОГ: проверка не пройдена');
    if (r.anchor?.txid) console.log('  транзакция (testnet):', r.anchor.txid);
    process.exitCode = v.ok ? 0 : 2;
  } else if (cmd === 'memo') {       // memo <memo|base64url|zcash-uri>
    console.log(Z.parseMemo(a.join(' ')));
  } else {
    console.log(`ZecRecord — частная нотаризация записей на Zcash
  node cli.mjs register "<метка>" <shielded-адрес> файл1 файл2 ...
  node cli.mjs attendance examples/attendance.csv <shielded-адрес>
  node cli.mjs receipt batch.json all <txid>
  node cli.mjs verify <файл> <квитанция.json> [memo]
  node cli.mjs memo "<memo | base64url | zcash:-ссылка>"`);
  }
} catch (e) { console.error('Ошибка:', e.message); process.exitCode = 1; }
