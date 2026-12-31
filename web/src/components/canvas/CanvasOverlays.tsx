import { useMemo } from 'react';
import { isBlankDiagram } from '../../spec/blank';
import { currentDoc, useDoc, useEditable } from '../../store/doc';
import { usePreview, type PreviewErrorReason } from '../../store/preview';
import { reloadPage } from '../../store/reload';
import { useLayout, useUi } from '../../store/ui';
import { noticeClass } from '../shell/isles/places';
import { graphKind } from 'oak-format/engine/model/ops.js';
import { Button } from '../ui/Button';
import { addAtCenter } from './actions';
import { twinItem } from './draw-node';
import { useFreeCanvas } from './free-canvas';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

/** The free canvas is light paper in both themes, so text on it keeps its light-theme colour. */
const useHintColor = (): string => (useFreeCanvas() ? 'text-[#655f59]' : 'text-muted');

const WORTH_ANOTHER_TRY: ReadonlySet<PreviewErrorReason | undefined> = new Set(['crash', 'offline', 'server']);

/** `stacked` in the notices of the editor; alone it sits at the top of who holds it. */
export function ErrorBanner({ stacked = false }: { stacked?: boolean }) {
  const error = usePreview((s) => s.error);
  const diagnostics = usePreview((s) => s.diagnostics);
  const reason = usePreview((s) => s.errorReason);
  const retry = usePreview((s) => s.retry);
  const drawAnyway = usePreview((s) => s.drawAnyway);
  if (error === undefined) return null;
  const first = diagnostics[0];
  const isNewer = reason === 'newer';
  const isBig = reason === 'big';
  const isCalm = isNewer || isBig;
  const text = isNewer ? fourPanelTexts().format.newer : isBig ? error : first ? canvasTexts().errorBanner.line(first.line, first.message, diagnostics.length - 1) : error;
  const texts = panelTexts().preview;
  return (
    <div
      role={isCalm ? 'status' : 'alert'}
      title={error}
      className={noticeClass(isCalm ? 'warn' : 'bad', `!flex-nowrap !text-left ${isCalm ? '' : 'font-mono'} ${stacked ? '' : 'absolute top-3 right-3 left-3 z-10 mx-auto max-w-3xl'}`)}
    >
      <span className="line-clamp-3 flex-1 whitespace-pre-wrap">{text}</span>
      {WORTH_ANOTHER_TRY.has(reason) && (
        <Button className="shrink-0 rounded-full" onClick={retry}>
          {texts.tryAgain}
        </Button>
      )}
      {isBig && (
        <Button className="shrink-0 rounded-full" onClick={drawAnyway}>
          {texts.drawAnyway}
        </Button>
      )}
      {(reason === 'missing' || isNewer) && (
        <Button className="shrink-0 rounded-full" onClick={() => void reloadPage()}>
          {texts.reload}
        </Button>
      )}
    </div>
  );
}

/** The engine writes its notices to go after a place, so they start with a small letter. */
const asSentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const CHART_CODE = /^chart-[a-z-]+: /;

/** What the drawing left out, such as a style that does not exist, and what a chart cannot show well. The code panel says the first ones on their line, so those are for when it is closed. */
export function NoticeBanner() {
  const meta = usePreview((s) => (s.error === undefined ? s.meta : undefined));
  const showCode = useUi((s) => s.showCode);
  const ofCharts = (meta?.warnings ?? []).filter((line) => CHART_CODE.test(line)).map((line) => line.replace(CHART_CODE, ''));
  const lines = [...(showCode ? [] : (meta?.notices ?? []).map(({ message }) => message)), ...ofCharts];
  const [first] = lines;
  if (first === undefined) return null;
  return (
    <p role="status" className={noticeClass('warn', 'm-0 max-w-3xl')}>
      <span className="line-clamp-3">{canvasTexts().notice(asSentence(first), lines.length - 1)}</span>
    </p>
  );
}

export function EmptyState() {
  const hasHtml = usePreview((s) => s.html !== undefined);
  const busy = usePreview((s) => s.busy);
  const color = useHintColor();
  const { insets } = useLayout();
  if (hasHtml) return null;
  return (
    <div style={insets} className={`pointer-events-none absolute grid place-items-center ${color}`}>
      {busy ? canvasTexts().emptyState.generating : canvasTexts().emptyState.none}
    </div>
  );
}

export function BlankHint() {
  const editable = useEditable();
  const file = useDoc((s) => s.file);
  const text = useDoc((s) => s.text);
  const page = useDoc((s) => s.page);
  const hasHtml = usePreview((s) => s.html !== undefined);
  const color = useHintColor();
  const { insets } = useLayout();
  const { blank, first } = useMemo(() => {
    const doc = currentDoc();
    return { blank: doc !== undefined && isBlankDiagram(doc), first: doc && twinItem(graphKind(doc), 'rect') };
  }, [file, text, page]);
  if (!editable || !blank || !hasHtml) return null;
  return (
    <div style={insets} className={`pointer-events-none absolute grid place-content-center justify-items-center gap-3 px-6 text-center text-sm ${color}`}>
      <p role="status">{canvasTexts().blankHint.text(first !== undefined)}</p>
      {first && (
        <Button variant="primary" className="pointer-events-auto h-9 px-4 text-[13px]" onClick={() => addAtCenter(first)}>
          {canvasTexts().blankHint.addFirst}
        </Button>
      )}
    </div>
  );
}
