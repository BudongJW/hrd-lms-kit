// Bundles the self-hosted server into dist/server.mjs (one file, no node_modules needed at runtime)
import { build } from 'esbuild';

await build({
  entryPoints: ['src/server/node.ts'],
  outfile: 'dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  jsx: 'automatic',
  jsxImportSource: 'hono/jsx',
  legalComments: 'none',
  sourcemap: false,
  logLevel: 'info',
  // Some bundled CommonJS helpers expect require(); give ESM output one
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
