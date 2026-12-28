import { useEffect } from 'react';
import { useDoc } from '../../store/doc';
import { useToastPlace } from './isles/places';
import { Button } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { shellTexts } from '../../../../src/i18n/shell.ts';

export const AGENT_TOAST_MS = 12_000;
/** Room for the other toast. */
const BESIDE_TOAST = 68;

/** Tells the person the agent changed a file (MCP canvas_edit) and offers to undo it when it is the open document. */
export function AgentToast() {
  const change = useDoc((s) => s.agentChange);
  const file = useDoc((s) => s.file);

  useEffect(() => {
    if (!change) return;
    const timer = setTimeout(() => useDoc.getState().dismissAgent(), AGENT_TOAST_MS);
    return () => clearTimeout(timer);
  }, [change]);

  const place = useToastPlace(BESIDE_TOAST);
  if (!change) return null;
  const t = shellTexts().agentToast;
  const undoable = change.before !== undefined && change.file === file;
  const message = `${t.changed(change.file)}${change.summary ? `: ${change.summary}` : ''}`;

  return (
    <section
      role="status"
      aria-label={t.label}
      style={place}
      className="fixed z-50 flex w-max max-w-[min(640px,calc(100vw-24px))] -translate-x-1/2 animate-grow items-center gap-2.5 rounded-[16px_16px_16px_5px] bg-navy py-1.5 pr-1.5 pl-3.5 text-xs text-white shadow-isle"
    >
      <span aria-hidden className="size-2 flex-none rounded-full bg-lime" />
      <span className="min-w-0 truncate" title={message}>
        {message}
      </span>
      {undoable && (
        <Button className="flex-none" onClick={() => void useDoc.getState().undoAgent()}>
          {shellTexts().common.undo}
        </Button>
      )}
      <Button variant="ghost" className="h-7 flex-none px-1.5 text-white hover:enabled:bg-white/10" aria-label={t.dismiss} onClick={() => useDoc.getState().dismissAgent()}>
        <Glyph name="close" className="size-4" />
      </Button>
    </section>
  );
}
