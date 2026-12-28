import { BAR_CLASS } from './data.js';

const BAR = `.${BAR_CLASS}`;

/** The bar under a drawing that plays, with the colours of the theme of its page. */
export const BAR_CSS = `
${BAR}{display:flex;flex-direction:column;gap:10px;max-width:min(100%,calc(100vw - 20mm));position:sticky;left:10mm;font-size:13px;line-height:1.45;color:var(--ink);border-top:1px solid var(--line);padding-top:12px}
${BAR} [hidden]{display:none!important}
${BAR} :is(button,select){font:inherit;font-weight:700;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:6px;min-height:36px;padding:6px 12px;cursor:pointer}
${BAR} button:hover:enabled{border-color:var(--steel);background:var(--soft)}
${BAR} button:disabled{opacity:.5;cursor:default}
${BAR} button[aria-pressed="true"]{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
${BAR} :is(button,select,input):focus-visible{outline:3px solid var(--accent);outline-offset:2px}
${BAR}-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
${BAR} select{display:none}
${BAR} button{display:inline-flex;align-items:center;gap:6px}
${BAR} svg{width:14px;height:14px;flex:none;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
${BAR}-good{color:var(--ok)}${BAR}-bad{color:var(--risk)}
${BAR}-status{min-height:20px;display:flex;align-items:center;gap:6px;overflow-wrap:anywhere}
${BAR}-data{color:var(--muted)}
${BAR} output{font-weight:700;min-width:3ch}
${BAR} input[type=range]{flex:1 1 160px;max-width:360px;height:36px;accent-color:var(--accent)}
@media (max-width:600px){.oak-sheet:has(>${BAR}){width:100vw!important;padding:12px}.oak-sheet:has(>${BAR})>svg{width:100%;height:auto}${BAR}{max-width:calc(100vw - 24px);left:12px}${BAR} select{display:block;flex:1 1 100%}${BAR}-tab{display:none!important}${BAR} :is(button,select){min-height:44px;font-size:16px}}
@media print{${BAR}{display:none}}
`;
