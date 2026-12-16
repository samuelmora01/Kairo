'use strict';
// One local web page that does the whole setup in ~3 minutes: links straight to each LinkedIn
// screen, a box to paste the token (checked at once, never shown in the chat), a 30-second
// profile form, automatic publishing and the optional AI-image key. Runs on 127.0.0.1 only and
// every request needs the random key in the URL.
const http = require('http');
const crypto = require('crypto');
const store = require('./store');

const state = { server: null, url: null, done: false, connected: null, timer: null };

function readCredsFile() { return store.readJson('credentials.json', null) || {}; }

async function connectToken(token) {
  const t = String(token || '').trim().replace(/^Bearer\s+/i, '');
  if (t.length < 20 || /\s/.test(t)) throw new Error('That does not look like a token: copy the whole "Access token" value.');
  require('./auth').saveManualToken(t, 60);
  try {
    const me = await require('./linkedin').whoami();
    state.connected = me.name;
    return { ok: true, name: me.name };
  } catch (e) {
    const prev = readCredsFile();
    if (prev.access_token === t) { delete prev.access_token; store.saveCredentials(prev); }
    throw e;
  }
}

function saveProfile(p) {
  const planner = require('./planner');
  const perWeek = Math.min(7, Math.max(1, Number(p.per_week) || 3));
  const patch = { posts_per_week: perWeek };
  if (p.timezone) patch.timezone = p.timezone;
  planner.saveSettings(patch);
  const es = (p.language || 'es').startsWith('es');
  const md = `# ${es ? 'Mi perfil de LinkedIn' : 'My LinkedIn profile'}

- ${es ? 'Quién soy' : 'Who I am'}: ${p.role || '-'}
- ${es ? 'Temas (pilares)' : 'Topics (pillars)'}: ${p.topics || '-'}
- ${es ? 'Para quién escribo' : 'Audience'}: ${p.audience || '-'}
- ${es ? 'Objetivo' : 'Goal'}: ${p.goal || (es ? 'más alcance e impresiones' : 'more reach and impressions')}
- ${es ? 'Idioma' : 'Language'}: ${es ? 'español' : p.language || 'english'}
- ${es ? 'Tono' : 'Tone'}: ${p.tone || (es ? 'cercano, claro y práctico' : 'friendly, clear and practical')}
- ${es ? 'Posts por semana' : 'Posts per week'}: ${perWeek}
- ${es ? 'Zona horaria' : 'Timezone'}: ${p.timezone || '-'}
- approval: ${p.approval === 'autopilot' ? 'autopilot' : 'review'}
`;
  require('fs').writeFileSync(store.file('profile.md'), md);
  const extra = {};
  if (p.gemini_key && String(p.gemini_key).trim()) extra.gemini_api_key = String(p.gemini_key).trim();
  if (p.cf_account && p.cf_token && String(p.cf_token).trim()) { extra.cloudflare_account_id = String(p.cf_account).trim(); extra.cloudflare_api_token = String(p.cf_token).trim(); }
  if (Object.keys(extra).length) store.saveCredentials({ ...readCredsFile(), ...extra });
  let scheduler = null;
  if (p.auto_publish) {
    try { scheduler = require('./system').installScheduler(); } catch (e) { scheduler = { error: e.message }; }
  }
  state.done = true;
  return { ok: true, scheduler };
}

