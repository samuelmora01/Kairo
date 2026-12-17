'use strict';

// Node's built-in fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1
// (Node >= 22.21 / 24). Corporate networks and sandboxes often require a
// proxy, so when one is configured we re-run this process with that flag.
// Must be required before anything makes a network call.

const { spawnSync } = require('child_process');

function proxyConfigured() {
  return ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].some((k) => (process.env[k] || '').trim());
}

function nodeSupportsEnvProxy() {
  const [maj, min] = process.versions.node.split('.').map(Number);
  return maj > 22 || (maj === 22 && min >= 21);
}

function ensureProxy() {
  if (!proxyConfigured() || process.env.NODE_USE_ENV_PROXY || process.env.LINKEDIN_AUTOPILOT_NO_REEXEC) return;
  if (!nodeSupportsEnvProxy()) {
    process.emitWarning(`An HTTPS proxy is configured but Node ${process.versions.node} cannot use it with fetch. Install Node 22.21+ if LinkedIn calls fail with "fetch failed".`);
    return;
  }
  const r = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' },
  });
  process.exit(r.status === null ? 1 : r.status);
}

module.exports = { ensureProxy, proxyConfigured, nodeSupportsEnvProxy };
