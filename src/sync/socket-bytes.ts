/** The bytes of a `ws` message, whatever shape the socket handed them in. */
export const bytesOf = (data: Buffer | ArrayBuffer | Buffer[]): Uint8Array => (Array.isArray(data) ? Buffer.concat(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data);