function page(key) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LinkedIn Autopilot</title><style>
:root{--bg:#0b1020;--card:#141a2e;--fg:#eef1f8;--mut:#9aa4bd;--acc:#8b5cf6;--ok:#22c55e;--bad:#ef4444}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:720px;margin:0 auto;padding:32px 20px 80px}h1{font-size:28px;margin:0 0 4px}p.sub{color:var(--mut);margin:0 0 24px}
.step{background:var(--card);border:1px solid #263052;border-radius:14px;padding:20px;margin:14px 0}.step h2{font-size:18px;margin:0 0 8px;display:flex;gap:10px;align-items:center}
.n{background:var(--acc);border-radius:50%;width:28px;height:28px;display:inline-grid;place-items:center;font-size:14px;flex:none}.done .n{background:var(--ok)}
a.btn,button{display:inline-block;background:var(--acc);color:#fff;border:0;border-radius:10px;padding:10px 16px;font:600 15px system-ui;text-decoration:none;cursor:pointer;margin:6px 6px 6px 0}
a.btn.sec{background:#263052}ul{margin:6px 0 6px 20px;padding:0}li{margin:3px 0}code{background:#263052;border-radius:6px;padding:1px 6px}
input,select,textarea{width:100%;background:#0b1020;color:var(--fg);border:1px solid #33406a;border-radius:10px;padding:10px;font:15px system-ui;margin:4px 0 10px}
label{display:block;font-size:14px;color:var(--mut);margin-top:6px}.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}.msg{margin-top:8px;font-weight:600}.ok{color:var(--ok)}.bad{color:var(--bad)}
details{margin-top:6px}summary{cursor:pointer;color:var(--mut)}.hide{display:none}.big{font-size:20px}
</style></head><body><main>
<h1 data-t="title"></h1><p class="sub" data-t="sub"></p>

<section class="step" id="s1"><h2><span class="n">1</span><span data-t="s1"></span></h2>
<p data-t="s1p"></p>
<a class="btn" target="_blank" href="https://www.linkedin.com/developers/apps/new" data-t="s1b"></a>
<a class="btn sec" target="_blank" href="https://www.linkedin.com/company/setup/new/" data-t="s1c"></a></section>

<section class="step" id="s2"><h2><span class="n">2</span><span data-t="s2"></span></h2>
<p data-t="s2p"></p><ul><li><b>Share on LinkedIn</b></li><li><b>Sign In with LinkedIn using OpenID Connect</b></li></ul>
<a class="btn" target="_blank" href="https://www.linkedin.com/developers/apps" data-t="s2b"></a></section>

<section class="step" id="s3"><h2><span class="n">3</span><span data-t="s3"></span></h2>
<p data-t="s3p"></p><ul><li><code>openid</code> <code>profile</code> <code>email</code> <code>w_member_social</code></li></ul>
<a class="btn" target="_blank" href="https://www.linkedin.com/developers/tools/oauth/token-generator" data-t="s3b"></a>
<label data-t="s3l"></label><input id="token" type="password" autocomplete="off" placeholder="AQ…">
<button id="connect" data-t="s3c"></button><div class="msg" id="tokmsg"></div></section>

<section class="step" id="s4"><h2><span class="n">4</span><span data-t="s4"></span></h2>
<label data-t="role"></label><input id="role" data-ph="roleph">
<label data-t="topics"></label><input id="topics" data-ph="topicsph">
<label data-t="audience"></label><input id="audience" data-ph="audienceph">
<div class="row"><div><label data-t="lang"></label><select id="language"><option value="es">Español</option><option value="en">English</option><option value="pt">Português</option></select></div>
<div><label data-t="perweek"></label><select id="per_week"><option>2</option><option selected>3</option><option>4</option><option>5</option></select></div></div>
<div class="row"><div><label data-t="approval"></label><select id="approval"><option value="review" data-t="review"></option><option value="autopilot" data-t="auto"></option></select></div>
<div><label data-t="tz"></label><input id="timezone"></div></div>
<label><input type="checkbox" id="auto_publish" checked style="width:auto"> <span data-t="autopub"></span></label>
<details><summary data-t="gem"></summary><p data-t="gemp"></p>
<a class="btn sec" target="_blank" href="https://dash.cloudflare.com/sign-up" data-t="cf1"></a><a class="btn sec" target="_blank" href="https://dash.cloudflare.com/profile/api-tokens" data-t="cf2"></a>
<label>Account ID</label><input id="cf_account" autocomplete="off"><label>API token (Workers AI)</label><input id="cf_token" type="password" autocomplete="off"></details>
<button id="save" class="big" data-t="save"></button><div class="msg" id="savemsg"></div></section>

<section class="step hide" id="fin"><h2><span class="n">✓</span><span data-t="fin"></span></h2><p data-t="finp"></p>
<p><code>/linkedin-autopilot:post</code> <span data-t="ex1"></span></p><p><code>/linkedin-autopilot:plan-week</code> <span data-t="ex2"></span></p></section>
</main><script>
const K=${JSON.stringify(key)};
const T={es:{title:'Conecta LinkedIn en 3 minutos',sub:'Sigue los pasos en orden. Tu token se guarda solo en este ordenador.',
s1:'Crea tu app (gratis)',s1p:'Ponle cualquier nombre. LinkedIn pide vincular una página de empresa: sirve cualquiera que administres, o crea una en 1 minuto (solo se usa para la app; tus posts salen en tu perfil personal). Sube cualquier logo y acepta.',s1b:'Crear la app',s1c:'Crear una página',
s2:'Activa 2 productos',s2p:'En tu app, pestaña Products, pulsa "Request access" en estos dos (se aprueban al instante):',s2b:'Abrir mis apps',
s3:'Genera tu token y pégalo aquí',s3p:'Elige tu app, marca estos 4 permisos, pulsa "Request access token", acepta y copia el token:',s3b:'Abrir el generador de tokens',s3l:'Token de acceso',s3c:'Conectar',
s4:'Tu perfil (30 segundos)',role:'¿A qué te dedicas?',roleph:'Ej: desarrollador full stack, 3 años con React y Node',topics:'¿De qué vas a hablar? (2-4 temas)',topicsph:'Ej: herramientas de IA, Git, buenas prácticas, carrera tech',audience:'¿Quién quieres que te lea?',audienceph:'Ej: desarrolladores junior y estudiantes',
lang:'Idioma de los posts',perweek:'Posts por semana',approval:'Antes de publicar',review:'Enséñamelos y yo apruebo',auto:'Publica solo (piloto automático)',tz:'Zona horaria',autopub:'Publicar los posts programados automáticamente (el ordenador debe estar encendido)',
gem:'Imágenes con IA gratis (opcional)',gemp:'Crea una cuenta gratis de Cloudflare y un token con la plantilla "Workers AI": el plugin genera la ilustración de cada post gratis (cupo diario). El Account ID sale en tu panel de Cloudflare.',cf1:'1. Crear cuenta gratis',cf2:'2. Crear token (plantilla Workers AI)',save:'Guardar y terminar',
fin:'¡Listo!',finp:'Vuelve a Claude y prueba:',ex1:'una idea → post listo para publicar',ex2:'la semana entera, programada',
conn:'Conectado como ',saving:'Guardando…',saved:'Guardado',needtok:'Primero conecta tu token (paso 3).',checking:'Comprobando…'},
en:{title:'Connect LinkedIn in 3 minutes',sub:'Follow the steps in order. Your token is saved only on this computer.',
s1:'Create your app (free)',s1p:'Any name. LinkedIn asks you to link a Company Page: any page you admin works, or create one in a minute (only used for the app; posts go to your personal profile). Upload any logo and accept.',s1b:'Create the app',s1c:'Create a page',
s2:'Add 2 products',s2p:'In your app, Products tab, click "Request access" on these two (approved instantly):',s2b:'Open my apps',
s3:'Generate your token and paste it here',s3p:'Pick your app, tick these 4 scopes, click "Request access token", approve and copy the token:',s3b:'Open the token generator',s3l:'Access token',s3c:'Connect',
s4:'Your profile (30 seconds)',role:'What do you do?',roleph:'e.g. full stack developer, 3 years with React and Node',topics:'What will you post about? (2-4 topics)',topicsph:'e.g. AI tools, Git, best practices, tech careers',audience:'Who should read you?',audienceph:'e.g. junior developers and students',
lang:'Post language',perweek:'Posts per week',approval:'Before publishing',review:'Show me, I approve',auto:'Publish on its own (autopilot)',tz:'Timezone',autopub:'Publish scheduled posts automatically (computer must be on)',
gem:'Free AI pictures (optional)',gemp:'Create a free Cloudflare account and a token with the "Workers AI" template: the plugin draws each post\'s illustration for free (daily allowance). The Account ID is on your Cloudflare dashboard.',cf1:'1. Create a free account',cf2:'2. Create a token (Workers AI template)',save:'Save and finish',
fin:'Done!',finp:'Go back to Claude and try:',ex1:'an idea → a post ready to publish',ex2:'the whole week, scheduled',
conn:'Connected as ',saving:'Saving…',saved:'Saved',needtok:'Connect your token first (step 3).',checking:'Checking…'}};
const L=(navigator.language||'es').startsWith('es')?'es':'en';const t=T[L];
document.querySelectorAll('[data-t]').forEach(e=>e.textContent=t[e.dataset.t]);document.querySelectorAll('[data-ph]').forEach(e=>e.placeholder=t[e.dataset.ph]);
document.getElementById('language').value=L;try{document.getElementById('timezone').value=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}
let connected=${JSON.stringify(!!state.connected)};
async function api(p,b){const r=await fetch(p+'?k='+K,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});const j=await r.json();if(!r.ok)throw new Error(j.error||r.status);return j}
document.getElementById('connect').onclick=async()=>{const m=document.getElementById('tokmsg');m.className='msg';m.textContent=t.checking;
try{const r=await api('/api/token',{token:document.getElementById('token').value});m.className='msg ok';m.textContent='✔ '+t.conn+r.name;connected=true;document.getElementById('token').value='';
['s1','s2','s3'].forEach(i=>document.getElementById(i).classList.add('done'));document.getElementById('s4').scrollIntoView({behavior:'smooth'})}catch(e){m.className='msg bad';m.textContent='✖ '+e.message}};
document.getElementById('save').onclick=async()=>{const m=document.getElementById('savemsg');if(!connected){m.className='msg bad';m.textContent=t.needtok;return}m.className='msg';m.textContent=t.saving;
const v=id=>document.getElementById(id).value;try{await api('/api/profile',{role:v('role'),topics:v('topics'),audience:v('audience'),language:v('language'),per_week:v('per_week'),approval:v('approval'),timezone:v('timezone'),auto_publish:document.getElementById('auto_publish').checked,cf_account:v('cf_account'),cf_token:v('cf_token')});
m.className='msg ok';m.textContent='✔ '+t.saved;document.getElementById('s4').classList.add('done');const f=document.getElementById('fin');f.classList.remove('hide');f.scrollIntoView({behavior:'smooth'})}catch(e){m.className='msg bad';m.textContent='✖ '+e.message}};
</script></body></html>`;
}

/** Start the setup page; returns its URL at once. `open` launches the browser. */
function startWizard({ port = 8766, open = true, minutes = 30 } = {}) {
  if (state.server) return { url: state.url, already_running: true };
  const key = crypto.randomBytes(12).toString('hex');
  state.done = false;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
    if (u.searchParams.get('k') !== key) return send(403, { error: 'Open the link Claude gave you.' });
    if (req.method === 'GET' && u.pathname === '/') return send(200, page(key), 'text/html; charset=utf-8');
    if (req.method !== 'POST') return send(404, { error: 'not found' });
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > 100000) req.destroy(); });
    req.on('end', async () => {
      try {
        const body = JSON.parse(b || '{}');
        if (u.pathname === '/api/token') return send(200, await connectToken(body.token));
        if (u.pathname === '/api/profile') { const r = saveProfile(body); setTimeout(stopWizard, 3000); return send(200, r); }
        send(404, { error: 'not found' });
      } catch (e) { send(400, { error: e.message }); }
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', (e) => (e.code === 'EADDRINUSE' && port ? resolve(startWizard({ port: 0, open, minutes })) : reject(e)));
    server.listen(port, '127.0.0.1', () => {
      state.server = server;
      state.url = `http://localhost:${server.address().port}/?k=${key}`;
      state.timer = setTimeout(stopWizard, minutes * 60000);
      if (state.timer.unref) state.timer.unref();
      if (open) require('./auth').openBrowser(state.url);
      resolve({ url: state.url, next: 'The user follows the page (create app → 2 products → paste token → profile). Then call linkedin_status / linkedin_setup_status.' });
    });
  });
}

function stopWizard() {
  if (state.server) state.server.close();
  if (state.timer) clearTimeout(state.timer);
  state.server = null;
}

function wizardStatus() {
  return { running: !!state.server, url: state.server ? state.url : null, connected_as: state.connected, finished: state.done };
}

module.exports = { startWizard, stopWizard, wizardStatus, connectToken, saveProfile };
