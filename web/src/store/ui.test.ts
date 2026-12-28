// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMotion, computeLayout, currentInsets, deviceFor, EDGE, ISLE, layoutOf, motionIsFull, PALETTE_WIDTH, PHONE_EDGE, resolveTheme, type LayoutInput, useUi } from './ui';

const initial = useUi.getState();

beforeEach(() => {
  localStorage.clear();
  useUi.setState(initial, true);
});

afterEach(() => {
  vi.useRealTimers();
});

function stored(): unknown {
  const raw = localStorage.getItem('oak-ui');
  return raw === null ? undefined : JSON.parse(raw);
}

describe('useUi', () => {
  it('starts with the drawing alone, and toggles the palette, the code and the right card', () => {
    useUi.getState().setViewport(1920, 1000);
    expect(useUi.getState()).toMatchObject({ showPalette: false, showCode: false, showSide: false });
    useUi.getState().togglePalette();
    useUi.getState().toggleCode();
    useUi.getState().toggleSide();
    expect(useUi.getState()).toMatchObject({ showPalette: true, showCode: true, showSide: true, drawer: undefined });
    useUi.getState().togglePalette();
    useUi.getState().toggleSide();
    expect(useUi.getState()).toMatchObject({ showPalette: false, showCode: true, showSide: false });
  });

  it('a panel closed as a drawer does not come back beside a wider window', () => {
    useUi.setState({ showCode: true, showSide: true, viewport: 700, viewportHeight: 900, drawer: undefined });
    expect(layoutOf(useUi.getState()).code).toBe('hidden');
    useUi.getState().toggleCode();
    expect(layoutOf(useUi.getState()).code).toBe('drawer');
    useUi.getState().toggleCode();
    useUi.getState().setViewport(1920, 1000);
    expect(layoutOf(useUi.getState()).code).toBe('hidden');
  });

  it('a phone on its side has its sheet at the right, and the drawing beside it', () => {
    useUi.setState({ viewport: 844, viewportHeight: 390, showSide: false });
    const { aside, roomRight } = layoutOf(useUi.getState());
    expect([aside, roomRight]).toEqual([420, PHONE_EDGE]);
    useUi.getState().setSide(true);
    expect(layoutOf(useUi.getState())).toMatchObject({ side: 'drawer', roomRight: PHONE_EDGE + 420 + PHONE_EDGE });
    useUi.getState().setViewport(390, 844);
    expect(layoutOf(useUi.getState())).toMatchObject({ aside: 0, roomRight: PHONE_EDGE });
  });

  it('opens and closes the file drawer', () => {
    expect(useUi.getState().filesOpen).toBe(false);
    useUi.getState().toggleFilesOpen();
    expect(useUi.getState().filesOpen).toBe(true);
    useUi.getState().closeFiles();
    expect(useUi.getState().filesOpen).toBe(false);
    useUi.getState().toggleFilesOpen();
    expect(useUi.getState().filesOpen).toBe(true);
    useUi.getState().toggleFilesOpen();
    expect(useUi.getState().filesOpen).toBe(false);
  });

  it.each([
    [100, 280],
    [280, 280],
    [500, 500],
    [900, 900],
    [2000, 900],
  ])('clamps code width %i to %i', (input, expected) => {
    useUi.getState().setCodeWidth(input);
    expect(useUi.getState().codeWidth).toBe(expected);
  });

  it.each([
    [0, 240],
    [240, 240],
    [400, 400],
    [520, 520],
    [800, 520],
  ])('clamps inspector width %i to %i', (input, expected) => {
    useUi.getState().setInspectorWidth(input);
    expect(useUi.getState().inspectorWidth).toBe(expected);
  });

  it('notify shows a toast that clears after 2200ms', () => {
    vi.useFakeTimers();
    useUi.getState().notify('Guardado');
    expect(useUi.getState()).toMatchObject({ toast: 'Guardado', toastTone: 'info' });
    vi.advanceTimersByTime(2199);
    expect(useUi.getState().toast).toBe('Guardado');
    vi.advanceTimersByTime(1);
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('a new notify restarts the timer and keeps its tone', () => {
    vi.useFakeTimers();
    useUi.getState().notify('Primero');
    vi.advanceTimersByTime(2000);
    useUi.getState().notify('Error al guardar', 'bad');
    vi.advanceTimersByTime(2000);
    expect(useUi.getState()).toMatchObject({ toast: 'Error al guardar', toastTone: 'bad' });
    vi.advanceTimersByTime(200);
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('showNotice sets and clears the notice', () => {
    const notice = { title: 'Pérdidas de conversión', items: ['estilo', 'color'] };
    useUi.getState().showNotice(notice);
    expect(useUi.getState().notice).toEqual(notice);
    useUi.getState().showNotice(undefined);
    expect(useUi.getState().notice).toBeUndefined();
  });

  it('persists layout preferences and newFormat but not transient state', () => {
    useUi.getState().setNewFormat('json');
    useUi.getState().setCodeWidth(600);
    useUi.getState().notify('Hola');
    useUi.getState().toggleFilesOpen();
    expect(useUi.getState().newFormat).toBe('json');
    expect(stored()).toEqual({
      state: {
        showPalette: false,
        paletteOpen: {},
        paletteFamilies: {},
        recentShapes: [],
        recentIcons: [],
        paletteIconLibs: [],
        showCode: false,
        showSide: false,
        codeWidth: 600,
        inspectorWidth: 300,
        newFormat: 'json',
        theme: 'system',
        pageView: false,
        closedSections: [],
        motion: 'system',
      },
      version: 3,
    });
  });

  it('persists the open state of palette sections', () => {
    useUi.getState().setPaletteOpen('tech:Datos', true);
    expect(useUi.getState().paletteOpen).toEqual({ 'tech:Datos': true });
    expect(stored()).toMatchObject({ state: { paletteOpen: { 'tech:Datos': true } }, version: 3 });
  });

  it('persists recent shapes (max 8, newest first, no repeats) and palette families', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) useUi.getState().rememberShape(id);
    expect(useUi.getState().recentShapes).toEqual(['i', 'h', 'g', 'f', 'e', 'd', 'c', 'b']);
    useUi.getState().rememberShape('e');
    expect(useUi.getState().recentShapes[0]).toBe('e');
    useUi.getState().setPaletteFamilies('flow', ['basic', 'flowchart']);
    expect(useUi.getState().paletteFamilies.flow).toEqual(['basic', 'flowchart']);
    expect(stored()).toMatchObject({
      state: { recentShapes: useUi.getState().recentShapes, paletteFamilies: { flow: ['basic', 'flowchart'] } },
      version: 3,
    });
    useUi.getState().setEdgePreset('edge-arrow');
    expect(useUi.getState().edgePreset).toBe('edge-arrow');
    expect(stored()).not.toMatchObject({ state: { edgePreset: 'edge-arrow' } });
  });

  it('persists recent icons (max 12, newest first, no repeats) and palette icon libraries', () => {
    for (let i = 0; i < 14; i++) useUi.getState().rememberIcon(`aws4:icon-${i}`);
    expect(useUi.getState().recentIcons).toHaveLength(12);
    expect(useUi.getState().recentIcons[0]).toBe('aws4:icon-13');
    useUi.getState().rememberIcon('aws4:icon-5');
    expect(useUi.getState().recentIcons[0]).toBe('aws4:icon-5');
    expect(useUi.getState().recentIcons.filter((name) => name === 'aws4:icon-5')).toHaveLength(1);

    useUi.getState().setPaletteIconLibs(['aws4', 'gcp', 'aws4']);
    expect(useUi.getState().paletteIconLibs).toEqual(['aws4', 'gcp']);
    expect(stored()).toMatchObject({
      state: {
        recentIcons: useUi.getState().recentIcons,
        paletteIconLibs: ['aws4', 'gcp'],
      },
      version: 3,
    });
  });

  it('drops invalid palette icon libraries and extra recent icons when rehydrating', async () => {
    localStorage.setItem(
      'oak-ui',
      JSON.stringify({
        state: {
          showPalette: true,
          paletteOpen: {},
          paletteFamilies: {},
          recentShapes: [],
          recentIcons: Array.from({ length: 15 }, (_, i) => `aws4:icon-${i}`),
          paletteIconLibs: ['aws4', 'nope', 'gcp', 'aws4', 4],
          showCode: true,
          codeWidth: 460,
          inspectorWidth: 300,
          newFormat: 'oak',
          theme: 'light',
          motion: 'reduced',
        },
        version: 2,
      }),
    );
    await useUi.persist.rehydrate();
    expect(useUi.getState().paletteIconLibs).toEqual(['aws4', 'gcp']);
    expect(useUi.getState().recentIcons).toHaveLength(12);
    expect(useUi.getState().recentIcons[0]).toBe('aws4:icon-0');
  });

  it('forgets the panels that were open before the drawing took the whole window, and keeps the rest', async () => {
    const state = { showPalette: true, showCode: true, showSide: true, codeWidth: 500, inspectorWidth: 320, newFormat: 'json', theme: 'dark', motion: 'full' };
    for (const version of [0, 1, 2]) {
      localStorage.setItem('oak-ui', JSON.stringify({ state: { ...state, showFiles: true }, version }));
      await useUi.persist.rehydrate();
      expect(useUi.getState(), `version ${version}`).toMatchObject({ ...state, showPalette: false, showCode: false, showSide: false });
      expect('showFiles' in useUi.getState()).toBe(false);
    }
  });

  it('opens again the panels that the person left open since then', async () => {
    useUi.setState({ viewport: 1920, viewportHeight: 1000 });
    localStorage.setItem('oak-ui', JSON.stringify({ state: { showPalette: true, showCode: false, showSide: true }, version: 3 }));
    await useUi.persist.rehydrate();
    expect(useUi.getState()).toMatchObject({ showPalette: true, showCode: false, showSide: true });
  });

  it('a phone never starts with a sheet over the drawing', async () => {
    useUi.setState({ viewport: 390, viewportHeight: 664 });
    localStorage.setItem('oak-ui', JSON.stringify({ state: { showSide: true }, version: 3 }));
    await useUi.persist.rehydrate();
    expect(useUi.getState().showSide).toBe(false);
  });

  it('migrates persisted palette families and recents, dropping invalid values', async () => {
    localStorage.setItem(
      'oak-ui',
      JSON.stringify({
        state: {
          showPalette: true,
          paletteOpen: {},
          paletteFamilies: { flow: ['basic', 'nope', 'bpmn'], class: 'bad' },
          recentShapes: ['flow-note', 3, 'c4-person', 'a', 'b', 'c', 'd', 'e', 'f', 'g'],
          showCode: true,
          codeWidth: 460,
          inspectorWidth: 300,
          newFormat: 'oak',
          theme: 'light',
          motion: 'reduced',
        },
        version: 1,
      }),
    );
    await useUi.persist.rehydrate();
    expect(useUi.getState().paletteFamilies).toEqual({ flow: ['basic', 'bpmn'] });
    expect(useUi.getState().recentShapes).toEqual(['flow-note', 'c4-person', 'a', 'b', 'c', 'd', 'e', 'f']);
  });
});

describe('motion preference', () => {
  it('marks <html> with the override and clears it for system', () => {
    applyMotion('full');
    expect(document.documentElement.classList.contains('motion-full')).toBe(true);
    applyMotion('reduced');
    expect(document.documentElement.classList.contains('motion-full')).toBe(false);
    expect(document.documentElement.classList.contains('motion-reduced')).toBe(true);
    applyMotion('system');
    expect(document.documentElement.className).not.toMatch(/motion-/);
  });

  it('an explicit choice wins over the OS setting', () => {
    expect(motionIsFull('full')).toBe(true);
    expect(motionIsFull('reduced')).toBe(false);
  });
});

const prefs = (width: number, over: Partial<LayoutInput> = {}): LayoutInput => ({
  width,
  showPalette: true,
  showCode: true,
  showSide: true,
  codeWidth: 460,
  inspectorWidth: 300,
  drawer: undefined,
  ...over,
});

describe('computeLayout', () => {
  it('docks every panel when they fit around a 480 px canvas', () => {
    expect(computeLayout(prefs(1920))).toMatchObject({ mobile: false, palette: 'docked', code: 'docked', side: 'docked', canvasWidth: 1920 - 272 - 460 - 300 });
  });

  it('narrows the code panel first, so the palette stays in sight (1440 px with code open)', () => {
    expect(computeLayout(prefs(1440))).toMatchObject({ palette: 'docked', code: 'docked', side: 'docked', codeWidth: 388, sideWidth: 300, canvasWidth: 480 });
  });

  it('then the inspector (1280 px), and hides the palette when the three do not fit (1240 px)', () => {
    expect(computeLayout(prefs(1280))).toMatchObject({ palette: 'docked', code: 'docked', codeWidth: 280, sideWidth: 248, canvasWidth: 480 });
    expect(computeLayout(prefs(1240))).toMatchObject({ palette: 'hidden', code: 'docked', side: 'docked' });
  });

  it('then narrows the code panel and the inspector (1024 px)', () => {
    const layout = computeLayout(prefs(1024));
    expect(layout).toMatchObject({ palette: 'hidden', code: 'docked', side: 'docked', codeWidth: 280, sideWidth: 264, canvasWidth: 480 });
  });

  it('then turns the inspector into a drawer (823 px)', () => {
    expect(computeLayout(prefs(823))).toMatchObject({ palette: 'hidden', code: 'docked', side: 'drawer', codeWidth: 343, canvasWidth: 480 });
  });

  it('and finally the code panel (700 px)', () => {
    expect(computeLayout(prefs(700))).toMatchObject({ code: 'hidden', side: 'drawer', canvasWidth: 700 });
  });

  it('never leaves the canvas under 480 px on desktop widths', () => {
    for (let width = 640; width <= 2400; width += 37) {
      for (const showCode of [true, false]) {
        expect(computeLayout(prefs(width, { showCode, codeWidth: 900, inspectorWidth: 520 })).canvasWidth).toBeGreaterThanOrEqual(480);
      }
    }
  });

  it('shows a panel that does not fit as a drawer when asked', () => {
    expect(computeLayout(prefs(1240, { drawer: 'palette' })).palette).toBe('drawer');
    expect(computeLayout(prefs(700, { drawer: 'code' })).code).toBe('drawer');
    expect(computeLayout(prefs(823, { showSide: false })).side).toBe('hidden');
  });

  it('on mobile docks nothing and shows panels only as sheets', () => {
    expect(computeLayout(prefs(390))).toMatchObject({ mobile: true, palette: 'hidden', code: 'hidden', side: 'drawer', canvasWidth: 390 });
    expect(computeLayout(prefs(390, { showSide: false })).side).toBe('hidden');
    expect(computeLayout(prefs(390, { drawer: 'code' })).code).toBe('drawer');
  });
});

describe('deviceFor', () => {
  it.each([
    [1440, 900, 'desktop'],
    [1024, 700, 'desktop'],
    [1023, 700, 'tablet'],
    [820, 1100, 'tablet'],
    [640, 480, 'tablet'],
    [639, 900, 'mobile'],
    [390, 664, 'mobile'],
  ] as const)('%i × %i is a %s', (width, height, device) => {
    expect(deviceFor(width, height)).toBe(device);
  });

  it('a phone on its side is still a phone, whatever its width', () => {
    expect(deviceFor(844, 390)).toBe('mobile');
    expect(computeLayout(prefs(844, { height: 390 }))).toMatchObject({ mobile: true, palette: 'hidden', canvasWidth: 844 });
  });
});

describe('the free part of the canvas', () => {
  const closed = { showPalette: false, showCode: false, showSide: false };
  const RAIL = ISLE + EDGE;

  it('without cards, starts at the edge, past the rail on a desktop and past the tools on a tablet', () => {
    expect(computeLayout(prefs(1440, closed))).toMatchObject({ roomLeft: EDGE, roomRight: EDGE, insets: { top: 76, right: EDGE + RAIL, bottom: 84, left: EDGE } });
    expect(computeLayout(prefs(820, closed))).toMatchObject({ roomLeft: EDGE, roomRight: EDGE, insets: { right: EDGE, left: EDGE + RAIL } });
    expect(computeLayout(prefs(390, closed)).insets).toEqual({ top: 76, right: PHONE_EDGE, bottom: 84, left: PHONE_EDGE });
  });

  it('each docked card moves it by its width and the gap', () => {
    const layout = computeLayout(prefs(1920));
    expect(layout.roomLeft).toBe(EDGE + PALETTE_WIDTH + EDGE + 460 + EDGE);
    expect(layout.roomRight).toBe(EDGE + 300 + EDGE);
    expect(layout.insets).toMatchObject({ left: layout.roomLeft, right: layout.roomRight + RAIL });
  });

  it('a card over the drawing does not move it', () => {
    expect(computeLayout(prefs(700, { ...closed, showSide: true, drawer: 'code' }))).toMatchObject({ side: 'drawer', code: 'drawer', roomLeft: EDGE, roomRight: EDGE });
  });

  it('the pages and the zoom go over the dock when the three do not fit side by side', () => {
    expect(computeLayout(prefs(1440, closed)).raised).toBe(false);
    const narrow = computeLayout(prefs(1440, { ...closed, showSide: true }));
    expect(narrow).toMatchObject({ raised: true, insets: { bottom: 140 } });
    expect(computeLayout(prefs(820, closed)).raised).toBe(false);
    expect(computeLayout(prefs(768, closed)).raised).toBe(true);
    expect(computeLayout(prefs(700, closed)).raised).toBe(true);
    expect(computeLayout(prefs(390, closed))).toMatchObject({ raised: true, insets: { bottom: 84 } });
  });

  describe('with a sheet on a phone', () => {
    const open = { ...closed, showSide: true, peek: 154 };
    const bottom = (width: number, height: number, over: Partial<LayoutInput> = {}): number => computeLayout({ ...prefs(width, { ...open, ...over }), height }).insets.bottom;
    const over = (sheet: number): number => 80 + sheet + EDGE;

    it('goes to the top of the sheet at each height', () => {
      expect(computeLayout({ ...prefs(390, open), height: 800 })).toMatchObject({ sheet: 400, insets: { top: 76, right: PHONE_EDGE, bottom: over(400), left: PHONE_EDGE } });
      expect(bottom(390, 800, { sheet: 'peek' })).toBe(over(154));
      expect(bottom(390, 580)).toBe(over(310));
    });

    it('a tall sheet, which leaves nothing, keeps the place of the lower one', () => {
      expect(computeLayout({ ...prefs(390, open), height: 800, sheet: 'tall' }).sheet).toBe(640);
      expect(bottom(390, 800, { sheet: 'tall' })).toBe(over(400));
      expect(bottom(375, 500, { sheet: 'half' })).toBe(over(154));
    });

    it('the files and the assistant are sheets too', () => {
      expect(bottom(390, 800, { showSide: false, filesOpen: true })).toBe(over(400));
      expect(bottom(390, 800, { showSide: false, assisting: true })).toBe(over(400));
      expect(computeLayout({ ...prefs(1440, closed), filesOpen: true, assisting: true })).toMatchObject({ hasPanel: false, sheet: 0 });
    });

    it('while a piece is asked for, only its island is over the dock', () => {
      expect(computeLayout({ ...prefs(390, open), height: 800, picking: true })).toMatchObject({ hasPanel: true, sheet: 0, insets: { bottom: 160 } });
    });

    it('while the code is written, the sheet and the drawing share what is over the keyboard', () => {
      const coding = { ...closed, drawer: 'code' as const };
      const phone = computeLayout({ ...prefs(390, coding), height: 844, keyboard: 336 });
      expect(phone).toMatchObject({ sheet: 270, insets: { bottom: 336 + 8 + 270 + EDGE } });
      const short = computeLayout({ ...prefs(375, coding), height: 667, keyboard: 260 });
      expect(short.sheet).toBe(230);
      // No room for both: the code takes it all.
      expect(computeLayout({ ...prefs(320, coding), height: 568, keyboard: 253 })).toMatchObject({ sheet: 297, insets: { bottom: 253 + EDGE } });
      expect(computeLayout({ ...prefs(820, coding), height: 1180, keyboard: 400 }).insets.bottom).toBe(400 + EDGE);
    });

    it('beside the drawing, it leaves the bottom as it was', () => {
      expect(bottom(844, 390)).toBe(84);
    });
  });

  it('currentInsets says it for the window of now', () => {
    useUi.setState({ viewport: 1440, viewportHeight: 900 });
    expect(currentInsets().left).toBe(EDGE);
    useUi.getState().togglePalette();
    expect(currentInsets().left).toBe(EDGE + PALETTE_WIDTH + EDGE);
  });
});

describe('panel toggles', () => {
  it('a panel without room opens as a drawer and closes again', () => {
    useUi.setState({ viewport: 1240, showCode: true, showSide: true });
    useUi.getState().togglePalette();
    expect(useUi.getState()).toMatchObject({ showPalette: true, drawer: 'palette' });
    useUi.getState().togglePalette();
    expect(useUi.getState().drawer).toBeUndefined();
  });

  it('a hidden panel with room docks without a drawer', () => {
    useUi.setState({ viewport: 1920, showCode: false });
    useUi.getState().toggleCode();
    expect(useUi.getState()).toMatchObject({ showCode: true, drawer: undefined });
  });

  it('the right card opens and closes the same way docked or over the drawing', () => {
    for (const viewport of [1440, 823]) {
      useUi.setState({ viewport, showCode: true });
      useUi.getState().toggleSide();
      expect(useUi.getState()).toMatchObject({ showSide: true, drawer: undefined });
      useUi.getState().toggleSide();
      expect(useUi.getState().showSide).toBe(false);
    }
  });

  it('on a phone each sheet takes the place of the one that was there', () => {
    useUi.setState({ viewport: 390, viewportHeight: 664 });
    useUi.getState().toggleCode();
    expect(useUi.getState()).toMatchObject({ drawer: 'code', showSide: false });
    useUi.getState().setSide(true);
    expect(useUi.getState()).toMatchObject({ drawer: undefined, showSide: true });
    useUi.getState().togglePalette();
    expect(useUi.getState()).toMatchObject({ drawer: 'palette', showSide: false });
    useUi.getState().toggleFilesOpen();
    expect(useUi.getState()).toMatchObject({ drawer: undefined, filesOpen: true });
    useUi.getState().setSide(true);
    expect(useUi.getState()).toMatchObject({ filesOpen: false, showSide: true });
  });

  it('a sheet opens at half, and keeps its height when another takes its place', () => {
    useUi.setState({ viewport: 390, viewportHeight: 664 });
    useUi.getState().setSide(true);
    useUi.getState().setSheet('peek');
    useUi.getState().toggleCode();
    expect(useUi.getState().sheet).toBe('peek');
    useUi.setState({ picking: true });
    useUi.setState({ picking: false });
    expect(useUi.getState().sheet).toBe('half');
    useUi.getState().setSheet('tall');
    useUi.getState().toggleCode();
    useUi.getState().toggleCode();
    expect(useUi.getState().sheet).toBe('half');
  });
});

describe('theme', () => {
  it('resolves system from the OS preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('setTheme persists the choice', () => {
    useUi.getState().setTheme('dark');
    expect(stored()).toMatchObject({ state: { theme: 'dark' } });
  });
});
