import { runUi } from '../../commands/run';
import { useTools, type TextEdit } from '../../store/tools';
import { InlineTextEditor } from './InlineTextEditor';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

/** Inline editor opened by a double-click on a shape: Enter saves (Shift+Enter: new line), Esc cancels. */
export function ShapeTextEditor() {
  const edit = useTools((s) => s.textEdit);
  return edit ? <InlineTextEditor key={edit.id} text={edit.text} place={edit.place} box={edit.box} label={canvasTexts().textEdit.shapeText} multiline onDone={(text) => finish(edit, text)} /> : null;
}

function finish(edit: TextEdit, text: string | undefined): void {
  if (useTools.getState().textEdit?.id !== edit.id) return;
  useTools.getState().setTextEdit(undefined);
  if (text !== undefined && text !== edit.text) runUi('set_text', { id: edit.id, text });
}
