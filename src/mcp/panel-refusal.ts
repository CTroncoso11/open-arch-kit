interface PanelProblem {
  path: string;
  message: string;
  line?: number;
  col?: number;
}

/** What the panel says when it refuses something, with each thing that is wrong and what does that which was asked. */
export class PanelRefusal extends Error {
  constructor(
    message: string,
    readonly diagnostics: readonly PanelProblem[],
    readonly instead: readonly string[] = [],
  ) {
    super(message);
  }
}
