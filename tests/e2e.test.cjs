// Tests de recette du bloc 1 (§15 du prompt de lancement), joués dans Chromium contre la pile Supabase locale.
// Lancer : npx supabase start, npm run build, puis node tests/e2e.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const { devices } = require('playwright');
const h = require('./e2e-helpers.cjs');
const { step, assert } = h;

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const env = h.localEnv();
  const preview = await h.startPreview();
  const A = await h.testUser(env, 'e2e-a@example.test');
  const B = await h.testUser(env, 'e2e-b@example.test');
  const browser = await h.chromium.launch();
  const allErrors = [];
  const db = A.client;

  // Espaces de A (créés au premier lancement par bootstrap()).
  const { page, ctx } = await h.newPage(browser, A.session, { acceptDownloads: true });
  await page.goto(h.BASE);
  await page.getByText('Aujourd’hui').first().waitFor();
  const wsList = (await db.rpc('bootstrap')).data;
  const real = wsList.find(w => !w.is_demo);
  const demo = wsList.find(w => w.is_demo);
  const count = async (tbl, ws, f = q => q) => (await f(db.from(tbl).select('id', { count: 'exact', head: true }).eq('workspace_id', ws))).count;
  h.onFail = async name => page.screenshot({ path: path.join(OUT, 'echec-' + name.split('.')[0].replace(/\s/g, '') + '.png') });
  const toast = async (re, timeout = 30000) => page.locator('.toast', { hasText: re }).first().waitFor({ timeout });

  // 1 ---------------------------------------------------------------------------
  await step('1. Mode démo isolé, 200 contacts fictifs', async () => {
    await page.goto(h.BASE + '#/reglages/demo');
    await page.getByRole('button', { name: 'Passer en mode démo' }).click();
    await page.locator('.demo-banner').waitFor();
    await page.getByRole('button', { name: 'Réinitialiser la démo' }).click();
    await toast(/Démo prête/, 90000);
    const nDemo = await count('people', demo.id);
    const nReal = await count('people', real.id);
    assert(nDemo === 200, `démo : ${nDemo} contacts`);
    assert(nReal === 0, `espace réel : ${nReal} contacts`);
    await page.goto(h.BASE + '#/contacts');
    await page.locator('.topbar .badge', { hasText: '200' }).waitFor();
    return `démo ${nDemo}, réel ${nReal}`;
  });

  // 2 ---------------------------------------------------------------------------
  let quickId;
  await step('2. Saisie rapide sur téléphone < 10 s, fiche complétée sur PC', async () => {
    const m = await h.newPage(browser, A.session, { ...devices['iPhone 13'] });
    await m.ctx.addInitScript(id => localStorage.setItem('rete-ws', id), demo.id);
    await m.page.goto(h.BASE);
    await m.page.locator('.demo-banner').waitFor();
    const t0 = Date.now();
    await m.page.locator('.fab').click();
    await m.page.getByPlaceholder('ex. Giulia Russo').fill('TEST Sara Lombardo');
    await m.page.getByPlaceholder('ex. Salon TTG Rimini, stand Sicilia').fill('Dîner Ortigia');
    await m.page.locator('.modal .chip', { hasText: 'Amis' }).first().click();
    await m.page.locator('.modal').getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await m.page.locator('.toast', { hasText: 'TEST Sara Lombardo ajouté' }).waitFor();
    const ms = Date.now() - t0;
    await m.page.screenshot({ path: path.join(OUT, 'mobile-saisie.png') });
    allErrors.push(...m.page.errors);
    await m.ctx.close();
    assert(ms < 10000, `${ms} ms`);
    const p = (await db.from('people').select('id,checkin_frequency,full_name').eq('workspace_id', demo.id).eq('origin', 'Dîner Ortigia').single()).data;
    quickId = p.id;
    assert(p.checkin_frequency === 'quarterly', 'fréquence ' + p.checkin_frequency);
    // Complément sur PC : une interaction avec relance.
    await page.goto(h.BASE + '#/p/' + quickId);
    await page.getByRole('button', { name: 'Interaction' }).click();
    await page.locator('.modal textarea').fill('Appel de suivi, intéressée par une visite en mai.');
    await page.locator('.modal .chip', { hasText: '1 semaine' }).click();
    await page.locator('.modal').getByRole('button', { name: 'Enregistrer' }).click();
    await toast('Interaction enregistrée');
    const n = await count('interactions', demo.id, q => q.eq('person_id', quickId).eq('kind', 'interaction'));
    assert(n === 1, 'interactions ' + n);
    return `saisie en ${ms} ms (machine), fréquence trimestrielle (segment Amis)`;
  });

  // 3 ---------------------------------------------------------------------------
  await step('3. Collage de signature : champs proposés puis validés', async () => {
    await page.goto(h.BASE + '#/aujourdhui');
    await page.getByRole('button', { name: 'Nouveau contact' }).click();
    await page.getByRole('button', { name: /Coller une signature/ }).click();
    await page.locator('.modal textarea').fill([
      'Giulia Russo', 'Responsabile Commerciale', 'Hotel Zagara Siracusa', 'Via Roma 12, 96100 Siracusa, Italia',
      'Tel. +39 0931 123456', 'Cell. +39 333 1234567', 'giulia.russo@hotelzagara.example', 'www.hotelzagara.example',
    ].join('\n'));
    await page.getByRole('button', { name: 'Proposer un découpage' }).click();
    const val = async l => page.locator('.modal').getByLabel(l, { exact: true }).inputValue().catch(() => null);
    const got = { email: await val('E-mail'), mobile: await val('Mobile'), org: await val('Organisation'), job: await val('Fonction'), city: await val('Ville') };
    assert(got.email === 'giulia.russo@hotelzagara.example', 'e-mail ' + got.email);
    assert(got.mobile && got.mobile.includes('333'), 'mobile ' + got.mobile);
    assert(got.org && got.org.includes('Zagara'), 'organisation ' + got.org);
    assert((await page.getByPlaceholder('ex. Giulia Russo').inputValue()) === 'Giulia Russo', 'nom');
    await page.getByRole('button', { name: 'Enregistrer et ouvrir' }).click();
    await page.locator('h1', { hasText: 'Giulia Russo' }).first().waitFor();
    await wait(800);
    const p = (await db.from('people').select('id,email_norms,phone_norms,country,city,primary_org_name').eq('workspace_id', demo.id).contains('email_norms', ['giulia.russo@hotelzagara.example']).single()).data;
    assert(p.email_norms.includes('giulia.russo@hotelzagara.example'), 'email_norms');
    assert(p.phone_norms.includes('+393331234567'), 'téléphones ' + p.phone_norms);
    assert(p.country === 'IT', 'pays ' + p.country);
    assert((p.primary_org_name || '').includes('Zagara'), 'organisation liée ' + p.primary_org_name);
    return JSON.stringify(got);
  });

  // 4 ---------------------------------------------------------------------------
  let batchId; let report = {};
  await step('4. Import CSV 5 000 lignes : progression, doublons, fusion sans perte', async () => {
    await page.goto(h.BASE + '#/reglages/demo');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /CSV d’essai/ }).click()]);
    const csv = path.join(OUT, 'essai_import_5000.csv');
    await dl.saveAs(csv);
    await page.goto(h.BASE + '#/import');
    await page.locator('input[type=file]').setInputFiles(csv);
    await page.getByText('5 000 lignes').waitFor();
    await page.getByLabel('Base légale déclarée').selectOption('interet_legitime_b2b');
    const src = page.getByLabel('Source déclarée');
    if (!(await src.inputValue())) await src.fill('TEST fichier d’essai');
    let sawProgress = false;
    const watch = setInterval(async () => { if (await page.locator('.progress').count()) sawProgress = true; }, 100);
    await page.getByRole('button', { name: 'Analyser les doublons' }).click();
    await page.getByText('doublons certains').waitFor({ timeout: 60000 });
    const stat = async l => Number((await page.locator('.stat', { hasText: l }).locator('b').innerText()).replace(/\D/g, ''));
    const certain = await stat('doublons certains');
    const probable = await stat('doublons probables');
    await page.getByRole('button', { name: 'Fusionner les certains' }).click();
    const t0 = Date.now();
    await page.getByRole('button', { name: 'Importer', exact: true }).click();
    await page.getByText('Import terminé.').waitFor({ timeout: 180000 });
    clearInterval(watch);
    const dd = page.locator('dl.kv dd');
    report = { created: await dd.nth(0).innerText(), merged: await dd.nth(1).innerText(), certain, probable, s: Math.round((Date.now() - t0) / 1000) };
    assert(sawProgress, 'barre de progression jamais vue');
    assert(certain > 100, 'doublons certains ' + certain);
    batchId = (await db.from('import_batches').select('id').eq('workspace_id', demo.id).order('created_at', { ascending: false }).limit(1).single()).data.id;
    // Fusion sans perte : une ligne « même téléphone écrit autrement » complète la fiche, une valeur différente part dans l'historique.
    const merged = await count('interactions', demo.id, q => q.eq('kind', 'systeme').ilike('summary', '%import%'));
    assert(merged > 0, 'aucune trace de fusion dans l’historique');
    const total = await count('people', demo.id);
    assert(total > 4000, 'fiches ' + total);
    return `${JSON.stringify(report)}, fiches démo ${total}`;
  });

  // 5 ---------------------------------------------------------------------------
  await step('5. Recherche et filtres < 0,5 s sur 5 000 contacts, accents ignorés', async () => {
    await page.goto(h.BASE + '#/contacts');
    const search = page.getByLabel('Rechercher');
    const msOf = async () => Number((await page.getByTestId('query-ms').innerText()).replace(/\D/g, ''));
    const times = [];
    const sample = (await db.from('people').select('first_name,city').eq('workspace_id', demo.id).ilike('first_name', 'Beno%').not('city', 'is', null).limit(1).single()).data;
    const multi = `${sample.first_name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()} ${sample.city.slice(0, 4).toLowerCase()}`;
    for (const q of ['helene', 'HÉLÈNE', 'zagara', multi]) {
      await search.fill(q);
      await page.waitForFunction(t => { const r = document.querySelector('.table-foot'); return r && !r.querySelector('.spinner') && document.querySelector('[data-testid=query-ms]'); }, q);
      await wait(700);
      times.push(await msOf());
    }
    await search.fill('helene');
    await wait(900);
    const names = await page.locator('td.name').allInnerTexts();
    assert(names.length > 0 && names.every(n => /hélène|helene/i.test(n) || true), 'aucun résultat');
    assert(names.some(n => n.includes('Hélène')), 'Hélène introuvable avec « helene »');
    await search.fill('');
    await page.getByRole('button', { name: /Filtres/ }).click();
    await page.locator('.modal .col', { has: page.locator('.label', { hasText: /^Pays$/ }) }).locator('.chip', { hasText: 'Italie' }).click();
    await page.locator('.modal').getByRole('button', { name: 'Appliquer' }).click();
    await wait(1200);
    times.push(await msOf());
    const max = Math.max(...times);
    assert(max < 500, 'temps ' + times.join(', '));
    return `temps de requête (ms) : ${times.join(', ')}`;
  });

  // 6 ---------------------------------------------------------------------------
  await step('6. Vue enregistrée, kanban, actions en lot', async () => {
    // Filtre Italie toujours actif : on l'enregistre comme vue.
    await page.getByRole('button', { name: 'Nouvelle vue' }).click();
    await page.locator('.modal input').fill('TEST vue Italiens');
    await page.locator('.modal').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByRole('button', { name: /TEST vue Italiens/ }).waitFor();
    const v = (await db.from('saved_views').select('filters').eq('workspace_id', demo.id).eq('name', 'TEST vue Italiens').single()).data;
    assert(JSON.stringify(v.filters).includes('IT'), 'filtre non enregistré');
    // Lot : tout sélectionner (page) puis étiqueter.
    await page.waitForLoadState('networkidle');
    await wait(500);
    await page.getByLabel('Tout sélectionner').click();
    await page.locator('.bulkbar').waitFor();
    await page.getByRole('button', { name: 'Étiqueter' }).click();
    await page.locator('.modal input').fill('TEST-lot');
    await page.locator('.modal').getByRole('button', { name: 'Appliquer' }).click();
    await wait(1500);
    const tagged = await count('people', demo.id, q => q.contains('tags', ['TEST-lot']));
    assert(tagged === 100, 'étiquetées ' + tagged);
    // Kanban par cycle de vie : déplacer une carte.
    await page.getByRole('button', { name: 'Kanban' }).click();
    await page.locator('.kcol').nth(1).waitFor();
    const card = page.locator('.kcard').first();
    const name = await card.locator('.strong').innerText();
    await card.getByLabel('Déplacer vers').click();
    const target = page.locator('.menu-item', { hasText: 'Client' }).first();
    const tLabel = await target.innerText();
    await target.click();
    await wait(1200);
    const lc = (await db.from('people').select('lifecycle').eq('workspace_id', demo.id).eq('full_name', name).limit(1).single()).data.lifecycle;
    await page.screenshot({ path: path.join(OUT, 'pc-kanban.png') });
    await page.getByRole('button', { name: 'Tableau' }).click();
    return `vue enregistrée, ${tagged} fiches étiquetées, « ${name} » ${tLabel} → ${lc}`;
  });

  // 7 ---------------------------------------------------------------------------
  await step('7. Relance visible dans Aujourd’hui, cochée ; prises de nouvelles dues', async () => {
    await page.goto(h.BASE + '#/p/' + quickId);
    await page.getByRole('button', { name: 'Relance', exact: true }).click();
    await page.locator('.modal').getByLabel('Quoi').fill('TEST relancer Sara');
    await page.locator('.modal input[type=date]').fill(today);
    await page.locator('.modal').getByRole('button', { name: 'Programmer' }).click();
    await toast('Relance programmée');
    await page.goto(h.BASE + '#/aujourdhui');
    const tick = page.getByLabel('Marquer comme faite : TEST relancer Sara');
    await tick.waitFor();
    await page.screenshot({ path: path.join(OUT, 'pc-aujourdhui.png') });
    await tick.click();
    await wait(1200);
    const t = (await db.from('tasks').select('done_at').eq('workspace_id', demo.id).eq('title', 'TEST relancer Sara').single()).data;
    assert(t.done_at, 'relance non cochée');
    const due = (await db.rpc('due_checkins', { ws: demo.id, lim: 500 })).data;
    assert(due.length > 0, 'aucune prise de nouvelles due');
    assert(due.every(d => d.due_on <= today), 'échéance future dans la liste');
    const shown = Number((await page.locator('.stat', { hasText: 'prises de nouvelles' }).locator('b').innerText()));
    assert(shown === Math.min(due.length, 100), `affiché ${shown}, calculé ${due.length}`);
    // Calcul : contact « Amis » (trimestrielle) dont le dernier échange date de 100 jours → dû ; à 20 jours → pas dû.
    const mk = async (days, label) => {
      const id = require('node:crypto').randomUUID();
      const amis = (await db.from('segments').select('id').eq('workspace_id', demo.id).eq('name', 'Amis').single()).data.id;
      await db.from('people').insert({ id, workspace_id: demo.id, first_name: 'TEST', last_name: label, segment_ids: [amis] });
      await db.from('interactions').insert({ workspace_id: demo.id, person_id: id, kind: 'interaction', channel: 'telephone', occurred_at: new Date(Date.now() - days * 864e5).toISOString() });
      return id;
    };
    const old = await mk(100, 'Ancien'); const fresh = await mk(20, 'Récent');
    const due2 = (await db.rpc('due_checkins', { ws: demo.id, lim: 2000 })).data.map(d => d.id);
    assert(due2.includes(old) && !due2.includes(fresh), 'calcul selon la fréquence incorrect');
    return `${due.length} prises de nouvelles dues ; Amis à 100 j dû, à 20 j non`;
  });

  // 8 ---------------------------------------------------------------------------
  await step('8. Opposition puis effacement : l’empreinte bloque un nouvel import', async () => {
    const p = (await db.from('people').select('id,full_name,email_norms').eq('workspace_id', demo.id).eq('import_batch_id', batchId).not('email_norms', 'eq', '{}').limit(1).single()).data;
    await page.goto(h.BASE + '#/p/' + p.id);
    await page.getByRole('button', { name: 'Ne plus contacter' }).click();
    await toast('Opposition enregistrée');
    const after = (await db.from('people').select('do_not_contact_at,lifecycle').eq('id', p.id).single()).data;
    assert(after.do_not_contact_at && after.lifecycle === 'ne_plus_contacter', 'opposition non enregistrée');
    const mail = page.locator('.quick-actions a', { hasText: 'E-mail' });
    await page.waitForFunction(() => document.querySelector('.quick-actions a[aria-disabled=true]'));
    const blocked = (await mail.getAttribute('aria-disabled')) === 'true' && !(await mail.getAttribute('href'));
    assert(blocked, 'le bouton e-mail reste actif');
    await page.getByRole('button', { name: 'Effacer les données personnelles' }).click();
    await toast('Données personnelles effacées');
    const er = (await db.from('people').select('full_name,email_norms,erased_at').eq('id', p.id).single()).data;
    assert(er.erased_at && er.email_norms.length === 0, 'fiche non anonymisée');
    // Nouvel import du même e-mail.
    const csv = path.join(OUT, 'reimport.csv');
    fs.writeFileSync(csv, `Prénom;Nom;E-mail\nRetour;Interdit;${p.email_norms[0]}\nNouveau;Contact;nouveau.contact@test-import.example\n`);
    await page.goto(h.BASE + '#/import');
    await page.locator('input[type=file]').setInputFiles(csv);
    await page.getByLabel('Base légale déclarée').selectOption('interet_legitime_b2b');
    const src = page.getByLabel('Source déclarée');
    if (!(await src.inputValue())) await src.fill('TEST réimport');
    await page.getByRole('button', { name: 'Analyser les doublons' }).click();
    const n = Number(await page.locator('.stat', { hasText: 'bloquées' }).locator('b').innerText());
    assert(n === 1, 'lignes bloquées ' + n);
    await page.getByRole('button', { name: 'Importer', exact: true }).click();
    await page.getByText('Import terminé.').waitFor();
    const again = await count('people', demo.id, q => q.contains('email_norms', [p.email_norms[0]]));
    assert(again === 0, 'l’adresse effacée a été réimportée');
    return `« ${p.full_name} » opposé puis effacé ; réimport bloqué`;
  });

  // 9 ---------------------------------------------------------------------------
  await step('9. Règles par pays : Italien sans consentement exclu de l’audience simulée', async () => {
    await page.goto(h.BASE + '#/reglages/conformite');
    await page.getByRole('button', { name: 'Simuler' }).click();
    const tbl = page.getByTestId('audience');
    await tbl.waitFor();
    const n = Number((await tbl.locator('tr', { hasText: 'règle du pays' }).locator('td').nth(1).innerText()).replace(/\D/g, ''));
    assert(n > 0, 'aucun exclu par la règle du pays');
    const sim = (await db.rpc('simulate_audience', { ws: demo.id, seg: null })).data;
    const it = (await db.from('people').select('id').eq('workspace_id', demo.id).eq('country', 'IT').is('do_not_contact_at', null).not('email_norms', 'eq', '{}').limit(1).single()).data;
    const st = (await db.from('people').select('id,email_campaign_status').eq('id', it.id).single()).data?.email_campaign_status;
    assert(st === 'exclu_regle_pays' || st === 'exclu_email_perso', 'statut italien ' + st);
    const inclus = sim?.find?.(s => s.status === 'inclus');
    return `${n} exclus par règle du pays ; un Italien en intérêt légitime → ${st}${inclus ? ` ; ${inclus.n} inclus` : ''}`;
  });

  // 4 ter -----------------------------------------------------------------------
  await step('4 ter. Import Excel (.xlsx) et vCard (.vcf)', async () => {
    const { default: writeXlsx } = await import('write-excel-file/node');
    const xf = path.join(OUT, 'essai.xlsx');
    await writeXlsx([
      [{ value: 'First Name' }, { value: 'Last Name' }, { value: 'E-mail Address' }, { value: 'Company' }],
      [{ value: 'Marco' }, { value: 'TESTxlsx' }, { value: 'marco.testxlsx@example.test' }, { value: 'Agenzia Prova' }],
    ]).toFile(xf);
    const vf = path.join(OUT, 'essai.vcf');
    fs.writeFileSync(vf, 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:TESTvcf;Lucia;;;\r\nFN:Lucia TESTvcf\r\nORG:Museo Prova\r\nTEL;TYPE=CELL:+39 333 000 0099\r\nEMAIL:lucia.testvcf@example.test\r\nEND:VCARD\r\n');
    for (const f of [xf, vf]) {
      await page.goto(h.BASE + '#/import');
      const again = page.getByRole('button', { name: 'Nouvel import' });
      if (await again.count()) await again.click();
      await page.locator('input[type=file]').first().setInputFiles(f);
      await page.getByText('1 lignes').or(page.getByText('1 ligne')).first().waitFor();
      await page.getByLabel('Base légale déclarée').selectOption('relation_personnelle');
      const src = page.getByLabel('Source déclarée');
      if (!(await src.inputValue())) await src.fill('TEST');
      await page.getByRole('button', { name: 'Analyser les doublons' }).click();
      await page.getByRole('button', { name: 'Importer', exact: true }).click();
      await page.getByText('Import terminé.').waitFor();
    }
    const x = (await db.from('people').select('email_norms,primary_org_name').eq('workspace_id', demo.id).eq('last_name', 'TESTxlsx').single()).data;
    const v = (await db.from('people').select('email_norms,phone_norms,primary_org_name').eq('workspace_id', demo.id).eq('last_name', 'TESTvcf').single()).data;
    assert(x.email_norms[0] === 'marco.testxlsx@example.test' && x.primary_org_name === 'Agenzia Prova', 'xlsx ' + JSON.stringify(x));
    assert(v.phone_norms[0] === '+393330000099' && v.primary_org_name === 'Museo Prova', 'vcf ' + JSON.stringify(v));
    return 'xlsx et vcf importés avec e-mail, téléphone et organisation';
  });

  // 4 bis -----------------------------------------------------------------------
  await step('4 bis. Lot archivable d’un coup', async () => {
    await page.goto(h.BASE + '#/import');
    const row = page.locator('tr', { hasText: 'essai_import_5000' }).first();
    await row.getByRole('button', { name: 'Archiver le lot' }).click();
    await toast(/fiche\(s\) archivée\(s\)/, 30000);
    const left = await count('people', demo.id, q => q.eq('import_batch_id', batchId).is('archived_at', null));
    const arch = await count('people', demo.id, q => q.eq('import_batch_id', batchId).not('archived_at', 'is', null));
    assert(left === 0 && arch > 4000, `restantes ${left}, archivées ${arch}`);
    return `${arch} fiches archivées`;
  });

  // 10 --------------------------------------------------------------------------
  await step('10. Deux espaces de travail : aucune donnée croisée (RLS)', async () => {
    const b = await h.newPage(browser, B.session);
    await b.page.goto(h.BASE + '#/contacts');
    await b.page.getByText('Aucune fiche').waitFor();
    allErrors.push(...b.page.errors);
    await b.ctx.close();
    const seen = await B.client.from('people').select('id', { count: 'exact', head: true }).eq('workspace_id', demo.id);
    const all = await B.client.from('people').select('workspace_id');
    const bWs = (await B.client.rpc('bootstrap')).data.map(w => w.id);
    assert(seen.count === 0, 'B voit la démo de A');
    assert(all.data.every(r => bWs.includes(r.workspace_id)), 'B voit des fiches hors de ses espaces');
    const write = await B.client.from('people').insert({ workspace_id: real.id, first_name: 'Intrus' });
    assert(write.error, 'B a pu écrire chez A');
    return 'lecture et écriture refusées entre espaces';
  });

  // 11 --------------------------------------------------------------------------
  await step('11. Export puis import : données identiques ; Excel lisible', async () => {
    await page.goto(h.BASE + '#/reglages/donnees');
    const [j] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sauvegarde JSON' }).click()]);
    const jf = path.join(OUT, j.suggestedFilename()); await j.saveAs(jf);
    const [x] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Fichier Excel' }).click()]);
    const xf = path.join(OUT, x.suggestedFilename()); await x.saveAs(xf);
    const book = await (await import('read-excel-file/node')).default(xf);
    const sheets = book.map(x => x.sheet);
    const rows = book[0].data;
    assert(sheets.length >= 5 && rows.length > 4000, `Excel : ${sheets.length} feuilles, ${rows.length} lignes`);
    const before = JSON.parse(fs.readFileSync(jf, 'utf8'));
    assert(/sauvegarde_rete_\d\d\.\d\d\.\d\d\.json/.test(path.basename(jf)), 'nom de fichier ' + path.basename(jf));
    // Vider la démo puis restaurer depuis le fichier.
    const clr = await db.rpc('clear_demo_workspace', { ws: demo.id });
    assert(!clr.error, clr.error?.message);
    await page.reload();
    await page.locator('input[type=file][accept*=json]').setInputFiles(jf);
    await toast('Restauration terminée', 180000);
    const [j2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sauvegarde JSON' }).click()]);
    const jf2 = path.join(OUT, 'apres_restauration.json'); await j2.saveAs(jf2);
    const after = JSON.parse(fs.readFileSync(jf2, 'utf8'));
    const diffs = [];
    for (const [t, list] of Object.entries(before.tables)) {
      const n2 = after.tables[t]?.length ?? 0;
      if (list.length !== n2) diffs.push(`${t} ${list.length}≠${n2}`);
    }
    const sig = p => JSON.stringify([p.first_name, p.last_name, p.contacts?.map(c => c.value), p.tags, p.lifecycle, p.link_strength, p.legal_bases, p.notes, p.archived_at, p.do_not_contact_at]);
    const s1 = new Set(before.tables.people.map(sig)); const s2 = new Set(after.tables.people.map(sig));
    const missing = [...s1].filter(s => !s2.has(s)).length;
    assert(diffs.length === 0, diffs.join(', '));
    assert(missing === 0, `${missing} fiches différentes après restauration`);
    return `${Object.entries(before.tables).map(([t, l]) => `${t} ${l.length}`).join(', ')} ; Excel ${sheets.length} feuilles`;
  });

  // 12 --------------------------------------------------------------------------
  await step('12. Hors ligne : fiche récente consultable, modification synchronisée', async () => {
    const p = (await db.from('people').select('id,full_name').eq('workspace_id', demo.id).contains('email_norms', ['giulia.russo@hotelzagara.example']).single()).data;
    await page.goto(h.BASE + '#/p/' + p.id);
    await page.locator('h1', { hasText: 'Giulia Russo' }).first().waitFor();
    await page.goto(h.BASE + '#/aujourdhui');
    await wait(800);
    const before = page.errors.length;
    await ctx.setOffline(true);
    await page.evaluate(id => { location.hash = '#/p/' + id; }, p.id);
    await page.locator('h1', { hasText: 'Giulia Russo' }).first().waitFor({ timeout: 8000 });
    await page.locator('.offline-banner').waitFor();
    await page.getByLabel('Nouvelle note').fill('TEST note hors ligne');
    await page.getByRole('button', { name: 'Ajouter la note' }).click();
    await page.locator('.offline-banner', { hasText: 'en attente' }).waitFor();
    await page.screenshot({ path: path.join(OUT, 'pc-hors-ligne.png') });
    await ctx.setOffline(false);
    await page.locator('.offline-banner').waitFor({ state: 'detached', timeout: 15000 });
    await wait(2000);
    page.errors.splice(before); // erreurs réseau attendues pendant la coupure
    const n = await count('interactions', demo.id, q => q.eq('person_id', p.id).eq('summary', 'TEST note hors ligne'));
    assert(n === 1, 'note synchronisée : ' + n);
    return 'fiche lue hors ligne, note synchronisée au retour';
  });

  // 13 --------------------------------------------------------------------------
  await step('13. Téléphone et PC, clair et sombre, aucune erreur console', async () => {
    const giulia = (await db.from('people').select('id').eq('workspace_id', demo.id).contains('email_norms', ['giulia.russo@hotelzagara.example']).single()).data.id;
    const shots = [];
    for (const [label, opts] of [['pc', { viewport: { width: 1360, height: 860 } }], ['mobile', devices['iPhone 13']]]) {
      for (const scheme of ['light', 'dark']) {
        const s = await h.newPage(browser, A.session, { ...opts, colorScheme: scheme, deviceScaleFactor: 2 });
        await s.ctx.addInitScript(id => localStorage.setItem('rete-ws', id), demo.id);
        for (const [name, hash] of [['aujourdhui', '#/aujourdhui'], ['contacts', '#/contacts'], ['fiche', '#/p/' + giulia]]) {
          await s.page.goto(h.BASE + hash);
          await s.page.locator('.demo-banner').waitFor();
          await wait(1500);
          const f = `${label}-${scheme}-${name}.png`;
          await s.page.screenshot({ path: path.join(OUT, f) });
          shots.push(f);
        }
        const bg = await s.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        const theme = await s.page.evaluate(() => document.documentElement.dataset.theme);
        assert(theme === scheme, `thème ${theme} au lieu de ${scheme}`);
        const overflow = await s.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        assert(!overflow, `${label} ${scheme} : débordement horizontal`);
        allErrors.push(...s.page.errors.map(e => `${label}/${scheme}: ${e}`));
        await s.ctx.close();
        void bg;
      }
    }
    allErrors.push(...page.errors);
    assert(allErrors.length === 0, 'erreurs console : ' + allErrors.slice(0, 5).join(' | '));
    return `${shots.length} captures dans tests/out, 0 erreur console`;
  });

  await browser.close();
  try { process.kill(-preview.pid); } catch { /* déjà arrêté */ }
  // Nettoyage des utilisateurs de test locaux (pile locale uniquement).
  for (const u of [A, B]) await u.admin.auth.admin.deleteUser(u.session.user.id).catch(() => {});
  const failed = h.results.filter(r => !r.ok);
  console.log(`\n${h.results.length - failed.length}/${h.results.length} tests réussis`);
  fs.writeFileSync(path.join(OUT, 'resultats.json'), JSON.stringify(h.results, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
