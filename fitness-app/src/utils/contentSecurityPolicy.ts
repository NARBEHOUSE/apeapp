// The app page's Content Security Policy: where the page may load scripts,
// styles and images from, and which servers it may talk to. If a harmful script
// ever got into the page, through a bad dependency update for example, it could
// not load more code from elsewhere or send people's data or AI keys to a server
// that is not on this list.
//
// GitHub Pages cannot send headers, so the build puts the policy in a <meta> tag
// in the app's page (see vite.config.ts). Only the production build gets it,
// because the dev server's hot reload runs inline scripts. Check a change with
// `npm run build && npm run preview`.
//
// A new outside service has to be added here, or the live app blocks it even
// though it works in `npm run dev`. contentSecurityPolicy.test.ts fails when the
// code uses an https address this policy does not allow.

const GOOGLE_SIGN_IN = 'https://accounts.google.com/gsi/';

export const POLICY: Readonly<Record<string, readonly string[]>> = {
  'default-src': ["'self'"],
  // Google's sign-in script (utils/googleAuth.ts) is the only outside script.
  'script-src': ["'self'", `${GOOGLE_SIGN_IN}client`],
  // React, the charts and the printable report set styles inline. The report
  // opens in a window that inherits this policy.
  'style-src': ["'self'", "'unsafe-inline'", `${GOOGLE_SIGN_IN}style`],
  // Photos and previews are data: and blob: URLs. Google profile pictures come
  // from googleusercontent.com.
  'img-src': ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com'],
  'font-src': ["'self'", 'data:'],
  'media-src': ["'self'", 'data:', 'blob:'],
  'worker-src': ["'self'", 'blob:'],
  'connect-src': [
    "'self'",
    // Google account, Drive sync and coach sharing.
    'https://www.googleapis.com',
    GOOGLE_SIGN_IN,
    // Google's sign-in script posts here to revoke the token at sign-out. The
    // address is not in our code, so the test below cannot catch its removal.
    'https://oauth2.googleapis.com',
    // AI features, called with the person's own key (utils/aiAdapter.ts).
    'https://api.anthropic.com',
    'https://api.openai.com',
    'https://openrouter.ai',
    'https://generativelanguage.googleapis.com',
    // NARBE's USDA food search relay (utils/usda.ts).
    'https://falling-cloud-a632.narbehousellc.workers.dev',
    // NARBE's coach invitations (utils/coachInvites.ts).
    'https://ape-coach-invite.narbehousellc.workers.dev',
    // Open Food Facts barcode lookups (utils/openFoodFacts.ts).
    'https://world.openfoodfacts.org',
  ],
  'frame-src': [GOOGLE_SIGN_IN],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
};

/** The policy as the content of a Content-Security-Policy meta tag. */
export const CONTENT_SECURITY_POLICY = Object.entries(POLICY)
  .map(([name, sources]) => [name, ...sources].join(' '))
  .join('; ');

/**
 * Whether one of the directive's address sources matches `url`: same scheme,
 * same host (a leading "*." matches any subdomain), and, when the source has a
 * path, the same path (a path ending in "/" matches everything under it).
 * Keyword sources such as 'self' and scheme sources such as data: are not
 * checked.
 */
export function policyAllows(directive: string, url: string): boolean {
  const target = new URL(url);
  return (POLICY[directive] ?? []).some((source) => {
    const match = /^(https?):\/\/(\*\.)?([^/]+)(\/.*)?$/.exec(source);
    if (!match || target.protocol !== `${match[1]}:`) return false;
    const [, , wildcard, host, path] = match;
    const hostMatches = wildcard ? target.hostname.endsWith(`.${host}`) : target.hostname === host;
    if (!hostMatches) return false;
    if (!path) return true;
    return path.endsWith('/') ? target.pathname.startsWith(path) : target.pathname === path;
  });
}
