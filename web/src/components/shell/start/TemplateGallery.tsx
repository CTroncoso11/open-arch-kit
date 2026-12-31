import { lazy, Suspense, useLayoutEffect, useRef, useState, type RefObject, type SyntheticEvent } from 'react';
import type { FileKind } from '../../../api/schemas';
import type { Template } from '../../../api/templates';
import { usePreview } from '../../../store/preview';
import { Button } from '../../ui/Button';
import { STARTER_CHOICES } from '../KindPicker';
import { KindThumb } from '../ShapeThumb';
import { useTemplatePreview, useTemplates } from './templates';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import type { Box } from 'oak-format/engine/model/model.js';
import { CLS } from '../../canvas/svg-names';

/** It comes with the canvas, which this screen does without: only a worker that cannot draw needs it here. */
const ErrorBanner = lazy(() => import('../../canvas/CanvasOverlays').then((m) => ({ default: m.ErrorBanner })));

const TYPE_NAME = new Map<FileKind, string>(STARTER_CHOICES);

/** The preview is laid out on an A4 page (297 × 210 mm at 96 dpi), grown to fit wider sheets; the thumbnail zooms onto the content. */
const PAGE_W = 1123;
const PAGE_H = 794;
const PAGE: Box = { x: 0, y: 0, w: PAGE_W, h: PAGE_H };
const MARGIN = 0.86;

/** Bounds of the rendered sheet (title, diagram, legend), else of the diagrams; the whole page when they cannot be measured. */
function contentBox(e: SyntheticEvent<HTMLIFrameElement>): Box {
  const doc = e.currentTarget.contentDocument;
  const sheets = doc?.querySelectorAll(`.${CLS.sheet}`);
  const parts = [...(sheets?.length ? sheets : (doc?.querySelectorAll('svg[data-oak]') ?? []))].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  if (parts.length === 0) return PAGE;
  const x = Math.min(...parts.map((r) => r.left));
  const y = Math.min(...parts.map((r) => r.top));
  return { x, y, w: Math.max(...parts.map((r) => r.right)) - x, h: Math.max(...parts.map((r) => r.bottom)) - y };
}

function fitTransform(box: Box, width: number): string {
  const height = (width * PAGE_H) / PAGE_W;
  const scale = Math.min(1, Math.min(width / box.w, height / box.h) * MARGIN);
  const dx = (width - box.w * scale) / 2 - box.x * scale;
  const dy = (height - box.h * scale) / 2 - box.y * scale;
  return `translate(${dx}px, ${dy}px) scale(${scale})`;
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

interface SheetThumbProps {
  /** The rendered page; undefined while it loads, null when it cannot be rendered. */
  html: string | null | undefined;
  label: string;
  kind: FileKind;
  className?: string;
}

/** A rendered diagram page zoomed onto its content, or the type's icon while there is none. */
export function SheetThumb({ html, label, kind, className = 'rounded-t-[5px] border-b' }: SheetThumbProps) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [content, setContent] = useState<Box>(PAGE);
  return (
    <div ref={box} className={`relative aspect-[297/210] w-full overflow-hidden border-line ${className} ${html ? 'bg-[#fff]' : 'bg-soft'}`}>
      {html ? (
        <iframe
          title={shellTexts().templates.preview(label)}
          srcDoc={html}
          sandbox="allow-same-origin"
          loading="lazy"
          onLoad={(e) => setContent(contentBox(e))}
          tabIndex={-1}
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0"
          style={{ width: Math.max(PAGE_W, content.x + content.w), height: Math.max(PAGE_H, content.y + content.h), transform: fitTransform(content, width) }}
        />
      ) : (
        <div className={`grid size-full place-items-center text-muted [&_svg]:h-12 [&_svg]:w-16 ${html === undefined ? 'animate-pulse' : ''}`}>
          <KindThumb kind={kind} />
        </div>
      )}
    </div>
  );
}

function TemplateThumb({ template }: { template: Template }) {
  return <SheetThumb html={useTemplatePreview(template)} label={template.title} kind={template.type} />;
}

interface CardProps {
  template: Template;
  busy: boolean;
  onUse: (template: Template) => void;
}

function TemplateCard({ template, busy, onUse }: CardProps) {
  return (
    <li className="flex min-w-0 flex-col rounded-md border border-line bg-white transition-colors hover:border-steel">
      <TemplateThumb template={template} />
      <div className="flex flex-1 flex-col gap-1 px-3 pt-2 pb-3">
        <span className="flex items-start gap-1.5">
          <b className="line-clamp-2 min-w-0 flex-1 text-navy" title={template.title}>
            {template.title}
          </b>
          <span className="flex-none rounded-sm border border-steel px-1 text-[9px] font-bold tracking-[.08em] text-blue uppercase">{TYPE_NAME.get(template.type) ?? template.type}</span>
        </span>
        <p className="line-clamp-2 min-h-[2lh] text-xs leading-normal text-muted">{template.description}</p>
        <Button className="mt-1 self-start" disabled={busy} aria-label={shellTexts().templates.useNamed(template.title)} onClick={() => onUse(template)}>
          {shellTexts().templates.use}
        </Button>
      </div>
    </li>
  );
}

interface GalleryProps {
  onUse: (template: Template) => void;
  /** A diagram is being created: the cards wait. */
  busy?: boolean;
  className?: string;
}

/** Template cards with a live thumbnail, filterable by diagram type. Shows an empty state while the server has none. */
export function TemplateGallery({ onUse, busy = false, className = '' }: GalleryProps) {
  const state = useTemplates();
  const fatal = usePreview((s) => s.errorReason === 'missing' || s.errorReason === 'unsupported');
  const [filter, setFilter] = useState<FileKind | 'all'>('all');
  const t = shellTexts().templates;

  if (state.status === 'loading') return <p className="py-8 text-center text-xs text-muted">{t.loading}</p>;
  if (state.status === 'error') return <p className="py-8 text-center text-xs text-risk">{t.failed(state.message)}</p>;
  if (state.templates.length === 0) {
    return <p className="rounded-md border border-dashed border-line px-4 py-8 text-center text-xs text-muted">{t.empty}</p>;
  }

  const types = [...new Set(state.templates.map((template) => template.type))];
  const shown = filter === 'all' ? state.templates : state.templates.filter((template) => template.type === filter);
  const chip = (value: FileKind | 'all', label: string) => (
    <Button key={value} active={filter === value} aria-pressed={filter === value} className="h-6 rounded-full px-2.5" onClick={() => setFilter(value)}>
      {label}
    </Button>
  );

  return (
    <div className={`relative flex min-w-0 flex-col gap-3 ${className}`}>
      {fatal && (
        <Suspense fallback={null}>
          <ErrorBanner />
        </Suspense>
      )}
      {types.length > 1 && (
        <div role="group" aria-label={t.filter} className="flex flex-wrap gap-1.5">
          {chip('all', t.all)}
          {types.map((type) => chip(type, TYPE_NAME.get(type) ?? type))}
        </div>
      )}
      <ul aria-label={shellTexts().common.templates} className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
        {shown.map((template) => (
          <TemplateCard key={template.id} template={template} busy={busy} onUse={onUse} />
        ))}
      </ul>
    </div>
  );
}
