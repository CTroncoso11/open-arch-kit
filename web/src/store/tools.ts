import { create } from 'zustand';
import type { Box } from 'oak-format/engine/model/model.js';
import type { DrawToolKind } from 'oak-format/engine/model/kinds.js';
import { useDoc, type DocAccess } from './doc';
import type { Inplace } from '../components/canvas/inplace';

export type Tool = 'select' | DrawToolKind | 'comment';

/** A comment-only session draws nothing but comments; a view-only one only selects. */
export const toolAllowed = (tool: Tool, access: DocAccess): boolean => access === 'edit' || tool === 'select' || (tool === 'comment' && access === 'comment');

/** The shape whose text is edited in place. */
export interface TextEdit {
  id: string;
  text: string;
  /** The shape's box in file coordinates; `place` lays the editor over it on screen. */
  box: Box;
  place: Inplace;
}

interface ToolsState {
  tool: Tool;
  setTool: (tool: Tool) => void;
  textEdit: TextEdit | undefined;
  setTextEdit: (edit: TextEdit | undefined) => void;
  findOpen: boolean;
  setFindOpen: (open: boolean) => void;
}

export const useTools = create<ToolsState>()((set) => ({
  tool: 'select',
  setTool: (tool) => set({ tool }),
  textEdit: undefined,
  setTextEdit: (textEdit) => set({ textEdit }),
  findOpen: false,
  setFindOpen: (findOpen) => set({ findOpen }),
}));

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file || s.page !== prev.page) useTools.setState({ textEdit: undefined });
  if (s.access !== prev.access && !toolAllowed(useTools.getState().tool, s.access)) useTools.setState({ tool: 'select' });
});
