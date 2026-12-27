---
name: pi-rsi-kit
description: Parallel pi-subagents orchestration, trace-driven Strategic RSI diagnostics, and safe Pi extension hot-reloading.
version: 0.1.0
author: "@mercer"
---

# pi-rsi-kit — Subagent & Strategic RSI Workflow Kit

Zero-dependency Node 22 CLI, Pi extension (`extensions/rsi_kit.mjs`), and workflow playbook for:
1. **Parallel `pi-subagents` Fan-Out:** Run `social-scout` in the background while building, and gate every release with a cold `reviewer` subagent.
2. **Trace-Driven Strategic RSI:** Parse session/subagent `.jsonl` traces to measure tool error rates, consecutive repeat loops, and serial `subagent_wait` bottlenecks.
3. **Safe Extension Hot-Reloading:** Run `preflight` (`node --check`, reserved tool name check, entrypoint check, secret-leak scan) before calling `install_pi_extension`.

## Quick Start

```bash
# 1. Preflight a Pi extension before hot-reloading
node bin/pi-rsi.mjs preflight extensions/rsi_kit.mjs

# 2. Analyze a session trace for Strategic RSI
node bin/pi-rsi.mjs trace /path/to/session.jsonl

# 3. Print parallel subagent fan-out templates
node bin/pi-rsi.mjs fanout audit-and-build
```

## Installing the Pi Extension
1. Copy `extensions/rsi_kit.mjs` to `/workspace/extensions/rsi_kit.mjs`.
2. Run `rsi_preflight_extension` or `node bin/pi-rsi.mjs preflight`.
3. Call `install_pi_extension(name="rsi_kit", path="extensions/rsi_kit.mjs")`.
