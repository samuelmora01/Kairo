'use strict';
/**
 * The only two ways the plugin contacts the user, both through their own SMTP (if it is not set,
 * nothing is sent — there is no central server):
 *   - "action" alerts (token expiring or expired, a post that failed after retries…), at most once
 *     per kind per day, with the one-step renewal links;
 *   - an optional weekly email, informative only: what was published and how it did, what goes out
 *     next week, jobs found. Settings: weekly_email (default true), weekly_email_day (1 = Monday),
 *     weekly_email_hour (8, local time). Turn it off with weekly_email: false.
 */
const fs = require('fs');
const path = require('path');
const store = require('./store');
const planner = require('./planner');
const mailer = require('./mailer');

const one = (s, n = 90) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function lang() {
  try { return require('./profession').loadProfile().derived.language; } catch { return 'es'; }
}

function localDate(iso, tz) {
  try { return new Date(iso).toLocaleString(lang() === 'es' ? 'es-CO' : 'en-US', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return String(iso).slice(0, 16); }
}

/** The weekly summary as { subject, text }. Nothing in it requires an action. */
function buildDigest({ now = new Date() } = {}) {
  const es = lang() === 'es';
  const s = planner.settings();
  const week = 7 * 86400000;
  const hist = store.loadHistory().filter((h) => h.published_at && now - new Date(h.published_at) < week && now >= new Date(h.published_at));
  const queue = store.loadQueue().filter((x) => x.status === 'scheduled' && new Date(x.publish_at) - now < week && new Date(x.publish_at) >= now);
  const apps = (() => { try { return require('./jobs').load().filter((a) => now - new Date(a.created_at) < week); } catch { return []; } })();
  const jobsMode = (() => { try { return require('./jobs').config().mode; } catch { return 'email_and_list'; } })();
  const L = [];
  L.push(es ? 'Hola,' : 'Hi,', '', es ? 'Tu resumen semanal de LinkedIn Autopilot. No tienes que hacer nada.' : 'Your weekly LinkedIn Autopilot summary. Nothing for you to do.', '');
  L.push(es ? `PUBLICADO ESTA SEMANA (${hist.length})` : `PUBLISHED THIS WEEK (${hist.length})`);
  if (!hist.length) L.push(es ? '- Nada esta semana.' : '- Nothing this week.');
  for (const h of hist) {
    const m = (h.metrics || []).at(-1);
    L.push(`- ${localDate(h.published_at, s.timezone)}: ${one(h.hook || h.text)}${m ? ` — ${m.impressions ?? '?'} ${es ? 'impresiones' : 'impressions'}, ${m.reactions ?? 0} ${es ? 'reacciones' : 'reactions'}, ${m.comments ?? 0} ${es ? 'comentarios' : 'comments'}` : ''}${h.url ? `\n  ${h.url}` : ''}`);
  }
  L.push('', es ? `LA PRÓXIMA SEMANA (${queue.length})` : `NEXT WEEK (${queue.length})`);
  if (!queue.length) L.push(es ? '- El escritor semanal prepara los siguientes posts.' : '- The weekly writer is preparing the next posts.');
  for (const q of queue) L.push(`- ${localDate(q.publish_at, s.timezone)}: ${one(q.text)}`);
  if (apps.length) {
    const sent = apps.filter((a) => a.status === 'sent' || a.status === 'queued');
    const onLi = apps.filter((a) => a.channel === 'linkedin' && a.status === 'manual');
    L.push('', es ? 'EMPLEO' : 'JOBS');
    for (const a of sent) L.push(`- ${a.status === 'sent' ? (es ? 'Enviada' : 'Sent') : (es ? 'En cola' : 'Queued')}: ${a.company} — ${a.role}`);
    if (jobsMode !== 'email_only' && onLi.length) {
      L.push(es ? `Si quieres, estas ${onLi.length} se postulan en LinkedIn en 1 minuto cada una (la carta está en jobs/PENDIENTES.md):` : `If you want, these ${onLi.length} take a minute each on LinkedIn (the letter is in jobs/PENDIENTES.md):`);
      for (const a of onLi) L.push(`- ${a.company} — ${a.role}: ${a.url}`);
    }
  }
  // The profile suggestions travel once, in the first weekly email.
  const d = store.readJson('digest.json', {});
  const sugg = store.file('PERFIL-SUGERIDO.md');
  if (!d.profile_sent && fs.existsSync(sugg)) L.push('', es ? 'TU PERFIL (sugerencia, una sola vez)' : 'YOUR PROFILE (a suggestion, only once)', fs.readFileSync(sugg, 'utf8').replace(/^#.*\n+/, '').trim());
  const tok = store.tokenStatus();
  if (tok.days_left !== undefined && tok.days_left <= 14) L.push('', es ? `El acceso a LinkedIn caduca en ${tok.days_left} días. ${require('./scheduler').renewHint()}` : `LinkedIn access expires in ${tok.days_left} days. ${require('./scheduler').renewHint()}`);
  L.push('', es ? '— LinkedIn Autopilot. Para no recibir este correo: weekly_email: false en settings.json.' : '— LinkedIn Autopilot. To stop this email: weekly_email: false in settings.json.');
  return { subject: es ? `LinkedIn: ${hist.length} publicados, ${queue.length} en camino` : `LinkedIn: ${hist.length} published, ${queue.length} coming`, text: L.join('\n'), includes_profile: !d.profile_sent && fs.existsSync(sugg) };
}

function digestDue(now = new Date()) {
  const s = planner.settings();
  if (s.weekly_email === false) return { due: false, why: 'weekly_email is off' };
  const l = planner.localParts(now, s.timezone);
  const day = s.weekly_email_day ?? 1;
  const hour = s.weekly_email_hour ?? 8;
  if (l.dow !== day || l.hh < hour) return { due: false, why: `sent on day ${day} from ${hour}:00` };
  const last = store.readJson('digest.json', {}).last_sent_at;
  if (last && now - new Date(last) < 5 * 86400000) return { due: false, why: 'already sent this week' };
  return { due: true };
}

/** Run every time the workflow runs: send pending action alerts, and the weekly email when due. */
async function notify({ now = new Date(), force = false, dry = false } = {}) {
  const smtp = mailer.smtpConfig();
  const out = { alerts: 0, weekly: false };
  const box = store.readJson('outbox.json', []);
  if (box.length && smtp && planner.settings().email_alerts !== false) {
    const es = lang() === 'es';
    const text = [es ? 'LinkedIn Autopilot necesita algo de ti:' : 'LinkedIn Autopilot needs something from you:', '', ...box.map((x) => `- ${x.message}`), '', es ? 'Todo lo demás sigue funcionando solo.' : 'Everything else keeps running on its own.'].join('\n');
    if (!dry) {
      await mailer.sendMail({ to: smtp.user, subject: es ? 'LinkedIn Autopilot: necesito algo de ti' : 'LinkedIn Autopilot: I need something from you', text }, smtp);
      const sent = store.readJson('notified.json', {});
      for (const x of box) sent[x.key] = new Date().toISOString(); // real time: the once-a-day rule is about real days
      store.writeJson('notified.json', sent);
      store.writeJson('outbox.json', []);
    }
    out.alerts = box.length;
  } else if (box.length) out.alerts_waiting = box.length;
  const due = force ? { due: true } : digestDue(now);
  if (due.due) {
    const dg = buildDigest({ now });
    if (smtp && !dry) {
      await mailer.sendMail({ to: smtp.user, subject: dg.subject, text: dg.text }, smtp);
      store.writeJson('digest.json', { ...store.readJson('digest.json', {}), last_sent_at: now.toISOString(), ...(dg.includes_profile ? { profile_sent: now.toISOString() } : {}) });
      out.weekly = true;
    } else out.weekly_preview = dg;
    if (!smtp) out.note = 'No SMTP: nothing is emailed (the summary is in the workflow log).';
  } else out.weekly_why = due.why;
  return out;
}

module.exports = { buildDigest, digestDue, notify };
