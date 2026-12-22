// Déchiffre une sauvegarde automatique et écrit un fichier JSON par espace, restaurable dans Rete
// (Réglages, Export et sauvegarde, « Importer une sauvegarde », dans un espace vide).
// Usage : BACKUP_PASSPHRASE='…' node backup/extraire.mjs sauvegarde_rete_JJ.MM.AA.json.gz.enc [dossier]
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const [file, dir = '.'] = process.argv.slice(2);
if (!file || !process.env.BACKUP_PASSPHRASE) { console.error('Usage : BACKUP_PASSPHRASE=… node backup/extraire.mjs <fichier.enc> [dossier]'); process.exit(1); }
const gz = execFileSync('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-iter', '600000', '-in', file, '-pass', 'env:BACKUP_PASSPHRASE']);
const bundle = JSON.parse(gunzipSync(gz).toString('utf8'));
if (bundle.format !== 'rete-sauvegarde-complete') throw new Error('Fichier non reconnu');
fs.mkdirSync(dir, { recursive: true });
bundle.workspaces.forEach((w, i) => {
  const name = path.join(dir, `restauration_${i + 1}_${w.workspace.name.replace(/[^\p{L}\p{N}]+/gu, '_')}.json`);
  fs.writeFileSync(name, JSON.stringify(w), { mode: 0o600 });
  const n = Object.values(w.tables).reduce((a, t) => a + t.length, 0);
  console.log(`${name} : ${n} lignes`);
});
