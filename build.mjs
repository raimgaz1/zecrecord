// Builds dist/zecrecord.html: the whole app in one file (works offline, from file://, IPFS or any static host).
import fs from 'node:fs';
const strip = f => fs.readFileSync(f, 'utf8').replace(/^import .*$/gm, '').replace(/^export default .*$/gm, '').replace(/^export (const|function|let)/gm, '$1');
const zrvNames = [...fs.readFileSync('src/zrv.js', 'utf8').matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1]);
const js = [strip('vendor/qrcode.mjs'), strip('src/zcash.js'), strip('src/zrv.js'), `const Z = { ${zrvNames.join(', ')} };`, strip('app.js')].join('\n');
const html = fs.readFileSync('index.html', 'utf8')
  .replace('<link rel="stylesheet" href="style.css">', `<style>\n${fs.readFileSync('style.css', 'utf8')}</style>`)
  .replace('<script type="module" src="app.js"></script>', () => `<script>\n(() => {\n${js}\n})();\n</script>`);
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/zecrecord.html', html);
console.log('dist/zecrecord.html', html.length, 'bytes');
