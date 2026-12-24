# dsh-cost-lite

A tiny, auditable cost ledger plugin for DeepSeek Harness (DSH). Current version: v0.11.3. Sidebar card is see-through glass: transparent base with 16px blur, soft top sheen, diagonal reflection and a masked gradient rim; the light-theme dialog gets a readable frosted-white surface. Sidebar card and stats dialog now use DSH theme tokens exclusively (alias backgrounds, borders, labels, interactive and state colors), so both light and dark modes follow the host theme automatically. Clearer liquid-glass card with lower body opacity, stronger backdrop blur and layered specular highlights. Money values tween smoothly between refreshes instead of snapping. The dialog header (and close button) stays pinned while the body scrolls. Official API and third-party channels are reported separately (byChannel).

Both the sidebar card and the stats dialog adapt to DSH light theme (frosted white glass with dark text).

It observes each model call's `usage` on the host `llm/stream` waterfall (with an `assistant/message` fallback), prices it with DeepSeek's official **CNY** peak/off-peak table, and appends one JSON line per call to `$DSH_HOME/storages/dsh-cost-lite/calls/<day>.jsonl`. It exposes a model tool `cost_lite_report`, a read-only authenticated route `GET /dsh-cost-lite/report`, and a terminal CLI.

- Zero third-party dependencies, no network access, no prompt/tool content stored.
- UI: a sidebar card shows DeepSeek balance, **本机今日 (local estimate)**, **官方今日 (official account-wide today cost)** (with an ↗ link to the official usage page) and a peak/off-peak progress bar; clicking elsewhere opens a detail dialog (today/7d/all, token breakdown, per-model rows, daily bars, peak countdown) that also shows official Platform usage for today and the difference vs the local estimate. Per-turn and per-session costs are shown in the chat/composer.
- Polling is configurable in `config.json` under `poll` (seconds): `reportSeconds` default 30 (local only), `balanceSeconds` default 120, `platformSeconds` default 300. Host-side caches prevent duplicate upstream calls. Platform usage is a private web-console endpoint, not a public API; keep intervals conservative (300 s+ recommended).
- Also the model tool / HTTP routes / CLI.
- Built-in DeepSeek CNY price schedule (2026-09): Flash off-peak ¥0.02 / ¥1 / ¥4 per 1M cache-read / uncached-input / output tokens, peak doubled; Pro ¥0.15 / ¥4.5 / ¥13.5 (peak doubled). Weekends and Chinese public holidays are off-peak. Peak windows: UTC 01–04 and 06–10.
- Only providers whose id contains `deepseek` are priced; other calls are stored with `priced: false, costCny: 0` and reported as unpriced.

## Install

```sh
dsh plugin --profile desktop add github:wm1634208243/dsh-cost-lite
# restart DSH
```

## Use

- After restart, a `今日 ¥0.xxxx` chip appears in the sidebar footer. It calls the read-only route below.
- Ask the agent to run `cost_lite_report` with `period`: `today` | `7d` | `total`, optional `sessionId`.
- `GET /dsh-cost-lite/report?period=today`
- CLI: `node bin/report.mjs --period today [--json] [--session <id>] [--home <dir>]`

## Optional config

`$DSH_HOME/storages/dsh-cost-lite/config.json`:

```json
{
  "peakEnabled": true,
  "holidays": ["2026-10-01"],
  "models": {
    "deepseek-flash": { "cacheHit": 0.02, "cacheMiss": 1, "output": 4 }
  }
}
```

Override values are off-peak rates; peak doubles them unless a `peak` object is supplied. Restart/reload after editing. Historical records are not repriced.

## Caveats

This is an **estimate**, not a provider invoice. It only sees calls made while the plugin was loaded in this DSH host. Prices are a static snapshot; update `lib/pricing.js` or `config.json` when DeepSeek changes them. There is no UI, no live price sync and no cross-process write lock. The host contract follows DSH 0.3.0-rc.5 (`llm/stream`, `session/event`, `tools.register`, `webServer.register`) and is covered by mock-host tests, not yet by a live DSH regression.

## Test

```sh
node --test test/*.test.mjs
```

MIT
