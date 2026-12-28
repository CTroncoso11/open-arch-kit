/** What the panel says when it refuses something, with the paths of what is wrong. */
export class PanelRefusal extends Error {
  constructor(
    message: string,
    readonly diagnostics: readonly { path: string }[],
  ) {
    super(message);
  }
}
