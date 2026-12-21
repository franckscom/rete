// Tests de la base (Supabase local) : RLS multi-espaces, champs calculés, conformité.
// Lancer : node tests/db.test.mjs   (après `npx supabase start`)
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { localEnv } from './env.mjs';

const { url, anon, service } = localEnv();
const admin = createClient(url, service, { auth: { persistSession: false } });

let failures = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message || e)); }
}

async function userClient(email) {
  const password = 'test-' + Math.random().toString(36).slice(2) + 'A1!';
  const { data: list } = await admin.auth.admin.listUsers();
  const old = list.users.find(u => u.email === email);
  if (old) await admin.auth.admin.deleteUser(old.id);
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const { error: e2 } = await c.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return c;
}

const ok = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

const A = await userClient('test-a@example.test');
const B = await userClient('test-b@example.test');
const wsA = ok(await A.rpc('bootstrap'));
const wsB = ok(await B.rpc('bootstrap'));
const realA = wsA.find(w => !w.is_demo).id;
const realB = wsB.find(w => !w.is_demo).id;
console.log('Base de données');

await test('bootstrap crée un espace réel et un espace démo, avec segments et règles', async () => {
  assert.equal(wsA.length, 2);
  assert.ok(wsA.some(w => w.is_demo));
  const segs = ok(await A.from('segments').select('*').eq('workspace_id', realA));
  assert.equal(segs.length, 14);
  const rules = ok(await A.from('country_rules').select('*').eq('workspace_id', realA));
  assert.equal(rules.length, 3);
});

const segs = ok(await A.from('segments').select('*').eq('workspace_id', realA));
const seg = (n) => segs.find(s => s.name === n).id;

let pA;
await test('personne créée : champs calculés (nom, recherche sans accents, e-mails, fréquence)', async () => {
  pA = ok(await A.from('people').insert({
    workspace_id: realA, first_name: 'Élodie', last_name: 'Bénard', city: 'Palermo', country: 'IT',
    contacts: [{ kind: 'email', label: 'pro', value: 'Elodie@Exemple.it' }, { kind: 'phone', value: '+39 333 123 4567', norm: '+393331234567' }],
    segment_ids: [seg('Amis')],
  }).select().single());
  assert.equal(pA.full_name, 'Élodie Bénard');
  assert.ok(pA.search_text.includes('elodie benard'));
  assert.deepEqual(pA.email_norms, ['elodie@exemple.it']);
  assert.deepEqual(pA.phone_norms, ['+393331234567']);
  assert.equal(pA.checkin_frequency, 'quarterly');
});

await test('force du lien 5 : trimestrielle devient mensuelle ; réglage manuel respecté', async () => {
  let p = ok(await A.from('people').update({ link_strength: 5 }).eq('id', pA.id).select().single());
  assert.equal(p.checkin_frequency, 'monthly');
  p = ok(await A.from('people').update({ checkin_manual: true, checkin_frequency: 'yearly' }).eq('id', pA.id).select().single());
  assert.equal(p.checkin_frequency, 'yearly');
  p = ok(await A.from('people').update({ checkin_manual: false }).eq('id', pA.id).select().single());
  assert.equal(p.checkin_frequency, 'monthly');
});

await test('recherche ilike insensible aux accents', async () => {
  const r = ok(await A.from('people').select('id').eq('workspace_id', realA).ilike('search_text', '%benard%'));
  assert.equal(r.length, 1);
});

await test('organisation liée : nom et fonction recopiés sur la personne, renommage propagé', async () => {
  const o = ok(await A.from('organizations').insert({ workspace_id: realA, name: 'Hôtel Mondello', type: 'hotel' }).select().single());
  ok(await A.from('person_org_links').insert({ workspace_id: realA, person_id: pA.id, org_id: o.id, job_title: 'Directrice' }));
  let p = ok(await A.from('people').select('*').eq('id', pA.id).single());
  assert.equal(p.primary_org_name, 'Hôtel Mondello');
  assert.equal(p.primary_job_title, 'Directrice');
  assert.ok(p.search_text.includes('hotel mondello'));
  ok(await A.from('organizations').update({ name: 'Grand Hôtel Mondello' }).eq('id', o.id));
  p = ok(await A.from('people').select('*').eq('id', pA.id).single());
  assert.equal(p.primary_org_name, 'Grand Hôtel Mondello');
});

