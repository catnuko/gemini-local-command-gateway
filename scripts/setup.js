#!/usr/bin/env node
/**
 * Renders config templates from environment variables.
 * Run from repo root:  node scripts/setup.js
 *
 * All variables have the original local values as defaults, so running with
 * no env on the original machine reproduces the exact working config.
 * On another machine, export the MCPGW_* vars (see DEPLOY.md) first.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = process.env.MCPGW_ROOT || 'C:/Users/your-user/mcp-gw';
const NODE = process.env.MCPGW_NODE || 'C:/Users/your-user/.workbuddy/binaries/node/versions/22.x.x/node.exe';
const CLOUDFLARED = process.env.MCPGW_CLOUDFLARED || 'C:/Program Files (x86)/cloudflared/cloudflared.exe';
const CF_DIR = process.env.MCPGW_CF_CWD || 'C:/Users/your-user/.cloudflared';
const FS_ROOT = process.env.MCPGW_FS_ROOT || 'C:/';
const TUNNEL_ID = process.env.MCPGW_TUNNEL_ID || 'REPLACE_WITH_TUNNEL_UUID';
const MCP_HOSTNAME = process.env.MCPGW_HOSTNAME || 'mcp-REPLACE.example.com';
const OLD_HOSTNAME = process.env.MCPGW_OLD_HOSTNAME || 'mcp.REPLACE.example.com';

const tokens = {
  '{{ROOT}}': ROOT,
  '{{NODE}}': NODE,
  '{{CLOUDFLARED}}': CLOUDFLARED,
  '{{CF_DIR}}': CF_DIR,
  '{{FS_ROOT}}': FS_ROOT,
  '{{TUNNEL_ID}}': TUNNEL_ID,
  '{{MCP_HOSTNAME}}': MCP_HOSTNAME,
  '{{OLD_HOSTNAME}}': OLD_HOSTNAME,
};

function render(srcRel, dstPath) {
  let text = readFileSync(join(REPO, srcRel), 'utf8');
  for (const [k, v] of Object.entries(tokens)) text = text.split(k).join(v);
  mkdirSync(dirname(dstPath), { recursive: true });
  writeFileSync(dstPath, text, 'utf8');
  console.log('wrote', dstPath);
}

render('gateway/config.template.json', join(ROOT, 'config.json'));
render('gateway/start-gateway.vbs.template', join(ROOT, 'start-gateway.vbs'));
render('cloudflared/config.template.yml', join(CF_DIR, 'config.yml'));
console.log('\nDone. Review generated files before starting the gateway.');
console.log('Tunnel credentials JSON is NOT generated — copy your own into', CF_DIR);
