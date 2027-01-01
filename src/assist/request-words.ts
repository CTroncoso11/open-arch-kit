import { chapterTitles } from '../i18n/guide-chapters.js';
import { isTypeChapter, type GuideBook } from './guide-book.js';

/** `Conviértelo` and `conviertelo` are the same word. */
const withoutAccents = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Words that leave no doubt. `mueve la caja` is not an animation, so `mueve` is not one of them. */
const PLAIN: readonly (readonly [words: RegExp, chapters: readonly string[]])[] = [
  [/\b(?:anim(?:a|e|en|ar|al[ao]s?|ad[ao]s?|acion|aciones|ate[ds]?|ating|ations?)|movimiento|motion|paquetes?|packets?)\b/, ['motion', 'actions']],
  [/\b(?:estilos?|styles?|colou?r(?:es|s)?|colorea\w*|pinta\w*|paint|transparen\w*|degradados?|gradients?|sombras?|shadows?)\b/, ['styles']],
];

const CONVERTS = /\b(?:conv(?:iert|ert|ersi)\w*|transform\w*|turn\b.+\binto|(?:tipo|clase) de diagrama|(?:diagram|chart) type|type of (?:the )?(?:diagram|chart)|(?:otro|another) (?:tipo|type|kind))\b/;

/** Whether the person asks in plain words for another type of diagram. A doubt is a no: it costs one question to the model. */
export const asksToConvert = (prompt: string): boolean => CONVERTS.test(withoutAccents(prompt));

const IN_WORD = /[\p{L}\p{N}_]/u;

/** Whether a text has a name as whole words: `Servicio 3` is not in `Servicio 31`. */
export function names(text: string, name: string): boolean {
  const [all, wanted] = [withoutAccents(text), withoutAccents(name)];
  for (let at = all.indexOf(wanted); at >= 0 && wanted !== ''; at = all.indexOf(wanted, at + 1)) {
    if (!IN_WORD.test(all[at - 1] ?? ' ') && !IN_WORD.test(all[at + wanted.length] ?? ' ')) return true;
  }
  return false;
}

/** The chapters that a request needs without a doubt, to give them with it: to ask for each one is another turn that reads all again. */
export function plainChapters(book: GuideBook, prompt: string, isNew: boolean): string[] {
  const words = withoutAccents(prompt);
  const types = isNew || asksToConvert(prompt) ? book.chapters.filter(({ id }) => isTypeChapter(id) && [id, ...chapterTitles(id)].some((name) => names(prompt, name))).map(({ id }) => id) : [];
  const wanted = new Set([...types, ...PLAIN.flatMap(([plain, chapters]) => (plain.test(words) ? chapters : []))]);
  return book.chapters.map(({ id }) => id).filter((id) => wanted.has(id));
}
