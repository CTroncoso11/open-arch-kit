import { BadRequestException } from '@nestjs/common';
import { packageHash, readPack, writePack, type ReadPack } from 'oak-format/engine/model/four/pack.js';
import { PACKAGE_CONTENT_KEYS, type PackageContent } from 'oak-format/engine/model/four/types.js';
import { PACKAGE_TEXT_MAX, type PackageKind } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

const TITLE_MAX = 200;
const AUTHOR_MAX = 80;
/** A text of 256 KB can have an error in each line. */
const ERRORS_SHOWN = 5;
/** Line breaks, control characters and the ones that turn the direction of the text around. */
const NOT_IN_A_LINE = /[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu;

const oneLine = (text: string | undefined): string => (text ?? '').replace(NOT_IN_A_LINE, ' ').trim();

const KIND_OF = {
  palette: 'styles',
  colors: 'styles',
  styles: 'styles',
  values: 'styles',
  motions: 'effects',
  packets: 'effects',
  effects: 'effects',
  transitions: 'transitions',
  templates: 'templates',
  icons: 'icons',
} as const satisfies Record<keyof PackageContent, PackageKind>;

export interface PackText {
  owner: string;
  name: string;
  version: number;
  title: string;
  author: string;
  license: string;
  kinds: PackageKind[];
  /** The `.oakpack` as it is kept: its fingerprint is always the one of what it holds. */
  text: string;
}

function written({ name, copy }: ReadPack, title: string, author: string): string {
  let text: string;
  try {
    text = writePack({ name, copy: { ...copy, title, author, hash: packageHash(copy) } });
  } catch {
    throw new BadRequestException(cloudTexts().packages.badPack);
  }
  if (Buffer.byteLength(text) > PACKAGE_TEXT_MAX) throw new BadRequestException(cloudTexts().packages.tooBig(PACKAGE_TEXT_MAX / 1024));
  return text;
}

/** Reads the `.oakpack` of anybody with the rules of the engine; `authorOf` says who signs it. 400 with what is wrong. */
export function openPack(source: string, authorOf: (written: string) => string): PackText {
  const texts = cloudTexts();
  const read = readPack(source);
  if ('errors' in read) throw new BadRequestException(read.errors.slice(0, ERRORS_SHOWN).join('; '));
  const { copy } = read.pack;
  const [owner = '', name = ''] = read.pack.name.split('/');
  if (!copy.license) throw new BadRequestException(texts.packages.license);
  const kinds = [...new Set(PACKAGE_CONTENT_KEYS.filter((key) => Object.keys(copy[key] ?? {}).length > 0).map((key) => KIND_OF[key]))];
  if (kinds.length === 0) throw new BadRequestException(texts.packages.empty);
  const title = oneLine(copy.title) || name;
  const author = authorOf(oneLine(copy.author));
  if (title.length > TITLE_MAX) throw new BadRequestException(texts.body.titleTooLong);
  if (author.length > AUTHOR_MAX) throw new BadRequestException(texts.body.nameTooLong);
  return { owner, name, version: copy.version, title, author, license: copy.license, kinds, text: written(read.pack, title, author) };
}

/** The same `.oakpack` signed by another name. */
export function signedBy(source: string, author: string): string {
  const read = readPack(source);
  if ('errors' in read) return source;
  const { name, copy } = read.pack;
  // It was within the size when it was published: a longer name does not make it wrong.
  return writePack({ name, copy: { ...copy, title: copy.title ?? '', author, hash: packageHash(copy) } });
}