await test('interaction et tâche : dernière interaction et prochaine action calculées', async () => {
  ok(await A.from('interactions').insert({ workspace_id: realA, person_id: pA.id, channel: 'telephone', direction: 'sortant', summary: 'Appel', occurred_at: '2026-12-01T10:00:00Z' }));
  ok(await A.from('tasks').insert({ workspace_id: realA, person_id: pA.id, title: 'Relancer', due_on: '2026-12-10' }));
  const p = ok(await A.from('people').select('*').eq('id', pA.id).single());
  assert.equal(new Date(p.last_interaction_at).toISOString(), '2026-12-01T10:00:00.000Z');
  assert.equal(p.next_task_due, '2026-12-10');
});

await test('prises de nouvelles dues selon la fréquence', async () => {
  ok(await A.from('people').insert({ workspace_id: realA, first_name: 'Ancien', last_name: 'Contact', segment_ids: [seg('Anciens collègues')], created_at: '2024-01-01T00:00:00Z' }));
  const due = ok(await A.rpc('due_checkins', { ws: realA }));
  assert.ok(due.some(d => d.full_name === 'Ancien Contact'));
});

await test('RLS : B ne voit ni ne modifie rien de l’espace de A', async () => {
  const r = ok(await B.from('people').select('id').eq('workspace_id', realA));
  assert.equal(r.length, 0);
  const all = ok(await B.from('people').select('id, workspace_id'));
  assert.ok(all.every(x => x.workspace_id !== realA));
  const ins = await B.from('people').insert({ workspace_id: realA, first_name: 'Intrus' });
  assert.ok(ins.error, 'insert refusé');
  const upd = ok(await B.from('people').update({ first_name: 'Pirate' }).eq('id', pA.id).select());
  assert.equal(upd.length, 0);
  const ws = ok(await B.from('workspaces').select('id'));
  assert.ok(ws.every(w => w.id !== realA));
  const rpc = await B.rpc('erase_person', { pid: pA.id });
  assert.ok(rpc.error);
  const dem = await B.rpc('clear_demo_workspace', { ws: wsA.find(w => w.is_demo).id });
  assert.ok(dem.error);
  const log = ok(await B.from('audit_log').select('id').eq('workspace_id', realA));
  assert.equal(log.length, 0);
});

await test('RLS : un utilisateur anonyme ne lit rien', async () => {
  const anonC = createClient(url, anon, { auth: { persistSession: false } });
  const r = await anonC.from('people').select('id');
  assert.ok(r.error || r.data.length === 0);
});

await test('pas de suppression par l’interface dans un espace réel', async () => {
  const r = await A.from('people').delete().eq('id', pA.id).select();
  assert.ok(r.error || r.data.length === 0);
  const p = ok(await A.from('people').select('id').eq('id', pA.id));
  assert.equal(p.length, 1);
});

await test('journal : modifications tracées avec l’acteur', async () => {
  const log = ok(await A.from('audit_log').select('*').eq('row_id', pA.id).order('at'));
  assert.ok(log.length >= 3);
  assert.ok(log.some(l => l.action === 'update' && l.changes.link_strength));
  assert.ok(log.every(l => l.actor === 'user'));
});

