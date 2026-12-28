/** The pieces of a body as they come. `reading` sees each read, to tell its failures apart. */
export async function* chunksOf(body: ReadableStream<Uint8Array>, reading: <T>(work: () => Promise<T>) => Promise<T> = (work) => work()): AsyncGenerator<Uint8Array, void> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reading(() => reader.read());
      if (done) return;
      yield value;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

/** A CR at the end of what there is can be half of a CRLF, so it waits for the next piece. */
const LINE_END = /\r\n|\n|\r(?=[^])/;

/** The lines of a text in UTF-8 that can come cut anywhere, the last one too when nothing ends it. */
export async function* linesOf(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string, void> {
  const decoder = new TextDecoder();
  /** The pieces of the line that has not ended: joined only when it ends, as one line can be a whole file. */
  let open: string[] = [];
  const cut = function* (text: string): Generator<string, void> {
    const held = open.at(-1)?.endsWith('\r') ? (open.pop() ?? '') : '';
    const lines = (held + text).split(LINE_END);
    const last = lines.pop() ?? '';
    for (const line of lines) {
      yield open.join('') + line;
      open = [];
    }
    if (last !== '') open.push(last);
  };
  for await (const chunk of chunks) yield* cut(decoder.decode(chunk, { stream: true }));
  yield* cut(decoder.decode());
  const rest = open.join('').replace(/\r$/, '');
  if (rest !== '') yield rest;
}
