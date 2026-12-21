// Autostart launcher: spawns the MCP proxy and cloudflared tunnel as detached children.
// Referenced from HKCU Run key so it runs at every logon.
const { spawn, execSync } = require('node:child_process');
// execSync used only for cloudflared tasklist check below
const fs = require('node:fs');
const path = require('node:path');

// All paths are overridable via env so the repo can be deployed to any machine.
// Defaults below are the original local deployment paths.
const ROOT = process.env.MCPGW_ROOT || 'C:/Users/your-user/mcp-gw';
const LOG_DIR = path.join(ROOT, 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });

const NODE = process.env.MCPGW_NODE || 'C:/Users/your-user/.workbuddy/binaries/node/versions/22.x.x/node.exe';
const PROXY_ENTRY = path.join(ROOT, 'node_modules/@srbhptl39/mcp-superassistant-proxy/dist/index.js');
const CONFIG = path.join(ROOT, 'config.json');
const CF = process.env.MCPGW_CLOUDFLARED || 'C:/Program Files (x86)/cloudflared/cloudflared.exe';
const CF_CWD = process.env.MCPGW_CF_CWD || 'C:/Users/your-user/.cloudflared';

const net = require('node:net');

// Reliable port check (works for ::1 and 127.0.0.1); resolves true if listening.
function isPortListening(port, host = '::1') {
  return new Promise((resolve) => {
    const socket = net.createConnection(port, host);
    const done = (v) => { socket.destroy(); resolve(v); };
    socket.setTimeout(1500);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

function launch(label, cmd, args, opts = {}) {
  const logPath = path.join(LOG_DIR, label + '.log');
  const out = fs.openSync(logPath, 'a');
  const err = fs.openSync(logPath, 'a');
  const child = spawn(cmd, args, {
    cwd: opts.cwd,
    detached: true,
    stdio: ['ignore', out, err],
    windowsHide: true,
    env: { ...process.env },
  });
  child.unref();
  fs.writeSync(err, `\n[${new Date().toISOString()}] spawned ${label} pid=${child.pid}\n`);
  return child.pid;
}

function isCloudflaredRunning() {
  try {
    const out = execSync('tasklist /FI "IMAGENAME eq cloudflared.exe" /FO CSV', { encoding: 'utf8', windowsHide: true });
    return /cloudflared\.exe/i.test(out);
  } catch {
    return false;
  }
}

(async () => {
  if (await isPortListening(3006)) {
    process.stderr.write('[autostart] proxy already listening on 3006, skip\n');
  } else {
    launch('proxy', NODE, [PROXY_ENTRY, '--config', CONFIG, '--outputTransport', 'streamableHttp']);
  }

  if (isCloudflaredRunning()) {
    process.stderr.write('[autostart] cloudflared already running, skip\n');
  } else {
    launch('cloudflared', CF, ['tunnel', '--no-autoupdate', 'run'], { cwd: CF_CWD });
  }
})();
