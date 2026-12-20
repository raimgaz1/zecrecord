import qrcode from './vendor/qrcode.mjs';
import { checkAddress } from './src/zcash.js';
import * as Z from './src/zrv.js';

const $ = id => document.getElementById(id);
let batch = null;              // current batch (issuer side, in memory only)
let records = [];              // [{name, data}]

// ---------- tabs ----------
function show(tab) {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === tab));
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => show(b.dataset.tab));
document.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => show(b.dataset.goto));

const qrSvg = (el, text) => { const q = qrcode(0, text.length > 600 ? 'L' : 'M'); q.addData(text, 'Byte'); q.make(); el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); };
const download = (name, text) => { showText(name, text); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
// Shows the file's text too, for viewers where downloads are blocked (embedded frames).
function showText(name, text) { $('rq').hidden = false; $('rq-name').textContent = name; $('rline').value = text; $('rqr').innerHTML = ''; }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const readBytes = f => f.arrayBuffer().then(b => new Uint8Array(b));

// ---------- register ----------
$('csv').value = `group;date;student;status
БД 2-3;2026-12-20;Студент 01;присутствовал
БД 2-3;2026-12-20;Студент 02;опоздал
БД 2-3;2026-12-20;Студент 03;отсутствовал (уважительная)
БД 2-3;2026-12-20;Студент 04;присутствовал
БД 2-3;2026-12-20;Студент 05;присутствовал
БД 2-3;2026-12-20;Студент 06;отсутствовал`;
$('label').value = 'БД 2-3 2026-12-20 посещаемость';
const mode = () => document.querySelector('input[name=mode]:checked').value;
document.querySelectorAll('input[name=mode]').forEach(r => r.onchange = () => {
  $('m-attendance').hidden = mode() !== 'attendance'; $('m-files').hidden = mode() !== 'files';
  if (mode() === 'files' && $('label').value.includes('посещаемость')) $('label').value = 'Сертификаты, выпуск 2026';
});
$('files').onchange = async () => {
  records = await Promise.all([...$('files').files].map(async f => ({ name: f.name, data: await readBytes(f) })));
  $('filelist').innerHTML = records.map(r => `<li>${esc(r.name)} · ${r.data.length} байт</li>`).join('');
};
function addrInfo() {
  const c = checkAddress($('addr').value);
  $('addrinfo').textContent = c.valid ? `✔ ${c.kind}, ${c.network}${c.shielded ? ', экранированный' : ' — нужен экранированный адрес'}` : '✘ ' + c.reason;
}
$('addr').oninput = addrInfo; addrInfo();

$('go').onclick = () => {
  try {
    if (mode() === 'attendance') {
      const rows = Z.parseAttendanceCSV($('csv').value);
      records = rows.map(r => ({ name: r.student + '.txt', data: Z.attendanceRecord(r) }));
    }
    if (!records.length) throw new Error('добавьте записи');
    $('err').textContent = '';
    batch = Z.createBatch(records, { label: $('label').value, address: $('addr').value.trim() });
    $('b-count').textContent = batch.count; $('b-root').textContent = batch.root; $('b-memo').textContent = batch.memo;
    $('uri').value = batch.uri; qrSvg($('qr'), batch.uri);
    $('batch').hidden = false; renderReceipts();
  } catch (e) { $('err').textContent = '✘ ' + e.message; return; }
};
$('copyuri').onclick = () => navigator.clipboard?.writeText($('uri').value).catch(() => {});
$('copyline').onclick = () => navigator.clipboard?.writeText($('rline').value).catch(() => {});
$('savebatch').onclick = () => { const { levels, ...b } = batch; download('zecrecord-batch.json', JSON.stringify(b, null, 2)); };

// ---------- receipts ----------
$('loadbatch').onchange = async () => {
  const b = JSON.parse(await $('loadbatch').files[0].text());
  b.levels = Z.buildTree(b.items.map(x => Z.fromHex(x.leaf))); batch = b;
  records = b.items.map(x => ({ name: x.name, data: null })); renderReceipts();
};
$('txid').oninput = renderReceipts;
function anchor() { const t = $('txid').value.trim().toLowerCase(); return { network: 'testnet', txid: /^[0-9a-f]{64}$/.test(t) ? t : null }; }
function renderReceipts() {
  const tb = document.querySelector('#rtable tbody');
  if (!batch) { tb.innerHTML = '<tr><td colspan=3 class="small">Сначала создайте пакет на шаге 1.</td></tr>'; return; }
  tb.innerHTML = batch.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.name)}<br><span class="small">лист ${it.leaf.slice(0, 12)}…</span></td>
    <td><button data-dl="${i}">Скачать .json</button>${records[i]?.data ? `<button data-rec="${i}">Файл записи</button>` : ''}<button data-qr="${i}">QR</button></td></tr>`).join('');
  tb.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => { const i = +b.dataset.dl; download(batch.items[i].name + '.receipt.json', JSON.stringify(Z.makeReceipt(batch, i, anchor()), null, 2)); });
  tb.querySelectorAll('[data-rec]').forEach(b => b.onclick = () => { const r = records[+b.dataset.rec]; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.data])); a.download = r.name; a.click(); });
  tb.querySelectorAll('[data-qr]').forEach(b => b.onclick = () => {
    const i = +b.dataset.qr, line = Z.receiptToLine(Z.makeReceipt(batch, i, anchor()));
    $('rq').hidden = false; $('rq-name').textContent = batch.items[i].name; $('rline').value = line; qrSvg($('rqr'), line);
  });
}
renderReceipts();

// ---------- verify ----------
$('vgo').onclick = async () => {
  try {
    let data;
    if ($('vfile').files[0]) data = await readBytes($('vfile').files[0]);
    else if ($('vtext').value) data = $('vtext').value;
    else throw new Error('выберите файл или вставьте текст записи');
    let receipt;
    if ($('vrec').files[0]) receipt = JSON.parse(await $('vrec').files[0].text());
    else if ($('vline').value.trim()) receipt = Z.receiptFromLine($('vline').value);
    else throw new Error('добавьте квитанцию');
    const v = Z.verify(data, receipt, $('vmemo').value.trim());
    const memoCheck = v.checks.some(c => c.what.includes('memo'));
    $('vres').innerHTML = `<div class="res ${v.ok ? 'ok' : 'bad'}">
      <h3>${v.ok ? '✔ Подлинно: запись не менялась' : '✘ Проверка не пройдена'}</h3>
      ${v.checks.map(c => `<div class="check"><b class="i">${c.ok ? '✔' : '✘'}</b>${esc(c.what)} <span class="small">— ${esc(c.detail)}</span></div>`).join('')}
      <p class="small">Запись: ${esc(receipt.name || '')} · пакет «${esc(receipt.label || '')}» · ${receipt.count} записей · корень ${receipt.root.slice(0, 16)}…<br>
      ${receipt.anchor?.txid ? `Транзакция Zcash (${esc(receipt.anchor.network)}): <code>${esc(receipt.anchor.txid)}</code>` : 'В квитанции нет txid.'}
      ${memoCheck ? '' : '<br>Чтобы подтвердить якорь в блокчейне, вставьте memo этой транзакции (его видит владелец ключа просмотра).'}</p></div>`;
  } catch (e) { $('vres').innerHTML = `<div class="res bad"><h3>✘ Ошибка</h3>${esc(e.message)}</div>`; }
};
