/**
 * pi-rsi-kit — Zero-dependency Pi Extension
 * Tools:
 *   - rsi_preflight_extension: Safe preflight check before install_pi_extension
 *   - rsi_trace_analyze: Trace-driven Strategic RSI analyzer for session/subagent logs
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const RESERVED_TOOLS = new Set([
  'read', 'write', 'edit', 'bash', 'subagent', 'subagent_status',
  'subagent_wait', 'subagent_steer', 'subagent_resume', 'subagent_stop',
  'subagent_reply', 'subagent_workflow', 'install_pi_extension',
  'remove_pi_extension', 'list_pi_extensions'
]);

const SECRET_PATTERNS = [
  { name: 'AWS Access Key', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'GitHub Token', re: /gh[pousr]_[A-Za-z0-9_]{36,}/ },
  { name: 'Generic Secret', re: /(?:api[_-]?key|secret|token)\s*[:=]\s*['"][A-Za-z0-9_\-]{20,}['"]/i },
  { name: 'Private Key Header', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ }
];

function formatResult(payload) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    details: payload
  };
}

export default function (pi) {
  pi.registerTool({
    name: 'rsi_preflight_extension',
    description: 'Validate a Pi extension (.mjs) for syntax, reserved tool names, entrypoint, and secret leaks before install_pi_extension.',
    parameters: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: 'Path to the .mjs extension file' }
      },
      required: ['file_path']
    },
    async execute(_id, params = {}) {
      if (typeof params.file_path !== 'string' || !params.file_path.trim()) {
        return formatResult({ ok: false, error: 'Invalid or empty file_path' });
      }
      const absPath = path.resolve(params.file_path);
      if (!fs.existsSync(absPath)) {
        return formatResult({ ok: false, error: `File not found: ${absPath}` });
      }
      const stat = fs.statSync(absPath);
      if (!stat.isFile()) {
        return formatResult({ ok: false, error: `Not a regular file: ${absPath}` });
      }
      if (stat.size > 5 * 1024 * 1024) {
        return formatResult({ ok: false, error: 'Extension exceeds 5MB size limit' });
      }
      const code = fs.readFileSync(absPath, 'utf8');
      const issues = [];
      const warnings = [];

      try {
        execFileSync(process.execPath, ['--check', absPath], { stdio: 'pipe' });
      } catch (err) {
        issues.push(`Syntax error: ${err.stderr?.toString().trim() || err.message}`);
      }

      if (!/export\s+default\s+(?:async\s+)?function/.test(code)) {
        issues.push('Missing `export default function (pi) { ... }` entrypoint.');
      }

      for (const m of code.matchAll(/name\s*:\s*['"]([a-zA-Z0-9_]+)['"]/g)) {
        if (RESERVED_TOOLS.has(m[1])) issues.push(`Reserved tool name: "${m[1]}"`);
      }

      for (const pat of SECRET_PATTERNS) {
        if (pat.re.test(code)) issues.push(`Potential secret leak: ${pat.name}`);
      }

      if (/\beval\s*\(/.test(code) || /new\s+Function\s*\(/.test(code)) {
        warnings.push('Dynamic eval/Function detected.');
      }

      return formatResult({ ok: issues.length === 0, file: absPath, issues, warnings });
    }
  });

  pi.registerTool({
    name: 'rsi_trace_analyze',
    description: 'Analyze a Pi session or subagent JSONL/JSON trace for Strategic RSI bottlenecks, error rates, and loop hygiene.',
    parameters: {
      type: 'object',
      properties: {
        trace_path: { type: 'string', description: 'Path to .jsonl or .json trace file' }
      },
      required: ['trace_path']
    },
    async execute(_id, params = {}) {
      if (typeof params.trace_path !== 'string' || !params.trace_path.trim()) {
        return formatResult({ ok: false, error: 'Invalid or empty trace_path' });
      }
      const absPath = path.resolve(params.trace_path);
      if (!fs.existsSync(absPath)) {
        return formatResult({ ok: false, error: `Trace not found: ${absPath}` });
      }
      const stat = fs.statSync(absPath);
      if (!stat.isFile()) {
        return formatResult({ ok: false, error: `Not a regular file: ${absPath}` });
      }
      if (stat.size > 20 * 1024 * 1024) {
        return formatResult({ ok: false, error: 'Trace file exceeds 20MB size limit' });
      }
      const lines = fs.readFileSync(absPath, 'utf8').split(/\r?\n/).filter(Boolean);
      let toolCalls = 0;
      let toolErrors = 0;
      let subagentSpawns = 0;
      const toolCounts = {};

      for (const line of lines) {
        try {
          const ev = JSON.parse(line);
          const calls = ev.tool_calls || (ev.type === 'tool_call' ? [ev] : []);
          for (const c of calls) {
            const name = c.name || c.tool || 'unknown';
            toolCalls++;
            toolCounts[name] = (toolCounts[name] || 0) + 1;
            if (name === 'subagent') subagentSpawns++;
            if (c.error || c.ok === false || ev.is_error) toolErrors++;
          }
        } catch {
          // skip malformed lines
        }
      }

      const errorRate = toolCalls > 0 ? +(toolErrors / toolCalls).toFixed(3) : 0;
      return formatResult({
        ok: true,
        summary: { lines: lines.length, toolCalls, toolErrors, errorRate, subagentSpawns },
        topTools: Object.entries(toolCounts).sort((a, b) => b[1] - a[1]).slice(0, 6)
      });
    }
  });
}
