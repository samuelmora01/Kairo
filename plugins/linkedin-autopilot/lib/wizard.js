'use strict';
// One local web page. First the professional profile (upload a CV / LinkedIn profile PDF and it is
// filled in, or a short form with defaults) — enough to start writing posts and exporting them by
// hand. Then, optionally, connecting LinkedIn for automatic publishing: links straight to each
// LinkedIn screen (with room for screenshots in assets/setup/) and a box to paste the token (checked
// at once, never shown in the chat). renew: a one-step page for a new token that also updates the
// GitHub secret of the cloud autopilot. Runs on 127.0.0.1 only; every request needs the random key.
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

/** A CV or LinkedIn profile PDF uploaded on the page: saved in <data>/uploads/, profile deduced. */
function readCv({ name, data } = {}) {
  const path = require('path');
  const fs = require('fs');
  const safe = path.basename(String(name || 'cv.pdf')).replace(/[^\w .áéíóúñÁÉÍÓÚÑ-]/g, '_').slice(0, 80) || 'cv.pdf';
  if (!/\.(pdf|txt|md)$/i.test(safe)) throw new Error('Upload a PDF (or a .txt).');
  const buf = Buffer.from(String(data || ''), 'base64');
  if (buf.length < 100) throw new Error('Empty file.');
  const dir = path.join(store.dataDir(), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, safe);
  fs.writeFileSync(file, buf);
  return { file, ...require('./profession').profileFromFile(file) };
}

function saveProfile(p) {
  const planner = require('./planner');
  const perWeek = Math.min(7, Math.max(1, Number(p.per_week) || 2));
  const patch = { posts_per_week: perWeek };
  if (p.timezone) patch.timezone = p.timezone;
  planner.saveSettings(patch);
  // The professional profile drives everything: pillars, tone, visual style and the job search.
  const prof = require('./profession');
  const fields = {};
  for (const k of ['name', 'role', 'sector', 'level', 'city', 'country', 'goal', 'language', 'work_mode', 'topics', 'audience', 'tone', 'style', 'job_keywords', 'timezone']) {
    if (p[k] !== undefined && String(p[k]).trim()) fields[k] = String(p[k]).trim().slice(0, 300);
  }
  fields.language = fields.language || 'es';
  fields.per_week = perWeek;
  if (['autopilot', 'review', 'veto'].includes(p.approval)) fields.approval = p.approval; // empty = default for the mode (cloud: autopilot)
  const md = prof.profileMarkdown(fields);
  require('fs').writeFileSync(store.file('profile.md'), md);
  const extra = {};
  if (p.gemini_key && String(p.gemini_key).trim()) extra.gemini_api_key = String(p.gemini_key).trim();
  if (p.cf_account && p.cf_token && String(p.cf_token).trim()) { extra.cloudflare_account_id = String(p.cf_account).trim(); extra.cloudflare_api_token = String(p.cf_token).trim(); }
  if (Object.keys(extra).length) store.saveCredentials({ ...readCredsFile(), ...extra });
  let scheduler = null;
  if (p.auto_publish && store.tokenStatus().ok) {
    try { scheduler = require('./system').installScheduler(); } catch (e) { scheduler = { error: e.message }; }
  }
  state.done = true;
  return { ok: true, scheduler, derived: prof.deriveProfile(fields) };
}

