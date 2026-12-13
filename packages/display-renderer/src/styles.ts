export const DISPLAY_CSS=".display-document { --s1:#2a78d6; --s2:#eb6834; --s3:#1baf7a; --s4:#eda100; --s5:#e87ba4; --s6:#008300; --s7:#4a3aa7; --s8:#e34948; }\n.shell[data-theme=\"dark\"] .app-shell, .app-shell[data-theme=\"dark\"] { --s1:#3987e5; --s2:#d95926; --s3:#199e70; --s4:#c98500; --s5:#d55181; --s6:#008300; --s7:#9085e9; --s8:#e66767; }\n.display-document .spec { display:grid; gap:10px; margin:10px 0; }\n.display-document .spec-card { border:1px solid var(--stroke-3); border-radius:10px; padding:12px 14px; display:grid; gap:8px; background:color-mix(in srgb,var(--text) 2%,var(--canvas)); }\n.display-document .spec-card > h4 { margin:0; font-size:13.5px; }\n.display-document .spec-muted { color:var(--text-3); margin:0; font-size:12.5px; }\n.display-document .spec-h { margin:4px 0 0; font-size:14px; }\n.display-document .spec-text { margin:0; font-size:13.5px; line-height:1.55; }\n.display-document .spec-stack { display:flex; flex-direction:column; }\n.display-document .spec-stack[data-dir=\"h\"] { flex-direction:row; flex-wrap:wrap; align-items:center; }\n.display-document [data-gap=\"sm\"] { gap:6px; } .display-document [data-gap=\"md\"] { gap:10px; } .display-document [data-gap=\"lg\"] { gap:16px; }\n.display-document .spec-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); }\n.display-document .spec-grid[data-cols=\"3\"] { grid-template-columns:repeat(3,minmax(0,1fr)); }\n@media (max-width: 640px) { .display-document .spec-grid { grid-template-columns:minmax(0,1fr); } }\n.display-document .spec-metric { display:grid; gap:2px; }\n.display-document .spec-metric-label { font-size:12px; color:var(--text-3); }\n.display-document .spec-metric-value { font-size:22px; font-weight:650; font-variant-numeric:tabular-nums; letter-spacing:-.01em; }\n.display-document .spec-metric-detail { font-size:12px; color:var(--text-3); }\n.display-document .spec-metric-detail[data-trend=\"up\"]::first-letter { color:#1a7f37; }\n.display-document .spec-metric-detail[data-trend=\"down\"]::first-letter { color:var(--danger); }\n.display-document .spec-badge { display:inline-flex; align-self:flex-start; justify-self:start; padding:1px 8px; border-radius:99px; font-size:11.5px; box-shadow:inset 0 0 0 1px var(--stroke-3); }\n.display-document .spec-badge[data-variant=\"success\"] { color:#1a7f37; box-shadow:inset 0 0 0 1px color-mix(in srgb,#1a7f37 45%,transparent); }\n.display-document .spec-badge[data-variant=\"warning\"] { color:#9a6700; box-shadow:inset 0 0 0 1px color-mix(in srgb,#9a6700 45%,transparent); }\n.display-document .spec-badge[data-variant=\"destructive\"] { color:var(--danger); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--danger) 45%,transparent); }\n.display-document .spec-callout { border-inline-start:3px solid var(--accent); padding:8px 12px; border-radius:6px; background:color-mix(in srgb,var(--accent) 7%,transparent); font-size:13px; }\n.display-document .spec-callout[data-type=\"warning\"] { border-color:#d29922; background:color-mix(in srgb,#d29922 9%,transparent); }\n.display-document .spec-callout[data-type=\"important\"] { border-color:var(--danger); background:color-mix(in srgb,var(--danger) 7%,transparent); }\n.display-document .spec-callout[data-type=\"tip\"] { border-color:#1a7f37; background:color-mix(in srgb,#1a7f37 7%,transparent); }\n.display-document .spec-callout p { margin:2px 0 0; }\n.display-document .spec-table-wrap { overflow-x:auto; }\n.display-document .spec-table { border-collapse:collapse; inline-size:100%; font-size:12.5px; }\n.display-document .spec-table th { text-align:start; font-weight:600; color:var(--text-3); border-block-end:1px solid var(--stroke-3); padding:6px 10px; }\n.display-document .spec-table td { padding:6px 10px; border-block-end:1px solid color-mix(in srgb,var(--stroke-3) 60%,transparent); }\n.display-document .spec-table td[data-num] { text-align:end; font-variant-numeric:tabular-nums; }\n.display-document .spec-timeline { list-style:none; margin:0; padding:0; display:grid; gap:10px; }\n.display-document .spec-timeline li { display:grid; grid-template-columns:14px 1fr; gap:10px; font-size:13px; }\n.display-document .spec-tl-dot { inline-size:10px; block-size:10px; border-radius:50%; margin-block-start:4px; box-shadow:inset 0 0 0 2px var(--stroke-1, var(--text-3)); }\n.display-document .spec-timeline li[data-status=\"completed\"] .spec-tl-dot { background:var(--accent); box-shadow:none; }\n.display-document .spec-timeline li[data-status=\"current\"] .spec-tl-dot { box-shadow:inset 0 0 0 2px var(--accent); }\n.display-document .spec-progress-head { display:flex; justify-content:space-between; font-size:12.5px; margin-block-end:4px; }\n.display-document .spec-progress-track { block-size:6px; border-radius:3px; background:var(--stroke-3); overflow:hidden; }\n.display-document .spec-progress-track i { display:block; block-size:100%; border-radius:3px; background:var(--accent); }\n.display-document .spec-progress-track i[data-color=\"success\"] { background:#1a7f37; } .display-document .spec-progress-track i[data-color=\"warning\"] { background:#d29922; } .display-document .spec-progress-track i[data-color=\"destructive\"] { background:var(--danger); }\n.display-document .spec-link { font-size:13px; }\n.display-document .spec-chart { margin:0; border:1px solid var(--stroke-3); border-radius:10px; padding:10px 12px; }\n.display-document .spec-chart figcaption { display:flex; justify-content:space-between; align-items:center; font-size:12.5px; font-weight:600; margin-block-end:6px; }\n.display-document .spec-chart figcaption .link-button { font-weight:400; font-size:12px; }\n.display-document .spec-svg { inline-size:100%; block-size:auto; display:block; overflow:visible; }\n.display-document .spec-gridline { stroke:var(--stroke-3); stroke-width:1; }\n.display-document .spec-axis { stroke:var(--text-3); stroke-width:1; }\n.display-document .spec-tick { fill:var(--text-3); font-size:10px; }\n.display-document .spec-bar { fill:var(--s1); }\n.display-document .spec-bar[data-hover] { fill:color-mix(in srgb,var(--s1) 78%,var(--text)); }\n.display-document .spec-line { fill:none; stroke:var(--s1); stroke-width:2; stroke-linejoin:round; stroke-linecap:round; }\n.display-document .spec-area { fill:color-mix(in srgb,var(--s1) 16%,transparent); }\n.display-document .spec-cross { stroke:var(--text-3); stroke-width:1; stroke-dasharray:3 3; }\n.display-document .spec-dot { fill:var(--s1); stroke:var(--canvas); stroke-width:2; }\n.display-document .spec-tip rect { fill:var(--canvas); stroke:var(--stroke-3); }\n.display-document .spec-tip-x { fill:var(--text-3); font-size:10px; } .display-document .spec-tip-y { fill:var(--text); font-size:12px; font-weight:600; }\n.display-document .spec-pie { display:flex; align-items:center; gap:16px; flex-wrap:wrap; }\n.display-document .spec-pie-svg { inline-size:160px; flex:none; }\n.display-document .spec-slice { stroke:var(--canvas); stroke-width:2; }\n.display-document .spec-legend { list-style:none; margin:0; padding:0; display:grid; gap:4px; font-size:12.5px; }\n.display-document .spec-legend li { display:grid; grid-template-columns:10px 1fr auto; gap:8px; align-items:center; }\n.display-document .spec-legend i { inline-size:10px; block-size:10px; border-radius:2px; }\n.display-document [data-slot=\"1\"] { fill:var(--s1); background:var(--s1); } .display-document [data-slot=\"2\"] { fill:var(--s2); background:var(--s2); }\n.display-document [data-slot=\"3\"] { fill:var(--s3); background:var(--s3); } .display-document [data-slot=\"4\"] { fill:var(--s4); background:var(--s4); }\n.display-document [data-slot=\"5\"] { fill:var(--s5); background:var(--s5); } .display-document [data-slot=\"6\"] { fill:var(--s6); background:var(--s6); }\n.display-document [data-slot=\"7\"] { fill:var(--s7); background:var(--s7); } .display-document [data-slot=\"8\"] { fill:var(--s8); background:var(--s8); }\n.display-document .spec-pending { font-size:12px; color:var(--text-3); margin:8px 0; }\n.display-document .scaffold-row[data-static] { cursor:default; }\n.display-document{--stroke-3:#6b728066;--text-3:#8e98a5;--text:inherit;--canvas:transparent;--accent:#4d8dca;--danger:#d94848;max-inline-size:100%;overflow-wrap:anywhere;font:inherit}\n.display-document *{box-sizing:border-box;min-inline-size:0}.display-document table{border-collapse:collapse;width:100%}.display-document td,.display-document th{padding:5px;text-align:start}.display-document button,.display-document input,.display-document textarea,.display-document select{font:inherit;color:inherit;background:transparent;border:1px solid #79859266;border-radius:5px;padding:5px;max-width:100%}.display-document button{cursor:pointer}.display-document button:disabled{opacity:.5;cursor:default}.display-document :focus-visible{outline:2px solid var(--accent);outline-offset:2px}.display-document pre{white-space:pre-wrap;overflow-wrap:anywhere}.display-document small{display:block;color:var(--text-3)}.display-document [data-selected=true],.display-document [aria-selected=true]{background:#4d8dca33}.display-calendar{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center}.display-field{display:grid;gap:4px}.display-document fieldset{border:1px solid #79859266;display:flex;gap:6px;flex-wrap:wrap}.display-document label{margin:4px 0}.display-breadcrumb{display:flex;flex-wrap:wrap;gap:10px;list-style:none;padding:0}.display-audio{display:grid;gap:4px;padding:10px 12px;border:1px solid var(--stroke-3);border-radius:10px;max-inline-size:420px}.display-audio>span,.display-audio>small{color:var(--text-3);font-size:.9em}.display-audio audio{inline-size:100%;margin-top:4px}.display-overlay{border:1px solid #79859266;padding:12px;border-radius:8px;box-shadow:0 4px 18px #0003}.display-skeleton{height:12px;margin:6px 0;background:#79859244;border-radius:4px}.display-initials{display:inline-flex;border-radius:50%;padding:8px;background:#4d8dca33}.display-unsupported,.display-error{border:1px solid #b88833;padding:8px}.display-document [data-size=sm]{font-size:.85em}.display-document [data-size=lg]{font-size:1.15em}.display-document .spec-svg{max-width:100%}\n@media(max-width:600px){.display-document .display-grid{grid-template-columns:minmax(0,1fr)!important}}\n";

