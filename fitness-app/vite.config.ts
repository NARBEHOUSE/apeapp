import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { CONTENT_SECURITY_POLICY } from './src/utils/contentSecurityPolicy';

const base = '/';

// Puts the Content Security Policy (src/utils/contentSecurityPolicy.ts) in the
// built page, right after the charset tag so it comes before every script. Build
// only: the dev server's hot reload needs inline scripts the policy would block.
function contentSecurityPolicy(): Plugin {
  const charset = '<meta charset="UTF-8" />';
  return {
    name: 'ape:content-security-policy',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!html.includes(charset)) throw new Error(`index.html must keep ${charset} so the build can add the security policy after it`);
        return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`);
      },
    },
  };
}

// The live site serves the app as app.html, because the deploy workflow puts
// the landing page at index.html. Writing app.html here, during the build,
// puts it in the service worker's precache, so the installed app opens offline.
// (When the deploy workflow made the copy, the service worker never saw it.)
function appHtml(): Plugin {
  return {
    name: 'ape:app-html',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const page = bundle['index.html'];
      if (!page || page.type !== 'asset') this.error('index.html is missing from the build output');
      this.emitFile({ type: 'asset', fileName: 'app.html', source: page.source });
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    react(),
    contentSecurityPolicy(),
    appHtml(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/*.png'],
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
        // index.html is left out: on the live site it is the landing page,
        // swapped in after the build. Precached under the app's revision, an
        // old copy of the landing page would keep being served.
        globIgnores: ['**/logo*.png', 'index.html'],
        navigateFallback: 'app.html',
        // Only the app's own page falls back to the saved copy; the landing
        // page and anything else always come from the network.
        navigateFallbackAllowlist: [/^\/app\.html/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/falling-cloud-a632\.narbehousellc\.workers\.dev\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'usda-api-cache', expiration: { maxEntries: 200, maxAgeSeconds: 86400 } },
          },
        ],
      },
      manifest: {
        name: 'APE - Aesthetic Physique Enthusiast',
        short_name: 'APE',
        description: 'Self-custody fitness tracker — workouts, nutrition, progress, AI coaching',
        theme_color: '#111114',
        background_color: '#111114',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base + 'app.html',
        scope: base,
        categories: ['health', 'fitness', 'lifestyle'],
        icons: [
          { src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
          { src: `${base}icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
          { src: `${base}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
