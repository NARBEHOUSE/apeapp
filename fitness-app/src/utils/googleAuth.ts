declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: TokenClientConfig) => TokenClient;
          revoke: (token: string, callback: () => void) => void;
        };
      };
    };
  }
}

interface TokenClientConfig {
  client_id: string;
  scope: string;
  callback: (response: TokenResponse) => void;
  error_callback?: (error: { type: string; message: string }) => void;
}

interface TokenClient {
  requestAccessToken: (overrides?: { prompt?: string; login_hint?: string }) => void;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  scope: string;
  token_type: string;
  error?: string;
}

export interface GoogleUser {
  email: string;
  name: string;
  picture: string;
}

const GOOGLE_CLIENT_ID = '898508792096-1inh978c606pb6gfgallaabcaoad12rf.apps.googleusercontent.com';
const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file';
// Coaches need drive (full) to read AND write shared client files created by another user.
// drive.readonly was insufficient — coaches need to push changes back, which requires write access.
const COACH_SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive';
const GOOGLE_USER_KEY = 'fitos-google-user';
// v2 key forces re-auth for anyone who previously granted the insufficient drive.readonly scope
const COACH_SCOPE_KEY = 'fitos-coach-scope-v2';

let tokenClient: TokenClient | null = null;
let currentAccessToken: string | null = null;
let tokenExpiresAt = 0;
let currentTokenIsCoachScoped = false;

let pendingResolve: ((token: string) => void) | null = null;
let pendingReject: ((error: Error) => void) | null = null;

// The access token itself is also cached in sessionStorage so a page reload
// within its ~1hr lifetime doesn't force a fresh round-trip to Google at all.
// sessionStorage (not localStorage) so it never outlives the tab/app session.
const TOKEN_CACHE_KEY = 'fitos-google-token-cache';

function persistTokenCache() {
  try {
    if (!currentAccessToken) {
      sessionStorage.removeItem(TOKEN_CACHE_KEY);
      return;
    }
    sessionStorage.setItem(
      TOKEN_CACHE_KEY,
      JSON.stringify({
        token: currentAccessToken,
        expiresAt: tokenExpiresAt,
        coachScoped: currentTokenIsCoachScoped,
      }),
    );
  } catch {
    // sessionStorage unavailable (private browsing, quota) — token just won't survive reload
  }
}

(function restoreTokenCache() {
  try {
    const raw = sessionStorage.getItem(TOKEN_CACHE_KEY);
    if (!raw) return;
    const { token, expiresAt, coachScoped } = JSON.parse(raw);
    if (token && typeof expiresAt === 'number' && Date.now() < expiresAt - 60_000) {
      currentAccessToken = token;
      tokenExpiresAt = expiresAt;
      currentTokenIsCoachScoped = !!coachScoped;
    } else {
      sessionStorage.removeItem(TOKEN_CACHE_KEY);
    }
  } catch {
    // ignore
  }
})();

export function hasCoachScope(): boolean {
  return localStorage.getItem(COACH_SCOPE_KEY) === '1';
}

function buildClientConfig(scope: string): TokenClientConfig {
  return {
    client_id: GOOGLE_CLIENT_ID,
    scope,
    callback: (response) => {
      if (response.error) {
        pendingReject?.(new Error(response.error));
      } else {
        currentAccessToken = response.access_token;
        tokenExpiresAt = Date.now() + response.expires_in * 1000;
        currentTokenIsCoachScoped = scope === COACH_SCOPES;
        persistTokenCache();
        pendingResolve?.(response.access_token);
      }
      pendingResolve = null;
      pendingReject = null;
    },
    error_callback: (error) => {
      pendingReject?.(new Error(error.message || 'Google auth failed'));
      pendingResolve = null;
      pendingReject = null;
    },
  };
}

function ensureClient() {
  if (!window.google?.accounts?.oauth2) {
    throw new Error('Google Identity Services not loaded');
  }
  if (tokenClient) return;
  const scope = hasCoachScope() ? COACH_SCOPES : SCOPES;
  tokenClient = window.google.accounts.oauth2.initTokenClient(buildClientConfig(scope));
}