export const DISPLAY_CONTROL_CSS='.display-document .display-button[data-variant="destructive"]{color:#d94848}.display-document .display-button[data-variant="secondary"]{background:#79859222}.display-document .display-button[data-variant="ghost"]{border-color:transparent}.display-document .display-button[data-variant="link"]{border-color:transparent;text-decoration:underline}.display-document .display-button[data-size="sm"]{font-size:.85em;padding:3px}.display-document .display-button[data-size="lg"]{font-size:1.1em;padding:9px}.display-document .display-overlay[data-side="left"]{margin-inline-end:15%}.display-document .display-overlay[data-side="right"]{margin-inline-start:15%}';

/** Girru look for every display part: neutral surfaces, one accent, colour only where it means something, no coloured side edges. */
export const DISPLAY_THEME_CSS=`
.display-document{--d-line:var(--border,#79859240);--d-surface:var(--surface,transparent);--d-hover:var(--secondary,#79859222);--d-soft:var(--subtle,#79859218);--d-text-2:var(--text-2,inherit);--d-up:#1a9f6b;--d-down:#d94848;--d-warn:#c98500}
.display-document .spec-icon{flex:none;display:block}
.display-document button{font-size:12px;line-height:1.3;padding:4px 12px;border:1px solid var(--d-line);border-radius:6px;background:transparent;color:inherit}
.display-document button:hover:not(:disabled){background:var(--d-hover)}
.display-document .link-button{border:0;padding:0 2px;color:var(--accent);background:none}
.display-document .link-button:hover:not(:disabled){background:none;text-decoration:underline}
.display-document .spec-icon-button{inline-size:26px;block-size:26px;padding:0;display:inline-grid;place-items:center}
.display-document .display-button[data-variant="outline"],.display-document .display-button:not([data-variant]){border-color:var(--d-line)}
.display-document .display-button:not([data-variant]),.display-document .display-button[data-variant="default"]{background:var(--accent);border-color:var(--accent);color:#fff}
.display-document .display-button:disabled{opacity:.55}
.display-document .spec-card,.display-document .spec-chart{background:var(--d-surface);border:1px solid var(--d-line);border-radius:10px;padding:12px 14px}
.display-document .spec-chart figcaption{gap:10px;font-size:13px}
.display-document .spec-chart figcaption>span{display:flex;align-items:baseline;gap:4px;flex-wrap:wrap}
.display-document .spec-chart-value{font-weight:650;font-variant-numeric:tabular-nums}
.display-document .spec-change{font-size:12px;font-weight:500;font-variant-numeric:tabular-nums}
.display-document .spec-change[data-trend="up"]{color:var(--d-up)}.display-document .spec-change[data-trend="down"]{color:var(--d-down)}
.display-document .spec-tick{font-size:10px}
.display-document .spec-bar{fill:var(--s1)}
.display-document .spec-line{stroke:var(--s1);fill:none;stroke-width:2}
.display-document .spec-line-2{stroke:var(--s4);stroke-dasharray:4 3}
.display-document .spec-area{fill:var(--s1);opacity:.18}
.display-document .spec-chart svg{color:var(--s1)}
.display-document .spec-up{color:var(--d-up)}.display-document .spec-down{color:var(--d-down)}
.display-document .spec-wick{stroke:currentColor;stroke-width:1.2}.display-document .spec-body{fill:currentColor}.display-document .spec-vol{fill:currentColor;opacity:.28}
.display-document .spec-legend-row{display:flex;gap:16px;margin-top:6px}
.display-document .spec-legend-row li{display:flex;align-items:center;gap:6px;color:var(--d-text-2)}
.display-document .spec-swatch{inline-size:14px;block-size:2px;border-radius:1px;background:var(--s1)}.display-document .spec-swatch-2{background:var(--s4)}
.display-document .spec-table th{color:var(--text-3);font-weight:600;font-size:11.5px;white-space:nowrap}
.display-document .spec-table th button{border:0;padding:0;background:none;font:inherit;color:inherit;cursor:pointer}
.display-document .spec-table th button:hover{background:none;color:var(--text)}
.display-document .spec-table tr[data-selected] td,.display-document .spec-table tr[data-selected] th{background:var(--d-soft)}
.display-document .spec-options .spec-side{text-align:center;font-weight:600}
.display-document .spec-options .spec-strike{text-align:center;font-weight:650;color:inherit}
.display-document .spec-options td,.display-document .spec-options th{padding:5px 8px}
.display-document .spec-callout.spec-note{display:grid;grid-template-columns:18px minmax(0,1fr);gap:10px;border:1px solid var(--d-line);border-inline-start-width:1px;border-radius:10px;background:var(--d-surface);padding:10px 12px}
.display-document .spec-note-icon{color:var(--text-3);padding-top:1px}
.display-document .spec-note[data-type="warning"] .spec-note-icon{color:var(--d-warn)}
.display-document .spec-note[data-type="important"] .spec-note-icon,.display-document .spec-note[data-type="destructive"] .spec-note-icon{color:var(--danger)}
.display-document .spec-note strong{display:block;font-size:13px}.display-document .spec-note p{margin:2px 0 0;color:var(--d-text-2)}
.display-document .spec-sep{border:0;border-top:1px solid var(--d-line);margin:8px 0;inline-size:100%}
.display-document .spec-tl-head{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.display-document .spec-tl-head time{font-size:11.5px;color:var(--text-3);font-variant-numeric:tabular-nums}
.display-document .spec-tl-body p{margin:2px 0 0;color:var(--d-text-2);font-size:12.5px}
.display-document details>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px}
.display-document details>summary::-webkit-details-marker{display:none}
.display-document .spec-accordion details>summary::after,.display-document .spec-collapse>summary::after,.display-document .spec-json>summary::after{content:"";inline-size:6px;block-size:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);margin-inline-start:auto;opacity:.6;transition:transform .15s}
.display-document .spec-accordion details[open]>summary::after,.display-document .spec-collapse[open]>summary::after,.display-document .spec-json[open]>summary::after{transform:rotate(45deg)}
.display-document .spec-accordion{border:1px solid var(--d-line);border-radius:10px;background:var(--d-surface)}
.display-document .spec-accordion details{padding:9px 12px}.display-document .spec-accordion details+details{border-top:1px solid var(--d-line)}
.display-document .spec-accordion details p{margin:6px 0 0;color:var(--d-text-2)}
.display-document .spec-collapse{border:1px solid var(--d-line);border-radius:10px;padding:9px 12px;background:var(--d-surface)}
.display-document .spec-collapse[open]>summary{margin-bottom:8px}
.display-document .spec-scroll{border:1px solid var(--d-line);border-radius:10px;padding:8px 12px;background:var(--d-surface)}
.display-document .spec-scroll .spec-text{padding:3px 0}
.display-document .spec-aspect{border:1px dashed var(--d-line);border-radius:10px;display:grid;place-items:center;color:var(--text-3);max-inline-size:520px}
.display-document .spec-json{border:1px solid var(--d-line);border-radius:10px;background:var(--d-surface);padding:9px 12px}
.display-document .spec-json pre{margin:8px 0 0;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--d-soft);border-radius:6px;padding:8px 10px}
.display-document .display-breadcrumb{gap:6px;margin:0;font-size:12.5px}
.display-document .display-breadcrumb li+li::before{content:"/";color:var(--text-3);margin-inline-end:6px}
.display-document .display-breadcrumb li:last-child{font-weight:600}
.display-document .spec-tip-text{text-decoration:underline dotted var(--text-3);text-underline-offset:3px;cursor:help}
.display-document .spec-link{color:var(--accent);text-decoration:none}.display-document .spec-link:hover{text-decoration:underline}
.display-document .spec-hover{display:inline-block}
.display-document .spec-hover>summary{color:var(--accent);display:inline}
.display-document .spec-hover-card{margin-top:6px;border:1px solid var(--d-line);border-radius:10px;padding:10px 12px;background:var(--d-surface);box-shadow:0 6px 20px #0003;max-inline-size:280px}
.display-document .spec-hover-card p{margin:2px 0 0;color:var(--d-text-2);font-size:12.5px}
.display-document .spec-menu{display:inline-block;position:relative}
.display-document .spec-menu>summary{border:1px solid var(--d-line);border-radius:6px;padding:4px 10px;font-size:12px;display:inline-flex}
.display-document .spec-menu ul{list-style:none;margin:6px 0 0;padding:4px;min-inline-size:200px;border:1px solid var(--d-line);border-radius:8px;background:var(--d-surface);box-shadow:0 6px 20px #0003}
.display-document .spec-menu li{display:flex;justify-content:space-between;gap:16px;padding:5px 8px;border-radius:5px;font-size:12.5px}
.display-document .spec-menu li:hover{background:var(--d-hover)}
.display-document .spec-menu li[data-sep]{border-top:1px solid var(--d-line);border-radius:0 0 5px 5px;margin-top:4px}
.display-document .spec-menu li[aria-disabled]{opacity:.5}
.display-document kbd{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--text-3);border:0;background:none}
.display-document .display-field{display:grid;gap:5px;font-size:12.5px;color:var(--d-text-2);max-inline-size:420px}
.display-document .display-field input:not([type=checkbox]):not([type=radio]):not([type=range]),.display-document .display-field select,.display-document .display-field textarea,.display-document .spec-command input{font-size:13px;color:var(--text);background:var(--d-surface);border:1px solid var(--d-line);border-radius:6px;padding:6px 9px;inline-size:100%}
.display-document .display-field input:focus,.display-document .display-field select:focus,.display-document .display-field textarea:focus{outline:2px solid color-mix(in srgb,var(--accent) 45%,transparent);outline-offset:0;border-color:var(--accent)}
.display-document input[type=checkbox],.display-document input[type=radio]{inline-size:14px;block-size:14px;margin:0;padding:0;border:0;accent-color:var(--accent);flex:none}
.display-document input[type=range]{padding:0;border:0;accent-color:var(--accent);inline-size:100%}
.display-document .display-field output{font-size:12px;color:var(--text-3);font-variant-numeric:tabular-nums}
.display-document .spec-choices{border:0;margin:0;padding:0;display:grid;gap:7px;font-size:13px}
.display-document .spec-choices legend{font-size:12.5px;color:var(--d-text-2);margin-bottom:4px;padding:0}
.display-document .spec-choices label{display:flex;align-items:center;gap:8px;margin:0}
.display-document .spec-choices[data-kind="ToggleGroup"]{display:inline-flex;gap:0;border:1px solid var(--d-line);border-radius:7px;padding:2px;flex-wrap:nowrap}
.display-document .spec-choices[data-kind="ToggleGroup"] legend{float:left;margin:0 8px 0 4px;align-self:center}
.display-document .spec-choices[data-kind="ToggleGroup"] button{border:0;border-radius:5px;padding:3px 12px}
.display-document .spec-choices[data-kind="ToggleGroup"] button[aria-pressed=true],.display-document .display-field button[aria-pressed=true]{background:var(--d-soft)}
.display-document .display-field[data-kind="ToggleButton"]{display:inline-grid;justify-self:start}
.display-document .spec-switch-row{display:flex;align-items:center;justify-content:space-between;gap:16px;max-inline-size:420px;color:var(--text)}
.display-document .spec-switch-text{display:grid;gap:2px}.display-document .spec-switch-text small{color:var(--text-3)}
.display-document input[role=switch]{appearance:none;-webkit-appearance:none;inline-size:30px;block-size:18px;border-radius:9px;background:var(--d-line);position:relative;cursor:pointer;transition:background .15s}
.display-document input[role=switch]::after{content:"";position:absolute;inset-block-start:2px;inset-inline-start:2px;inline-size:14px;block-size:14px;border-radius:50%;background:#fff;transition:transform .15s}
.display-document input[role=switch]:checked{background:var(--accent)}.display-document input[role=switch]:checked::after{transform:translateX(12px)}
.display-document .display-tabs [role=tablist]{display:inline-flex;gap:2px;border:1px solid var(--d-line);border-radius:7px;padding:2px;margin-bottom:10px}
.display-document .display-tabs [role=tab]{border:0;border-radius:5px;padding:3px 12px}
.display-document .display-tabs [role=tab][aria-selected=true]{background:var(--d-soft)}
.display-document .spec-cal-head{display:flex;align-items:center;gap:6px;margin-bottom:8px}
.display-document .spec-cal-head strong{margin-inline-end:auto;font-size:13px}
.display-document .spec-cal-month{font-size:12.5px;color:var(--d-text-2);margin-inline-end:4px}
.display-document .spec-calendar .display-calendar{gap:2px;font-size:12px;font-variant-numeric:tabular-nums}
.display-document .spec-calendar .display-calendar small{color:var(--text-3);font-size:10.5px;padding:2px 0}
.display-document .spec-calendar .display-calendar span{padding:5px 0;border-radius:6px}
.display-document .spec-calendar .display-calendar span[data-selected]{background:var(--accent);color:#fff}
.display-document .spec-weather{display:grid;gap:8px;max-inline-size:340px;background:var(--d-surface);border:1px solid var(--d-line);border-radius:12px;padding:12px 14px}
.display-document .spec-weather-main{display:flex;align-items:center;gap:12px}
.display-document .spec-weather-main>div{display:grid;gap:1px}
.display-document .spec-weather-icon{color:var(--d-warn)}
.display-document .spec-weather-temp{font-size:26px;font-weight:650;line-height:1.1}
.display-document .spec-weather-facts{display:flex;gap:12px;flex-wrap:wrap;margin:0;font-size:12px;color:var(--d-text-2)}
.display-document .spec-weather-facts span{display:inline-flex;gap:4px;align-items:center}
.display-document .spec-forecast{list-style:none;margin:0;padding:0;display:grid;gap:4px;font-size:12px}
.display-document .spec-forecast li{display:grid;grid-template-columns:1fr auto auto;gap:10px;align-items:center}
.display-document .spec-user{display:flex;align-items:center;gap:12px;border:1px solid var(--d-line);border-radius:10px;padding:10px 12px;background:var(--d-surface);max-inline-size:360px}
.display-document .spec-user .display-initials{inline-size:36px;block-size:36px;padding:0;display:grid;place-items:center;font-size:13px;font-weight:600;background:var(--d-soft);color:inherit;flex:none}
.display-document .spec-user div{display:grid;gap:1px}.display-document .spec-user p{margin:0;font-size:12.5px;color:var(--d-text-2)}.display-document .spec-user span{font-size:12px;color:var(--text-3)}
.display-document .spec-pager{display:flex;align-items:center;gap:8px}
.display-document .spec-pager small{color:var(--d-text-2);font-variant-numeric:tabular-nums}
.display-document .spec-carousel{display:grid;gap:4px;max-inline-size:420px}
.display-document .spec-carousel p{margin:0}.display-document .spec-carousel .spec-pager{margin-top:6px}
.display-document .spec-command{display:grid;gap:8px;max-inline-size:420px;padding:8px}
.display-document .spec-command-search{display:flex;align-items:center;gap:6px;border-bottom:1px solid var(--d-line);padding:2px 6px 8px;color:var(--text-3)}
.display-document .spec-command .spec-command-search input{border:0;background:none;padding:2px 0;outline:none}
.display-document .spec-command small{display:block;padding:2px 6px;font-size:11px}
.display-document .spec-command ul{list-style:none;margin:0;padding:0}
.display-document .spec-command li{display:flex;justify-content:space-between;padding:5px 6px;border-radius:5px;font-size:12.5px}
.display-document .spec-command li:hover{background:var(--d-hover)}
.display-document .spec-split{display:grid;border:1px solid var(--d-line);border-radius:10px;min-block-size:120px;overflow:hidden}
.display-document .spec-split-pane{padding:10px 12px;min-inline-size:0}.display-document .spec-split-pane small{color:var(--text-3)}
.display-document .spec-split-handle{background:var(--d-line);cursor:col-resize}.display-document .spec-split[data-dir="v"] .spec-split-handle{cursor:row-resize}
.display-document .spec-split-handle:hover,.display-document .spec-split-handle:focus-visible{background:var(--accent)}
.display-document .spec-otp input{font:600 18px ui-monospace,SFMono-Regular,Menlo,monospace!important;letter-spacing:.4em;max-inline-size:200px}
.display-document .spec-otp small{color:var(--text-3);font-size:11px}
.display-document .display-overlay{margin-top:8px;display:grid;gap:8px;border:1px solid var(--d-line);border-radius:12px;background:var(--d-surface);box-shadow:0 8px 28px #0004;padding:14px 16px;max-inline-size:420px}
.display-document .display-overlay p{margin:0;color:var(--d-text-2)}
.display-document .display-overlay[data-kind="AlertDialogCard"] button:first-of-type{background:var(--danger);border-color:var(--danger);color:#fff}
.display-document .spec-empty p,.display-document .spec-support p{margin:0}
.display-document .spec-support{display:grid;grid-template-rows:auto 1fr auto auto;gap:0;max-inline-size:420px;padding:0;overflow:hidden}
.display-document .spec-support-head{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--d-line)}
.display-document .spec-support-head div{display:grid;line-height:1.25}.display-document .spec-support-head strong{font-size:13px}
.display-document .spec-support-head small{font-size:11px;color:var(--text-3);display:inline-flex;align-items:center;gap:5px}
.display-document .spec-support-head small::before{content:"";inline-size:6px;block-size:6px;border-radius:50%;background:var(--text-3)}
.display-document .spec-support-head small[data-online]::before{background:var(--d-up)}
.display-document .spec-support-avatar{inline-size:28px;block-size:28px;border-radius:50%;display:grid;place-items:center;background:var(--d-soft);color:var(--d-text-2)}
.display-document .spec-support-body{overflow:auto;padding:12px;display:flex;flex-direction:column;gap:6px;min-block-size:0}
.display-document .spec-support-empty{margin:auto;text-align:center;font-size:12.5px;color:var(--text-3);max-inline-size:260px}
.display-document .spec-support-msg{margin:0;align-self:flex-end;max-inline-size:80%;background:var(--d-soft);border-radius:12px;padding:6px 10px;font-size:13px;white-space:pre-wrap}
.display-document .spec-support-status{padding:0 12px 6px;color:var(--danger);font-size:11.5px}
.display-document .spec-support-compose{display:flex;align-items:flex-end;gap:6px;margin:0 10px 10px;border:1px solid var(--d-line);border-radius:10px;padding:4px 4px 4px 10px;background:var(--canvas,transparent)}
.display-document .spec-support-compose textarea{flex:1;border:0;background:none;resize:none;outline:none;font:inherit;font-size:13px;color:var(--text);padding:4px 0;min-block-size:0;max-block-size:96px}
.display-document .spec-support-send{border:0;border-radius:7px;background:var(--accent);color:#fff}
.display-document .spec-support-send:disabled{background:var(--d-soft);color:var(--text-3);opacity:1}
.display-document .spec-badge{font-size:11px;padding:1px 8px}
.display-document .spec-gif{margin:0;inline-size:fit-content;max-inline-size:min(100%,320px);border:1px solid var(--d-line);border-radius:12px;overflow:hidden;background:var(--d-surface)}
.display-document .spec-gif img{display:block;max-inline-size:100%;block-size:auto;max-block-size:240px}
.display-document .spec-gif-none{display:grid;place-items:center;min-inline-size:200px;min-block-size:120px;color:var(--text-3);font-size:12.5px;background:var(--d-soft)}
.display-document .spec-gif-still{position:relative;display:grid;place-items:center;padding:0;border:0;border-radius:0;background:none;inline-size:100%}
.display-document .spec-gif-still svg{position:absolute;inset-block-end:10px;inset-inline-start:10px;inline-size:32px;block-size:32px;padding:7px;border-radius:50%;background:#000a;color:#fff}
.display-document .spec-gif figcaption{display:flex;justify-content:flex-end;padding:4px 9px;font-size:10.5px;color:var(--text-3)}
.display-document .display-skeleton{background:var(--d-soft)}
`;
