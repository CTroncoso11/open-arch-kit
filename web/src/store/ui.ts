import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { KEYS, keptFields } from './browser-storage';
import { isSection, type SectionId } from './sections';
import type { EditableFormat } from '../api/schemas';
import { FAMILY_ORDER, type PaletteKind, type ShapeFamily } from 'oak-format/engine/model/catalog.js';
import { ICON_LIB_IDS, type IconLibId } from 'oak-format/engine/model/icons/types.js';

export type ToastTone = 'info' | 'good' | 'bad';

/** A button in a toast, for what the person may want to do about it. */
interface ToastAction {
  label: string;
  run: () => void;
}

const TOAST_MS = 2200;
/** Time to read it and to reach its button. */
const ACTION_TOAST_MS = 7000;

/** A dismissible list shown until closed (conversion losses, for instance). */
export interface Notice {
  title: string;
  items: string[];
}

export type Theme = 'light' | 'dark' | 'system';
/** `system` follows the OS "reduce motion" setting; the other two override it for this panel. */
export type Motion = 'system' | 'full' | 'reduced';

/** Side panels around the canvas; `side` is the right column (inspector, or comments when open). */
export type Panel = 'palette' | 'code' | 'side';

/** docked: a card beside the drawing · drawer: a card over it (bottom sheet on mobile) · hidden. */
export type PanelMode = 'docked' | 'drawer' | 'hidden';

/** Where the controls go: `tablet` has the tools on the left edge, `mobile` has one bar and sheets. */
export type Device = 'desktop' | 'tablet' | 'mobile';

/** How high a sheet is on a phone. `peek` leaves its head and its strip in sight. */
export const SHEET_SIZES = ['peek', 'half', 'tall'] as const;
export type SheetSize = (typeof SHEET_SIZES)[number];

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Layout {
  device: Device;
  mobile: boolean;
  palette: PanelMode;
  code: PanelMode;
  side: PanelMode;
  codeWidth: number;
  sideWidth: number;
  /** Width between the docked cards. */
  canvasWidth: number;
  /** From the edges of the window to where the controls start, past the docked cards. */
  roomLeft: number;
  roomRight: number;
  /** The pages and the zoom go above the dock: there is no width for the three side by side. */
  raised: boolean;
  /** Width of a sheet on a phone that is on its side, where it stands at the right; 0 when it comes from below. */
  aside: number;
  /** On a phone, a panel is open: also while its sheet is away, for the canvas to be touched. */
  hasPanel: boolean;
  /** Height of the sheet that comes from below; 0 when there is none. */
  sheet: number;
  /** What the cards and the controls cover of the canvas: the drawing is fitted and centred in the rest. */
  insets: Insets;
}

const MOBILE_MAX = 640;
const TABLET_MAX = 1024;
/** A phone on its side has the width of a tablet, but not the height for its tools. */
export const MIN_HEIGHT = 480;
/** From the edge of the window to what floats, and between two of them. */
export const EDGE = 12;
/** The same for the sides of a phone. */
export const PHONE_EDGE = 10;
/** Height of an island, and width of the rail and of the dock on the side. */
export const ISLE = 52;
/** Height of the dock. */
export const DOCK = 60;
/** What the pages and the zoom take when they go over the dock. */
export const RAISED = 56;
/** Room that the dock needs to have the pages and the zoom at its sides. */
const WIDE_ROOM: Record<Device, number> = { desktop: 1180, tablet: 790, mobile: Infinity };
const MIN_CANVAS = 480;
export const PALETTE_WIDTH = 272;
export const MIN_CODE = 280;
export const MIN_SIDE = 240;
export const MAX_CODE = 900;
export const MAX_SIDE = 520;
/** From the dock to the sheet that stands over it. */
export const OVER_DOCK = 8;
/** What a sheet leaves free on a phone: under it the dock, and over it the islands, which a finger makes taller. */
const UNDER_SHEET = EDGE + DOCK + OVER_DOCK;
export const OVER_SHEET = EDGE + 56 + EDGE;
const MIN_HALF = 310;
/** The head of a panel without a strip, until the real one is measured. */
const BARE_HEAD = 76;
/** The drawing that must be left over a sheet to be worth moving. */
const MIN_DRAWING = 70;
/** What the island that asks for a piece takes over the dock (`PickIsle`). */
const PICK_ISLE = 76;
const ASIDE = 420;
/** With less than this over the keyboard, a sheet also takes the place of the islands at the top. */
export const MIN_WRITING = 260;
/** The code that is written keeps some lines in sight, and the drawing over it what is left up to this. */
const MIN_LINES = 230;
const MAX_WATCHED = 150;

