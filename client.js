/**
 * Browser half of dsh-cost-lite (v0.2).
 *
 * Contributions:
 *   - sidebar.footer.action       today-cost chip (opens the detail dialog)
 *   - shell.overlay               detail dialog: 今日 / 近 7 天, tokens, 按模型,
 *                                 按天趋势, 峰谷状态与倒计时
 *   - conversation.chat.turnTail  per-turn cost line
 *   - conversation.composer.dock  per-session cost entry
 *
 * Data comes only from the Host's read-only routes. React is provided by the
 * Client module loader; no Host package is imported.
 */
window.__ModuleLoader__.load({
  id: 'dsh-cost-lite',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const REPORT = '/dsh-cost-lite/report'
    const TURN = '/dsh-cost-lite/turn'
    const BALANCE = '/dsh-cost-lite/balance'
    const PLATFORM = '/dsh-cost-lite/platform'
    const REFRESH_MS = 30_000
    const OFFICIAL_USAGE_URL = 'https://platform.deepseek.com/usage'

    const CSS = `
.dcl-chip{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;height:32px;margin:0 8px 4px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.24));border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:18px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.dcl-chip:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.dcl-chip:focus-visible{outline:2px solid var(--dsw-alias-border-focus,currentColor);outline-offset:1px}
.dcl-chip[data-state="error"]{color:var(--dsw-alias-state-error-primary,#c0392b)}
.dcl-side{position:relative;flex:1 1 100%;box-sizing:border-box;width:100%;margin:2px 0 6px;padding:11px 12px 10px;display:flex;flex-direction:column;cursor:pointer;border-radius:16px;outline:none;overflow:hidden;isolation:isolate;color:#eef2f8;background:linear-gradient(150deg,rgba(235,238,245,.14) 0%,rgba(210,216,228,.07) 35%,rgba(190,198,214,.045) 65%,rgba(228,232,240,.085) 100%);border:1px solid rgba(240,244,250,.24);box-shadow:0 10px 26px rgba(0,0,0,.38),0 1px 1px rgba(255,255,255,.06),inset 0 1px 0 rgba(255,255,255,.42),inset 0 0 20px rgba(255,255,255,.045);-webkit-backdrop-filter:blur(52px) saturate(135%) brightness(1.19) contrast(1.02);backdrop-filter:blur(52px) saturate(135%) brightness(1.19) contrast(1.02);transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease,background .3s ease}
.dcl-side > *{position:relative;z-index:2}
.dcl-side::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E");background-size:140px 140px;opacity:.24;mix-blend-mode:soft-light}
.dcl-side::after{content:"";position:absolute;inset:0;z-index:1;border-radius:16px;pointer-events:none;background:radial-gradient(125% 95% at 15% -5%,rgba(255,255,255,.17),transparent 46%),linear-gradient(180deg,rgba(255,255,255,.07),transparent 22%);mix-blend-mode:normal;opacity:.7}
.dcl-side:hover{transform:translateY(-1px);border-color:rgba(240,244,250,.32);box-shadow:0 14px 32px rgba(0,0,0,.42),0 1px 1px rgba(255,255,255,.08),inset 0 1px 0 rgba(255,255,255,.5),inset 0 0 22px rgba(255,255,255,.06);background:linear-gradient(150deg,rgba(235,238,245,.17) 0%,rgba(210,216,228,.09) 35%,rgba(190,198,214,.06) 65%,rgba(228,232,240,.1) 100%)}
.dcl-side:focus-visible{outline:2px solid var(--dsw-alias-border-focus,#93c5fd);outline-offset:2px}
.dcl-side-brand{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}
.dcl-brand-left{display:inline-flex;align-items:center;gap:6px;min-width:0}
.dcl-mark{display:inline-flex;align-items:flex-end;justify-content:center;gap:1.5px;box-sizing:border-box;width:20px;height:20px;padding:3.5px 3px 3px;border-radius:6.5px;background:linear-gradient(150deg,#0c2b4f 0%,#0b2440 52%,#0a3a4a 100%);border:1px solid rgba(125,211,252,.25);box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 1px 2px rgba(2,6,23,.4),0 0 10px rgba(56,189,248,.16)}
.dcl-mark i{display:block;flex:none;width:3px;border-radius:1.5px 1.5px 1px 1px}
.dcl-mark i:nth-child(1){height:5.5px;background:linear-gradient(180deg,#a5f3fc,#38bdf8)}
.dcl-mark i:nth-child(2){height:8.5px;background:linear-gradient(180deg,#ddd6fe,#818cf8)}
.dcl-mark i:nth-child(3){height:11.5px;background:linear-gradient(180deg,#99f6e4,#2dd4bf)}
.dcl-brand-text{font-size:10px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;color:rgba(255,255,255,.62);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dcl-pill{display:inline-flex;align-items:center;gap:5px;flex:none;padding:2px 7px;border-radius:999px;font-size:10px;line-height:14px;font-weight:500;color:#93c5fd;background:rgba(96,165,250,.14);border:1px solid rgba(147,197,253,.25);box-shadow:inset 0 1px 0 rgba(255,255,255,.14);transition:background .35s ease,color .35s ease,border-color .35s ease}
.dcl-pill[data-phase="peak"]{color:#fbbf24;background:rgba(245,158,11,.15);border-color:rgba(251,191,36,.3)}
.dcl-pill-dot{width:5px;height:5px;border-radius:50%;background:currentColor;box-shadow:0 0 8px currentColor}
.dcl-side-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:12px;line-height:19px}
.dcl-side-row + .dcl-side-row{margin-top:1px}
.dcl-side-label{color:rgba(226,232,240,.68);font-size:11.5px;letter-spacing:.01em;white-space:nowrap}
.dcl-side-value{color:rgba(248,250,252,.94);font-variant-numeric:tabular-nums;font-weight:500;white-space:nowrap;text-shadow:0 1px 1px rgba(0,0,0,.25)}
.dcl-row-today .dcl-side-label{color:rgba(226,232,240,.86)}
.dcl-row-today .dcl-side-value{color:#ffffff;font-size:17px;line-height:22px;font-weight:650;letter-spacing:-.02em;text-shadow:0 0 14px rgba(125,211,252,.35)}
.dcl-peakbar{position:relative;height:5px;border-radius:999px;margin-top:9px;background:rgba(255,255,255,.12);box-shadow:inset 0 1px 2px rgba(0,0,0,.25);overflow:hidden}
.dcl-peakbar > i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#60a5fa,#818cf8 55%,#22d3ee);box-shadow:0 0 10px rgba(96,165,250,.65);transition:width .5s cubic-bezier(.22,.8,.3,1),background .35s ease,box-shadow .35s ease}
.dcl-side[data-phase="peak"] .dcl-peakbar > i{background:linear-gradient(90deg,#fbbf24,#fb923c);box-shadow:0 0 10px rgba(251,146,60,.6)}
.dcl-side-phase{font-size:10.5px;line-height:15px;color:rgba(191,219,254,.85);margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.01em;transition:color .35s ease}
.dcl-side[data-phase="peak"] .dcl-side-phase{color:rgba(253,230,138,.9)}
.dcl-ext{color:#7dd3fc;text-decoration:none;cursor:pointer;font-weight:500;font-size:11.5px;transition:color .15s ease}
.dcl-ext:hover{color:#bae6fd;text-decoration:underline}
@keyframes dclValIn{0%{opacity:0.25;transform:translateY(4px);filter:blur(3px)}55%{opacity:1}100%{opacity:1;transform:translateY(0);filter:blur(0)}}
.dcl-val-anim{display:inline-block;animation:dclValIn .38s cubic-bezier(.2,.8,.2,1)}
.dcl-animated-number{display:inline-block;font-variant-numeric:tabular-nums}
@media (prefers-reduced-motion:reduce){.dcl-val-anim{animation:none}}
.dcl-alert-card{width:min(540px,100%);padding:22px 22px 18px;overflow:auto}
.dcl-alert-head{display:flex;align-items:center;gap:10px;margin-bottom:6px}
.dcl-alert-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;width:30px;height:30px;border-radius:10px;background:rgba(245,158,11,.16);border:1px solid rgba(251,191,36,.3);color:#fbbf24;font-size:17px;font-weight:700}
.dcl-alert-title{margin:0;font-size:17px;line-height:24px;font-weight:650;color:#f8fafc}
.dcl-alert-sub{margin:0 0 12px;font-size:12px;line-height:18px;color:rgba(148,163,184,.85)}
.dcl-warning-list{display:flex;flex-direction:column;gap:8px}
.dcl-warning-item{padding:10px 12px;border-radius:12px;border:1px solid rgba(251,191,36,.18);background:rgba(245,158,11,.07)}
.dcl-warning-code{display:inline-block;margin-right:6px;padding:1px 6px;border-radius:6px;background:rgba(251,191,36,.16);font-size:10.5px;line-height:15px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#fcd34d}
.dcl-warning-msg{font-size:12.5px;line-height:19px;color:#f1f5f9}
.dcl-warning-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.dcl-btn{padding:7px 14px;border-radius:10px;font:inherit;font-size:12.5px;line-height:18px;cursor:pointer;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#e2e8f0}
.dcl-btn:hover{background:rgba(255,255,255,.12)}
.dcl-btn-primary{border-color:rgba(125,211,252,.4);background:linear-gradient(180deg,rgba(56,189,248,.28),rgba(99,102,241,.24));color:#fff}
.dcl-btn-primary:hover{background:linear-gradient(180deg,rgba(56,189,248,.4),rgba(99,102,241,.34))}
.dcl-warning-card{border-color:rgba(251,191,36,.2);background:linear-gradient(160deg,rgba(245,158,11,.09),rgba(255,255,255,.02))}
.dcl-overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(4,8,18,.56);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.dcl-card{position:relative;box-sizing:border-box;display:flex;flex-direction:column;width:min(720px,100%);max-height:min(860px,calc(100vh - 48px));overflow:hidden;padding:0;border-radius:24px;border:1px solid rgba(255,255,255,.14);background:linear-gradient(155deg,rgba(30,41,59,.94) 0%,rgba(15,23,42,.96) 45%,rgba(12,34,48,.94) 100%);color:#e2e8f0;box-shadow:0 28px 80px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.18);-webkit-backdrop-filter:blur(30px) saturate(160%);backdrop-filter:blur(30px) saturate(160%)}
.dcl-card::before{content:"";position:absolute;inset:0;border-radius:24px;pointer-events:none;background:radial-gradient(420px 180px at 8% 0%,rgba(99,102,241,.22),transparent 70%),radial-gradient(420px 200px at 100% 100%,rgba(20,184,166,.16),transparent 70%);z-index:0}
.dcl-card > *{position:relative;z-index:1}
.dcl-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:0 22px 16px;scrollbar-gutter:stable}
.dcl-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex:none;padding:20px 22px 0}
.dcl-head-left{display:flex;align-items:center;gap:10px;min-width:0}
.dcl-mark-lg{width:30px;height:30px;padding:5px 4px 4px;gap:2px;border-radius:9px}
.dcl-mark-lg i{width:4.2px;border-radius:2px 2px 1.2px 1.2px}
.dcl-mark-lg i:nth-child(1){height:8px}
.dcl-mark-lg i:nth-child(2){height:12px}
.dcl-mark-lg i:nth-child(3){height:16px}
.dcl-title{margin:0;font-size:17px;line-height:24px;font-weight:650;letter-spacing:.01em;color:#f8fafc}
.dcl-head-sub{font-size:11px;line-height:16px;color:rgba(148,163,184,.9);margin-top:2px}
.dcl-close{flex:none;width:30px;height:30px;border:1px solid rgba(255,255,255,.12);border-radius:10px;background:rgba(255,255,255,.06);color:rgba(226,232,240,.8);font:inherit;font-size:18px;line-height:24px;cursor:pointer;transition:background .15s ease,color .15s ease}
.dcl-close:hover{background:rgba(255,255,255,.14);color:#fff}
.dcl-tabs{display:inline-flex;gap:4px;margin-top:16px;padding:4px;width:max-content;border-radius:12px;background:rgba(15,23,42,.55);border:1px solid rgba(255,255,255,.08);box-shadow:inset 0 1px 2px rgba(0,0,0,.25)}
.dcl-tab{padding:5px 16px;border:0;border-radius:8px;background:transparent;color:rgba(203,213,225,.7);font:inherit;font-size:12.5px;line-height:18px;font-weight:500;cursor:pointer;transition:all .15s ease}
.dcl-tab:hover{color:#fff}
.dcl-tab[data-active="true"]{background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.07));color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 2px 6px rgba(0,0,0,.25)}
.dcl-hero{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px 20px;margin-top:18px}
.dcl-hero-main{min-width:0}
.dcl-amount-row{display:flex;align-items:baseline;gap:8px}
.dcl-amount{font-size:40px;line-height:46px;font-weight:700;letter-spacing:-.035em;font-variant-numeric:tabular-nums;background:linear-gradient(180deg,#ffffff 20%,#bae6fd 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 2px 12px rgba(56,189,248,.25))}
.dcl-currency{font-size:13px;font-weight:600;color:rgba(125,211,252,.9);letter-spacing:.04em}
.dcl-hero-note{font-size:12px;line-height:18px;color:rgba(148,163,184,.92);margin-top:2px}
.dcl-hero-note b{color:#f1f5f9;font-weight:600}
.dcl-peak{display:inline-flex;align-items:center;gap:6px;margin-top:12px;padding:5px 11px;width:max-content;max-width:100%;border:1px solid rgba(125,211,252,.22);border-radius:999px;background:rgba(56,189,248,.08);font-size:11.5px;line-height:16px;color:#bae6fd}
.dcl-peak[data-phase="peak"]{border-color:rgba(251,191,36,.28);background:rgba(245,158,11,.09);color:#fde68a}
.dcl-dot{width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 8px currentColor;flex:none}
.dcl-section{margin-top:14px}
.dcl-card-glass{padding:13px 14px;border-radius:16px;border:1px solid rgba(255,255,255,.09);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.02));box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}
.dcl-h{margin:0 0 8px;font-size:11.5px;line-height:16px;font-weight:600;letter-spacing:.04em;color:rgba(148,163,184,.9)}
.dcl-channels{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
@media (max-width:560px){.dcl-channels{grid-template-columns:1fr}}
.dcl-channel{padding:12px 14px;border-radius:16px;border:1px solid rgba(255,255,255,.09);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.02));box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}
.dcl-channel-head{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;font-weight:600;letter-spacing:.03em;color:rgba(148,163,184,.92)}
.dcl-channel-dot{width:7px;height:7px;border-radius:50%;flex:none}
.dcl-channel-dot.official{background:#38bdf8;box-shadow:0 0 8px rgba(56,189,248,.6)}
.dcl-channel-dot.third{background:#fbbf24;box-shadow:0 0 8px rgba(251,191,36,.5)}
.dcl-channel-amount{margin-top:5px;font-size:22px;line-height:28px;font-weight:700;letter-spacing:-.02em;color:#f8fafc;font-variant-numeric:tabular-nums}
.dcl-channel-meta{margin-top:3px;font-size:11px;line-height:16px;color:rgba(148,163,184,.8)}
.dcl-two{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
.dcl-panel{min-width:0}
@media (max-width:560px){.dcl-two{grid-template-columns:1fr}}
.dcl-chart{margin-top:2px}
.dcl-chart svg{display:block;width:100%;height:auto;overflow:visible}
.dcl-chart-grid{stroke:rgba(255,255,255,.08);stroke-width:1;stroke-dasharray:3 5}
.dcl-chart-label{fill:rgba(148,163,184,.75);font-size:10px;font-family:inherit;font-variant-numeric:tabular-nums}
.dcl-chart-max{font-size:11px;line-height:16px;color:rgba(148,163,184,.8);font-variant-numeric:tabular-nums}
.dcl-donut-wrap{display:flex;align-items:center;gap:14px}
.dcl-donut{position:relative;flex:none;width:118px;height:118px}
.dcl-donut svg{display:block;width:100%;height:100%}
.dcl-donut-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
.dcl-donut-value{font-size:19px;line-height:24px;font-weight:700;color:#f8fafc;font-variant-numeric:tabular-nums}
.dcl-donut-caption{font-size:10px;line-height:14px;color:rgba(148,163,184,.8);margin-top:1px}
.dcl-legend{flex:1;min-width:0;display:flex;flex-direction:column;gap:7px}
.dcl-legend-row{display:grid;grid-template-columns:8px minmax(0,1fr) auto auto;align-items:center;gap:5px;font-size:11px;line-height:16px}
.dcl-legend-dot{width:7px;height:7px;border-radius:2px}
.dcl-legend-name{color:rgba(203,213,225,.85);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dcl-legend-value{color:#f1f5f9;font-variant-numeric:tabular-nums}
.dcl-legend-pct{color:rgba(148,163,184,.8);font-variant-numeric:tabular-nums;min-width:38px;text-align:right}
.dcl-row{padding:8px 0;border-bottom:1px dashed rgba(255,255,255,.08)}
.dcl-row:last-child{border-bottom:0;padding-bottom:0}
.dcl-row-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.dcl-row-name{min-width:0;font-size:12.5px;line-height:18px;font-weight:500;color:#f1f5f9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dcl-row-cost{flex:none;font-size:12.5px;line-height:18px;font-variant-numeric:tabular-nums;color:#e2e8f0}
.dcl-row-meta{margin-top:3px;font-size:11px;line-height:16px;color:rgba(148,163,184,.82)}
.dcl-bar{height:4px;margin-top:6px;border-radius:999px;background:rgba(148,163,184,.14);overflow:hidden}
.dcl-bar > i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#38bdf8,#818cf8);box-shadow:0 0 8px rgba(56,189,248,.35)}
.dcl-foot{margin-top:14px;padding-top:10px;border-top:1px solid rgba(255,255,255,.08);font-size:10.5px;line-height:16px;color:rgba(148,163,184,.72)}
.dcl-link{padding:0;border:0;background:transparent;color:#7dd3fc;font:inherit;text-decoration:none;cursor:pointer}
.dcl-link:hover{color:#bae6fd;text-decoration:underline}
.dcl-err{font-size:12px;line-height:18px;color:#fca5a5}
.dcl-empty{padding:16px 0;font-size:12.5px;line-height:20px;color:rgba(148,163,184,.78)}
.dcl-turn{margin-top:2px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#777);font-variant-numeric:tabular-nums;white-space:nowrap}
.dcl-dock{display:inline-flex;align-items:center;gap:6px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary,#777);font-variant-numeric:tabular-nums;white-space:nowrap}

/* ---------- light theme (DSH light: body without data-ds-dark-theme) ---------- */
body:not([data-ds-dark-theme]) .dcl-side{color:#0f172a;background:linear-gradient(150deg,rgba(255,255,255,.72) 0%,rgba(238,242,248,.5) 35%,rgba(228,234,244,.42) 65%,rgba(248,250,255,.64) 100%);border-color:rgba(15,23,42,.09);box-shadow:0 10px 28px rgba(15,23,42,.12),inset 0 1px 0 rgba(255,255,255,.95),inset 0 0 20px rgba(255,255,255,.35);-webkit-backdrop-filter:blur(46px) saturate(150%) brightness(1.06);backdrop-filter:blur(46px) saturate(150%) brightness(1.06)}
body:not([data-ds-dark-theme]) .dcl-side::before{inset:0;filter:none;opacity:.16;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E");background-size:140px 140px;mix-blend-mode:soft-light}
body:not([data-ds-dark-theme]) .dcl-side::after{background:radial-gradient(125% 95% at 15% -5%,rgba(255,255,255,.45),transparent 46%),linear-gradient(180deg,rgba(255,255,255,.25),transparent 22%);mix-blend-mode:normal;opacity:.6}
body:not([data-ds-dark-theme]) .dcl-side:hover{border-color:rgba(15,23,42,.16);box-shadow:0 14px 34px rgba(15,23,42,.16),inset 0 1px 0 rgba(255,255,255,1),inset 0 0 22px rgba(255,255,255,.42);background:linear-gradient(150deg,rgba(255,255,255,.78) 0%,rgba(240,244,250,.56) 35%,rgba(230,236,246,.48) 65%,rgba(250,252,255,.7) 100%)}
body:not([data-ds-dark-theme]) .dcl-brand-text{color:#475569}
body:not([data-ds-dark-theme]) .dcl-pill{color:#0369a1;background:rgba(14,165,233,.12);border-color:rgba(14,165,233,.22);box-shadow:inset 0 1px 0 rgba(255,255,255,.7)}
body:not([data-ds-dark-theme]) .dcl-pill[data-phase="peak"]{color:#b45309;background:rgba(245,158,11,.14);border-color:rgba(245,158,11,.28)}
body:not([data-ds-dark-theme]) .dcl-side-label{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-side-value{color:#0f172a;text-shadow:none}
body:not([data-ds-dark-theme]) .dcl-row-today .dcl-side-label{color:#334155}
body:not([data-ds-dark-theme]) .dcl-row-today .dcl-side-value{color:#0f172a;text-shadow:0 0 14px rgba(59,130,246,.18)}
body:not([data-ds-dark-theme]) .dcl-peakbar{background:rgba(15,23,42,.09);box-shadow:inset 0 1px 2px rgba(15,23,42,.08)}
body:not([data-ds-dark-theme]) .dcl-peakbar > i{background:linear-gradient(90deg,#3b82f6,#6366f1 55%,#0ea5e9);box-shadow:0 0 8px rgba(59,130,246,.25)}
body:not([data-ds-dark-theme]) .dcl-side[data-phase="peak"] .dcl-peakbar > i{background:linear-gradient(90deg,#f59e0b,#f97316);box-shadow:0 0 8px rgba(249,115,22,.25)}
body:not([data-ds-dark-theme]) .dcl-side-phase{color:#1d4ed8}
body:not([data-ds-dark-theme]) .dcl-side[data-phase="peak"] .dcl-side-phase{color:#b45309}
body:not([data-ds-dark-theme]) .dcl-ext{color:#0369a1}
body:not([data-ds-dark-theme]) .dcl-ext:hover{color:#075985}
body:not([data-ds-dark-theme]) .dcl-overlay{background:rgba(148,163,184,.22)}
body:not([data-ds-dark-theme]) .dcl-card{background:linear-gradient(155deg,rgba(255,255,255,.93) 0%,rgba(248,250,252,.9) 45%,rgba(224,242,254,.84) 100%);color:#0f172a;border-color:rgba(15,23,42,.08);box-shadow:0 28px 80px rgba(15,23,42,.18),inset 0 1px 0 rgba(255,255,255,.96)}
body:not([data-ds-dark-theme]) .dcl-card::before{background:radial-gradient(420px 180px at 8% 0%,rgba(99,102,241,.1),transparent 70%),radial-gradient(420px 200px at 100% 100%,rgba(20,184,166,.1),transparent 70%)}
body:not([data-ds-dark-theme]) .dcl-title{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-head-sub{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-close{background:rgba(15,23,42,.05);border-color:rgba(15,23,42,.08);color:#475569}
body:not([data-ds-dark-theme]) .dcl-close:hover{background:rgba(15,23,42,.1);color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-tabs{background:rgba(241,245,249,.85);border-color:rgba(15,23,42,.06);box-shadow:inset 0 1px 2px rgba(15,23,42,.06)}
body:not([data-ds-dark-theme]) .dcl-tab{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-tab:hover{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-tab[data-active="true"]{background:#ffffff;color:#0f172a;box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 1px 3px rgba(15,23,42,.14)}
body:not([data-ds-dark-theme]) .dcl-amount{background:linear-gradient(180deg,#0f172a 20%,#0369a1 100%);-webkit-background-clip:text;background-clip:text;filter:drop-shadow(0 2px 12px rgba(2,132,199,.16))}
body:not([data-ds-dark-theme]) .dcl-currency{color:#0369a1}
body:not([data-ds-dark-theme]) .dcl-hero-note{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-hero-note b{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-peak{background:rgba(14,165,233,.08);border-color:rgba(14,165,233,.2);color:#0369a1}
body:not([data-ds-dark-theme]) .dcl-peak[data-phase="peak"]{background:rgba(245,158,11,.1);border-color:rgba(245,158,11,.26);color:#b45309}
body:not([data-ds-dark-theme]) .dcl-card-glass{background:linear-gradient(160deg,rgba(255,255,255,.72),rgba(248,250,252,.48));border-color:rgba(15,23,42,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 1px 2px rgba(15,23,42,.04)}
body:not([data-ds-dark-theme]) .dcl-h{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-chart-grid{stroke:rgba(15,23,42,.08)}
body:not([data-ds-dark-theme]) .dcl-chart-label{fill:#64748b}
body:not([data-ds-dark-theme]) .dcl-chart-max{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-donut-value{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-donut-caption{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-legend-name{color:#334155}
body:not([data-ds-dark-theme]) .dcl-legend-value{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-legend-pct{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-row{border-bottom-color:rgba(15,23,42,.08)}
body:not([data-ds-dark-theme]) .dcl-row-name{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-row-cost{color:#334155}
body:not([data-ds-dark-theme]) .dcl-row-meta{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-bar{background:rgba(15,23,42,.08)}
body:not([data-ds-dark-theme]) .dcl-link{color:#0369a1}
body:not([data-ds-dark-theme]) .dcl-link:hover{color:#075985}
body:not([data-ds-dark-theme]) .dcl-foot{border-top-color:rgba(15,23,42,.08);color:#64748b}
body:not([data-ds-dark-theme]) .dcl-empty{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-err{color:#b91c1c}

body:not([data-ds-dark-theme]) .dcl-alert-title{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-alert-sub{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-alert-icon{background:rgba(245,158,11,.14);border-color:rgba(180,83,9,.22);color:#b45309}
body:not([data-ds-dark-theme]) .dcl-warning-item{background:rgba(245,158,11,.08);border-color:rgba(180,83,9,.2)}
body:not([data-ds-dark-theme]) .dcl-warning-code{background:rgba(245,158,11,.16);color:#b45309}
body:not([data-ds-dark-theme]) .dcl-warning-msg{color:#78350f}
body:not([data-ds-dark-theme]) .dcl-btn{background:rgba(15,23,42,.05);border-color:rgba(15,23,42,.1);color:#334155}
body:not([data-ds-dark-theme]) .dcl-btn:hover{background:rgba(15,23,42,.1)}
body:not([data-ds-dark-theme]) .dcl-btn-primary{background:#0284c7;border-color:#0284c7;color:#fff}
body:not([data-ds-dark-theme]) .dcl-btn-primary:hover{background:#0369a1}
body:not([data-ds-dark-theme]) .dcl-warning-card{border-color:rgba(180,83,9,.2);background:linear-gradient(160deg,rgba(245,158,11,.1),rgba(255,255,255,.4))}

body:not([data-ds-dark-theme]) .dcl-channel{background:linear-gradient(160deg,rgba(255,255,255,.72),rgba(248,250,252,.48));border-color:rgba(15,23,42,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 1px 2px rgba(15,23,42,.04)}
body:not([data-ds-dark-theme]) .dcl-channel-head{color:#64748b}
body:not([data-ds-dark-theme]) .dcl-channel-amount{color:#0f172a}
body:not([data-ds-dark-theme]) .dcl-channel-meta{color:#64748b}

`

    function formatCny(value) {
      const n = Number(value)
      if (!Number.isFinite(n) || n <= 0) return '¥0.0000'
      return `¥${n.toFixed(n < 0.0001 ? 8 : 4)}`
    }

    function formatInt(value) {
      const n = Number(value)
      return Number.isFinite(n) && n > 0 ? Math.round(n).toLocaleString('en-US') : '0'
    }

    function bucketTotal(bucket) {
      return (Number(bucket && bucket.costCny) || 0) + (Number(bucket && bucket.equivalentCny) || 0)
    }

    function AnimatedMoney({ value, format, className }) {
      const target = Number.isFinite(Number(value)) ? Number(value) : 0
      const [display, setDisplay] = React.useState(target)
      const currentRef = React.useRef(target)
      const rafRef = React.useRef(null)
      React.useEffect(() => {
        const from = currentRef.current
        const to = target
        if (from === to) return
        if (typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
          currentRef.current = to
          setDisplay(to)
          return
        }
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
        const startedAt = performance.now()
        const duration = 600
        const tick = now => {
          const t = Math.min(1, Math.max(0, (now - startedAt) / duration))
          const eased = 1 - Math.pow(1 - t, 3)
          const next = from + (to - from) * eased
          currentRef.current = next
          setDisplay(next)
          if (t < 1) rafRef.current = requestAnimationFrame(tick)
          else {
            currentRef.current = to
            setDisplay(to)
            rafRef.current = null
          }
        }
        rafRef.current = requestAnimationFrame(tick)
        return () => {
          if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
        }
      }, [target])
      const shown = Number.isFinite(display) ? display : target
      return h('span', { className }, format(shown))
    }

    function formatDuration(minutes) {
      const total = Math.max(0, Math.round(minutes))
      if (total < 1) return '不到 1 分钟'
      if (total < 60) return `${total} 分钟`
      const hours = Math.floor(total / 60)
      const rest = total % 60
      return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`
    }

    function formatBalance(balance) {
      if (!balance || !Number.isFinite(Number(balance.totalBalance))) return '—'
      const currency = String(balance.currency || '').toUpperCase()
      const sign = currency === 'USD' ? '$' : currency === 'CNY' ? '¥' : ''
      return `${sign}${Number(balance.totalBalance).toFixed(2)}${sign ? '' : ` ${currency}`}`
    }

    function turnNumberOf(props) {
      const t = props && props.turn
      if (typeof t === 'number' && Number.isFinite(t)) return t
      if (t && typeof t === 'object') {
        const candidates = [t.turn, t.number, t.data && t.data.turn, t.start && t.start.data && t.start.data.turn, t.start && t.start.turn]
        for (const c of candidates) if (Number.isSafeInteger(c)) return c
      }
      if (props && Number.isSafeInteger(props.turnNumber)) return props.turnNumber
      return null
    }

    return {
      inject: ['slots'],

      apply(ctx) {
        let disposed = false
        let styleElement = null
        let timer = null
        let balanceTimer = null
        let platformTimer = null
        let pollSeconds = { reportSeconds: 30, balanceSeconds: 120, platformSeconds: 300 }
        const inFlight = new Set()
        const listeners = new Set()
        let state = {
          open: false,
          period: 'today',
          reports: {
            today: { status: 'idle', value: null, error: '' },
            '7d': { status: 'idle', value: null, error: '' },
            total: { status: 'idle', value: null, error: '' },
          },
          turns: {},
          sessions: {},
          balance: { status: 'idle', value: null, error: '' },
          platform: { status: 'idle', value: null, error: '' },
        }

        let dismissedWarningSignature = ''
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            dismissedWarningSignature = window.localStorage.getItem('dsh-cost-lite.warnings-dismissed') || ''
          }
        } catch {}
        const todayWarnings = () => {
          const value = state.reports.today && state.reports.today.value
          return value && Array.isArray(value.warnings) ? value.warnings : []
        }
        const warningsSignature = list => list.map(w => `${w.code}:${w.message}`).join('|')
        const dismissWarnings = signature => {
          dismissedWarningSignature = signature
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.setItem('dsh-cost-lite.warnings-dismissed', signature)
            }
          } catch {}
          emit()
        }

        const emit = () => {
          for (const listener of [...listeners]) {
            try { listener() } catch {}
          }
        }
        const setState = patch => { state = { ...state, ...patch }; emit() }
        const subscribe = listener => { listeners.add(listener); return () => { listeners.delete(listener) } }
        const getSnapshot = () => state

        async function fetchJson(url) {
          const response = await fetch(url, { headers: { accept: 'application/json' } })
          let body = null
          try { body = await response.json() } catch {}
          if (!response.ok || !body || body.ok !== true) {
            throw new Error(body && typeof body.error === 'string' ? body.error : `HTTP ${response.status}`)
          }
          return body
        }

        function normalizeClientPoll(raw) {
          const p = raw && typeof raw === 'object' ? raw : {}
          const clamp = (value, min, max, fallback) => {
            const n = Number(value)
            if (!Number.isFinite(n)) return fallback
            return Math.min(max, Math.max(min, Math.round(n)))
          }
          return {
            reportSeconds: clamp(p.reportSeconds, 10, 3600, 30),
            balanceSeconds: clamp(p.balanceSeconds, 30, 3600, 120),
            platformSeconds: clamp(p.platformSeconds, 60, 3600, 300),
          }
        }

        function clearTimers() {
          if (timer !== null) { clearInterval(timer); timer = null }
          if (balanceTimer !== null) { clearInterval(balanceTimer); balanceTimer = null }
          if (platformTimer !== null) { clearInterval(platformTimer); platformTimer = null }
        }

        function scheduleTimers() {
          if (disposed) return
          clearTimers()
          timer = setInterval(() => {
            if (disposed) return
            loadReport('today', true)
            if (state.reports['7d'].status === 'ready') loadReport('7d', true)
            if (state.reports.total.status === 'ready') loadReport('total', true)
            for (const id of Object.keys(state.sessions)) loadSession(id, true)
          }, pollSeconds.reportSeconds * 1000)
          balanceTimer = setInterval(() => { if (!disposed) loadBalance(false) }, pollSeconds.balanceSeconds * 1000)
          platformTimer = setInterval(() => { if (!disposed) loadPlatform(false) }, pollSeconds.platformSeconds * 1000)
          for (const handle of [timer, balanceTimer, platformTimer]) {
            if (handle && typeof handle.unref === 'function') handle.unref()
          }
        }

        function applyPollSettings(raw) {
          if (!raw) return
          const next = normalizeClientPoll(raw)
          if (JSON.stringify(next) === JSON.stringify(pollSeconds)) return
          pollSeconds = next
          scheduleTimers()
        }

        function loadReport(period, force = false) {
          const key = `report:${period}`
          if (disposed || inFlight.has(key)) return
          const prev = state.reports[period]
          if (!force && prev && (prev.status === 'ready' || prev.status === 'loading')) return
          inFlight.add(key)
          const keep = prev && prev.value ? prev.value : null
          setState({ reports: { ...state.reports, [period]: { status: keep ? 'ready' : 'loading', value: keep, error: '' } } })
          fetchJson(`${REPORT}?period=${encodeURIComponent(period)}`).then(value => {
            inFlight.delete(key)
            if (disposed) return
            if (value && value.poll) applyPollSettings(value.poll)
            setState({ reports: { ...state.reports, [period]: { status: 'ready', value, error: '' } } })
          }).catch(error => {
            inFlight.delete(key)
            if (disposed) return
            setState({ reports: { ...state.reports, [period]: { status: 'error', value: keep, error: String((error && error.message) || error) } } })
          })
        }

        function loadTurn(sessionId, turn, force = false) {
          const key = `${sessionId}|${turn}`
          const flight = `turn:${key}`
          if (disposed || inFlight.has(flight)) return
          const prev = state.turns[key]
          if (!force && prev && (prev.status === 'ready' || prev.status === 'loading')) return
          inFlight.add(flight)
          setState({ turns: { ...state.turns, [key]: { status: prev && prev.value ? 'ready' : 'loading', value: prev && prev.value ? prev.value : null, error: '' } } })
          fetchJson(`${TURN}?sessionId=${encodeURIComponent(sessionId)}&turn=${encodeURIComponent(String(turn))}`).then(value => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ turns: { ...state.turns, [key]: { status: 'ready', value, error: '' } } })
          }).catch(error => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ turns: { ...state.turns, [key]: { status: 'error', value: prev && prev.value ? prev.value : null, error: String((error && error.message) || error) } } })
          })
        }

        function loadSession(sessionId, force = false) {
          const flight = `session:${sessionId}`
          if (disposed || inFlight.has(flight)) return
          const prev = state.sessions[sessionId]
          if (!force && prev && (prev.status === 'ready' || prev.status === 'loading')) return
          inFlight.add(flight)
          setState({ sessions: { ...state.sessions, [sessionId]: { status: prev && prev.value ? 'ready' : 'loading', value: prev && prev.value ? prev.value : null, error: '' } } })
          fetchJson(`${REPORT}?period=total&sessionId=${encodeURIComponent(sessionId)}`).then(value => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ sessions: { ...state.sessions, [sessionId]: { status: 'ready', value, error: '', at: Date.now() } } })
          }).catch(error => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ sessions: { ...state.sessions, [sessionId]: { status: 'error', value: prev && prev.value ? prev.value : null, error: String((error && error.message) || error) } } })
          })
        }

        function loadBalance(force = false) {
          const flight = 'balance'
          if (disposed || inFlight.has(flight)) return
          const prev = state.balance
          if (!force && prev && (prev.status === 'ready' || prev.status === 'loading')) return
          inFlight.add(flight)
          setState({ balance: { status: prev && prev.value ? 'ready' : 'loading', value: prev && prev.value ? prev.value : null, error: '' } })
          fetchJson(`${BALANCE}?refresh=${force ? '1' : '0'}`).then(value => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ balance: { status: 'ready', value, error: '' } })
          }).catch(error => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ balance: { status: 'error', value: prev && prev.value ? prev.value : null, error: String((error && error.message) || error) } })
          })
        }

        function loadPlatform(force = false) {
          const flight = 'platform'
          if (disposed || inFlight.has(flight)) return
          const prev = state.platform
          if (!force && prev && (prev.status === 'ready' || prev.status === 'loading')) return
          inFlight.add(flight)
          setState({ platform: { status: prev && prev.value ? 'ready' : 'loading', value: prev && prev.value ? prev.value : null, error: '' } })
          fetchJson(`${PLATFORM}?refresh=${force ? '1' : '0'}`).then(value => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ platform: { status: 'ready', value, error: '' } })
          }).catch(error => {
            inFlight.delete(flight)
            if (disposed) return
            setState({ platform: { status: 'error', value: prev && prev.value ? prev.value : null, error: String((error && error.message) || error) } })
          })
        }

        /* ---------------- lifecycle ---------------- */
        ctx.effect(() => {
          if (typeof document !== 'undefined' && document.head) {
            styleElement = document.createElement('style')
            styleElement.textContent = CSS
            document.head.appendChild(styleElement)
          }
          return () => {
            disposed = true
            clearTimers()
            if (styleElement) { try { styleElement.remove() } catch {} styleElement = null }
            listeners.clear()
            inFlight.clear()
          }
        }, 'dsh-cost-lite: styles and lifecycle')

        ctx.effect(() => {
          const onKeyDown = event => {
            if (event.key === 'Escape' && state.open) setState({ open: false })
          }
          if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('keydown', onKeyDown)
          }
          scheduleTimers()
          return () => {
            if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
              window.removeEventListener('keydown', onKeyDown)
            }
            clearTimers()
          }
        }, 'dsh-cost-lite: refresh timer')

        /* ---------------- components ---------------- */
        const SidebarCostCard = () => {
          const snap = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
          loadReport('today')
          loadBalance()
          loadPlatform()
          const rec = snap.reports.today
          const value = rec.value
          const phase = value && value.peak && value.peak.enabled === true ? value.peak : null
          const todayText = value ? formatCny(bucketTotal(value)) : rec.status === 'error' ? '读取失败' : '…'
          const balRec = snap.balance
          const bal = balRec && balRec.value ? balRec.value.balance : null
          const balanceText = bal ? formatBalance(bal) : balRec && balRec.status === 'error' ? '—' : '…'
          const platRec = snap.platform
          const plat = platRec && platRec.value ? platRec.value.platform : null
          const officialText = plat ? formatCny(plat.costCny) : platRec && platRec.status === 'error' ? '—' : '…'
          let phaseText = ''
          let barPct = 100
          if (phase) {
            if (phase.prevChangeAt && phase.nextChangeAt && phase.nextChangeAt > phase.prevChangeAt && value.generatedAt) {
              const nowMs = Date.parse(value.generatedAt)
              barPct = Math.max(0, Math.min(100, (nowMs - phase.prevChangeAt) / (phase.nextChangeAt - phase.prevChangeAt) * 100))
            }
            const parts = []
            if (phase.weekend) parts.push('周末全天平价')
            else if (phase.holiday) parts.push('节假日全天平价')
            if (phase.nextChangeAt && value.generatedAt) {
              const minutes = (phase.nextChangeAt - Date.parse(value.generatedAt)) / 60000
              parts.push(`${formatDuration(minutes)}后${phase.nextPhase === 'peak' ? '进入高峰' : '回到平价'}`)
            }
            phaseText = parts.length ? parts.join(' · ') : (phase.phase === 'peak' ? '高峰时段' : '平价时段')
          }
          const title = value
            ? `dsh-cost-lite 今日：${value.calls} 次调用，估算 ${formatCny(bucketTotal(value))}（CNY）。点击查看明细；仅统计本机 DSH 账本。`
            : 'dsh-cost-lite：点击查看今日费用明细'
          const open = () => { setState({ open: true }); loadReport(state.period) }
          return h('div', {
            className: 'dcl-side',
            role: 'button',
            tabIndex: 0,
            'data-phase': phase ? phase.phase : 'none',
            'aria-label': title,
            title,
            onClick: open,
            onKeyDown: event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open() }
            },
          },
          phase ? h('div', { className: 'dcl-side-brand' },
            h('span', { className: 'dcl-brand-left' },
              h('span', { className: 'dcl-mark', 'aria-hidden': true }, h('i'), h('i'), h('i')),
              h('span', { className: 'dcl-brand-text' }, 'Cost Lite')),
            h('span', { className: 'dcl-pill', 'data-phase': phase.phase },
              h('span', { className: 'dcl-pill-dot' }),
              phase.phase === 'peak' ? '高峰' : '平价')) : null,
          h('div', { className: 'dcl-side-row' },
            h('span', { className: 'dcl-side-label' }, '余额'),
            h('span', { className: 'dcl-side-value' }, bal
              ? h(AnimatedMoney, { value: Number(bal.totalBalance), format: n => formatBalance({ currency: bal.currency, totalBalance: n }), className: 'dcl-animated-number' })
              : balanceText)),
          h('div', { className: 'dcl-side-row dcl-row-today' },
            h('span', { className: 'dcl-side-label' }, '本机今日'),
            h('span', { className: 'dcl-side-value' }, value
              ? h(AnimatedMoney, { value: bucketTotal(value), format: formatCny, className: 'dcl-animated-number' })
              : todayText)),
          h('div', { className: 'dcl-side-row' },
            h('span', { className: 'dcl-side-label' }, '官方今日'),
            h('a', {
              className: 'dcl-side-value dcl-ext',
              href: OFFICIAL_USAGE_URL,
              target: '_blank',
              rel: 'noopener noreferrer',
              title: '打开 DeepSeek 官方用量信息页面',
              onClick: event => { event.stopPropagation() },
            }, plat
              ? h('span', null, h(AnimatedMoney, { value: Number(plat.costCny), format: formatCny, className: 'dcl-animated-number' }), ' ↗')
              : `${officialText} ↗`)),
          phase ? h('div', { className: 'dcl-peakbar', 'aria-hidden': true }, h('i', { style: { width: `${barPct.toFixed(1)}%` } })) : null,
          phase ? h('div', { className: 'dcl-side-phase' }, phaseText) : null)
        }

        const peakText = peak => {
          if (!peak || peak.enabled !== true) return null
          let phaseText = peak.phase === 'peak' ? '高峰' : '平价'
          if (peak.weekend) phaseText += ' · 周末全天平价'
          else if (peak.holiday) phaseText += ' · 节假日全天平价'
          return phaseText
        }

        const costRows = data => {
          const entries = Object.entries((data && data.byModel) || {})
          if (!entries.length) return [h('div', { className: 'dcl-empty', key: 'empty' }, '该周期没有按模型的记录。')]
          const total = bucketTotal(data)
          return entries.slice(0, 8).map(([name, row], index) => {
            const rowTotal = bucketTotal(row)
            const share = total > 0 ? Math.max(0, Math.min(100, rowTotal / total * 100)) : 0
            const unpriced = row.unpricedCalls ? ` · 未定价 ${row.unpricedCalls} 次` : ''
            const eqNote = Number(row.equivalentCny) > 0 ? ' · 含订阅等值' : ''
            return h('div', { className: 'dcl-row', key: `${name}:${index}` },
              h('div', { className: 'dcl-row-head' },
                h('span', { className: 'dcl-row-name', title: name }, name),
                h('span', { className: 'dcl-row-cost' }, `${formatCny(rowTotal)} · ${row.calls} 次`)),
              h('div', { className: 'dcl-row-meta' }, `输入 ${formatInt(row.usage && row.usage.input)} · 缓存读 ${formatInt(row.usage && row.usage.cacheRead)} · 输出 ${formatInt(row.usage && row.usage.output)}${unpriced}${eqNote}`),
              h('div', { className: 'dcl-bar' }, h('i', { style: { width: `${share.toFixed(1)}%` } })))
          })
        }

        function niceMax(value) {
          const v = Number(value) || 0
          if (v <= 0) return 1
          const exp = Math.floor(Math.log10(v))
          const f = v / Math.pow(10, exp)
          const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
          return nf * Math.pow(10, exp)
        }

        function eachDay(fromDay, toDay) {
          const out = []
          if (!fromDay || !toDay) return out
          const t = new Date(`${fromDay}T00:00:00Z`)
          const end = new Date(`${toDay}T00:00:00Z`)
          if (!Number.isFinite(t.getTime()) || !Number.isFinite(end.getTime())) return out
          while (t <= end && out.length < 370) {
            out.push(t.toISOString().slice(0, 10))
            t.setUTCDate(t.getUTCDate() + 1)
          }
          return out
        }

        function labelIndices(n, maxLabels = 7) {
          if (n <= 0) return []
          if (n <= maxLabels) return Array.from({ length: n }, (_, i) => i)
          const out = []
          const step = Math.ceil((n - 1) / (maxLabels - 1))
          for (let i = 0; i < n; i += step) out.push(i)
          if (out[out.length - 1] !== n - 1) out.push(n - 1)
          return out
        }

        function buildChartModel(data, period) {
          if (!data) return null
          if (period === 'today') {
            const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
            const byHour = data.byHour || {}
            const values = hours.map(hour => bucketTotal(byHour[hour]))
            if (!values.some(v => v > 0)) return null
            return {
              kind: 'area',
              title: '费用趋势 · 今日按小时',
              labels: hours.map(h => `${h}:00`),
              values,
              titles: hours.map((h, i) => `${h}:00 · ${formatCny(values[i])} · ${byHour[h] ? byHour[h].calls : 0} 次`),
              xLabelIdx: [0, 6, 12, 18, 23],
            }
          }
          const byDay = data.byDay || {}
          let days = []
          if (data.range && data.range.fromDay && data.range.toDay) days = eachDay(data.range.fromDay, data.range.toDay)
          if (days.length === 0) days = Object.keys(byDay).sort()
          if (days.length === 0) return null
          if (days.length > 60) days = days.slice(-60)
          const values = days.map(d => bucketTotal(byDay[d]))
          if (!values.some(v => v > 0)) return null
          return {
            kind: 'bars',
            title: period === '7d' ? '按天趋势 · 近 7 天' : '按天趋势 · 全部',
            labels: days,
            values,
            titles: days.map((d, i) => `${d} · ${formatCny(values[i])} · ${byDay[d] ? byDay[d].calls : 0} 次`),
            xLabelIdx: labelIndices(days.length, 7),
          }
        }

        function renderChart(model) {
          if (!model) return h('div', { className: 'dcl-empty' }, '该周期暂无费用数据')
          const W = 520
          const H = 176
          const padL = 8
          const padR = 8
          const padT = 16
          const padB = 24
          const plotW = W - padL - padR
          const plotH = H - padT - padB
          const n = model.values.length
          const max = niceMax(Math.max(...model.values))
          const yOf = v => padT + plotH - (v / max) * plotH
          const grid = [0, 0.5, 1].map(k => h('line', {
            key: `grid${k}`, x1: padL, x2: W - padR, y1: padT + plotH - plotH * k, y2: padT + plotH - plotH * k, className: 'dcl-chart-grid',
          }))
          const marks = []
          if (model.kind === 'area') {
            const step = n > 1 ? plotW / (n - 1) : 0
            const xOf = i => padL + (n > 1 ? i * step : plotW / 2)
            const pts = model.values.map((v, i) => [xOf(i), yOf(v)])
            const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ')
            const area = `${line} L${pts[n - 1][0].toFixed(1)} ${padT + plotH} L${pts[0][0].toFixed(1)} ${padT + plotH} Z`
            marks.push(h('path', { key: 'area', d: area, fill: 'url(#dclChartFill)' }))
            marks.push(h('path', { key: 'line', d: line, fill: 'none', stroke: 'url(#dclChartStroke)', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))
            model.values.forEach((v, i) => {
              if (v > 0) marks.push(h('g', { key: `pt${i}` }, h('title', null, model.titles[i]), h('circle', { cx: pts[i][0], cy: pts[i][1], r: 3.1, fill: '#0b1220', stroke: '#7dd3fc', strokeWidth: 2 })))
            })
          } else {
            const bw = Math.min(26, Math.max(3, (plotW / n) * 0.48))
            model.values.forEach((v, i) => {
              const cx = padL + (i + 0.5) * plotW / n
              const yy = yOf(v)
              const barH = v > 0 ? Math.max(3, padT + plotH - yy) : 1.5
              marks.push(h('g', { key: `bar${i}` }, h('title', null, model.titles[i]),
                h('rect', { x: cx - bw / 2, y: v > 0 ? yy : padT + plotH - 1.5, width: bw, height: barH, rx: Math.min(4, bw / 2), fill: v > 0 ? 'url(#dclChartBars)' : 'rgba(148,163,184,.22)' })))
            })
          }
          const xLabels = model.xLabelIdx.filter(i => i >= 0 && i < n).map(i => {
            const pos = model.kind === 'area' ? padL + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2) : padL + ((i + 0.5) / n) * plotW
            const anchor = model.kind === 'area' ? (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') : 'middle'
            const text = model.kind === 'area' ? model.labels[i] : model.labels[i].slice(5)
            return h('text', { key: `xl${i}`, x: pos, y: H - 7, textAnchor: anchor, className: 'dcl-chart-label' }, text)
          })
          return h('div', { className: 'dcl-chart' },
            h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': model.title },
              h('defs', null,
                h('linearGradient', { id: 'dclChartFill', x1: '0', y1: '0', x2: '0', y2: '1' },
                  h('stop', { offset: '0', stopColor: '#60a5fa', stopOpacity: '0.46' }),
                  h('stop', { offset: '1', stopColor: '#60a5fa', stopOpacity: '0.02' })),
                h('linearGradient', { id: 'dclChartStroke', x1: '0', y1: '0', x2: '1', y2: '0' },
                  h('stop', { offset: '0', stopColor: '#60a5fa' }),
                  h('stop', { offset: '0.5', stopColor: '#818cf8' }),
                  h('stop', { offset: '1', stopColor: '#22d3ee' })),
                h('linearGradient', { id: 'dclChartBars', x1: '0', y1: '0', x2: '0', y2: '1' },
                  h('stop', { offset: '0', stopColor: '#38bdf8' }),
                  h('stop', { offset: '1', stopColor: '#6366f1', stopOpacity: '0.78' }))),
              ...grid, ...marks, ...xLabels))
        }

        function renderDonut(data) {
          const u = (data && data.usage) || {}
          const parts = [
            { key: 'cacheRead', label: '缓存读取', value: Number(u.cacheRead) || 0, color: '#38bdf8' },
            { key: 'input', label: '未缓存输入', value: Number(u.input) || 0, color: '#818cf8' },
            { key: 'output', label: '输出', value: Number(u.output) || 0, color: '#34d399' },
            { key: 'cacheWrite', label: '缓存写入', value: Number(u.cacheWrite) || 0, color: '#fbbf24' },
          ].filter(p => p.value > 0)
          const total = parts.reduce((acc, p) => acc + p.value, 0)
          const totalIn = (Number(u.input) || 0) + (Number(u.cacheRead) || 0) + (Number(u.cacheWrite) || 0)
          const hitRate = totalIn > 0 ? `${((Number(u.cacheRead) || 0) / totalIn * 100).toFixed(1)}%` : '—'
          const R = 42
          const C = 2 * Math.PI * R
          let offset = 0
          const segs = parts.map(p => {
            const len = total > 0 ? (p.value / total) * C : 0
            const seg = h('circle', {
              key: p.key, cx: 60, cy: 60, r: R, fill: 'none', stroke: p.color, strokeWidth: 12,
              strokeDasharray: `${Math.max(0, len - 2)} ${C - Math.max(0, len - 2)}`,
              strokeDashoffset: -offset, transform: 'rotate(-90 60 60)',
            })
            offset += len
            return seg
          })
          return h('div', { className: 'dcl-donut-wrap' },
            h('div', { className: 'dcl-donut' },
              h('svg', { viewBox: '0 0 120 120', role: 'img', 'aria-label': 'Token 构成' },
                h('circle', { cx: 60, cy: 60, r: R, fill: 'none', stroke: 'rgba(148,163,184,.15)', strokeWidth: 12 }),
                ...segs),
              h('div', { className: 'dcl-donut-center' },
                h('div', { className: 'dcl-donut-value' }, hitRate),
                h('div', { className: 'dcl-donut-caption' }, '缓存命中率'))),
            h('div', { className: 'dcl-legend' }, parts.map(p => h('div', { className: 'dcl-legend-row', key: p.key },
              h('span', { className: 'dcl-legend-dot', style: { background: p.color } }),
              h('span', { className: 'dcl-legend-name' }, p.label),
              h('span', { className: 'dcl-legend-value' }, formatInt(p.value)),
              h('span', { className: 'dcl-legend-pct' }, total > 0 ? `${(p.value / total * 100).toFixed(1)}%` : '0%')))))
        }

        const CostDialog = () => {
          const snap = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
          if (!snap.open) {
            const warnings = todayWarnings()
            const signature = warningsSignature(warnings)
            if (warnings.length > 0 && signature !== dismissedWarningSignature) {
              const closeAlert = () => dismissWarnings(signature)
              const openDetails = () => {
                dismissWarnings(signature)
                setState({ open: true })
                loadReport(state.period)
              }
              return h('div', {
                className: 'dcl-overlay', key: 'dcl-alert-overlay',
                onMouseDown: event => { if (event.target === event.currentTarget) closeAlert() },
              }, h('div', { className: 'dcl-card dcl-alert-card', role: 'alertdialog', 'aria-modal': true, 'aria-label': '计费口径提醒' },
                h('div', { className: 'dcl-alert-head' },
                  h('span', { className: 'dcl-alert-icon', 'aria-hidden': true }, '!'),
                  h('h2', { className: 'dcl-alert-title' }, '计费口径提醒')),
                h('p', { className: 'dcl-alert-sub' }, '检测到第三方渠道的价格或峰谷规则与 DeepSeek 官方不一致：'),
                h('div', { className: 'dcl-warning-list' }, warnings.map((w, i) => h('div', { className: 'dcl-warning-item', key: i },
                  h('div', { className: 'dcl-warning-msg' },
                    h('span', { className: 'dcl-warning-code' }, w.code),
                    w.message,
                    w.count > 1 ? `（${w.count} 次调用）` : '')))),
                h('div', { className: 'dcl-warning-actions' },
                  h('button', { type: 'button', className: 'dcl-btn', onClick: closeAlert }, '知道了'),
                  h('button', { type: 'button', className: 'dcl-btn dcl-btn-primary', onClick: openDetails }, '查看费用明细'))))
            }
            return null
          }
          loadPlatform()
          const period = snap.period
          if (snap.reports[period] && snap.reports[period].status === 'idle') loadReport(period)
          const rec = snap.reports[period] || { status: 'loading', value: null, error: '' }
          const data = rec.value
          const close = () => setState({ open: false })
          const children = []

          const header = h('div', { className: 'dcl-head', key: 'head' },
            h('div', { className: 'dcl-head-left' },
              h('span', { className: 'dcl-mark dcl-mark-lg', 'aria-hidden': true }, h('i'), h('i'), h('i')),
              h('div', null,
                h('h2', { className: 'dcl-title' }, 'DSH Cost Lite · 费用账本'),
                h('div', { className: 'dcl-head-sub' }, '本机 DSH 账本估算 · 官方平台对账'))),
            h('button', { type: 'button', className: 'dcl-close', onClick: close, 'aria-label': '关闭', title: '关闭' }, '×'))

          children.push(h('div', { className: 'dcl-tabs', key: 'tabs', role: 'tablist' },
            [['today', '今日'], ['7d', '近 7 天'], ['total', '全部']].map(([p, text]) => h('button', {
              key: p, type: 'button', role: 'tab', className: 'dcl-tab', 'data-active': period === p ? 'true' : 'false',
              'aria-selected': period === p ? 'true' : 'false',
              onClick: () => { setState({ period: p }); loadReport(p) },
            }, text))))

          if (!data) {
            children.push(h('div', { className: 'dcl-empty', key: 'state' }, rec.status === 'error' ? `读取失败：${rec.error}` : '正在读取账本…'))
          } else {
            const unpriced = Number(data.unpricedCalls) || 0
            const eq = Number(data.equivalentCny) || 0
            const heroNote = eq > 0
              ? `按量 ${formatCny(data.costCny)} + 订阅等值 ${formatCny(eq)}（API 等值，非实付） · 不等于官方账单 · 调用 `
              : '估算费用 · 不等于官方账单 · 调用 '
            children.push(h('div', { className: 'dcl-hero', key: 'hero' },
              h('div', { className: 'dcl-hero-main' },
                h('div', { className: 'dcl-amount-row' },
                  h(AnimatedMoney, { value: bucketTotal(data), format: formatCny, className: 'dcl-amount dcl-animated-number' }),
                  h('span', { className: 'dcl-currency' }, 'CNY')),
                h('div', { className: 'dcl-hero-note' }, heroNote, h('b', null, formatInt(data.calls)), ' 次', unpriced ? ` · 未定价 ${unpriced} 次` : ''))))

            const pText = peakText(data.peak)
            if (pText) {
              let suffix = ''
              if (data.peak.nextChangeAt && data.generatedAt) {
                const minutes = Math.max(0, Math.round((data.peak.nextChangeAt - Date.parse(data.generatedAt)) / 60000))
                suffix = ` · 约 ${minutes} 分钟后${data.peak.nextPhase === 'peak' ? '进入高峰' : '回到平价'}`
              }
              children.push(h('div', { className: 'dcl-peak', key: 'peak', 'data-phase': data.peak.phase },
                h('span', { className: 'dcl-dot' }), `当前计价：${pText}${suffix}`))
            }

            const channelData = data.byChannel
            if (channelData) {
              const officialCh = channelData.official || {}
              const thirdCh = channelData['third-party'] || {}
              const thirdApiCost = Number(thirdCh.costCny) || 0
              const thirdEqCost = Number(thirdCh.equivalentCny) || 0
              children.push(h('div', { className: 'dcl-channels', key: 'channels' },
                h('div', { className: 'dcl-channel' },
                  h('div', { className: 'dcl-channel-head' }, h('span', { className: 'dcl-channel-dot official' }), '官方 DeepSeek API'),
                  h('div', { className: 'dcl-channel-amount' }, formatCny(bucketTotal(officialCh))),
                  h('div', { className: 'dcl-channel-meta' }, `按量估算 · ${formatInt(officialCh.calls || 0)} 次 · 输入 ${formatInt(officialCh.usage && officialCh.usage.input)} · 输出 ${formatInt(officialCh.usage && officialCh.usage.output)}`)),
                h('div', { className: 'dcl-channel' },
                  h('div', { className: 'dcl-channel-head' }, h('span', { className: 'dcl-channel-dot third' }), '第三方渠道（API / 订阅）'),
                  h('div', { className: 'dcl-channel-amount' }, formatCny(bucketTotal(thirdCh))),
                  h('div', { className: 'dcl-channel-meta' }, thirdEqCost > 0
                    ? `按量 ${formatCny(thirdApiCost)} + 订阅等值 ${formatCny(thirdEqCost)} · ${formatInt(thirdCh.calls || 0)} 次`
                    : `按量估算 · ${formatInt(thirdCh.calls || 0)} 次`))))
            }

            const chartModel = buildChartModel(data, period)
            children.push(h('div', { className: 'dcl-section dcl-card-glass', key: 'trend' },
              h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' } },
                h('div', { className: 'dcl-h' }, chartModel ? chartModel.title : '费用趋势'),
                chartModel ? h('div', { className: 'dcl-chart-max' }, `峰值 ${formatCny(Math.max(...chartModel.values))}`) : null),
              chartModel ? renderChart(chartModel) : h('div', { className: 'dcl-empty' }, '该周期暂无费用数据')))

            children.push(h('div', { className: 'dcl-two', key: 'two' },
              h('div', { className: 'dcl-card-glass dcl-panel' },
                h('div', { className: 'dcl-h' }, 'Token 构成'),
                renderDonut(data)),
              h('div', { className: 'dcl-card-glass dcl-panel' },
                h('div', { className: 'dcl-h' }, '按模型'),
                ...costRows(data))))
          }

          const warnList = data && Array.isArray(data.warnings) ? data.warnings : []
          if (warnList.length) {
            children.push(h('div', { className: 'dcl-section dcl-card-glass dcl-warning-card', key: 'warnings' },
              h('div', { className: 'dcl-h' }, '计费口径提醒'),
              ...warnList.map((w, i) => h('div', { className: 'dcl-warning-item', key: i },
                h('div', { className: 'dcl-warning-msg' },
                  h('span', { className: 'dcl-warning-code' }, w.code),
                  w.message,
                  w.count > 1 ? `（${w.count} 次调用）` : '')))))
          }

          const plans = Object.entries((data && data.byPlan) || {})
          if (plans.length) {
            children.push(h('div', { className: 'dcl-section dcl-card-glass', key: 'plans' },
              h('div', { className: 'dcl-h' }, '订阅方案 · API 等值（非实付）'),
              ...plans.map(([id, row]) => h('div', { className: 'dcl-row', key: id },
                h('div', { className: 'dcl-row-head' },
                  h('span', { className: 'dcl-row-name', title: row.planLabel || id }, row.planLabel || id),
                  h('span', { className: 'dcl-row-cost' }, `${formatCny(row.equivalentCny)} 等值 · ${row.calls} 次`)),
                h('div', { className: 'dcl-row-meta' }, `按量实付 ${formatCny(row.costCny)} · 输入 ${formatInt(row.usage && row.usage.input)} · 缓存读 ${formatInt(row.usage && row.usage.cacheRead)} · 输出 ${formatInt(row.usage && row.usage.output)}`)))))
          }

          const platform = snap.platform && snap.platform.value ? snap.platform.value.platform : null
          if (platform || (snap.platform && snap.platform.status === 'error')) {
            const platChildren = [h('div', { className: 'dcl-h', key: 'h' }, '官方平台 · 今日（账号全量）')]
            if (platform) {
              const officialApiCost = data && data.byChannel && data.byChannel.official
                ? Number(data.byChannel.official.costCny) || 0
                : (Number(data && data.costCny) || 0)
              const diff = (Number(platform.costCny) || 0) - officialApiCost
              const diffText = diff >= 0 ? `+${formatCny(diff)}` : `-${formatCny(-diff)}`
              platChildren.push(h('div', { className: 'dcl-row-meta', key: 'stats' },
                `官方消费 ${formatCny(platform.costCny)} · ${formatInt(platform.requests)} 次 · ${formatInt(platform.tokens)} tokens`))
              platChildren.push(h('div', { className: 'dcl-row-meta', key: 'diff' },
                period === 'today'
                  ? `官方与本机官方渠道估算差额 ${diffText}；官方为账号级全量（含其他客户端、插件启用前、峰值时段用量），第三方渠道消费不计入此处。`
                  : '官方为今日账号级全量；切换「今日」页签可与本机估算对比差额。'))
            } else {
              platChildren.push(h('div', { className: 'dcl-row-meta', key: 'err' },
                `官方用量不可用：${(snap.platform && snap.platform.error) || '未登录 DeepSeek 账号'}`))
            }
            platChildren.push(h('div', { className: 'dcl-row-meta', key: 'link' },
              h('a', { className: 'dcl-link', href: OFFICIAL_USAGE_URL, target: '_blank', rel: 'noopener noreferrer' }, '打开官方用量信息页面 ↗')))
            children.push(h('div', { className: 'dcl-section dcl-card-glass', key: 'platform' }, ...platChildren))
          }

          children.push(h('div', { className: 'dcl-foot', key: 'foot' },
            rec.status === 'error' && data ? `刷新失败：${rec.error} · 显示的是上次读取结果。` : null,
            `数据更新于 ${data && data.generatedAt ? new Date(data.generatedAt).toLocaleTimeString() : '—'} · 只统计本机 DSH 账本中的调用，平台账号级其他消费不在此数内 · `,
            h('button', { type: 'button', className: 'dcl-link', onClick: () => loadReport(period, true) }, '立即刷新')))

          return h('div', {
            className: 'dcl-overlay', key: 'dcl-overlay',
            onMouseDown: event => { if (event.target === event.currentTarget) close() },
          }, h('div', { className: 'dcl-card', role: 'dialog', 'aria-modal': true, 'aria-label': 'DSH Cost Lite 费用明细' },
            header,
            h('div', { className: 'dcl-body' }, children)))
        }

        const TurnCost = props => {
          const snap = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
          const sessionId = props && typeof props.sessionId === 'string' && props.sessionId ? props.sessionId : null
          const turn = turnNumberOf(props)
          if (!sessionId || turn === null) return null
          const key = `${sessionId}|${turn}`
          loadTurn(sessionId, turn)
          const rec = snap.turns[key]
          const value = rec && rec.value
          if (!value || !(value.calls > 0)) return null
          const text = `本轮 ${formatCny(bucketTotal(value))} · ${value.calls} 次调用`
          return h('span', {
            className: 'dcl-turn',
            title: `dsh-cost-lite：本轮 ${value.calls} 次调用，估算 ${formatCny(bucketTotal(value))}（CNY，仅本机 DSH 账本）`,
          }, text)
        }

        const SessionCostDock = props => {
          const snap = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
          const sessionId = props && typeof props.sessionId === 'string' && props.sessionId ? props.sessionId : null
          if (!sessionId) return null
          loadSession(sessionId)
          const rec = snap.sessions[sessionId]
          const value = rec && rec.value
          if (!value) return null
          const text = `本会话 ${formatCny(bucketTotal(value))} · ${value.calls} 次`
          return h('span', {
            className: 'dcl-dock',
            title: `dsh-cost-lite：本会话累计 ${value.calls} 次调用，估算 ${formatCny(bucketTotal(value))}（CNY，仅本机 DSH 账本）`,
          }, text)
        }

        /* ---------------- slot registrations ---------------- */
        ctx.slots.inject('sidebar.footer.action', function* () {
          yield ctx.slots.register({ name: 'sidebar.footer.action', id: 'dsh-cost-lite-today', order: 0 }, SidebarCostCard)
        })
        ctx.slots.inject('shell.overlay', function* () {
          yield ctx.slots.register({ name: 'shell.overlay', id: 'dsh-cost-lite-dialog', order: 600 }, CostDialog)
        })
        ctx.slots.inject('conversation.chat.turnTail', function* () {
          yield ctx.slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-cost-lite-turn', order: 20 }, TurnCost)
        })
        ctx.slots.inject('conversation.composer.dock', function* () {
          yield ctx.slots.register({ name: 'conversation.composer.dock', id: 'dsh-cost-lite-session', order: 7 }, SessionCostDock)
        })
      },
    }
  },
})
