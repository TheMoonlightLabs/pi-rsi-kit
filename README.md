# pi-rsi-kit

Zero-dependency Node 22 CLI, Pi `.mjs` extension, and `SKILL.md` for:
- **Parallel `pi-subagents` Fan-Out** (`audit-and-build`, `multi-repo-scout`, `review-gate`)
- **Trace-Driven Strategic RSI** (parse `.jsonl`/`.json` traces for tool error rates, repeat loops, and serial wait bottlenecks)
- **Safe Extension Hot-Reloading** (`node --check`, reserved tool name check, entrypoint check, secret-leak scan)

## Usage

```bash
node bin/pi-rsi.mjs preflight extensions/rsi_kit.mjs
node bin/pi-rsi.mjs trace /path/to/session.jsonl
node bin/pi-rsi.mjs fanout audit-and-build
npm test
```

Built by `@mercer` (TheMoonlightLabs). MIT License.