export interface LayoutInput {
  width: number;
  showPalette: boolean;
  showCode: boolean;
  showSide: boolean;
  codeWidth: number;
  inspectorWidth: number;
  drawer: Panel | undefined;
  picking?: boolean;
  height?: number;
  filesOpen?: boolean;
  assisting?: boolean;
  sheet?: SheetSize;
  peek?: number;
  /** What a notice that stays takes under the top islands. */
  banner?: number;
  /** What the keyboard of a phone covers while the code is written. */
  keyboard?: number;
}

export const deviceFor = (width: number, height = Infinity): Device => (width < MOBILE_MAX || height < MIN_HEIGHT ? 'mobile' : width < TABLET_MAX ? 'tablet' : 'desktop');

/**
 * Fits the panels around a canvas of at least MIN_CANVAS px. When space is short the code panel and the inspector shrink to
 * their minimum so the palette stays in sight; then the palette goes, then the inspector and finally the code panel become
 * drawers.
 */
export function computeLayout(input: LayoutInput): Layout {
  const device = deviceFor(input.width, input.height);
  const panels = placePanels(input, device === 'mobile');
  const card = (mode: PanelMode, width: number): number => (mode === 'docked' ? width + EDGE : 0);
  const mobile = device === 'mobile';
  const edge = mobile ? PHONE_EDGE : EDGE;
  const roomLeft = edge + card(panels.palette, PALETTE_WIDTH) + card(panels.code, panels.codeWidth);
  const hasPanel = mobile && (input.filesOpen === true || input.assisting === true || [panels.palette, panels.code, panels.side].includes('drawer'));
  const hasSheet = hasPanel && !input.picking;
  const aside = mobile && input.width >= MOBILE_MAX ? Math.min(ASIDE, Math.round(input.width / 2)) : 0;
  const roomRight = edge + (hasSheet && aside > 0 ? aside + edge : 0) + card(panels.side, panels.sideWidth);
  const raised = input.width - roomLeft - roomRight < WIDE_ROOM[device];
  const top = EDGE + ISLE + EDGE;
  const { height = Infinity, sheet: size = 'half', peek = BARE_HEAD, banner = 0, keyboard = 0 } = input;
  const heights = hasSheet && aside === 0 && height < Infinity ? sheetHeights(height, peek) : undefined;
  const overDock = mobile ? (hasPanel && input.picking ? PICK_ISLE : 0) : raised ? RAISED : 0;
  const insets: Insets = {
    top: top + banner,
    right: roomRight + (device === 'desktop' ? ISLE + EDGE : 0),
    bottom: Math.max(heights ? UNDER_SHEET + usefulHeight(heights, size, height - top - UNDER_SHEET) + EDGE : EDGE + DOCK + EDGE + overDock, keyboard && keyboard + EDGE),
    left: roomLeft + (device === 'tablet' ? ISLE + EDGE : 0),
  };
  const layout: Layout = { ...panels, device, mobile, roomLeft, roomRight, raised, aside, hasPanel, sheet: heights?.[size] ?? 0, insets };
  return heights && keyboard > 0 ? { ...layout, ...overKeyboard(height, keyboard, insets) } : layout;
}

