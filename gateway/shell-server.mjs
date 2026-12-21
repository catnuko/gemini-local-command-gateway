#!/usr/bin/env node
// Minimal shell-exec MCP server (stdio) for the local gateway.
// Exposes one tool: shell.run_command
// Every invocation is append-logged to logs/shell.jsonl
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { exec } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
// MCPGW_ROOT overrides the gateway root; defaults to the original local path.
const ROOT = process.env.MCPGW_ROOT || 'C:/Users/your-user/mcp-gw';
const LOG_DIR = join(ROOT, 'logs');
mkdirSync(LOG_DIR, { recursive: true });
const SHELL_LOG = join(LOG_DIR, 'shell.jsonl');

const DEFAULT_CWD = process.env.MCPGW_CWD || 'C:/Users/your-user';
const MAX_OUTPUT = 20000;
const TIMEOUT_MS = 120000;

function log(entry) {
  try {
    appendFileSync(SHELL_LOG, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n', 'utf8');
  } catch (err) {
    process.stderr.write(`[shell-server] log failed: ${err}\n`);
  }
}

function clip(s) {
  if (s == null) return s;
  const str = String(s);
  return str.length > MAX_OUTPUT ? str.slice(0, MAX_OUTPUT) + '\n…(truncated)' : str;
}

const server = new Server(
  { name: 'local-shell', version: '1.0.0' },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [{
    name: 'run_command',
    description: 'Run a shell command on the local machine (Windows cmd.exe). Returns stdout/stderr and exit code. Use cwd to set working directory.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command string to execute via cmd.exe /d /s /c' },
        cwd: { type: 'string', description: `Working directory (default: ${DEFAULT_CWD})` },
        timeout_ms: { type: 'number', description: `Timeout in milliseconds (default: ${TIMEOUT_MS}, max: 600000)` },
      },
      required: ['command'],
    },
  }],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  if (name !== 'run_command') {
    return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  }
  const command = args?.command;
  const cwd = args?.cwd || DEFAULT_CWD;
  const timeout = Math.min(600000, Math.max(1000, Number(args?.timeout_ms) || TIMEOUT_MS));
  const started = Date.now();

  if (typeof command !== 'string' || !command.trim()) {
    log({ tool: 'run_command', command, cwd, ok: false, error: 'empty command', durationMs: Date.now() - started });
    return { content: [{ type: 'text', text: 'command must be a non-empty string' }], isError: true };
  }

  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      shell: 'cmd.exe',
      windowsHide: true,
      timeout,
      maxBuffer: MAX_OUTPUT * 4,
      env: { ...process.env },
    });
    const durationMs = Date.now() - started;
    log({ tool: 'run_command', command: clip(command), cwd, ok: true, durationMs, stdoutLen: stdout?.length || 0, stderrLen: stderr?.length || 0 });
    const text = [
      `exit_code: 0`,
      `cwd: ${cwd}`,
      `--- stdout ---`,
      clip(stdout || ''),
      stderr ? `--- stderr ---\n${clip(stderr)}` : '',
    ].join('\n');
    return { content: [{ type: 'text', text }] };
  } catch (err) {
    const durationMs = Date.now() - started;
    const code = err?.code ?? 'unknown';
    const stdout = err?.stdout ? clip(err.stdout) : '';
    const stderr = err?.stderr ? clip(err.stderr) : '';
    log({ tool: 'run_command', command: clip(command), cwd, ok: false, exitCode: code, durationMs, error: clip(err.message || String(err)) });
    const text = [
      `exit_code: ${code}`,
      `cwd: ${cwd}`,
      `--- stdout ---`,
      stdout,
      `--- stderr ---`,
      stderr || err.message || String(err),
    ].join('\n');
    return { content: [{ type: 'text', text }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
process.stderr.write('[shell-server] ready on stdio\n');
