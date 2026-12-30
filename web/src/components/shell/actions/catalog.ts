import { createContext, createElement, useContext, type ReactNode } from 'react';
import { commentsOf } from 'oak-format/engine/model/comments.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { dropPositions } from 'oak-format/engine/model/ops.js';
import { DiagramTypeSchema } from '../../../api/schemas';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { langSwitch } from '../../../i18n/lang-switch';
import { useAssist } from '../../../store/assist';
import { useCanvas } from '../../../store/canvas';
import { useComments } from '../../../store/comments';
import { redoable, undoable, useCommentable, useDoc, useEditable, useParsedDoc } from '../../../store/doc';
import { usePopups } from '../../../store/popup';
import { countOf, selectionParts } from '../../../store/selected';
import { useSelection } from '../../../store/selection';
import { toolAllowed, useTools, type Tool } from '../../../store/tools';
import { motionIsFull, useLayout, useUi, type Theme } from '../../../store/ui';
import { useCurrentFile, useEditableKind, useViewKind } from '../../../store/workspace';
import { deleteSelection, duplicateSelection } from '../../canvas/actions';
import { openSelectedLabel } from '../../canvas/label-edit';
import { toRealSize } from '../../canvas/seen-zoom';
import { STACK_ACTIONS, stackEnabled, stackIds, stackSelection } from '../../canvas/stack-actions';
import { useAnimationPanel, usePlayer } from '../../canvas/player/store';
import { useTouchable } from '../../canvas/player/useTouchable';
import { openCloudDialog, useDocAccess } from '../../cloud/doc-actions';
import { useReviewAction } from '../../review/action';
import { logout, useCloud, useCollab } from '../../cloud/state';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { closeSide, isLookTab, openSidePanel, toggleProperties, useSidePanel } from '../side-panels';
import { addSelectionAsStep, commentOnSelection } from './run';
import type { Action, ActionGroup, ActionId, Actions } from './types';

const Catalog = createContext<Actions | undefined>(undefined);

/** Works the list out once for all the bars. */
export const ActionsProvider = ({ children }: { children: ReactNode }): ReactNode => createElement(Catalog, { value: useCatalog() }, children);

export function useActions(): Actions {
  const actions = useContext(Catalog);
  if (!actions) throw new Error('ActionsProvider is missing');
  return actions;
}

const NEXT_THEME: Record<Theme, Theme> = { light: 'dark', dark: 'system', system: 'light' };

/** The colours open from the bar of the selection, which only the select tool has. */
const openFill = (): void => {
  useTools.getState().setTool('select');
  usePopups.getState().toggle('fill');
};