// Placeholders from very different trades, so nobody feels the plugin is only for tech.
const EXAMPLES = {
  es: [
    { role: 'Ej: arquitecta, 8 años en vivienda y remodelación', sector: 'Ej: construcción', city: 'Ej: Medellín', country: 'Ej: Colombia', topics: 'Ej: antes y después de proyectos, materiales, costos de remodelar', audience: 'Ej: familias que van a construir o remodelar' },
    { role: 'Ej: auxiliar de aseo en hoteles y oficinas', sector: 'Ej: servicios generales', city: 'Ej: Bogotá', country: 'Ej: Colombia', topics: 'Ej: trucos de limpieza, organización, seguridad con productos', audience: 'Ej: empresas de aseo y hogares' },
    { role: 'Ej: enfermera jefe, 5 años en urgencias', sector: 'Ej: salud', city: 'Ej: Lima', country: 'Ej: Perú', topics: 'Ej: prevención, vida real en urgencias, cuidado humano', audience: 'Ej: colegas de salud y familias' },
    { role: 'Ej: asesor comercial de seguros', sector: 'Ej: seguros', city: 'Ej: Ciudad de México', country: 'Ej: México', topics: 'Ej: cómo elegir un seguro, objeciones, historias de clientes', audience: 'Ej: familias y pymes' },
    { role: 'Ej: contador público para pymes', sector: 'Ej: contabilidad', city: 'Ej: Cali', country: 'Ej: Colombia', topics: 'Ej: impuestos explicados, errores que cuestan multas', audience: 'Ej: dueños de pequeños negocios' },
    { role: 'Ej: desarrollador full stack, 3 años con React y Node', sector: 'Ej: tecnología', city: 'Ej: Madrid', country: 'Ej: España', topics: 'Ej: herramientas de IA, Git, buenas prácticas', audience: 'Ej: desarrolladores junior' },
  ],
  en: [
    { role: 'e.g. architect, 8 years in housing and renovation', sector: 'e.g. construction', city: 'e.g. Austin', country: 'e.g. United States', topics: 'e.g. before/after projects, materials, renovation costs', audience: 'e.g. families planning to build or renovate' },
    { role: 'e.g. housekeeper for hotels and offices', sector: 'e.g. facility services', city: 'e.g. Manchester', country: 'e.g. United Kingdom', topics: 'e.g. cleaning tricks, organisation, product safety', audience: 'e.g. cleaning companies and households' },
    { role: 'e.g. ER nurse, 5 years', sector: 'e.g. healthcare', city: 'e.g. Toronto', country: 'e.g. Canada', topics: 'e.g. prevention, real life in the ER, human care', audience: 'e.g. healthcare colleagues and families' },
    { role: 'e.g. insurance sales advisor', sector: 'e.g. insurance', city: 'e.g. Miami', country: 'e.g. United States', topics: 'e.g. choosing insurance, objections, client stories', audience: 'e.g. families and small businesses' },
    { role: 'e.g. accountant for small businesses', sector: 'e.g. accounting', city: 'e.g. Sydney', country: 'e.g. Australia', topics: 'e.g. taxes explained, mistakes that lead to fines', audience: 'e.g. small business owners' },
    { role: 'e.g. full stack developer, 3 years with React and Node', sector: 'e.g. technology', city: 'e.g. Berlin', country: 'e.g. Germany', topics: 'e.g. AI tools, Git, best practices', audience: 'e.g. junior developers' },
  ],
};

