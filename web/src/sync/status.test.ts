import { describe, expect, it } from 'vitest';
import { collabSaveView, nextStatus } from './status';

describe('nextStatus', () => {
  it('keeps «offline» through the socket retries until it connects', () => {
    expect(nextStatus('offline', 'connecting')).toBe('offline');
    expect(nextStatus('offline', 'online')).toBe('online');
    expect(nextStatus('connecting', 'offline')).toBe('offline');
    expect(nextStatus('idle', 'connecting')).toBe('connecting');
    expect(nextStatus('online', 'connecting')).toBe('connecting');
  });
});

describe('collabSaveView', () => {
  it('says «Sin conexión» offline with nothing to send, and «Cambios en cola» only with changes waiting', () => {
    expect(collabSaveView('saved', 'offline')).toBe('offline');
    expect(collabSaveView('dirty', 'offline')).toBe('dirty');
    expect(collabSaveView('saved', 'online')).toBe('saved');
  });
});