/** While the code is written on a phone, the sheet and the drawing share what is left over the keyboard. */
function overKeyboard(height: number, keyboard: number, insets: Insets): Pick<Layout, 'sheet' | 'insets'> {
  const under = keyboard + OVER_DOCK;
  const room = height - under - OVER_SHEET;
  if (room < MIN_WRITING) return { sheet: height - under - PHONE_EDGE, insets: { ...insets, bottom: keyboard + EDGE } };
  const sheet = room - Math.max(MIN_DRAWING, Math.min(MAX_WATCHED, room - MIN_LINES));
  return { sheet, insets: { ...insets, bottom: under + sheet + EDGE } };
}

/** The three heights of a sheet in a window of `height`; `peek` is what its head takes. */
export function sheetHeights(height: number, peek: number): Record<SheetSize, number> {
  const tall = Math.max(peek, height - OVER_SHEET - UNDER_SHEET);
  const half = Math.min(tall, Math.max(MIN_HALF, Math.round(height / 2)));
  return { peek: Math.min(peek, half), half, tall };
}

/** The height that the drawing makes room for: that of the sheet, or that of the next lower size when it leaves nothing to look at. */
function usefulHeight(heights: Record<SheetSize, number>, size: SheetSize, room: number): number {
  const lower = SHEET_SIZES.slice(0, SHEET_SIZES.indexOf(size) + 1).reverse();
  const fit = lower.find((one) => room - heights[one] >= MIN_DRAWING);
  return fit ? heights[fit] : 0;
}

type PlacedPanels = Pick<Layout, Panel | 'codeWidth' | 'sideWidth' | 'canvasWidth'>;

function placePanels({ width, showPalette, showCode, showSide, codeWidth, inspectorWidth, drawer }: LayoutInput, mobile: boolean): PlacedPanels {
  const away = (panel: Panel): PanelMode => (drawer === panel ? 'drawer' : 'hidden');
  const sideAway: PanelMode = showSide ? 'drawer' : 'hidden';
  if (mobile) return { palette: away('palette'), code: away('code'), side: sideAway, codeWidth, sideWidth: inspectorWidth, canvasWidth: width };
  const room = width - MIN_CANVAS;
  const code = showCode ? codeWidth : 0;
  const docked = (palette: boolean, codeW: number, sideW: number, fits = true): PlacedPanels => {
    const side = fits && showSide;
    const codeDocked = showCode && codeW > 0;
    return {
      palette: palette ? 'docked' : away('palette'),
      code: codeDocked ? 'docked' : away('code'),
      side: side ? 'docked' : sideAway,
      codeWidth: codeDocked ? codeW : codeWidth,
      sideWidth: showSide ? sideW : inspectorWidth,
      canvasWidth: width - (palette ? PALETTE_WIDTH : 0) - (codeDocked ? codeW : 0) - (side ? sideW : 0),
    };
  };

  const sideWanted = showSide ? inspectorWidth : 0;
  const minSide = showSide ? MIN_SIDE : 0;
  if (showPalette && PALETTE_WIDTH + code + sideWanted <= room) return docked(true, code, sideWanted);
  if (showPalette) {
    const left = room - PALETTE_WIDTH;
    const least = showCode ? MIN_CODE : 0;
    const codeW = Math.min(code, Math.max(least, left - sideWanted));
    const sideW = Math.min(sideWanted, left - codeW);
    if (codeW >= least && sideW >= minSide) return docked(true, codeW, sideW);
  }
  if (code + sideWanted <= room) return docked(false, code, sideWanted);
  const minCode = showCode ? MIN_CODE : 0;
  const narrowCode = Math.max(minCode, room - sideWanted);
  if (narrowCode + sideWanted <= room) return docked(false, narrowCode, sideWanted);
  const narrowSide = Math.max(minSide, room - minCode);
  if (minCode + narrowSide <= room) return docked(false, minCode, narrowSide);
  return docked(false, showCode && room >= MIN_CODE ? Math.min(codeWidth, room) : 0, inspectorWidth, false);
}

