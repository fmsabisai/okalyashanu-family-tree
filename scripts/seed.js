// One-off import of data.json into Firestore (persons collection) + admin record.
// Usage: node scripts/seed.js <accessToken> <adminEmail> [--wipe]
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const [token, adminEmail] = process.argv.slice(2);
const P = 'okalyashanu-family-tree';
const BASE = `https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents`;
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data.json'), 'utf8'));
const titleCase = s => s.trim().replace(/\s+/g, ' ').replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const now = new Date().toISOString();
const writes = [];
const id = () => crypto.randomBytes(10).toString('hex');
function walk(node, parentId, order) {
  const pid = parentId === null ? 'root' : id();
  writes.push({ update: { name: `projects/${P}/databases/(default)/documents/persons/${pid}`, fields: {
    name: { stringValue: titleCase(node.name) },
    parentId: parentId === null ? { nullValue: null } : { stringValue: parentId },
    order: { integerValue: String(order) },
    createdAt: { timestampValue: now }, updatedAt: { timestampValue: now } } } });
  (node.children || []).forEach((c, i) => walk(c, pid, i));
}
Object.values(data).forEach((r, i) => walk(r, null, i));
writes.push({ update: { name: `projects/${P}/databases/(default)/documents/admins/${adminEmail.toLowerCase()}`,
  fields: { role: { stringValue: 'admin' }, createdAt: { timestampValue: now } } } });
(async () => {
  for (let i = 0; i < writes.length; i += 400) {
    const r = await fetch(`${BASE}:batchWrite`, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: writes.slice(i, i + 400) }) });
    const j = await r.json();
    if (!r.ok) { console.error(JSON.stringify(j).slice(0, 500)); process.exit(1); }
    const bad = (j.status || []).filter(s => s.code);
    console.log(`batch ${i / 400 + 1}: ${writes.slice(i, i + 400).length} writes, ${bad.length} errors`);
  }
  console.log('total persons:', writes.length - 1);
})();
