# ZecRecord — private notarization of records on Zcash

**Category:** Records & Verification

Prove that a record existed at a certain time and has not changed since, **without publishing the record**. A whole batch of records (a day of attendance for a college group, a graduating class's certificates, competition entries) becomes one 32-byte Merkle root, written into the **encrypted memo of a shielded Zcash testnet transaction**. Each person gets a small receipt that proves *their* record is in the batch and reveals nothing about anyone else's.

## 1. Team
- **Raim Gaziev** (solo): idea, product, testing, demo. 3rd-year student in Almaty. The use case comes from his college, where curators fill attendance journals by hand and records can be quietly edited later.

## 2. Project Description
**Problem.** A college attendance journal, a certificate or a submitted assignment is easy to change after the fact, and today the only proof is "trust the office". Publishing the records to prove they are unchanged is not an option: they contain students' personal data.

**What ZecRecord does.**
1. **Register.** The issuer (a curator, a college office) loads an attendance CSV or any files. In the browser, every record gets a SHA-256 hash and a random 16-byte salt, and becomes a leaf `SHA256("ZRV1/leaf" ‖ salt ‖ SHA256(record))`. Leaves are combined into a Merkle tree.
2. **Anchor in Zcash.** The app builds a **ZIP-321 payment request** (`zcash:` URI and QR) that sends 0.0001 TAZ from the issuer's wallet **to its own shielded address**, with the memo `ZRV1|root=<merkle root>|n=<count>|label=<batch label>`. Any ZIP-321 wallet (Zashi, Zingo, YWallet) scans and sends it. The block time becomes the timestamp.
3. **Issue receipts.** After sending, the issuer pastes the txid. Every record gets a receipt: its salt, its hash, a Merkle path of about log₂ n hashes, the root and the txid. A receipt also exists as one text line and a QR code that can be printed on a certificate.
4. **Verify.** Anyone with the file and its receipt recomputes the hash and the path to the root: a changed file fails immediately. An auditor (ministry, employer, the college's own director) who holds the college's **viewing key** opens the anchor transaction, copies its memo into the app, and the app confirms that the root really was committed on-chain.

It answers the category question directly: *the information existed* (block timestamp), *has not changed* (hash + Merkle proof), *came from a particular source* (the anchor is an outgoing transaction of the institution's own shielded wallet, visible to holders of its viewing key) — *without revealing everything* (encrypted memo, salted leaves, per-record receipts).

Interfaces: a web app (one static page, works offline, `index.html`), a single-file build (`dist/zecrecord.html`) and a CLI (`cli.mjs`). Both use the same library, `src/zrv.js`.

Other uses of the same flow: certificates and diplomas, sealed competition entries (commit before the deadline, reveal the file and salt after), lab notebooks and inventions, signed-off practice reports.

## 3. Zcash Integration
- **Shielded memo as a private commitment channel.** The Merkle root is stored in the 512-byte encrypted memo of a Sapling/Orchard output. The app refuses transparent addresses, because transparent outputs have no encrypted memo.
- **ZIP-321 payment requests** to trigger the anchor transaction from any standard wallet (no custom wallet, no keys in the app). Our ZIP-321 code (build + parse, base64url memos, exact zatoshi amounts, address checksums for Unified, Sapling and transparent addresses) is tested against the official ZIP-321 test vectors.
- **Viewing keys for selective disclosure.** The institution can give its viewing key (UFVK) to auditors. With it they can see the anchor transactions and their memos, but cannot spend. The public sees neither the memo nor the amount.
- **Block time as the timestamp** of the batch.
- **Network:** testnet only. No real funds, no mainnet keys.

**What stays private and who can see it**
| Data | Who can see it |
|---|---|
| Record contents (attendance rows, certificates) | Only the issuer and the person who holds that record and its receipt. Never sent anywhere. |
| Merkle root, record count, batch label (memo) | Only holders of the institution's viewing key (and the institution). Encrypted on-chain. |
| Sender, receiver, amount of the anchor | Only the institution and viewing-key holders (shielded). |
| That *a* shielded transaction happened at a block time | Everyone (this is what makes the timestamp public). |
| Other people's records | Nobody can learn them from your receipt: siblings in a Merkle path are salted hashes. |
| Salts (in the issuer's batch file) | Only the issuer. They should be kept private: with a salt, a low-entropy record ("present") could be guessed from its leaf. |

The app runs fully in the browser. It sends nothing to any server and never asks for spending keys, viewing keys or seed phrases.

**Security notes**
- Domain-separated hashing (`ZRV1/leaf`, `ZRV1/node`) prevents a leaf from being passed off as an inner node (second-preimage trick on Merkle trees).
- Per-record random salts stop dictionary attacks on short records.
- An odd node is carried up, not duplicated, so the CVE-2012-2459-style duplicate-leaf ambiguity does not arise.
- **Source check:** anyone can send a note with a fake memo *to* the college's address. A verifier must check, with the viewing key, that the anchor is an **outgoing** transaction of the college's wallet (it spends the college's notes; it shows as "sent" / "to self"), not just an incoming note.

## 4. Installation
Requirements: any modern browser. Node.js 18+ only for the CLI and tests. No dependencies: the only third-party file is the vendored QR library in `vendor/`.
```bash
git clone <this repo> && cd zecrecord
```

## 5. Running the Project
- **Web app:** `npx http-server -p 8080 .` and open http://localhost:8080 (ES modules need http). Or open `dist/zecrecord.html` directly, it is the same app in one file and works offline. Rebuild it with `node build.mjs`.
- **CLI** (same library):
```bash
# 1. register a day of attendance (writes batch.json and records/*.txt)
node cli.mjs attendance examples/attendance.csv <your utest1… or ztestsapling… address>
# 2. send the printed zcash: URI from your testnet wallet to yourself, copy the txid
node cli.mjs receipt batch.json all <txid>
# 3. verify one record (optionally with the memo seen through the viewing key)
node cli.mjs verify "records/Студент 02.txt" "receipts/Студент 02.txt.receipt.json" "ZRV1|root=…"
# any files work too
node cli.mjs register "Certificates 2026" <address> examples/certificate.txt
```
Testnet TAZ come from the public testnet faucet; any testnet wallet that supports ZIP-321 and memos can send the anchor.

## 6. Testing
```bash
npm test     # node --test test/*.test.mjs
```
14 tests: SHA-256 against `node:crypto`; every record of every batch size 1–17 verifies; changed files, wrong salts, tampered paths and other roots are rejected; salting makes identical records unlinkable; the anchor URI is valid ZIP-321 and refuses transparent addresses; memo parsing (plain, base64url, `zcash:` URI); compact receipt round-trip; canonical attendance rows; ZIP-321 test vectors 1 and 2 and the spec's invalid URIs.

## 7. Project Limitations
- **The on-chain step is checked by the viewing-key holder, not fetched automatically.** The app does not decrypt Zcash transactions itself (that needs a lightwalletd connection and Sapling/Orchard note decryption, e.g. via librustzcash/WASM). The auditor opens the transaction in a wallet with the viewing key and pastes the memo. The demo video uses an example txid. This is also a privacy choice: in a shielded transaction the memo is encrypted, so no public block explorer can show it, and only someone holding the institution's viewing key can read the anchored root.
- A timestamp proves that the record existed and was unchanged at block time. It does not prove the record is true, who wrote it, or who owns it.
- If the issuer loses the batch file (salts), new receipts cannot be issued; already issued receipts still verify.
- The batch label is limited to 120 characters; the whole memo stays under 512 bytes.
- Testnet only.

## What was built when, and use of AI
- **Before the event:** only the idea (attendance journals at the author's college). No earlier code.
- **During Build Weekend:** all code in this repository. `src/zcash.js` (ZIP-321 and address checks) is shared with the author's other Build Weekend project, ZecBonus.
- **AI tools:** the code, tests and this README were written with major help from Claude (Anthropic), working from Raim's idea and requirements. Raim reviewed and ran the project and can explain how it works (see `docs/how-it-works-ru.md`).
- **Third-party code:** `vendor/qrcode.mjs`, qrcode-generator by Kazuhiko Arase, MIT license.

## License
MIT, see `LICENSE`.