await test('règles par pays : italien sans consentement exclu, français B2B inclus, consentement inclus', async () => {
  const mk = async (o) => ok(await A.from('people').insert({ workspace_id: realA, segment_ids: [seg('PME FR')], ...o }).select().single());
  await mk({ first_name: 'Giulia', last_name: 'Test', country: 'IT', contacts: [{ kind: 'email', label: 'pro', value: 'g@pmi.it' }], legal_bases: { email: { basis: 'interet_legitime_b2b' } } });
  await mk({ first_name: 'Paul', last_name: 'Test', country: 'FR', contacts: [{ kind: 'email', label: 'pro', value: 'p@pme.fr' }], legal_bases: { email: { basis: 'interet_legitime_b2b' } } });
  await mk({ first_name: 'Marco', last_name: 'Test', country: 'IT', contacts: [{ kind: 'email', label: 'pro', value: 'm@pmi.it' }], legal_bases: { email: { basis: 'consentement', date: '2026-12-01' } } });
  const sim = ok(await A.rpc('simulate_audience', { ws: realA, seg: seg('PME FR') }));
  const get = (s) => Number(sim.find(x => x.status === s)?.n || 0);
  assert.equal(get('inclus'), 2);
  assert.equal(get('exclu_regle_pays'), 1);
});

await test('opposition : fiche bloquée et e-mail inscrit au registre', async () => {
  ok(await A.rpc('record_opposition', { pid: pA.id, reason: 'Demande orale' }));
  const p = ok(await A.from('people').select('*').eq('id', pA.id).single());
  assert.ok(p.do_not_contact_at);
  assert.equal(p.lifecycle, 'ne_plus_contacter');
  const s = ok(await A.from('suppression_list').select('*').eq('workspace_id', realA));
  assert.equal(s.length, 1);
});

await test('effacement : anonymisation, empreinte conservée, nouvel import du même e-mail bloqué', async () => {
  ok(await A.rpc('erase_person', { pid: pA.id }));
  const p = ok(await A.from('people').select('*').eq('id', pA.id).single());
  assert.equal(p.full_name, 'Personne effacée');
  assert.deepEqual(p.contacts, []);
  assert.ok(p.erased_at);
  const log = ok(await A.from('audit_log').select('changes').eq('row_id', pA.id));
  assert.ok(log.every(l => l.changes === null));
  const inter = ok(await A.from('interactions').select('summary').eq('person_id', pA.id));
  assert.ok(inter.every(i => i.summary === null));
  const again = ok(await A.from('people').insert({ workspace_id: realA, first_name: 'Elodie', last_name: 'B', contacts: [{ kind: 'email', value: 'ELODIE@exemple.it ' }] }).select().single());
  assert.ok(again.do_not_contact_at, 'bloquée par l’empreinte');
  assert.equal(again.lifecycle, 'ne_plus_contacter');
});

await test('archivage d’un lot : seules les fiches créées par le lot', async () => {
  const b = ok(await A.from('import_batches').insert({ workspace_id: realA, file_name: 'x.csv', source_label: 'Test', legal_basis: 'relation_personnelle' }).select().single());
  ok(await A.from('people').insert([1, 2, 3].map(i => ({ workspace_id: realA, first_name: 'Lot', last_name: String(i), import_batch_id: b.id, created_via: 'import' }))));
  const n = ok(await A.rpc('archive_import_batch', { bid: b.id }));
  assert.equal(n, 3);
  const r = ok(await A.from('people').select('id').eq('import_batch_id', b.id).is('archived_at', null));
  assert.equal(r.length, 0);
});

await test('réinitialisation de la démo : refusée sur un espace réel', async () => {
  const r = await A.rpc('clear_demo_workspace', { ws: realA });
  assert.ok(r.error);
  ok(await A.rpc('clear_demo_workspace', { ws: wsA.find(w => w.is_demo).id }));
});

// Nettoyage des comptes de test
for (const e of ['test-a@example.test', 'test-b@example.test']) {
  const { data } = await admin.auth.admin.listUsers();
  const u = data.users.find(x => x.email === e);
  if (u) {
    const ws = ok(await admin.from('workspace_members').select('workspace_id').eq('user_id', u.id));
    for (const w of ws) await admin.from('workspaces').delete().eq('id', w.workspace_id);
    await admin.auth.admin.deleteUser(u.id);
  }
}

console.log(failures ? `\n${failures} échec(s)` : '\nTous les tests de la base passent.');
process.exit(failures ? 1 : 0);
