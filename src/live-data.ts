import { templatesEn } from './i18n/en/templates.js';
import { templatesEs } from './i18n/es/templates.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { templatesTexts } from './i18n/templates.js';
import { iconSymbols, LOCAL_ICONS, resolveIcon } from 'oak-format/engine/icons.js';
import { vendorIconNames } from './icon-search.js';
import { drawIn, titleWord } from 'oak-format/engine/render/lang.js';
import { theme } from 'oak-format/engine/theme.js';
import { TECH } from 'oak-format/engine/tech.js';
import {
  ArchVariantSchema,
  DIAGRAM_TYPES,
  DiagramSpecSchema,
  DirectionSchema,
  EdgeKindSchema,
  FlowNodeKindSchema,
  FlowSpecSchema,
  GanttSpecSchema,
  GanttTaskStatusSchema,
  StatusSchema,
  ZoneKindSchema,
  type DiagramSpecInput,
  type PagesSpecInput,
} from 'oak-format/engine/types.js';

export interface Vocab {
  tech: { key: string; title: string; category: string; icon?: string; logo?: string; color?: string }[];
  icons: string[];
  enums: Record<string, readonly string[]>;
}

const categoryName = (category: string): string => {
  const names: Record<string, string> = templatesTexts().techCategories;
  return names[category] ?? category;
};

/** The names are getters: the server builds this once and each request reads them in its own language. */
export function vocab(): Vocab {
  return {
    tech: [...TECH.values()].map(({ key, title, category, icon }) => {
      const res = resolveIcon(icon);
      return {
        key,
        get title() {
          return drawIn(uiLang(), () => titleWord(title));
        },
        get category() {
          return categoryName(category);
        },
        icon: res?.id,
        ...(res?.kind === 'brand' ? { logo: res.logo, color: res.hex } : {}),
      };
    }),
    icons: [...LOCAL_ICONS, ...vendorIconNames()],
    enums: {
      kind: FlowNodeKindSchema.options,
      edgeKind: EdgeKindSchema.options,
      zoneKind: ZoneKindSchema.options,
      variant: ArchVariantSchema.options,
      status: StatusSchema.options,
      taskStatus: GanttTaskStatusSchema.options,
      type: DiagramSpecSchema.options.map((o) => o.shape.type.value),
      iconColor: FlowSpecSchema.shape.iconColor.removeDefault().options,
      direction: DirectionSchema.options,
      scale: GanttSpecSchema.shape.scale.removeDefault().options,
    },
  };
}

export const STARTER_TYPES = [...DIAGRAM_TYPES, 'pages'] as const;
export type StarterType = (typeof STARTER_TYPES)[number];

type Starters = Record<StarterType, DiagramSpecInput | PagesSpecInput>;

function starters(words: typeof templatesEs.starters, own: { lang?: 'en' }): Starters {
  const flow: DiagramSpecInput = { type: 'flow', ...own, direction: 'right', iconColor: 'brand', nodes: [], edges: [] };
  return {
    flow,
    architecture: { type: 'architecture', ...own, direction: 'right', iconColor: 'brand', nodes: [], zones: [], edges: [] },
    gantt: { type: 'gantt', ...own, workdays: true, sections: [] },
    sequence: { type: 'sequence', ...own, iconColor: 'brand', autonumber: true, participants: [], steps: [] },
    er: { type: 'er', ...own, entities: [], relations: [] },
    class: { type: 'class', ...own, classes: [], relations: [] },
    state: { type: 'state', ...own, states: [], transitions: [] },
    mindmap: { type: 'mindmap', ...own, iconColor: 'brand', root: { label: words.centralIdea } },
    gitgraph: { type: 'gitgraph', ...own, actions: [] },
    chart: { type: 'chart', ...own, kind: 'bar', categories: [], series: [] },
    wireframe: { type: 'wireframe', ...own, device: 'phone', screens: [] },
    sankey: { type: 'sankey', ...own, format: 3, nodes: [], links: [] },
    topic: { type: 'topic', ...own, format: 3, id: words.topicId, partitions: 3, events: [], groups: [] },
    pages: { type: 'pages', title: words.newDocument, pages: [{ id: 'pagina-1', name: words.firstPage, diagram: flow }] },
  };
}

/** In Spanish, whatever the language of the editor. */
export const STARTERS = starters(templatesEs.starters, {});
const STARTERS_EN = starters(templatesEn.starters, { lang: 'en' });

/** The blank diagrams in the language of the editor. */
export const localStarters = (): Starters => (uiLang() === 'en' ? STARTERS_EN : STARTERS);

/** Every local icon symbol plus the brand symbols the catalog uses, as one hidden SVG sprite for the editor UI. */
export function iconSprite(): string {
  const local = theme().defs.match(/<symbol\b[\s\S]*?<\/symbol>/g) ?? [];
  const ids = [...TECH.values()].flatMap((t) => {
    const res = resolveIcon(t.icon);
    return [res?.id, res?.kind === 'brand' ? res.logo : undefined];
  });
  const brands = iconSymbols(ids.map((id) => `href="#${id ?? ''}"`).join(''));
  return `<svg xmlns="http://www.w3.org/2000/svg">${local.join('')}${brands}</svg>`;
}