/** Every action of the editor as it is now. This is the only place that says what one is called, its icon, its shortcut and when it can be used. */
function useCatalog(): Actions {
  const file = useCurrentFile();
  const doc = useParsedDoc();
  const access = useDoc((s) => s.access);
  const canUndo = useDoc(undoable);
  const canRedo = useDoc(redoable);
  const autosave = useDoc((s) => s.autosave);
  const editable = useEditable();
  const editableKind = useEditableKind();
  const commentable = useCommentable();
  const isDiagram = DiagramTypeSchema.safeParse(useViewKind()).success;
  const drawable = isDiagram && commentable;
  const tool = useTools((s) => s.tool);
  const findOpen = useTools((s) => s.findOpen);
  const selection = useSelection((s) => s.selection);
  const layout = useLayout();
  const side = useSidePanel();
  const showSide = useUi((s) => s.showSide);
  const filesOpen = useUi((s) => s.filesOpen);
  const pageView = useUi((s) => s.pageView);
  const theme = useUi((s) => s.theme);
  const isMoving = motionIsFull(useUi((s) => s.motion));
  const assistOpen = useAssist((s) => s.open);
  const preset = usePlayer((s) => s.preset);
  const isTrying = usePlayer((s) => s.isTrying);
  const isSearching = usePopups((s) => s.open === 'search');
  const canTouch = useTouchable(isSearching || preset !== undefined) !== undefined;
  const collab = useCollab();
  const user = useCloud((s) => s.user);
  const shared = useDocAccess();

  const review = useReviewAction();

  const texts = islesTexts();
  const { needsConnection } = collabTexts().bar;
  const ui = useUi.getState();
  const isEmpty = selection.kind === 'none';
  /** While an animation plays, the drawing that would change is behind it. */
  const isCovered = preset !== undefined;
  const canEdit = editable && !isCovered;
  const looks = isLookTab(side);
  const pending = doc ? commentsOf(doc).filter((c) => !c.resolved).length : 0;

  const make = (group: ActionGroup, id: ActionId, rest: Omit<Action, 'id' | 'group' | 'name' | 'glyph'> & Partial<Pick<Action, 'glyph'>>): Action => ({ id, group, name: texts.actions[id], glyph: GLYPHS[id], ...rest });
  const drawing = (id: 'select' | 'rect' | 'ellipse' | 'diamond' | 'text' | 'arrow' | 'comment', keys: string): Action => {
    const value: Tool = id;
    const disabled = !drawable || !toolAllowed(value, access);
    return make('draw', id, { keys, on: !disabled && tool === value, disabled, run: () => useTools.getState().setTool(value) });
  };
  /** An action on what is selected. */
  const chosen = (id: ActionId, run: () => void, more: Partial<Action> = {}): Action => make('selection', id, { disabled: isEmpty || !canEdit, ...(isEmpty ? { why: texts.nothingChosen } : {}), run, ...more });
  const order = (id: 'front' | 'forward' | 'backward' | 'back'): Action =>
    chosen(id, () => void stackSelection(id), { disabled: !stackEnabled(id, selection, canEdit), keys: STACK_ACTIONS.find((a) => a.command === id)?.keys });
  const playing = (id: 'build' | 'walkthrough' | 'pulse' | 'scene'): Action => make('animation', id, { on: preset === id && !isTrying, disabled: !file, run: () => usePlayer.getState().play(id) });
  const online = shared.offline ? { disabled: true, why: needsConnection } : {};
  const single = countOf(selection) === 1;

  return {
    files: make('file', 'files', { keys: 'Ctrl O', on: filesOpen, run: ui.toggleFilesOpen }),
    save: make('file', 'save', { keys: 'Ctrl S', hidden: collab || !file, run: () => void useDoc.getState().persist() }),
    versions: make('file', 'versions', { hidden: !shared.isOpen, ...online, run: () => openCloudDialog('versions') }),
    export: make('file', 'export', { disabled: !file, run: () => usePopups.getState().show('export') }),
    autosave: make('file', 'autosave', { hidden: collab, on: autosave, value: autosave ? texts.values.yes : texts.values.no, run: () => useDoc.getState().setAutosave(!autosave) }),
    newtab: make('file', 'newtab', { hidden: collab || !file, run: () => void window.open(`/api/render?file=${encodeURIComponent(file?.path ?? '')}`, '_blank', 'noopener') }),
    arrange: make('draw', 'arrange', { disabled: isCovered || !editableKind || !doc || !isObject(doc.positions), run: () => void useDoc.getState().edit(dropPositions) }),
    undo: make('draw', 'undo', { keys: 'Ctrl Z', disabled: isCovered || !canUndo, run: () => useDoc.getState().undo() }),
    redo: make('draw', 'redo', { keys: 'Ctrl Y', disabled: isCovered || !canRedo, run: () => useDoc.getState().redo() }),
    select: drawing('select', 'V'),
    rect: drawing('rect', 'R'),
    ellipse: drawing('ellipse', 'O'),
    diamond: drawing('diamond', 'D'),
    text: drawing('text', 'T'),
    arrow: drawing('arrow', 'A'),
    comment: drawing('comment', 'C'),
    shapes: make('draw', 'shapes', { keys: 'Alt B', on: layout.palette !== 'hidden', disabled: !file, run: ui.togglePalette }),
    fill: chosen('fill', openFill, { disabled: !canEdit || stackIds(selection).length + selectionParts(selection).edges.length === 0 }),
    rename: chosen('rename', () => void openSelectedLabel(), { keys: 'F2', disabled: isEmpty || !canEdit || !single }),
    duplicate: chosen('duplicate', () => void duplicateSelection(), { keys: 'Ctrl D', disabled: !canEdit || stackIds(selection).length === 0 }),
    stepadd: chosen('stepadd', () => void addSelectionAsStep()),
    commentOn: chosen('commentOn', commentOnSelection, { disabled: isEmpty || !commentable || isCovered }),
    front: order('front'),
    forward: order('forward'),
    backward: order('backward'),
    back: order('back'),
    remove: chosen('remove', () => void deleteSelection(), { keys: shellTexts().shortcuts.deleteKey }),
    play: make('animation', 'play', { disabled: !file, run: () => usePlayer.getState().play(usePlayer.getState().last) }),
    build: playing('build'),
    walkthrough: playing('walkthrough'),
    pulse: playing('pulse'),
    scene: playing('scene'),
    touch: make('animation', 'touch', { on: isTrying, hidden: !canTouch, run: () => usePlayer.getState().tryOut() }),
    steps: make('panels', 'steps', { on: side === 'animation', disabled: !file, run: () => useAnimationPanel.getState().setOpen(side !== 'animation') }),
    code: make('panels', 'code', { keys: 'Alt C', on: layout.code !== 'hidden', disabled: !file, run: ui.toggleCode }),
    props: make('panels', 'props', { on: showSide && side === undefined, disabled: !file, run: toggleProperties }),
    styles: make('panels', 'styles', { on: looks, disabled: !file, run: () => (looks ? closeSide() : openSidePanel('styles')) }),
    comments: make('panels', 'comments', { on: side === 'comments', badge: pending, ...(pending > 0 ? { counted: shellTexts().toolbar.commentsCount(pending) } : {}), disabled: !file, run: useComments.getState().toggle }),
    review: make('panels', 'review', { on: side === 'review', ...review, disabled: isCovered }),
    assist: make('panels', 'assist', { keys: 'Ctrl J', on: assistOpen, run: useAssist.getState().toggle }),
    share: make('people', 'share', { hidden: !shared.canShare, ...online, run: () => openCloudDialog('share') }),
    connect: make('people', 'connect', { run: () => useAssist.getState().setConnecting('editor') }),
    tokens: make('people', 'tokens', { hidden: !collab || !user, run: () => openCloudDialog('tokens') }),
    exit: make('people', 'exit', { hidden: !collab || !user, run: () => (user?.kind === 'guest' ? openCloudDialog('logout') : void logout()) }),
    account: make('people', 'account', { hidden: !collab || user?.kind !== 'google', run: () => openCloudDialog('account') }),
    zoomout: make('view', 'zoomout', { keys: '−', run: () => useCanvas.getState().requestZoom(0.8) }),
    zoom100: make('view', 'zoom100', { keys: '1', run: toRealSize }),
    zoomin: make('view', 'zoomin', { keys: '+', run: () => useCanvas.getState().requestZoom(1.25) }),
    fit: make('view', 'fit', { keys: 'F', run: () => useCanvas.getState().requestFit() }),
    pageview: make('view', 'pageview', { on: pageView, run: ui.togglePageView }),
    find: make('view', 'find', { keys: 'Ctrl F', on: findOpen, disabled: !isDiagram, run: () => useTools.getState().setFindOpen(!findOpen) }),
    theme: make('settings', 'theme', { value: shellTexts().themes[theme], run: () => ui.setTheme(NEXT_THEME[theme]) }),
    motion: make('settings', 'motion', { on: isMoving, value: isMoving ? texts.values.yes : texts.values.no, run: () => ui.setMotion(isMoving ? 'reduced' : 'full') }),
    lang: make('settings', 'lang', { run: () => langSwitch().change() }),
    keys: make('settings', 'keys', { keys: '?', run: () => ui.setShortcutsOpen(true) }),
  };
}

