/** A command that did not do what was asked, with the commands or tools that do. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly instead: readonly string[] = [],
  ) {
    super(message);
  }
}