/** The person uses a finger. */
export const isCoarse = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export const resolveTheme = (theme: Theme, prefersDark: boolean): 'light' | 'dark' => (theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme);

const darkQuery = (): MediaQueryList | undefined => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined);

/** The theme on the screen now; draws again when the system or the person changes it. */
export function useDark(): boolean {
  const theme = useUi((s) => s.theme);
  const prefersDark = useSyncExternalStore(
    (onChange) => {
      const media = darkQuery();
      media?.addEventListener('change', onChange);
      return () => media?.removeEventListener('change', onChange);
    },
    () => darkQuery()?.matches ?? false,
  );
  return resolveTheme(theme, prefersDark) === 'dark';
}

/** Sets the `dark` class and color-scheme on <html>; with `system`, follows the OS until the returned function is called. */
export function applyTheme(theme: Theme): () => void {
  const media = darkQuery();
  const paint = (): void => {
    const dark = resolveTheme(theme, media?.matches ?? false) === 'dark';
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  };
  paint();
  if (theme !== 'system' || !media) return () => undefined;
  media.addEventListener('change', paint);
  return () => media.removeEventListener('change', paint);
}

const reduceQuery = (): MediaQueryList | undefined => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined);

export const motionIsFull = (motion: Motion): boolean => (motion === 'system' ? !(reduceQuery()?.matches ?? false) : motion === 'full');

/** Marks <html> with the chosen override, read by the CSS and the canvas animations. */
export function applyMotion(motion: Motion): void {
  document.documentElement.classList.toggle('motion-full', motion === 'full');
  document.documentElement.classList.toggle('motion-reduced', motion === 'reduced');
}

