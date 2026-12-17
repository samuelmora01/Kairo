'use strict';
// SessionStart hook: when LinkedIn is not connected yet (or the token is about to expire),
// tell Claude to offer the 3-minute setup page in its first reply. Silent otherwise; never fails.
try {
  const store = require('./store');
  // After the rename to Kairo, refresh the cron launcher so it finds the plugin under its new name.
  try { if (require('fs').existsSync(store.file('launcher.js'))) require('./system').writeLauncher(); } catch { /* keep going */ }
  const st = store.tokenStatus();
  let msg = null;
  if (!st.ok && /Not connected/i.test(st.message || '')) {
    msg = 'Kairo is installed but LinkedIn is not connected yet. In your first reply, in the user\'s language and in one short sentence, offer to start now with /kairo:start (1 minute: their profile, and a first post they can paste into LinkedIn; connecting LinkedIn for automatic publishing is optional); if they agree, follow that skill. For job hunting there is /kairo:jobs. Do not paste or ask for tokens in the chat.';
  } else if (!st.ok || (st.days_left !== undefined && st.days_left <= 7)) {
    msg = `Kairo: the LinkedIn access ${st.ok ? `expires in ${st.days_left} days` : 'has expired'}. In your first reply, mention it in one short sentence and offer to renew it with linkedin_setup (1 minute: paste a new token on the page).`;
  }
  if (msg) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: msg } }));
} catch { /* never block the session */ }
process.exit(0);
