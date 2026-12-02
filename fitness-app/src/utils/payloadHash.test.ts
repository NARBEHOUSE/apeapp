import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPayload } from './payloadHash';

// Drive sync and the backup folder compare this hash with the one from the last
// upload and skip the write when they match. A hash that changes for unchanged
// data uploads every time; a hash that stays put for changed data never uploads.

afterEach(() => {
  vi.unstubAllGlobals();
});

const payload = () => ({
  _apeSync: 2,
  syncedAt: '2026-06-10T05:00:00.000Z',
  profiles: [{ id: 'p1', name: 'Test' }],
});

describe('hashPayload', () => {
  it('is the SHA-256 of the payload without its timestamp, in lower-case hex', async () => {
    // Reference value from outside the app:
    //   printf '%s' '{"_apeSync":2,"profiles":[{"id":"p1","name":"Test"}]}' | sha256sum
    expect(await hashPayload(payload(), 'syncedAt')).toBe(
      'c33f6b0f94b463d33d765ed0ad9f2ffe5ecfef1a0918832a9da4411dfa324a93',
    );
  });

  it('is the same for two snapshots that differ only in the timestamp', async () => {
    const later = { ...payload(), syncedAt: '2026-06-11T18:30:00.000Z' };
    expect(await hashPayload(later, 'syncedAt')).toBe(await hashPayload(payload(), 'syncedAt'));
  });

  it('changes when the data changes', async () => {
    const unchanged = await hashPayload(payload(), 'syncedAt');
    const renamed = { ...payload(), profiles: [{ id: 'p1', name: 'Test 2' }] };
    expect(await hashPayload(renamed, 'syncedAt')).not.toBe(unchanged);

    // Only the top-level timestamp is ignored. The same field name deeper in is data.
    //   printf '%s' '{"_apeSync":2,"profiles":[{"id":"p1","name":"Test"}],"nested":{"syncedAt":1}}' | sha256sum
    const nested = { ...payload(), nested: { syncedAt: 1 } };
    expect(await hashPayload(nested, 'syncedAt')).toBe(
      '7f3965b37e4cddcddf6b08bdc035094b63574dcd09c1f7908dff27092ec38c7d',
    );
  });

  it('leaves the timestamp on the payload it was given', async () => {
    const data = payload();
    await hashPayload(data, 'syncedAt');
    expect(data.syncedAt).toBe('2026-06-10T05:00:00.000Z');
  });

  it('is null when the browser has no crypto.subtle, which callers treat as changed', async () => {
    vi.stubGlobal('crypto', {});
    expect(await hashPayload(payload(), 'syncedAt')).toBeNull();
  });
});