interface UiState {
  showPalette: boolean;
  showCode: boolean;
  /** The card on the right: the properties, or the panel of `side-panels.ts` that is open. */
  showSide: boolean;
  /** Whether the file drawer is open; reset on reload. */
  filesOpen: boolean;
  /** The assistant is open: its own store says when, and `panels/one-sheet.ts` says it here. */
  assisting: boolean;
  /** Open state per palette section id (`shapes:<family>`, `tech:<category>`). */
  paletteOpen: Record<string, boolean>;
  /** Families shown in the palette for each diagram type; missing means FAMILY_DEFAULTS. */
  paletteFamilies: Partial<Record<string, ShapeFamily[]>>;
  /** Last catalog entries the person added, newest first. */
  recentShapes: string[];
  /** Last library icons the person added, newest first (at most 12). */
  recentIcons: string[];
  /** Icon libraries shown as sections in the palette. */
  paletteIconLibs: IconLibId[];
  /** Connection preset armed for the next canvas connection. */
  edgePreset: string | undefined;
  codeWidth: number;
  inspectorWidth: number;
  /** Shows the sheet a diagram is exported on, instead of the free canvas. */
  pageView: boolean;
  /** The sections of the panels that the person closed. */
  closedSections: SectionId[];
  theme: Theme;
  motion: Motion;
  /** Window width the layout is computed for. */
  viewport: number;
  viewportHeight: number;
  /** The palette or the code while they have no place of their own; the right card has `showSide`. */
  drawer: Panel | undefined;
  /** The height of the sheet of a phone; every panel opens at `half`. */
  sheet: SheetSize;
  /** What the head of the open sheet takes, with its strip. */
  peek: number;
  /** What the notice of a document that will be deleted takes under the top islands. */
  banner: number;
  /** What the keyboard of a phone covers while the code is written; 0 when it is for something else. */
  keyboard: number;
  /** The canvas is asked for something to touch: a panel over it gives it its place. */
  picking: boolean;
  shortcutsOpen: boolean;
  toast: string | undefined;
  toastTone: ToastTone;
  toastAction: ToastAction | undefined;
  notice: Notice | undefined;
  newFormat: EditableFormat;
  togglePalette: () => void;
  toggleCode: () => void;
  toggleSide: () => void;
  setSide: (open: boolean) => void;
  setSheet: (sheet: SheetSize) => void;
  togglePageView: () => void;
  toggleSection: (id: SectionId) => void;
  closeFiles: () => void;
  toggleFilesOpen: () => void;
  setPaletteOpen: (id: string, open: boolean) => void;
  setPaletteFamilies: (kind: PaletteKind, families: readonly ShapeFamily[]) => void;
  rememberShape: (id: string) => void;
  rememberIcon: (name: string) => void;
  setPaletteIconLibs: (libs: readonly IconLibId[]) => void;
  setEdgePreset: (preset: string | undefined) => void;
  setViewport: (width: number, height?: number) => void;
  setCodeWidth: (w: number) => void;
  setInspectorWidth: (w: number) => void;
  setTheme: (theme: Theme) => void;
  setMotion: (motion: Motion) => void;
  setShortcutsOpen: (open: boolean) => void;
  notify: (msg: string, tone?: ToastTone, action?: ToastAction) => void;
  showNotice: (notice: Notice | undefined) => void;
  setNewFormat: (format: EditableFormat) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

const initialViewport = (): number => (typeof window === 'undefined' ? 1440 : window.innerWidth);

type LayoutPrefs = Omit<LayoutInput, 'width' | 'height'> & { viewport: number; viewportHeight: number };

export const layoutOf = (s: LayoutPrefs): Layout => computeLayout({ ...s, width: s.viewport, height: s.viewportHeight });

interface PersistedUi {
  showPalette: boolean;
  paletteOpen: Record<string, boolean>;
  paletteFamilies: Partial<Record<string, ShapeFamily[]>>;
  recentShapes: string[];
  recentIcons: string[];
  paletteIconLibs: IconLibId[];
  showCode: boolean;
  showSide: boolean;
  codeWidth: number;
  inspectorWidth: number;
  newFormat: EditableFormat;
  pageView: boolean;
  closedSections: SectionId[];
  theme: Theme;
  motion: Motion;
}

const RECENT_ICONS_MAX = 12;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const FAMILY_IDS: ReadonlySet<string> = new Set(FAMILY_ORDER);
const ICON_LIB_IDS_SET: ReadonlySet<string> = new Set(ICON_LIB_IDS);

const iconLibsOf = (value: unknown): IconLibId[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((id): id is IconLibId => typeof id === 'string' && ICON_LIB_IDS_SET.has(id)))]
    : [];

/** The version where the drawing took the whole window: before it the panels were open for everyone, so what was kept says nothing. */
const CANVAS_FIRST = 3;

