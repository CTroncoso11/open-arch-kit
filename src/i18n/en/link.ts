import type { linkEs } from '../es/link.js';

export const linkEn: typeof linkEs = {
  notObject: 'The diagram is not a JSON object.',
  noClasses: 'No classes, interfaces or enums were found.',
  noDataModel: 'No data model was found (Prisma, TypeORM, MikroORM, Sequelize, Django or SQL).',
  created: (doc) => `Created: ${doc}`,
  unreadable: (doc) => `Not changed: ${doc} · it has a mistake and cannot be read. Open it and correct it.`,
  updated: (doc) => `Updated: ${doc}`,
  proposed: (doc, changes) => `Proposal: ${doc} · ${changes} ${changes === 1 ? 'change' : 'changes'}`,
  unchanged: (doc) => `No changes: ${doc}`,
  obsolete: (doc) => `Obsolete: ${doc}`,
  watchLost: (reason) => `Warning: the changes of files are not seen any more (${reason}); trying again.`,
  updateFailed: (reason) => `Error while updating: ${reason}`,
  tryingAgain: 'Trying again in a moment.',
  watching: (repo) => `Watching ${repo}.`,
  asProposals: 'The changes are left as proposals in the panel.',
  byThemselves: 'The changes go up by themselves.',
};
