import { templatesEn } from './i18n/en/templates.js';
import { templatesEs } from './i18n/es/templates.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import type { DiagramType } from 'oak-format/engine/types.js';
import type { DocFormat } from './sync/json-yjs.js';

export interface Template {
  id: string;
  title: string;
  description: string;
  type: DiagramType;
  format: DocFormat;
  content: string;
}

type TemplateWords = (typeof templatesEs.catalog)[keyof typeof templatesEs.catalog];

const template = (id: string, type: DiagramType, { title, description, content }: TemplateWords): Template => ({
  id,
  title,
  description,
  type,
  format: 'oak',
  content: `${content.join('\n')}\n`,
});

const catalog = (words: typeof templatesEs.catalog): readonly Template[] => [
  template('proceso-aprobacion', 'flow', words.approvalProcess),
  template('onboarding-usuario', 'flow', words.userOnboarding),
  template('arquitectura-3-capas', 'architecture', words.threeTier),
  template('microservicios-colas', 'architecture', words.microservices),
  template('c4-contexto', 'architecture', words.c4Context),
  template('login-oauth', 'sequence', words.oauthLogin),
  template('pedido-ecommerce', 'state', words.orderLifecycle),
  template('modelo-datos-tienda', 'er', words.storeData),
  template('clases-dominio', 'class', words.domainClasses),
  template('plan-proyecto', 'gantt', words.projectPlan),
  template('lluvia-ideas', 'mindmap', words.brainstorm),
  template('flujo-git', 'gitgraph', words.gitFlow),
  template('grafico-real-vs-meta', 'chart', words.actualVsTarget),
  template('login-movil', 'wireframe', words.mobileLogin),
  template('flujo-pedidos', 'sankey', words.ordersSankey),
  template('eventos-pedidos', 'topic', words.ordersTopic),
];

/** In Spanish, whatever the language of the editor. */
export const TEMPLATES = catalog(templatesEs.catalog);
const TEMPLATES_EN = catalog(templatesEn.catalog);

/** The templates in the language of the editor. */
export const localTemplates = (): readonly Template[] => (uiLang() === 'en' ? TEMPLATES_EN : TEMPLATES);

export const findTemplate = (id: string): Template | undefined => localTemplates().find((t) => t.id === id);