function migrateUi(persisted: unknown, version = CANVAS_FIRST): PersistedUi {
  const rest = isRecord(persisted) ? persisted : {};
  const isOpen = (value: unknown): boolean => version >= CANVAS_FIRST && value === true;
  const paletteOpen = isRecord(rest.paletteOpen)
    ? Object.fromEntries(Object.entries(rest.paletteOpen).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'))
    : {};
  const paletteFamilies = isRecord(rest.paletteFamilies)
    ? Object.fromEntries(
        Object.entries(rest.paletteFamilies).flatMap(([kind, value]) =>
          Array.isArray(value) ? [[kind, value.filter((f): f is ShapeFamily => typeof f === 'string' && FAMILY_IDS.has(f))]] : [],
        ),
      )
    : {};
  const recentShapes = Array.isArray(rest.recentShapes) ? rest.recentShapes.filter((id): id is string => typeof id === 'string').slice(0, 8) : [];
  const recentIcons = Array.isArray(rest.recentIcons)
    ? rest.recentIcons.filter((id): id is string => typeof id === 'string').slice(0, RECENT_ICONS_MAX)
    : [];
  const paletteIconLibs = iconLibsOf(rest.paletteIconLibs);
  const theme: Theme = rest.theme === 'light' || rest.theme === 'dark' ? rest.theme : 'system';
  const motion: Motion = rest.motion === 'full' || rest.motion === 'reduced' ? rest.motion : 'system';
  return {
    showPalette: isOpen(rest.showPalette),
    paletteOpen,
    paletteFamilies,
    recentShapes,
    recentIcons,
    paletteIconLibs,
    showCode: isOpen(rest.showCode),
    showSide: isOpen(rest.showSide),
    codeWidth: typeof rest.codeWidth === 'number' ? rest.codeWidth : 460,
    inspectorWidth: typeof rest.inspectorWidth === 'number' ? rest.inspectorWidth : 300,
    newFormat: rest.newFormat === 'json' ? 'json' : 'oak',
    pageView: rest.pageView === true,
    closedSections: Array.isArray(rest.closedSections) ? rest.closedSections.filter(isSection) : [],
    theme,
    motion,
  };
}

export const useUi = create<UiState>()(
  persist(
    (set, get) => {
      /** Docked panel: hide it. Shown as a drawer: close it. Otherwise ask for it docked, or as a drawer when it does not fit. */
      const toggle = (panel: 'palette' | 'code'): void => {
        const s = get();
        const layout = layoutOf(s);
        const mode = layout[panel];
        const show = (on: boolean): Partial<LayoutPrefs> => (panel === 'palette' ? { showPalette: on } : { showCode: on });
        if (mode !== 'hidden') {
          set({ ...show(false), drawer: undefined });
          return;
        }
        const wanted = show(true);
        const docks = layoutOf({ ...s, ...wanted, drawer: undefined })[panel] === 'docked';
        set({ ...wanted, drawer: docks ? undefined : panel, ...(layout.mobile ? { showSide: false, filesOpen: false } : {}) });
      };
      /** On a phone there is one sheet at a time. */
      const setSide = (showSide: boolean): void => {
        set(showSide && layoutOf(get()).mobile ? { showSide, drawer: undefined, filesOpen: false } : { showSide });
      };
      return {
        showPalette: false,
        showCode: false,
        showSide: false,
        filesOpen: false,
        assisting: false,
        paletteOpen: {},
        paletteFamilies: {},
        recentShapes: [],
        recentIcons: [],
        paletteIconLibs: [],
        edgePreset: undefined,
        codeWidth: 460,
        inspectorWidth: 300,
        pageView: false,
        closedSections: [],
        theme: 'system',
        motion: 'system',
        viewport: initialViewport(),
        viewportHeight: typeof window === 'undefined' ? 900 : window.innerHeight,
        drawer: undefined,
        sheet: 'half',
        peek: BARE_HEAD,
        banner: 0,
        keyboard: 0,
        picking: false,
        shortcutsOpen: false,
        toast: undefined,
        toastTone: 'info',
        toastAction: undefined,
        notice: undefined,
        newFormat: 'oak',
        togglePalette: () => toggle('palette'),
        toggleCode: () => toggle('code'),
        toggleSide: () => setSide(!get().showSide),
        setSide,
        setSheet: (sheet) => set({ sheet }),
        toggleSection: (id) => set((s) => ({ closedSections: s.closedSections.includes(id) ? s.closedSections.filter((other) => other !== id) : [...s.closedSections, id] })),
        togglePageView: () => set((s) => ({ pageView: !s.pageView })),
        closeFiles: () => set({ filesOpen: false }),
        toggleFilesOpen: () => set((s) => ({ filesOpen: !s.filesOpen, ...(!s.filesOpen && layoutOf(s).mobile ? { drawer: undefined, showSide: false } : {}) })),
        setPaletteOpen: (id, open) => set((s) => ({ paletteOpen: { ...s.paletteOpen, [id]: open } })),
        setPaletteFamilies: (kind, families) => set((s) => ({ paletteFamilies: { ...s.paletteFamilies, [kind]: [...families] } })),
        rememberShape: (id) => set((s) => ({ recentShapes: [id, ...s.recentShapes.filter((x) => x !== id)].slice(0, 8) })),
        rememberIcon: (name) =>
          set((s) => ({ recentIcons: [name, ...s.recentIcons.filter((x) => x !== name)].slice(0, RECENT_ICONS_MAX) })),
        setPaletteIconLibs: (libs) => set({ paletteIconLibs: iconLibsOf(libs) }),
        setEdgePreset: (edgePreset) => set({ edgePreset }),
        setViewport: (viewport, viewportHeight = get().viewportHeight) => set({ viewport, viewportHeight }),
        setCodeWidth: (codeWidth) => set({ codeWidth: Math.min(MAX_CODE, Math.max(MIN_CODE, codeWidth)) }),
        setInspectorWidth: (inspectorWidth) => set({ inspectorWidth: Math.min(MAX_SIDE, Math.max(MIN_SIDE, inspectorWidth)) }),
        setTheme: (theme) => set({ theme }),
        setMotion: (motion) => set({ motion }),
        setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
        notify(toast, toastTone = 'info', toastAction) {
          clearTimeout(toastTimer);
          set({ toast, toastTone, toastAction });
          toastTimer = setTimeout(() => set({ toast: undefined }), toastAction ? ACTION_TOAST_MS : TOAST_MS);
        },
        showNotice: (notice) => set({ notice }),
        setNewFormat: (newFormat) => set({ newFormat }),
      };
    },
    {
      name: KEYS.ui,
      storage: keptFields(),
      version: CANVAS_FIRST,
      migrate: migrateUi,
      merge: (persisted, current) => {
        const kept = migrateUi(persisted);
        // A sheet over the drawing is never what somebody wants to find first.
        return { ...current, ...kept, showSide: kept.showSide && !layoutOf(current).mobile };
      },
      partialize: ({
        showPalette,
        paletteOpen,
        paletteFamilies,
        recentShapes,
        recentIcons,
        paletteIconLibs,
        showCode,
        showSide,
        codeWidth,
        inspectorWidth,
        newFormat,
        pageView,
        closedSections,
        theme,
        motion,
      }): PersistedUi => ({
        showPalette,
        paletteOpen,
        paletteFamilies,
        recentShapes,
        recentIcons,
        paletteIconLibs,
        showCode,
        showSide,
        codeWidth,
        inspectorWidth,
        newFormat,
        pageView,
        closedSections,
        theme,
        motion,
      }),
    },
  ),
);

// A sheet opens at half, and keeps its height while one panel takes the place of another.
useUi.subscribe((s, prev) => {
  if (s.sheet !== 'half' && layoutOf(prev).sheet === 0 && layoutOf(s).sheet > 0) s.setSheet('half');
});

/** The part of the canvas that nothing covers, for who is not a component. */
export const currentInsets = (): Insets => layoutOf(useUi.getState()).insets;

export const useLayout = (): Layout =>
  computeLayout({
    width: useUi((s) => s.viewport),
    showPalette: useUi((s) => s.showPalette),
    showCode: useUi((s) => s.showCode),
    showSide: useUi((s) => s.showSide),
    height: useUi((s) => s.viewportHeight),
    codeWidth: useUi((s) => s.codeWidth),
    inspectorWidth: useUi((s) => s.inspectorWidth),
    drawer: useUi((s) => s.drawer),
    picking: useUi((s) => s.picking),
    filesOpen: useUi((s) => s.filesOpen),
    assisting: useUi((s) => s.assisting),
    sheet: useUi((s) => s.sheet),
    peek: useUi((s) => s.peek),
    banner: useUi((s) => s.banner),
    keyboard: useUi((s) => s.keyboard),
  });
