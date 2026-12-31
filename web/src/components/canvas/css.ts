import { SCENE_CSS } from './player/scene-stage';
import { CLS } from './svg-names';

const FONT = 'Lato,Segoe UI,Arial,sans-serif';

/** Route grips: an invisible hit target (24 px, 44 px on touch) under a visible mark; see route-marks.ts. */
const GRIPS = '.oak-ov .rcn,.oak-ov .rvia,.oak-ov .rmid,.oak-ov .rseg';

/** From this many nodes on, each node's drop shadow (an SVG filter) makes every repaint cost tens of ms. */
export const DENSE_NODES = 250;

export const DENSE_CLASS = 'oak-dense';

/** Dense drawings lose the soft node shadow in the editor (not in exports); the selection glow stays. */
export const DENSE_CSS = `body.oak-dense svg[data-oak] *:not(.${CLS.selected}){filter:none!important}body.oak-dense svg[data-oak] .${CLS.cast}{display:none}`;

/** Marks a drawing with many nodes, so DENSE_CSS applies to it and its lines stay still. */
export function markDense(doc: Document): void {
  doc.body.classList.toggle(DENSE_CLASS, doc.querySelectorAll(`svg[data-oak] .${CLS.node}`).length >= DENSE_NODES);
}

export const FRAME_CSS =
  ':root{--oak-brand:#ed5119;--oak-brand-dark:#c33c00;--oak-navy:#1e1a16;--oak-blue:#c33c00;--oak-lime:#ffae38;--oak-steel:#a3978a;--oak-prop:#8a6d00;--oak-guide:#8b3fd1;--oak-risk:#b5123e;--oak-paper:#fff}' +
  'html{overflow:hidden!important;height:100%;background:transparent!important}' +
  'body{position:absolute!important;left:0;top:0;margin:0!important;padding:24px!important;width:max-content!important;min-height:0!important;transform-origin:0 0;background:transparent!important;cursor:grab}' +
  `body.oak-edit{cursor:default}body.oak-pan,body.oak-pan svg[data-oak] *{cursor:grab!important}body{user-select:none}body.${CLS.dragging},body.${CLS.dragging} svg[data-oak] *{cursor:grabbing!important;user-select:none}.${CLS.sheet}{box-shadow:0 2px 14px rgba(30,26,22,.12)}.oak-hint{display:none!important}` +
  `svg[data-oak]{overflow:visible}svg[data-oak] .${CLS.node}{cursor:move}svg[data-oak] .${CLS.hit},svg[data-oak] .${CLS.label}{cursor:pointer}` +
  `.${CLS.free}{--paper:#fdfbf8}.${CLS.free} .${CLS.sheet}{width:max-content!important;padding:0!important;background:none!important;box-shadow:none!important}.${CLS.free} .${CLS.paper},.${CLS.free} .page-header,.${CLS.free} svg[data-oak]:not([data-oak=chart])~.legend{display:none!important}` +
  '.oak-ov{pointer-events:none;--u:1}.oak-ov .sel{fill:none;stroke:var(--oak-brand);stroke-width:calc(var(--u)*1.5px);stroke-linejoin:round}' +
  '.oak-ov .sel.box{stroke-width:calc(var(--u)*1.25px);stroke-dasharray:calc(var(--u)*6px) calc(var(--u)*3px)}' +
  '.oak-ov .sel-line{fill:none;stroke:var(--oak-brand);stroke-width:calc(var(--u)*6px);stroke-linecap:round;stroke-linejoin:round;opacity:.38}.oak-ov .ov-sel[transform] .sel-line{display:none}' +
  '.oak-ov .hdl{pointer-events:all;r:calc(var(--u)*5px);fill:var(--oak-paper);stroke:var(--oak-blue);stroke-width:calc(var(--u)*1.25px);cursor:crosshair}' +
  '.oak-ov .hdl:hover{fill:var(--oak-lime);stroke:var(--oak-navy);r:calc(var(--u)*6px)}' +
  '.oak-ov .hdl.g-prog{r:calc(var(--u)*4.5px);fill:var(--oak-lime);stroke:var(--oak-navy);cursor:ew-resize}.oak-ov .hdl.g-prog:hover{r:calc(var(--u)*6px)}' +
  `.oak-ov .g-pct{font:700 calc(var(--u)*11px) ${FONT};fill:var(--oak-navy);paint-order:stroke;stroke:var(--oak-paper);stroke-width:calc(var(--u)*3px)}` +
  '.oak-ov .guide{stroke:var(--oak-guide);stroke-width:var(--u);stroke-dasharray:calc(var(--u)*4px) calc(var(--u)*3px)}' +
  '.oak-ov .wire{fill:none;stroke:var(--oak-blue);stroke-width:calc(var(--u)*1.6px);stroke-dasharray:calc(var(--u)*6px) calc(var(--u)*4px)}' +
  '.oak-ov .drop{fill:color-mix(in srgb,var(--oak-brand) 8%,transparent);stroke:var(--oak-brand);stroke-width:calc(var(--u)*1.5px);stroke-dasharray:calc(var(--u)*6px) calc(var(--u)*4px)}' +
  '.oak-ov .ghost{fill:color-mix(in srgb,var(--oak-navy) 6%,transparent);stroke:var(--oak-navy);stroke-width:calc(var(--u)*1.5px);stroke-dasharray:calc(var(--u)*5px) calc(var(--u)*3px)}' +
  '.oak-ov .tgt{fill:none;stroke:var(--oak-lime);stroke-width:calc(var(--u)*2px);stroke-linejoin:round}' +
  '.oak-ov .tgt-box{fill:none;stroke:var(--oak-navy);stroke-width:calc(var(--u)*1.5px);stroke-dasharray:calc(var(--u)*5px) calc(var(--u)*3px)}' +
  '.oak-ov .tgt-side{stroke:var(--oak-navy);stroke-width:calc(var(--u)*5px);stroke-linecap:round}' +
  '.oak-ov .tgt-auto{fill:color-mix(in srgb,var(--oak-lime) 22%,transparent);stroke:var(--oak-navy);stroke-width:calc(var(--u)*2.5px)}' +
  `.oak-ov .tgt-tag{font:700 calc(var(--u)*11px) ${FONT};fill:var(--oak-navy);paint-order:stroke;stroke:var(--oak-paper);stroke-width:calc(var(--u)*3px);stroke-linejoin:round}` +
  `.${CLS.edge}.${CLS.selected},.${CLS.label}.${CLS.selected}{filter:drop-shadow(0 0 1px var(--oak-brand))}` +
  DENSE_CSS +
  SCENE_CSS +
  `.${CLS.node}.${CLS.moving},.${CLS.shape}.${CLS.moving}{opacity:.82}` +
  `svg[data-oak] .${CLS.port}{cursor:crosshair;pointer-events:all}svg[data-oak] .${CLS.port} circle{transition:r .12s}svg[data-oak] .${CLS.port}:hover circle{r:6px}` +
  `svg[data-oak] .${CLS.shape}{cursor:move}svg[data-oak] .${CLS.shape} .sh-body{pointer-events:all}` +
  'body.oak-tool,body.oak-tool svg[data-oak] *{cursor:crosshair!important}' +
  '.oak-ov .rsz{pointer-events:all;fill:var(--oak-paper);stroke:var(--oak-brand);stroke-width:calc(var(--u)*1px);cursor:nwse-resize}' +
  '.oak-ov .rsz:hover{fill:var(--oak-brand)}' +
  '.oak-ov circle.rsz{r:calc(var(--u)*3.5px)}' +
  '.oak-ov .rsz[data-handle=n],.oak-ov .rsz[data-handle=s]{cursor:ns-resize}.oak-ov .rsz[data-handle=e],.oak-ov .rsz[data-handle=w]{cursor:ew-resize}' +
  '.oak-ov .rsz[data-handle=ne],.oak-ov .rsz[data-handle=sw]{cursor:nesw-resize}.oak-ov .rsz[data-handle=start],.oak-ov .rsz[data-handle=end]{cursor:move}' +
  '.oak-ov .pin{pointer-events:all;cursor:pointer}.oak-ov .pin-b{r:calc(var(--u)*10px);fill:var(--oak-prop);stroke:var(--oak-paper);stroke-width:calc(var(--u)*2px)}' +
  `.oak-ov .pin-n{fill:var(--oak-paper);font:700 calc(var(--u)*10.5px) ${FONT};pointer-events:none}` +
  '.oak-ov .pin.done .pin-b{fill:var(--oak-steel)}.oak-ov .pin.focus .pin-b{fill:var(--oak-navy);stroke:var(--oak-lime);stroke-width:calc(var(--u)*3px)}' +
  '.oak-ov .peer{transition:opacity .5s}.oak-ov .peer.glide{transition:transform .7s cubic-bezier(.22,.8,.3,1),opacity .5s}.oak-ov .peer.idle{opacity:0}' +
  '.oak-ov .peer-k{transform:scale(var(--u))}.oak-ov .peer-arrow{fill:var(--c);stroke:var(--oak-paper);stroke-width:1.3px;stroke-linejoin:round}' +
  `.oak-ov .peer-tag rect{fill:var(--c)}.oak-ov .peer-tag text{fill:var(--oak-paper);font:700 11px ${FONT}}` +
  '.oak-ov .peer-box{fill:none;stroke:var(--c);stroke-width:calc(var(--u)*1.5px);stroke-dasharray:calc(var(--u)*6px) calc(var(--u)*3px)}' +
  '.oak-ov .peer-box.flash{stroke-dasharray:none;stroke-width:calc(var(--u)*3px);animation:oak-flash 2.6s ease-out forwards}' +
  '.oak-ov .pg :is(.ghost,.drop,.wire,.tgt,.tgt-box,.tgt-side,.tgt-auto,.guide,.next-ghost,.turn-box){stroke:var(--c)}' +
  '.oak-ov .pg :is(.ghost,.drop,.tgt-auto){fill:color-mix(in srgb,var(--c) 10%,transparent)}.oak-ov .pg :is(.g-pct,.tgt-tag,.next-head,.turn-tag,.turn-knob){fill:var(--c)}' +
  '.oak-ov .pg line:not([class]){stroke:var(--c);stroke-width:calc(var(--u)*3px);stroke-linecap:round}' +
  '.oak-ov .pg-trace{fill:none;stroke:var(--c);stroke-width:calc(var(--u)*3px);stroke-linecap:round;stroke-linejoin:round;opacity:.45}' +
  '.oak-ov .pg-tbox{fill:var(--oak-paper);fill-opacity:.94;stroke:var(--c);stroke-width:calc(var(--u)*2px)}' +
  `.oak-ov .pg-tval{font:600 13px ${FONT};fill:var(--oak-navy);text-anchor:middle;dominant-baseline:central;white-space:pre}` +
  '.oak-ov .pg-caret{fill:var(--c);animation:oak-blink 1s steps(1) infinite}' +
  '.g-fold{fill:var(--oak-brand)}.g-fold,.g-caret{cursor:pointer;pointer-events:all;stroke:transparent;stroke-width:8px}' +
  '.oak-ov .qadd{pointer-events:all;cursor:pointer}.oak-ov .qadd-k,.oak-ov .lock-k{transform:scale(var(--u))}' +
  '.oak-ov .qadd-hit{fill:transparent;stroke:none;pointer-events:all}' +
  '.oak-ov .qadd-dot{fill:var(--oak-paper);stroke:var(--oak-brand-dark);stroke-width:1.5px}.oak-ov .qadd path{fill:none;stroke:var(--oak-brand-dark);stroke-width:1.8px;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}' +
  '.oak-ov .qadd:hover .qadd-dot{fill:var(--oak-brand-dark)}.oak-ov .qadd:hover path{stroke:var(--oak-paper)}' +
  '.oak-ov .trn{pointer-events:all;cursor:grab}.oak-ov .trn-k{transform:scale(var(--u))}.oak-ov .trn-hit{fill:transparent;stroke:none}' +
  '.oak-ov .trn-dot{fill:var(--oak-paper);stroke:var(--oak-brand-dark);stroke-width:1.5px}.oak-ov .trn path{fill:none;stroke:var(--oak-brand-dark);stroke-width:1.6px;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}' +
  '.oak-ov .trn:hover .trn-dot{fill:var(--oak-brand-dark)}.oak-ov .trn:hover path{stroke:var(--oak-paper)}' +
  '.oak-ov .mvh{cursor:move}.oak-ov .turn-box{fill:none;stroke:var(--oak-brand);stroke-width:calc(var(--u)*1.5px)}.oak-ov .turn-knob{r:calc(var(--u)*9px);fill:var(--oak-brand-dark);stroke:var(--oak-paper);stroke-width:calc(var(--u)*2px)}' +
  `.oak-ov .turn-tag{font:700 calc(var(--u)*13px) ${FONT};fill:var(--oak-navy);text-anchor:middle;dominant-baseline:central;paint-order:stroke;stroke:var(--oak-paper);stroke-width:calc(var(--u)*4px);stroke-linejoin:round}` +
  '.oak-ov .join-dot{r:calc(var(--u)*3px);fill:var(--oak-paper);stroke:var(--oak-steel);stroke-width:calc(var(--u)*1.25px)}' +
  '.oak-ov .aim-box{fill:color-mix(in srgb,var(--oak-lime) 28%,transparent);stroke:var(--oak-brand);stroke-width:calc(var(--u)*2.5px)}.oak-ov .aim-no{fill:color-mix(in srgb,var(--oak-steel) 18%,transparent);stroke:var(--oak-steel);stroke-dasharray:calc(var(--u)*5px) calc(var(--u)*4px)}' +
  '.oak-ov .aim-dot{r:calc(var(--u)*5px);fill:var(--oak-paper);stroke:var(--oak-brand-dark);stroke-width:calc(var(--u)*1.5px)}.oak-ov .aim-on{r:calc(var(--u)*7px);fill:var(--oak-brand)}' +
  '.oak-ov .aim-line{fill:none;stroke:var(--oak-brand-dark);stroke-width:calc(var(--u)*2px);stroke-linejoin:round}.oak-ov .aim-head{fill:var(--oak-brand-dark);stroke:none}' +
  `.oak-ov .aim-tag{font:700 calc(var(--u)*12px) ${FONT};fill:var(--oak-navy);text-anchor:middle;paint-order:stroke;stroke:var(--oak-paper);stroke-width:calc(var(--u)*3px)}` +
  '.oak-ov .next-head{fill:var(--oak-navy);stroke:none}.oak-ov .next-ghost{pointer-events:none}' +
  `${GRIPS}{pointer-events:all;r:calc(var(--u)*12px);fill:transparent;stroke:none}` +
  '.oak-ov .rcn{cursor:grab}.oak-ov .rvia{cursor:move}.oak-ov .rmid{cursor:copy}.oak-ov .rseg[data-axis=x]{cursor:ew-resize}.oak-ov .rseg[data-axis=y]{cursor:ns-resize}' +
  '.oak-ov .rm{pointer-events:none}.oak-ov .rk{transform:scale(var(--u))}' +
  '.oak-ov .rm-end circle{fill:var(--oak-brand);stroke:var(--oak-navy);stroke-width:2px}' +
  '.oak-ov .rm-via rect{fill:var(--oak-paper);stroke:var(--oak-navy);stroke-width:2px}' +
  '.oak-ov .rm-seg rect{fill:var(--oak-paper);stroke:var(--oak-navy);stroke-width:1.75px}' +
  '.oak-ov .rm-mid circle{fill:var(--oak-blue);stroke:var(--oak-paper);stroke-width:2px}' +
  '.oak-ov .rcn:hover+.rm circle{r:7.5px;fill:var(--oak-lime)}.oak-ov .rvia:hover+.rm rect,.oak-ov .rseg:hover+.rm rect{fill:var(--oak-lime)}' +
  '.oak-ov .rmid:hover+.rm circle{r:5px;fill:var(--oak-brand-dark)}' +
  `svg[data-oak] .${CLS.label}.${CLS.selected},svg[data-oak] .sq-msg text:not(.sq-num-t),svg[data-oak] .sq-msg .edge-bg{cursor:grab}` +
  // The whole box of a label takes the press, not only its letters.
  `svg[data-oak] :is(.${CLS.label},.sq-msg) text{pointer-events:bounding-box}svg[data-oak] :is(.${CLS.label},.sq-msg) .edge-bg{pointer-events:all}` +
  '.oak-ov .lock circle{fill:var(--oak-navy);stroke:var(--oak-paper);stroke-width:1.5px}.oak-ov .lock-b{fill:var(--oak-paper)}.oak-ov .lock-s{fill:none;stroke:var(--oak-paper);stroke-width:1.4px}' +
  '.oak-ov .box-tag{--k:var(--oak-navy)}.oak-ov .of-value{--k:#2c6a1d}.oak-ov .of-packet{--k:#a83400}.oak-ov .of-table{--k:#1b5789}.oak-ov .of-endpoint{--k:#6b3a8d}' +
  '.oak-ov .box-tag rect{fill:var(--oak-paper);stroke:var(--k);stroke-width:1.2px}.oak-ov .box-tag g{fill:none;stroke:var(--k);stroke-width:2px;stroke-linejoin:round;stroke-linecap:round}' +
  '.oak-ov .box-tag text{font:700 11px "JetBrains Mono",Consolas,monospace;fill:var(--oak-navy)}.oak-ov .box-tag .more{fill:var(--k);text-anchor:end}' +
  '.oak-ov .df{fill:none;stroke-width:calc(var(--u)*2.5px)}.oak-ov .df-add{stroke:#3e8a2c}.oak-ov .df-chg{stroke:#1f6fc4}' +
  '.oak-ov .df-del{stroke:var(--oak-risk);stroke-dasharray:calc(var(--u)*6px) calc(var(--u)*4px)}.oak-ov rect.df-del{fill:color-mix(in srgb,var(--oak-risk) 7%,transparent)}' +
  '.oak-ov .df-e{stroke-width:calc(var(--u)*4px);stroke-linecap:round;opacity:.75}.oak-ov .df-e.df-del{stroke-linecap:butt;stroke-dasharray:calc(var(--u)*8px)}.oak-ov .df-focus{stroke-width:calc(var(--u)*5px);opacity:1}' +
  `.oak-ov .df-txt{font:700 calc(var(--u)*12px) ${FONT};fill:var(--oak-risk);text-anchor:middle;dominant-baseline:middle}` +
  '.oak-ov .df-under:not(.df-focus){opacity:.55}' +
  '.oak-ov .df-txt-out{paint-order:stroke;stroke:var(--oak-paper);stroke-width:calc(var(--u)*3px);stroke-linejoin:round}' +
  '.oak-ov .rv{--k:var(--oak-steel);fill:none;stroke:var(--k);stroke-width:calc(var(--u)*1.75px);stroke-linecap:round;stroke-linejoin:round;opacity:.7;pointer-events:none}' +
  '.oak-ov .rv-critical,.oak-ov .rv-high{--k:var(--oak-risk)}.oak-ov .rv-medium{--k:var(--oak-prop)}.oak-ov rect.rv,.oak-ov circle.rv{fill:color-mix(in srgb,var(--k) 12%,transparent)}.oak-ov path.rv{stroke-width:calc(var(--u)*5px);opacity:.4}' +
  '.oak-ov .rv-on{stroke-width:calc(var(--u)*3px);opacity:1}.oak-ov path.rv-on{stroke-width:calc(var(--u)*6px);opacity:.75}' +
  'html,body{touch-action:none}' +
  '@keyframes oak-flash{0%,75%{opacity:1}100%{opacity:0}}' +
  '@keyframes oak-blink{50%{opacity:0}}' +
  `@media (pointer:coarse){${GRIPS}{r:calc(var(--u)*22px)}.oak-ov .rk{transform:scale(calc(var(--u)*1.25))}.oak-ov .qadd-hit{r:22px}.oak-ov .qadd-dot{r:11px}.oak-ov .trn-hit{r:18px}.oak-ov .trn-dot{r:11px}}` +
  '@media (prefers-reduced-motion:reduce){.oak-ov .peer,.oak-ov .peer.glide{transition:none}.oak-ov .peer-box.flash,.oak-ov .pg-caret{animation:none}}';
