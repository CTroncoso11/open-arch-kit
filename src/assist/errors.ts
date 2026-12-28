/** What the service of a model cannot do, so the conversation goes on without it. */
export type MissingSkill = 'tools' | 'images';

/** A failure that a person can read: `status` is the HTTP code, and the message never holds the key. */
export class AssistError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly missing?: MissingSkill,
  ) {
    super(message);
  }
}
