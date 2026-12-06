import { readFile as nodeReadFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

/**
 * Serve the browser ES modules and stylesheet for xterm.js from the Host.
 *
 * The Client module is a single bundled file loaded by the DSH module loader;
 * it cannot rely on a bundler to resolve npm package bare specifiers at
 * runtime. These exact static routes expose the npm-installed files so the
 * Client can `await import('/serialLog/vendor/xterm.mjs')`.
 */

const require = createRequire(import.meta.url);

export const XTERM_ASSET_ROUTES = Object.freeze([
  Object.freeze({
    path: '/serialLog/vendor/xterm.mjs',
    packagePath: '@xterm/xterm/lib/xterm.mjs',
    contentType: 'text/javascript; charset=utf-8',
  }),
  Object.freeze({
    path: '/serialLog/vendor/xterm.css',
    packagePath: '@xterm/xterm/css/xterm.css',
    contentType: 'text/css; charset=utf-8',
  }),
  Object.freeze({
    path: '/serialLog/vendor/addon-fit.mjs',
    packagePath: '@xterm/addon-fit/lib/addon-fit.mjs',
    contentType: 'text/javascript; charset=utf-8',
  }),
  Object.freeze({
    path: '/serialLog/vendor/addon-search.mjs',
    packagePath: '@xterm/addon-search/lib/addon-search.mjs',
    contentType: 'text/javascript; charset=utf-8',
  }),
]);

const ASSET_CACHE_CONTROL = 'public, max-age=86400';

function defaultResolve(packagePath) {
  return require.resolve(packagePath);
}

/**
 * Register exact read-only HTTP routes for xterm.js assets.
 *
 * @param {{
 *   webServer?: { register?: (route: object) => Function },
 *   readFile?: (path: string) => Promise<Buffer | string>,
 *   resolveAsset?: (packagePath: string) => string,
 * }} options
 * @returns {() => void}
 */
export function registerXtermAssets({ webServer, readFile = nodeReadFile, resolveAsset = defaultResolve } = {}) {
  if (webServer === null || typeof webServer !== 'object' || typeof webServer.register !== 'function') {
    // Older Hosts without static-route support keep the rest of the plugin
    // working; the Client then falls back to its raw-key input path.
    return () => {};
  }

  const disposers = [];
  for (const asset of XTERM_ASSET_ROUTES) {
    const dispose = webServer.register({
      kind: 'exact',
      path: asset.path,
      resource: async () => {
        try {
          const file = await readFile(resolveAsset(asset.packagePath));
          return new Response(file, {
            status: 200,
            headers: {
              'content-type': asset.contentType,
              'cache-control': ASSET_CACHE_CONTROL,
              'x-content-type-options': 'nosniff',
            },
          });
        } catch {
          return new Response('asset not found', { status: 404 });
        }
      },
    });
    if (typeof dispose === 'function') disposers.push(dispose);
  }

  return () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Route removal is idempotent.
      }
    }
  };
}
