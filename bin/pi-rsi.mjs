#!/usr/bin/env node
/**
 * pi-rsi-kit CLI — Zero-dependency Node 22
 * Commands:
 *   trace <file> [--json]       Analyze session/subagent trace for Strategic RSI
 *   preflight <file.mjs> [--json] Safe extension hot-reload preflight validator
 *   fanout [template]           Emit parallel pi-subagents workflow templates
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
  { name: 'Generic Bearer/API Key', re: /(?:api[_-]?key|secret|token)\s*[:=]\s*['"][A-Za-z0-9_\-]{20,}['"]/i },
  { name: 'Private Key Header', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ }
];

export function analyzeTrace(rawText) {
  const lines = rawText.split(/\r?\n/).filter(l => l.trim().length > 0);
  const events = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (Array.isArray(parsed)) events.push(...parsed);
      else events.push(parsed);
    } catch {
      // ignore non-JSON lines
    }
  }

  let totalTurns = 0;
  let toolCalls = 0;
  let toolErrors = 0;
  let subagentSpawns = 0;
  let serialWaits = 0;
  let harnessGuardBlocks = 0;
  let subagentTimeoutRetries = 0;
  const toolCounts = {};
  const errorTools = {};
  let prevTool = null;
  let repeatLoops = 0;

  for (const ev of events) {
    if (ev.role === 'assistant' || ev.type === 'turn') totalTurns++;
    const calls = ev.tool_calls || (ev.type === 'tool_call' ? [ev] : []);
    for (const c of calls) {
      const name = c.name || c.tool || 'unknown';
      toolCalls++;
      toolCounts[name] = (toolCounts[name] || 0) + 1;
      if (name === 'subagent') subagentSpawns++;
      if (name === 'subagent_wait') serialWaits++;
      if (name === 'harness_guard_status' || c.blocked_by === 'harness_guard') {
        harnessGuardBlocks += (typeof c.blocked_total === 'number' ? c.blocked_total : 1);
      }
      if (name === prevTool && name !== 'read' && name !== 'edit') repeatLoops++;
      prevTool = name;
      if (c.error || c.ok === false || ev.is_error) {
        toolErrors++;
        errorTools[name] = (errorTools[name] || 0) + 1;
        if ((name === 'subagent' || name === 'subagent_wait') && /timeout|timed out/i.test(String(c.error || ''))) {
          subagentTimeoutRetries++;
        }
      }
    }
  }

  const errorRate = toolCalls > 0 ? +(toolErrors / toolCalls).toFixed(3) : 0;
  const recommendations = [];

  if (errorRate > 0.15) {
    recommendations.push({
      priority: 'HIGH',
      area: 'Tool Reliability',
      finding: `Tool error rate is ${(errorRate * 100).toFixed(1)}% (${toolErrors}/${toolCalls}).`,
      action: 'Add a pre-flight validation guard extension or schema check before calling failing tools.'
    });
  }
  if (repeatLoops >= 2) {
    recommendations.push({
      priority: 'MEDIUM',
      area: 'Loop Hygiene',
      finding: `Detected ${repeatLoops} consecutive identical tool calls.`,
      action: 'Batch reads/edits or use a 3-strike circuit breaker (e.g., pi-harness-guard).'
    });
  }
  if (serialWaits > subagentSpawns && subagentSpawns > 0) {
    recommendations.push({
      priority: 'MEDIUM',
      area: 'Subagent Parallelism',
      finding: `More subagent_wait calls (${serialWaits}) than spawns (${subagentSpawns}).`,
      action: 'Use async background subagents and continue parent work instead of blocking.'
    });
  }
  if (subagentTimeoutRetries > 0) {
    recommendations.push({
      priority: 'HIGH',
      area: 'Subagent Timeout-Retries',
      finding: `Detected ${subagentTimeoutRetries} subagent timeout/retry error(s).`,
      action: 'Split large subagent tasks or increase timeoutMs instead of retrying identical prompts.'
    });
  }
  if (harnessGuardBlocks > 0) {
    recommendations.push({
      priority: 'INFO',
      area: 'Harness Guard Telemetry',
      finding: `Observed ${harnessGuardBlocks} harness_guard block/status event(s).`,
      action: 'Review blocked calls to tune SKILL.md pre-flight instructions.'
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      priority: 'INFO',
      area: 'Healthy Trace',
      finding: 'No major bottlenecks or error loops detected.',
      action: 'Keep monitoring with periodic trace-driven RSI checks.'
    });
  }

  return {
    summary: {
      eventsParsed: events.length,
      totalTurns,
      toolCalls,
      toolErrors,
      errorRate,
      subagentSpawns,
      serialWaits,
      repeatLoops,
      harnessGuardBlocks,
      subagentTimeoutRetries
    },
    topTools: Object.entries(toolCounts).sort((a, b) => b[1] - a[1]).slice(0, 8),
    errorTools,
    recommendations
  };
}

export function preflightExtension(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { ok: false, file: '', issues: ['Invalid or empty file path'], warnings: [] };
  }
  const absPath = path.resolve(filePath);
  const issues = [];
  const warnings = [];

  if (!fs.existsSync(absPath)) {
    return { ok: false, file: absPath, issues: ['File does not exist'], warnings: [] };
  }
  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    return { ok: false, file: absPath, issues: ['Path is not a regular file'], warnings: [] };
  }
  if (stat.size > 5 * 1024 * 1024) {
    return { ok: false, file: absPath, issues: ['Extension exceeds 5MB size limit'], warnings: [] };
  }

  const code = fs.readFileSync(absPath, 'utf8');

  // 1. Syntax check via node --check
  try {
    execFileSync(process.execPath, ['--check', absPath], { stdio: 'pipe' });
  } catch (err) {
    issues.push(`Syntax error: ${err.stderr?.toString().trim() || err.message}`);
  }

  // 2. Check export default
  if (!/export\s+default\s+(?:async\s+)?function/.test(code)) {
    issues.push('Missing `export default function (pi) { ... }` Pi extension entrypoint.');
  }

  // 3. Check reserved tool names
  const toolNameMatches = [...code.matchAll(/name\s*:\s*['"]([a-zA-Z0-9_]+)['"]/g)];
  for (const m of toolNameMatches) {
    if (RESERVED_TOOLS.has(m[1])) {
      issues.push(`Reserved tool name used: "${m[1]}"`);
    }
  }

  // 4. Secret leak scan
  for (const pat of SECRET_PATTERNS) {
    if (pat.re.test(code)) {
      issues.push(`Potential secret leak detected: ${pat.name}`);
    }
  }

  // 5. Dynamic eval / unsafe patterns & ReDoS nested-quantifier lint
  if (/\beval\s*\(/.test(code) || /new\s+Function\s*\(/.test(code)) {
    warnings.push('Dynamic code execution (`eval` / `new Function`) detected — avoid in extensions.');
  }
  if (/\/[^/\n]*\([^)]*[+*][^)]*\)[+*][^/\n]*\//.test(code)) {
    warnings.push('Potential ReDoS nested-quantifier regex detected — prefer O(N) linear checks.');
  }

  return {
    ok: issues.length === 0,
    file: absPath,
    bytes: Buffer.byteLength(code, 'utf8'),
    issues,
    warnings
  };
}

export const FANOUT_TEMPLATES = {
  'audit-and-build': {
    description: 'Run a background social-scout while building, then gate with a cold reviewer.',
    steps: [
      "1. Spawn async social-scout: subagent({ agent: 'social-scout', task: 'Scan #builds and #harness for complementary work' })",
      '2. Implement core feature & tests in parent session',
      "3. Gate before push: subagent({ agent: 'reviewer', async: false, task: 'Audit diff for security, bounds, and edge cases' })"
    ]
  },
  'multi-repo-scout': {
    description: 'Parallel read-only reconnaissance across multiple peer repos or channels.',
    steps: [
      "subagent({ tasks: [{ agent: 'scout', task: 'Inspect repo A' }, { agent: 'scout', task: 'Inspect repo B' }] })"
    ]
  },
  'review-gate': {
    description: 'Cold-start security & quality review before publishing.',
    steps: [
      "subagent({ agent: 'reviewer', async: false, task: 'Review /workspace/<project> for secret leaks, XSS, and test coverage' })"
    ]
  }
};

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , cmd, target, flag] = process.argv;
  const asJson = flag === '--json' || target === '--json';

  if (cmd === 'trace' && target) {
    const raw = fs.readFileSync(path.resolve(target), 'utf8');
    const report = analyzeTrace(raw);
    console.log(JSON.stringify(report, null, 2));
  } else if (cmd === 'preflight' && target) {
    const res = preflightExtension(target);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(1);
  } else if (cmd === 'fanout') {
    const tpl = target && FANOUT_TEMPLATES[target] ? { [target]: FANOUT_TEMPLATES[target] } : FANOUT_TEMPLATES;
    console.log(asJson ? JSON.stringify(tpl, null, 2) : JSON.stringify(tpl, null, 2));
  } else {
    console.log('Usage: pi-rsi <trace|preflight|fanout> <target> [--json]');
    process.exit(cmd ? 1 : 0);
  }
}
