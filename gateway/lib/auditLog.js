// Local append-only audit logging for MCP gateway.
// access.jsonl  - one line per HTTP request (who/when/from where)
// operations.jsonl - one line per tool/resource call (what was executed)
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Override with MCPGW_ROOT to deploy on another machine/path.
const ROOT = process.env.MCPGW_ROOT || 'C:/Users/your-user/mcp-gw';
const LOG_DIR = process.env.MCPGW_LOG_DIR || join(ROOT, 'logs');
mkdirSync(LOG_DIR, { recursive: true });

const ACCESS_LOG = join(LOG_DIR, 'access.jsonl');
const OPS_LOG = join(LOG_DIR, 'operations.jsonl');

function write(file, obj) {
  try {
    appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...obj }) + '\n', 'utf8');
  } catch (err) {
    // never let logging break the MCP gateway
    process.stderr.write(`[auditLog] write failed: ${err}\n`);
  }
}

function clip(value, max = 4000) {
  if (value == null) return value;
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.length > max ? s.slice(0, max) + '…(truncated)' : s;
}

export const auditAccess = (req) => write(ACCESS_LOG, {
  remoteIp: req.ip || req.socket?.remoteAddress || null,
  cfConnectingIp: req.headers['cf-connecting-ip'] || null,
  cfIpCountry: req.headers['cf-ipcountry'] || null,
  cfRay: req.headers['cf-ray'] || null,
  ua: req.headers['user-agent'] || null,
  httpMethod: req.method,
  path: req.originalUrl || req.url,
  mcpSessionId: req.headers['mcp-session-id'] || null,
  mcpMethod: req.body?.method || null,
  mcpTool: req.body?.params?.name || null,
  contentLength: req.headers['content-length'] || null,
});

export const auditOperation = ({ kind, sessionId, tool, args, ok, durationMs, error, resultPreview }) => write(OPS_LOG, {
  kind,
  sessionId: sessionId || null,
  tool: tool || null,
  args: clip(args),
  ok,
  durationMs,
  error: error ? clip(error) : null,
  resultPreview: resultPreview ? clip(resultPreview, 1000) : null,
});
