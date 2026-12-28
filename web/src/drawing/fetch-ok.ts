import { HttpError } from 'oak-format/engine/failure.js';

async function httpErrorOf(res: Response): Promise<HttpError> {
  let message = `${res.status} ${res.statusText}`.trim();
  try {
    const body: unknown = await res.json();
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') message = body.error;
  } catch {
    // Keep the status line when the body is not JSON.
  }
  return new HttpError(res.status, message);
}

/** `fetch` that also rejects when the server answers with an error. */
export async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (!res.ok) throw await httpErrorOf(res);
  return res;
}
