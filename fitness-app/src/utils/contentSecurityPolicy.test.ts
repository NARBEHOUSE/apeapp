import { describe, it, expect } from 'vitest';
import { POLICY, CONTENT_SECURITY_POLICY, policyAllows } from './contentSecurityPolicy';

// Addresses in the code that the app only links to or names in text. The
// person opens them; the page never loads them, so the policy leaves them out.
const LINKS_ONLY = new Set([
  'developers.google.com',
  'discord.gg',
  'drive.google.com',
  'dropbox.com',
  'github.com',
  'instagram.com',
  'onedrive.live.com',
  'shop.apenthusiast.com',
  'www.icloud.com',
  'www.youtube.com',
]);

// Every source file under src/, as text.
const sourceFiles = import.meta.glob<string>(
  ['../**/*.{ts,tsx}', '!../**/*.test.ts', '!./contentSecurityPolicy.ts'],
  { query: '?raw', import: 'default', eager: true },
);

describe('content security policy', () => {
  it('reads the app source', () => {
    expect(Object.keys(sourceFiles)).toContain('../pages/Settings.tsx');
  });

  it('allows every outside address the app loads', () => {
    const notAllowed: string[] = [];
    for (const [file, text] of Object.entries(sourceFiles)) {
      for (const url of text.match(/https:\/\/[a-z0-9.-]+[^\s'"`$<>)\]]*/gi) ?? []) {
        if (LINKS_ONLY.has(new URL(url).hostname)) continue;
        if (!policyAllows('connect-src', url) && !policyAllows('script-src', url)) {
          notAllowed.push(`${file}: ${url}`);
        }
      }
    }
    // A failure lists addresses the live app would block. Add the service to
    // POLICY in contentSecurityPolicy.ts, or, if the app only links to it, to
    // LINKS_ONLY above.
    expect(notAllowed).toEqual([]);
  });

  it('allows no inline, evaluated or open-ended scripts', () => {
    for (const source of POLICY['script-src']) {
      expect(["'unsafe-inline'", "'unsafe-eval'", '*', 'https:', 'http:', 'data:', 'blob:']).not.toContain(source);
    }
    expect(POLICY['object-src']).toEqual(["'none'"]);
    expect(POLICY['base-uri']).toEqual(["'self'"]);
  });

  it('fits in a meta tag', () => {
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/["<>&\n]/);
    expect(CONTENT_SECURITY_POLICY.split('; ')).toHaveLength(Object.keys(POLICY).length);
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self' https://accounts.google.com/gsi/client;");
  });

  it('matches addresses the way browsers do', () => {
    expect(policyAllows('img-src', 'https://lh3.googleusercontent.com/a/photo')).toBe(true);
    expect(policyAllows('img-src', 'https://googleusercontent.com/a/photo')).toBe(false);
    expect(policyAllows('script-src', 'https://accounts.google.com/gsi/client')).toBe(true);
    expect(policyAllows('script-src', 'https://accounts.google.com/gsi/other.js')).toBe(false);
    expect(policyAllows('connect-src', 'https://accounts.google.com/gsi/status')).toBe(true);
    expect(policyAllows('connect-src', 'https://accounts.google.com/o/oauth2/revoke')).toBe(false);
    expect(policyAllows('connect-src', 'https://www.googleapis.com/drive/v3/files?q=x')).toBe(true);
    expect(policyAllows('connect-src', 'http://www.googleapis.com/drive/v3/files')).toBe(false);
    expect(policyAllows('connect-src', 'https://evil.example/collect')).toBe(false);
  });
});
