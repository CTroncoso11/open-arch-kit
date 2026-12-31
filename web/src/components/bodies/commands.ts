import type { Body, BodyFormat } from 'oak-format/engine/model/data/types.js';
import { uiLang, type Lang } from 'oak-format/engine/i18n/lang.js';
import { BODY_SAMPLES } from '../../../../src/i18n/new-data.ts';
import { runUi } from '../../commands/run';
import type { StyleLevel } from '../styles/look';

/** What the editor asks of `body_edit`; the name of the body and its level are added when it runs. */
export type BodyOp =
  | { action: 'create'; format: BodyFormat; text: string }
  | { action: 'set'; text?: string; format?: BodyFormat; type?: string | null }
  | { action: 'convert'; format: BodyFormat }
  | { action: 'rename'; to: string };

/** True when the file changed. */
export const runBody = (name: string, level: StyleLevel | undefined, op: BodyOp): boolean => runUi('body_edit', { ...op, name, ...(level ? { level } : {}) }, { keepSelection: true }).changed;

function startsIn(lang: Lang): Readonly<Record<BodyFormat, string>> {
  const { order, orders, product, shoes, hello } = BODY_SAMPLES[lang];
  return {
    json: '{\n  "id": 1\n}',
    xml: `<${order}>\n  <id>1</id>\n</${order}>`,
    yaml: 'id: 1',
    csv: `id,${product}\n1,${shoes}`,
    form: 'id=1',
    multipart: '--x\nContent-Disposition: form-data; name="id"\n\n1\n--x--',
    sql: `SELECT * FROM ${orders};`,
    graphql: `query { ${orders} { id } }`,
    text: hello,
  };
}
const STARTS: Readonly<Record<Lang, Readonly<Record<BodyFormat, string>>>> = { es: startsIn('es'), en: startsIn('en') };

/** What a body of each format has before a person writes it. */
export const bodyStarts = (lang: Lang = uiLang()): Readonly<Record<BodyFormat, string>> => STARTS[lang];

/** A body that nobody wrote yet, whatever the language of the editor that made it. */
export const isUnwritten = ({ format, text }: Body): boolean => Object.values(STARTS).some((starts) => starts[format] === text);
