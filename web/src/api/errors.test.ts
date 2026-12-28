import { describe, expect, it } from 'vitest';
import { errorText, NETWORK_ERROR } from './errors';

describe('errorText', () => {
  it('turns the browser fetch failures into one Spanish message', () => {
    for (const message of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) expect(errorText(new TypeError(message))).toBe(NETWORK_ERROR);
  });

  it('keeps the server message and other errors as they are', () => {
    expect(errorText(new Error('Documento no encontrado'))).toBe('Documento no encontrado');
    expect(errorText(new TypeError('x is not a function'))).toBe('x is not a function');
    expect(errorText('texto')).toBe('texto');
  });
});