const GLYPHS: Record<ActionId, Action['glyph']> = {
  files: 'files', save: 'autosave', versions: 'versions', export: 'export', autosave: 'autosave', newtab: 'newtab', arrange: 'arrange',
  undo: 'undo', redo: 'redo', select: 'select', rect: 'rect', ellipse: 'ellipse', diamond: 'diamond', text: 'text', arrow: 'arrow', comment: 'comment', shapes: 'shapes',
  fill: 'fill', rename: 'rename', duplicate: 'duplicate', stepadd: 'stepadd', commentOn: 'comment', front: 'front', forward: 'forward', backward: 'backward', back: 'back', remove: 'remove',
  play: 'play', build: 'build', walkthrough: 'walkthrough', pulse: 'pulse', scene: 'scene', touch: 'touch', steps: 'steps',
  code: 'code', props: 'props', styles: 'styles', comments: 'comments', review: 'review', assist: 'assist', share: 'share', connect: 'connect', tokens: 'tokens', exit: 'exit', account: 'remove',
  zoomout: 'zoomout', zoom100: 'zoom100', zoomin: 'zoomin', fit: 'fit', pageview: 'pageview', find: 'find', theme: 'theme', motion: 'motion', lang: 'lang', keys: 'keys',
};

/** The parts of the bars and of the menus, in the order of the approved design. */
export const pick = (actions: Actions, ids: readonly ActionId[]): Action[] => ids.map((id) => actions[id]);
