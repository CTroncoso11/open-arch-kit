/** What the button of a line plays. `from` is a step of the case. */
export type PlayTarget = { kind: 'animation' } | { kind: 'step'; index: number } | { kind: 'case'; id: string; from?: number } | { kind: 'motion'; name: string } | { kind: 'tap'; on: string };