function page(key, { renew = false } = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LinkedIn Autopilot</title><style>
:root{--bg:#0b1020;--card:#141a2e;--fg:#eef1f8;--mut:#9aa4bd;--acc:#8b5cf6;--ok:#22c55e;--bad:#ef4444}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:720px;margin:0 auto;padding:32px 20px 80px}h1{font-size:28px;margin:0 0 4px}p.sub{color:var(--mut);margin:0 0 24px}
.step{background:var(--card);border:1px solid #263052;border-radius:14px;padding:20px;margin:14px 0}.step h2,.step summary{font-size:18px;margin:0 0 8px;display:flex;gap:10px;align-items:center;font-weight:700;color:var(--fg)}
.n{background:var(--acc);border-radius:50%;width:28px;height:28px;display:inline-grid;place-items:center;font-size:14px;flex:none}.done .n{background:var(--ok)}
a.btn,button{display:inline-block;background:var(--acc);color:#fff;border:0;border-radius:10px;padding:10px 16px;font:600 15px system-ui;text-decoration:none;cursor:pointer;margin:6px 6px 6px 0}
a.btn.sec{background:#263052}ul{margin:6px 0 6px 20px;padding:0}li{margin:3px 0}code{background:#263052;border-radius:6px;padding:1px 6px}
input,select,textarea{width:100%;background:#0b1020;color:var(--fg);border:1px solid #33406a;border-radius:10px;padding:10px;font:15px system-ui;margin:4px 0 10px}
label{display:block;font-size:14px;color:var(--mut);margin-top:6px}.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}.msg{margin-top:8px;font-weight:600}.ok{color:var(--ok)}.bad{color:var(--bad)}
details{margin-top:6px}summary{cursor:pointer;color:var(--mut)}.hide{display:none}.big{font-size:20px}
.drop{border:2px dashed #33406a;border-radius:12px;padding:16px;text-align:center;color:var(--mut)}.drop input{margin:8px 0 0}
.tip{background:#1b2340;border-left:4px solid var(--acc);border-radius:8px;padding:10px 14px;margin:10px 0;color:var(--fg);font-size:15px}
.sub-step{border-top:1px solid #263052;padding-top:12px;margin-top:12px}.sub-step h3{font-size:16px;margin:0 0 6px}
img.shot{display:block;max-width:100%;border-radius:10px;border:1px solid #263052;margin:8px 0}
</style></head><body><main>
<h1 data-t="${renew ? 'rtitle' : 'title'}"></h1><p class="sub" data-t="${renew ? 'rsub' : 'sub'}"></p>

<section class="step${renew ? ' hide' : ''}" id="p1"><h2><span class="n">1</span><span data-t="p1"></span></h2>
<div class="drop"><span data-t="cv"></span><input type="file" id="cvfile" accept=".pdf,.txt,.md"></div><div class="msg" id="cvmsg"></div>
<p data-t="orform" style="color:var(--mut);margin:12px 0 0"></p>
<label data-t="role"></label><input id="role" data-ph="roleph">
<div class="row"><div><label data-t="city"></label><input id="city" data-ph="cityph"></div>
<div><label data-t="country"></label><input id="country" data-ph="countryph"></div></div>
<div class="row"><div><label data-t="goal"></label><select id="goal"><option value="brand" data-t="g1"></option><option value="job" data-t="g2"></option><option value="clients" data-t="g3"></option></select></div>
<div><label data-t="mode"></label><select id="work_mode"><option value="any" data-t="m0"></option><option value="remote" data-t="m2"></option><option value="onsite" data-t="m1"></option><option value="hybrid" data-t="m3"></option></select></div></div>
<details><summary data-t="more"></summary>
<div class="row"><div><label data-t="sector"></label><input id="sector" data-ph="sectorph"></div>
<div><label data-t="level"></label><select id="level"><option value="" data-t="lv0"></option><option value="entry" data-t="lv1"></option><option value="mid" data-t="lv2"></option><option value="senior" data-t="lv3"></option><option value="lead" data-t="lv4"></option><option value="owner" data-t="lv5"></option></select></div></div>
<label data-t="topics"></label><input id="topics" data-ph="topicsph">
<label data-t="audience"></label><input id="audience" data-ph="audienceph">
<div class="row"><div><label data-t="lang"></label><select id="language"><option value="es">Español</option><option value="en">English</option><option value="pt">Português</option></select></div>
<div><label data-t="perweek"></label><select id="per_week"><option>1</option><option selected>2</option><option>3</option><option>4</option><option>5</option></select></div></div>
<div class="row"><div><label data-t="approval"></label><select id="approval"><option value="" data-t="appdef"></option><option value="review" data-t="review"></option><option value="autopilot" data-t="auto"></option></select></div>
<div><label data-t="tz"></label><input id="timezone"></div></div>
<input type="hidden" id="name"><input type="hidden" id="job_keywords">
</details>
<button id="save" class="big" data-t="save"></button><div class="msg" id="savemsg"></div></section>

<section class="step hide" id="fin"><h2><span class="n">✓</span><span data-t="fin"></span></h2><p data-t="finp"></p>
<p><code>/linkedin-autopilot:start</code> <span data-t="ex0"></span></p><p><code>/linkedin-autopilot:linkedin &lt;idea&gt;</code> <span data-t="ex1"></span></p><p><code>/linkedin-autopilot:jobs</code> <span data-t="ex2"></span></p></section>

<section class="step${renew ? '' : ' hide'}" id="conn"><h2><span class="n">${renew ? '1' : '2'}</span><span data-t="${renew ? 'rconn' : 'conn'}"></span></h2>
<p data-t="${renew ? 'rconnp' : 'connp'}"></p>
<div class="${renew ? 'hide' : ''}">
<div class="sub-step" id="s1"><h3 data-t="s1"></h3>
<div class="tip" data-t="page"></div>
<p data-t="s1p"></p><img class="shot" src="/shot/1?k=${key}" alt="" onerror="this.remove()">
<a class="btn sec" target="_blank" href="https://www.linkedin.com/company/setup/new/" data-t="s1c"></a>
<a class="btn" target="_blank" href="https://www.linkedin.com/developers/apps/new" data-t="s1b"></a></div>
<div class="sub-step" id="s2"><h3 data-t="s2"></h3>
<p data-t="s2p"></p><ul><li><b>Share on LinkedIn</b></li><li><b>Sign In with LinkedIn using OpenID Connect</b></li></ul><img class="shot" src="/shot/2?k=${key}" alt="" onerror="this.remove()">
<a class="btn" target="_blank" href="https://www.linkedin.com/developers/apps" data-t="s2b"></a></div>
</div>
<div class="sub-step" id="s3"><h3 data-t="s3"></h3>
<p data-t="s3p"></p><ul><li><code>openid</code> <code>profile</code> <code>email</code> <code>w_member_social</code></li></ul><img class="shot" src="/shot/3?k=${key}" alt="" onerror="this.remove()">
<a class="btn" target="_blank" href="https://www.linkedin.com/developers/tools/oauth/token-generator" data-t="s3b"></a>
<label data-t="s3l"></label><input id="token" type="password" autocomplete="off" placeholder="AQ…">
<label class="${renew ? 'hide' : ''}"><input type="checkbox" id="auto_publish" checked style="width:auto"> <span data-t="autopub"></span></label>
<button id="connect" data-t="s3c"></button><div class="msg" id="tokmsg"></div></div></section>
</main><script>
const K=${JSON.stringify(key)};const RENEW=${JSON.stringify(!!renew)};
const EXS=${JSON.stringify(EXAMPLES)};const EI=Math.floor(Math.random()*EXS.es.length);const EX={es:EXS.es[EI],en:EXS.en[EI]};
const T={es:{title:'Tu LinkedIn en piloto automático',sub:'Empieza en 1 minuto: tu perfil y listo. Conectar LinkedIn es opcional (solo para publicar solo).',
rtitle:'Renueva tu acceso a LinkedIn',rsub:'Un solo paso. Tus posts en cola esperan: ninguno se pierde.',
p1:'Tu perfil profesional (1 minuto)',cv:'Sube tu hoja de vida o tu perfil de LinkedIn en PDF (LinkedIn → tu perfil → Más → Guardar como PDF) y lo rellenamos por ti:',orform:'…o escríbelo tú:',
role:'¿Cuál es tu profesión u oficio?',roleph:EX.es.role,sector:'Sector',sectorph:EX.es.sector,level:'Nivel de experiencia',lv0:'(lo deducimos)',lv1:'Junior / sin experiencia',lv2:'Intermedio',lv3:'Senior',lv4:'Líder / gerente',lv5:'Independiente / dueño de negocio',
city:'Ciudad',cityph:EX.es.city,country:'País',countryph:EX.es.country,goal:'Tu objetivo en LinkedIn',g1:'Marca personal (que me conozcan)',g2:'Conseguir empleo',g3:'Conseguir clientes',mode:'Modalidad de trabajo que buscas',m0:'Cualquiera',m1:'Presencial en mi ciudad',m2:'Remoto',m3:'Híbrido',
more:'Más opciones (todo tiene un valor por defecto)',topics:'¿De qué vas a hablar? (vacío = lo elegimos según tu oficio)',topicsph:EX.es.topics,audience:'¿Quién quieres que te lea?',audienceph:EX.es.audience,
lang:'Idioma de los posts',perweek:'Posts por semana',approval:'Antes de publicar',appdef:'Por defecto: en la nube publica solo; aquí te pregunto',review:'Enséñamelos y yo apruebo',auto:'Publica solo (piloto automático)',tz:'Zona horaria (detectada)',save:'Guardar y empezar',
fin:'¡Listo!',finp:'Vuelve a Claude: ya puedes escribir posts y descargarlos para pegarlos en LinkedIn, sin conectar nada.',ex0:'te dice el siguiente paso',ex1:'una idea → post e imagen listos',ex2:'busca empleo en LinkedIn con cartas específicas',
conn:'Conectar LinkedIn (opcional, 3 minutos)',connp:'Solo hace falta para que los posts se publiquen solos. Sin esto, descargas cada post y lo pegas tú.',
rconn:'Pega un token nuevo',rconnp:'Genera el token y pégalo aquí. Si tienes el piloto en la nube, también actualizamos el secreto de GitHub.',
page:'LinkedIn pide vincular la app a una página de empresa. No te preocupes: créala en 1 minuto (nombre cualquiera, por ejemplo tu nombre + "Consultoría"); tus posts igual salen en tu perfil personal, la página solo identifica la app.',
s1:'1. Crea tu app (gratis)',s1p:'Ponle cualquier nombre, elige la página de empresa, sube cualquier logo y acepta los términos.',s1b:'Crear la app',s1c:'Crear la página (1 min)',
s2:'2. Activa 2 productos',s2p:'En tu app, pestaña Products, pulsa "Request access" en estos dos (se aprueban al instante):',s2b:'Abrir mis apps',
s3:'3. Genera tu token y pégalo aquí',s3p:'Elige tu app, marca estos 4 permisos, pulsa "Request access token", acepta y copia el token (dura 60 días; te avisamos 7 días antes):',s3b:'Abrir el generador de tokens',s3l:'Token de acceso',s3c:'Conectar',
autopub:'Publicar los posts programados automáticamente en este ordenador (o usa la nube: /linkedin-autopilot:cloud)',
conn_ok:'Conectado como ',saving:'Guardando…',saved:'Guardado',checking:'Comprobando…',reading:'Leyendo tu archivo…',found:'Encontramos: ',fill:'Revisa y completa lo que falta.',noread:'No pudimos leer el texto: rellena el formulario.',secret:'Secreto de GitHub actualizado en '},
en:{title:'Your LinkedIn on autopilot',sub:'Start in 1 minute: just your profile. Connecting LinkedIn is optional (only to publish on its own).',
rtitle:'Renew your LinkedIn access',rsub:'One step. Your queued posts wait: none is lost.',
p1:'Your professional profile (1 minute)',cv:'Upload your CV or your LinkedIn profile as PDF (LinkedIn → your profile → More → Save to PDF) and we fill it for you:',orform:'…or type it:',
role:'What is your profession or trade?',roleph:EX.en.role,sector:'Sector',sectorph:EX.en.sector,level:'Experience level',lv0:'(we work it out)',lv1:'Entry level',lv2:'Mid level',lv3:'Senior',lv4:'Lead / manager',lv5:'Self-employed / business owner',
city:'City',cityph:EX.en.city,country:'Country',countryph:EX.en.country,goal:'Your goal on LinkedIn',g1:'Personal brand (get known)',g2:'Get a job',g3:'Get clients',mode:'Work mode you want',m0:'Any',m1:'On-site in my city',m2:'Remote',m3:'Hybrid',
more:'More options (everything has a default)',topics:'What will you post about? (empty = picked from your trade)',topicsph:EX.en.topics,audience:'Who should read you?',audienceph:EX.en.audience,
lang:'Post language',perweek:'Posts per week',approval:'Before publishing',appdef:'Default: publishes on its own in the cloud; asks you here',review:'Show me, I approve',auto:'Publish on its own (autopilot)',tz:'Timezone (detected)',save:'Save and start',
fin:'Done!',finp:'Go back to Claude: you can already write posts and download them to paste into LinkedIn, no connection needed.',ex0:'tells you the next step',ex1:'an idea → post and picture ready',ex2:'job hunt on LinkedIn with tailored letters',
conn:'Connect LinkedIn (optional, 3 minutes)',connp:'Only needed for posts to go out on their own. Without it you download each post and paste it yourself.',
rconn:'Paste a new token',rconnp:'Generate the token and paste it here. With the cloud autopilot we also update the GitHub secret.',
page:'LinkedIn asks you to link the app to a Company Page. No worries: create one in a minute (any name, e.g. your name + "Consulting"); your posts still go to your personal profile, the page only identifies the app.',
s1:'1. Create your app (free)',s1p:'Any name, pick the Company Page, upload any logo and accept the terms.',s1b:'Create the app',s1c:'Create the page (1 min)',
s2:'2. Add 2 products',s2p:'In your app, Products tab, click "Request access" on these two (approved instantly):',s2b:'Open my apps',
s3:'3. Generate your token and paste it here',s3p:'Pick your app, tick these 4 scopes, click "Request access token", approve and copy the token (it lasts 60 days; we warn you 7 days before):',s3b:'Open the token generator',s3l:'Access token',s3c:'Connect',
autopub:'Publish scheduled posts automatically on this computer (or use the cloud: /linkedin-autopilot:cloud)',
conn_ok:'Connected as ',saving:'Saving…',saved:'Saved',checking:'Checking…',reading:'Reading your file…',found:'Found: ',fill:'Check it and fill in what is missing.',noread:'Could not read the text: fill in the form.',secret:'GitHub secret updated in '}};
const L=(navigator.language||'es').startsWith('es')?'es':'en';const t=T[L];
document.querySelectorAll('[data-t]').forEach(e=>e.textContent=t[e.dataset.t]);document.querySelectorAll('[data-ph]').forEach(e=>e.placeholder=t[e.dataset.ph]);
document.getElementById('language').value=L;try{document.getElementById('timezone').value=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}
const $=id=>document.getElementById(id);
async function api(p,b){const r=await fetch(p+'?k='+K,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});const j=await r.json();if(!r.ok)throw new Error(j.error||r.status);return j}
$('cvfile').onchange=async()=>{const f=$('cvfile').files[0];if(!f)return;const m=$('cvmsg');m.className='msg';m.textContent=t.reading;
const data=await new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result).split(',')[1]);fr.onerror=rej;fr.readAsDataURL(f)});
try{const r=await api('/api/cv',{name:f.name,data});const got=[];for(const [k,v] of Object.entries(r.fields||{})){const el=$(k);if(el&&v){el.value=v;got.push(v)}}
m.className='msg ok';m.textContent='✔ '+t.found+(got.join(' · ')||'—')+'. '+t.fill}catch(e){m.className='msg bad';m.textContent='✖ '+t.noread+' ('+e.message+')'}};
$('save').onclick=async()=>{const m=$('savemsg');m.className='msg';m.textContent=t.saving;
const v=id=>$(id).value;try{await api('/api/profile',{name:v('name'),job_keywords:v('job_keywords'),role:v('role'),sector:v('sector'),level:v('level'),city:v('city'),country:v('country'),goal:v('goal'),work_mode:v('work_mode'),topics:v('topics'),audience:v('audience'),language:v('language'),per_week:v('per_week'),approval:v('approval'),timezone:v('timezone')});
m.className='msg ok';m.textContent='✔ '+t.saved;$('p1').classList.add('done');$('fin').classList.remove('hide');$('conn').classList.remove('hide');$('fin').scrollIntoView({behavior:'smooth'})}catch(e){m.className='msg bad';m.textContent='✖ '+e.message}};
$('connect').onclick=async()=>{const m=$('tokmsg');m.className='msg';m.textContent=t.checking;
try{const r=await api('/api/token',{token:$('token').value,renew:RENEW,auto_publish:!RENEW&&$('auto_publish').checked});m.className='msg ok';m.textContent='✔ '+t.conn_ok+r.name+(r.cloud&&r.cloud.repo?' · '+t.secret+r.cloud.repo:'');$('token').value='';$('conn').classList.add('done')}catch(e){m.className='msg bad';m.textContent='✖ '+e.message}};
</script></body></html>`;
}

/** Start the setup page; returns its URL at once. `open` launches the browser. */
function startWizard({ port = 8766, open = true, minutes = 30, renew = false } = {}) {
  if (state.server) return { url: state.url, already_running: true };
  const key = crypto.randomBytes(12).toString('hex');
  state.done = false;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
    if (u.searchParams.get('k') !== key) return send(403, { error: 'Open the link Claude gave you.' });
    if (req.method === 'GET' && u.pathname === '/') return send(200, page(key, { renew }), 'text/html; charset=utf-8');
    if (req.method === 'GET' && /^\/shot\/\d$/.test(u.pathname)) {
      // Optional screenshots / GIFs of each LinkedIn step: assets/setup/step<n>.(gif|png|jpg|webp)
      const dir = require('path').join(__dirname, '..', 'assets', 'setup');
      const n = u.pathname.slice(6);
      for (const ext of ['gif', 'png', 'jpg', 'webp']) {
        const f = require('path').join(dir, `step${n}.${ext}`);
        if (require('fs').existsSync(f)) { res.writeHead(200, { 'content-type': `image/${ext === 'jpg' ? 'jpeg' : ext}`, 'cache-control': 'no-store' }); return res.end(require('fs').readFileSync(f)); }
      }
      return send(404, { error: 'no screenshot' });
    }
    if (req.method !== 'POST') return send(404, { error: 'not found' });
    const max = u.pathname === '/api/cv' ? 15e6 : 100000;
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > max) req.destroy(); });
    req.on('end', async () => {
      try {
        const body = JSON.parse(b || '{}');
        if (u.pathname === '/api/token') {
          const r = await connectToken(body.token);
          if (body.auto_publish) { try { r.scheduler = require('./system').installScheduler(); } catch (e) { r.scheduler = { error: e.message }; } }
          const repo = require('./planner').settings().cloud_repo;
          if (repo) { try { r.cloud = require('./cloud').pushSecrets(repo); } catch (e) { r.cloud = { error: e.message }; } }
          if (renew || state.done) setTimeout(stopWizard, 5000);
          return send(200, r);
        }
        if (u.pathname === '/api/cv') return send(200, readCv(body));
        if (u.pathname === '/api/profile') { const r = saveProfile(body); if (state.connected) setTimeout(stopWizard, 3000); return send(200, r); }
        send(404, { error: 'not found' });
      } catch (e) { send(400, { error: e.message }); }
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', (e) => (e.code === 'EADDRINUSE' && port ? resolve(startWizard({ port: 0, open, minutes, renew })) : reject(e)));
    server.listen(port, '127.0.0.1', () => {
      state.server = server;
      state.url = `http://localhost:${server.address().port}/?k=${key}`;
      state.timer = setTimeout(stopWizard, minutes * 60000);
      if (state.timer.unref) state.timer.unref();
      if (open) require('./auth').openBrowser(state.url);
      resolve({ url: state.url, next: renew ? 'The user pastes a new token on the page. Then call linkedin_status.' : 'The user fills the profile (or uploads a CV / LinkedIn PDF); connecting LinkedIn is optional. Then call linkedin_status.' });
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

module.exports = { startWizard, stopWizard, wizardStatus, connectToken, saveProfile, readCv };
