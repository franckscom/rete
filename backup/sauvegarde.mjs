// Sauvegarde complète de Rete : exporte chaque espace de travail au format de l'app, compresse et chiffre.
// Variables : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (secret GitHub, jamais dans le code), BACKUP_PASSPHRASE.
// Usage : node backup/sauvegarde.mjs <dossier de sortie>
// Aucune donnée n'est écrite dans la console : seulement des totaux.
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASS = process.env.BACKUP_PASSPHRASE;
const out = process.argv[2] || '.';
if (!URL || !KEY || !PASS) { console.error('Variables manquantes : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BACKUP_PASSPHRASE'); process.exit(1); }

// Même liste et même ordre que src/lib/exporter.ts (BACKUP_TABLES).
const TABLES = ['segments', 'custom_field_defs', 'saved_views', 'country_rules', 'import_batches', 'import_mappings', 'suppression_list',
  'organizations', 'people', 'person_org_links', 'person_links', 'interactions', 'tasks', 'attachments', 'commands'];

async function get(table, query) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${URL}/rest/v1/${table}?${query}&limit=1000&offset=${offset}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
    if (!r.ok) throw new Error(`${table} : HTTP ${r.status} ${await r.text()}`);
    const page = await r.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

const d = new Date();
const stamp = `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCFullYear()).slice(2)}`;
const workspaces = await get('workspaces', 'select=id,name,is_demo&order=created_at');
const bundle = { format: 'rete-sauvegarde-complete', version: 1, exported_at: d.toISOString(), workspaces: [] };
let total = 0;
for (const w of workspaces.filter(x => !x.is_demo)) {
  const tables = {};
  for (const t of TABLES) {
    tables[t] = await get(t, `select=*&workspace_id=eq.${w.id}&order=${t === 'import_mappings' ? 'source_key' : 'id'}`);
    total += tables[t].length;
  }
  bundle.workspaces.push({ format: 'rete-sauvegarde', version: 1, exported_at: d.toISOString(), workspace: { name: w.name, is_demo: false }, tables });
}

fs.mkdirSync(out, { recursive: true });
const plain = path.join(out, `.tmp_${process.pid}.json.gz`);
const file = path.join(out, `sauvegarde_rete_${stamp}.json.gz.enc`);
fs.writeFileSync(plain, gzipSync(Buffer.from(JSON.stringify(bundle))), { mode: 0o600 });
try {
  execFileSync('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-iter', '600000', '-salt', '-in', plain, '-out', file, '-pass', 'env:BACKUP_PASSPHRASE']);
} finally { fs.rmSync(plain, { force: true }); }
console.log(`Sauvegarde : ${bundle.workspaces.length} espace(s), ${total} lignes, ${fs.statSync(file).size} octets → ${path.basename(file)}`);
