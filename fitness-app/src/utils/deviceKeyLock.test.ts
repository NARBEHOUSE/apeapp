import { describe, it, expect } from 'vitest';
import { lockKey, unlockKey } from './deviceKeyLock';

// A made-up key in a provider's format; not a real credential.
const SAMPLE = 'sk-ant-test-0000000000000000000000000000';

describe('lockKey / unlockKey', () => {
  it('unlocks to the same key', async () => {
    expect(await unlockKey(await lockKey(SAMPLE))).toBe(SAMPLE);
  });

  it('keeps unicode intact', async () => {
    expect(await unlockKey(await lockKey('ключ-🔑'))).toBe('ключ-🔑');
  });

  it('uses a lock that cannot be exported', async () => {
    const locked = await lockKey(SAMPLE);
    expect(locked.lock.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', locked.lock)).rejects.toThrow();
  });

  it('stores no readable copy of the key', async () => {
    const locked = await lockKey(SAMPLE);
    const stored = new TextDecoder('utf-8', { fatal: false }).decode(locked.data);
    expect(stored).not.toContain('sk-ant');
    expect(locked.data.byteLength).toBeGreaterThan(SAMPLE.length);
  });

  it('makes a new lock each time, and one lock cannot open another', async () => {
    const a = await lockKey(SAMPLE);
    const b = await lockKey(SAMPLE);
    expect(new Uint8Array(a.data)).not.toEqual(new Uint8Array(b.data));
    await expect(unlockKey({ ...a, lock: b.lock })).rejects.toThrow();
  });
});
