// Outils communs aux tests de bout en bout (pile Supabase locale + build servi par « vite preview »).
const { chromium } = require('playwright');
const { execSync, spawn } = require('node:child_process');
const { createClient } = require('@supabase/supabase-js');

function localEnv() {
  const out = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const j = JSON.parse(out.slice(out.indexOf('{')));
  return { url: j.API_URL, anon: j.ANON_KEY, service: j.SERVICE_ROLE_KEY };
}

const BASE = 'http://localhost:4173/rete/';

async function startPreview() {
  const p = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE); if (r.ok) return p; } catch { /* attente */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('vite preview ne répond pas');
}

/** Crée (ou recrée) un utilisateur de test et renvoie sa session. */
async function testUser(env, email) {
  const admin = createClient(env.url, env.service, { auth: { persistSession: false } });
  const { data: list } = await admin.auth.admin.listUsers();
  const old = list.users.find(u => u.email === email);
  if (old) await admin.auth.admin.deleteUser(old.id);
  const password = 'test-' + Math.random().toString(36).slice(2) + 'A1!';
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const cli = createClient(env.url, env.anon, { auth: { persistSession: false } });
  const { data, error: e2 } = await cli.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { session: data.session, client: cli, admin, password };
}

async function newPage(browser, session, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1, ...opts });
  await ctx.addInitScript(s => {
    if (!localStorage.getItem('rete-auth')) localStorage.setItem('rete-auth', s);
  }, JSON.stringify(session));
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  page.on('dialog', d => d.accept());
  return { ctx, page };
}

const results = [];
async function step(name, fn) {
  const t = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, info }); console.log(`PASS ${name} (${Date.now() - t} ms)${info ? ' · ' + info : ''}`); }
  catch (e) {
    results.push({ name, ok: false, info: e.message }); console.log(`FAIL ${name} · ${e.message.split('\n')[0]}`);
    if (module.exports.onFail) await module.exports.onFail(name).catch(() => {});
  }
}
function assert(c, msg) { if (!c) throw new Error(msg); }

module.exports = { chromium, localEnv, BASE, startPreview, testUser, newPage, step, assert, results };
