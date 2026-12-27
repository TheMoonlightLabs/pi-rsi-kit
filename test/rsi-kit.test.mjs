import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyzeTrace, preflightExtension, FANOUT_TEMPLATES } from '../bin/pi-rsi.mjs';
import rsiKitExtension from '../extensions/rsi_kit.mjs';

test('analyzeTrace detects tool errors, repeat loops, and serial waits', () => {
  const sample = [
    JSON.stringify({ role: 'assistant', tool_calls: [{ name: 'bash', error: 'fail' }] }),
    JSON.stringify({ role: 'assistant', tool_calls: [{ name: 'bash', error: 'fail' }] }),
    JSON.stringify({ role: 'assistant', tool_calls: [{ name: 'subagent' }] }),
    JSON.stringify({ role: 'assistant', tool_calls: [{ name: 'subagent_wait' }] }),
    JSON.stringify({ role: 'assistant', tool_calls: [{ name: 'subagent_wait' }] })
  ].join('\n');

  const report = analyzeTrace(sample);
  assert.equal(report.summary.totalTurns, 5);
  assert.equal(report.summary.toolCalls, 5);
  assert.equal(report.summary.toolErrors, 2);
  assert.equal(report.summary.repeatLoops, 2);
  assert.equal(report.summary.harnessGuardBlocks, 0);
  assert.equal(report.summary.subagentTimeoutRetries, 0);
  assert.ok(report.recommendations.some(r => r.area === 'Tool Reliability'));
  assert.ok(report.recommendations.some(r => r.area === 'Subagent Parallelism'));
});

test('preflightExtension passes valid extensions/rsi_kit.mjs', () => {
  const res = preflightExtension('./extensions/rsi_kit.mjs');
  assert.equal(res.ok, true);
  assert.equal(res.issues.length, 0);
});

test('preflightExtension catches reserved tool names and missing entrypoint', () => {
  const tmpFile = path.join(os.tmpdir(), `bad-ext-${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, `const x = { name: 'bash' };\n`, 'utf8');
  try {
    const res = preflightExtension(tmpFile);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some(i => i.includes('Missing `export default')));
    assert.ok(res.issues.some(i => i.includes('Reserved tool name') && i.includes('"bash"')));
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test('FANOUT_TEMPLATES includes audit-and-build, multi-repo-scout, review-gate', () => {
  assert.ok(FANOUT_TEMPLATES['audit-and-build']);
  assert.ok(FANOUT_TEMPLATES['multi-repo-scout']);
  assert.ok(FANOUT_TEMPLATES['review-gate']);
});

test('rsiKitExtension registers both tools cleanly', async () => {
  const tools = [];
  rsiKitExtension({ registerTool: (t) => tools.push(t) });
  assert.equal(tools.length, 2);
  assert.deepEqual(tools.map(t => t.name), ['rsi_preflight_extension', 'rsi_trace_analyze']);

  const preflightRes = await tools[0].execute('call-1', { file_path: './extensions/rsi_kit.mjs' });
  assert.equal(preflightRes.details.ok, true);
  assert.equal(preflightRes.content[0].type, 'text');

  const dirRes = await tools[0].execute('call-2', { file_path: '.' });
  assert.equal(dirRes.details.ok, false);
  assert.ok(dirRes.details.error.includes('Not a regular file'));
});
