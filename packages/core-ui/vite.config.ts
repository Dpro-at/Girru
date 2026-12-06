import {createRequire} from 'node:module';
// Loaded at run time (not bundled into the config), so the helper's own node: requires keep working.
const load = createRequire(import.meta.url);
const {reactResolve} = load('./scripts/react-runtime.cjs');
// Desktop dev mode (packages/desktop/scripts/dev.cjs) serves the UI through the app's own server;
// the live-reload socket then connects straight to this Vite port.
const devPort = Number(process.env.GIRRU_DEV_UI_PORT) || 0;
// Dev quick sign-in (src/dev-quick-login.ts): only when the Git-ignored dev-accounts.local.json exists;
// the button still shows only on a loopback host. A broken file is refused like in a --dev-quick-login build.
function devAccounts() {
  if (!devPort || !load('node:fs').existsSync(new URL('./dev-accounts.local.json', import.meta.url))) return null;
  return load('./scripts/build.cjs').loadDevAccounts();
}
// Dev server only: the production build turns a CommonJS helper in src (e.g. marketing-data.cjs) into ESM;
// the dev server serves source files as they are, so wrap `module.exports = { a, b }` helpers here.
const cjsSource = {
  name: 'girru-cjs-source',
  apply: 'serve' as const,
  transform(code: string, id: string) {
    if (!/[\\/]src[\\/][^\\/]+\.cjs$/.test(id.split('?')[0]) || /\brequire\(/.test(code)) return null;
    const names = /module\.exports\s*=\s*\{([^}]*)\}\s*;?\s*$/.exec(code.trim())?.[1].split(',').map(n => n.trim()).filter(n => /^[A-Za-z_$][\w$]*$/.test(n)) ?? [];
    return { code: `const module = { exports: {} }; const exports = module.exports;\n${code}\nexport default module.exports;\n${names.length ? `export { ${names.join(', ')} };\n` : ''}`, map: null };
  },
};
export default {
  plugins: [cjsSource],
  // Desktop dev mode talks to the real local engine, like the live candidate build.
  ...(devPort ? { define: { __LIVE_ENTRY_CANDIDATE__: 'true', __DEV_QUICK_LOGIN__: JSON.stringify(devAccounts()) } } : {}),
  base: '/',
  resolve: reactResolve(),
  envDir: false,
  publicDir: false,
  css: { postcss: { plugins: [] } },
  server: devPort ? { host: '127.0.0.1', port: devPort, strictPort: true, hmr: { host: '127.0.0.1', port: devPort, clientPort: devPort, protocol: 'ws' } } : { host: '127.0.0.1', port: 42522, strictPort: true },
  preview: { host: '127.0.0.1', port: 42522, strictPort: true },
  // Production builds use scripts/build.cjs and a new versioned directory.
  build: { outDir: 'dist/manual-build-not-for-preview', emptyOutDir: false, license: true },
};