// Silently get a coach-scoped token. Call in any async coach operation.
// If the cached token already has coach scope, returns it immediately.
// Otherwise re-requests silently (prompt:'') — no popup if already granted.
export async function ensureCoachToken(): Promise<string> {
  if (currentAccessToken && Date.now() < tokenExpiresAt - 60_000 && currentTokenIsCoachScoped) {
    return currentAccessToken;
  }
  await loadGoogleScript();
  tokenClient = null;
  tokenClient = window.google!.accounts.oauth2.initTokenClient(buildClientConfig(COACH_SCOPES));
  return new Promise((resolve, reject) => {
    pendingResolve = resolve;
    pendingReject = reject;
    tokenClient!.requestAccessToken({ prompt: '' });
  });
}

// Call this directly from a click handler to avoid popup blockers.
// Requests drive (full read+write) — coaches need to both read shared client files and write changes back.
export async function requestCoachAccess(): Promise<string> {
  await loadGoogleScript();
  tokenClient = null;
  currentAccessToken = null;
  tokenExpiresAt = 0;
  tokenClient = window.google!.accounts.oauth2.initTokenClient(buildClientConfig(COACH_SCOPES));
  return new Promise((resolve, reject) => {
    pendingResolve = (token: string) => {
      localStorage.setItem(COACH_SCOPE_KEY, '1');
      resolve(token);
    };
    pendingReject = reject;
    tokenClient!.requestAccessToken();
  });
}

export function loadGoogleScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Identity Services'));
    document.head.appendChild(script);
  });
}

export async function signInWithGoogle(): Promise<string> {
  await loadGoogleScript();
  ensureClient();
  return new Promise((resolve, reject) => {
    pendingResolve = resolve;
    pendingReject = reject;
    tokenClient!.requestAccessToken();
  });
}

export async function silentRefresh(): Promise<string> {
  await loadGoogleScript();
  ensureClient();
  // The hint lets Google skip its account chooser on a device with several Google
  // accounts, so an already-granted refresh closes its popup without any input.
  const loginHint = getStoredUser()?.email;
  return new Promise((resolve, reject) => {
    pendingResolve = resolve;
    pendingReject = reject;
    tokenClient!.requestAccessToken({ prompt: '', ...(loginHint ? { login_hint: loginHint } : {}) });
  });
}

export function getAccessToken(): string | null {
  if (currentAccessToken && Date.now() < tokenExpiresAt - 60_000) {
    return currentAccessToken;
  }
  return null;
}

// Drops a token Google rejected before its expiry (e.g. access was revoked), so the
// next request fetches a fresh one instead of reusing it.
export function invalidateAccessToken() {
  currentAccessToken = null;
  tokenExpiresAt = 0;
  persistTokenCache();
}

export async function requireAccessToken(): Promise<string> {
  const cached = getAccessToken();
  if (cached) return cached;
  // Try silent refresh first — no popup if the user already granted access
  try {
    return await silentRefresh();
  } catch {
    // Silent refresh failed (first-time or revoked) — need explicit user interaction
    return signInWithGoogle();
  }
}

// Cached-or-silent only — never falls back to an interactive popup. Use this
// from background effects (e.g. on page load) where an unsolicited popup
// would just get blocked by the browser anyway.
export async function silentAccessToken(): Promise<string> {
  const cached = getAccessToken();
  if (cached) return cached;
  return silentRefresh();
}

export async function fetchGoogleUser(accessToken: string): Promise<GoogleUser> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error('Failed to fetch user info');
  const data = await res.json();
  return { email: data.email, name: data.name, picture: data.picture };
}

export function getStoredUser(): GoogleUser | null {
  try {
    const stored = localStorage.getItem(GOOGLE_USER_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

export function storeUser(user: GoogleUser) {
  localStorage.setItem(GOOGLE_USER_KEY, JSON.stringify(user));
}

export function clearStoredUser() {
  if (currentAccessToken) {
    window.google?.accounts?.oauth2?.revoke(currentAccessToken, () => {});
  }
  localStorage.removeItem(GOOGLE_USER_KEY);
  localStorage.removeItem('fitos-last-synced');
  localStorage.removeItem(COACH_SCOPE_KEY);
  currentAccessToken = null;
  tokenExpiresAt = 0;
  tokenClient = null;
  currentTokenIsCoachScoped = false;
  sessionStorage.removeItem(TOKEN_CACHE_KEY);
}
