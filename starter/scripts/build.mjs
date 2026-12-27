// Builds one workspace package into the two faces DSH loads:
//   src/host.ts   -> lib/host.js    ESM, loaded by the host Loader (every dependency external)
//   src/client.ts -> lib/client.js  closure-factory bundle served under /plugins
// Based on dsh-editor-template/scripts/build-package.mjs, plus the CodeMirror
// mapping below. Run: `pnpm build`.
import { build } from 'esbuild'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const cwd = process.cwd()
const pkg = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'))
const find = base => ['.ts', '.tsx'].map(ext => resolve(cwd, base + ext)).find(existsSync)
mkdirSync(resolve(cwd, 'lib'), { recursive: true })

const hostEntry = find('src/host')
if (hostEntry) {
  await build({
    entryPoints: [hostEntry],
    outfile: resolve(cwd, 'lib/host.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    packages: 'external',
    sourcemap: true,
  })
}

// The shell seeds React and Cordis into the module table; DSH packages resolve
// there too. Everything else (CodeMirror, marked, ...) is bundled privately.
const CLIENT_EXTERNAL = ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/*', '@dsh-editor/text']

// CodeMirror refuses extensions made by a second copy of its modules, so imports of the
// modules @dsh-editor/text carries resolve to its copies at run time
// (require('@dsh-editor/text').codemirror[id]; package.json#dsh.client.external lists it).
// Other CodeMirror packages, e.g. @codemirror/lang-rust, are bundled and build on these.
const sharedModules = JSON.parse(readFileSync(
  createRequire(resolve(cwd, 'package.json')).resolve('@dsh-editor/text/package.json'), 'utf8',
)).dshEditor.sharedModules
const sharedCodeMirror = {
  name: 'dsh-editor-shared-codemirror',
  setup(build) {
    build.onResolve({ filter: /^@(codemirror|lezer)\// }, args =>
      sharedModules.includes(args.path) ? { path: args.path, namespace: 'dsh-editor-shared' } : undefined)
    build.onLoad({ filter: /.*/, namespace: 'dsh-editor-shared' }, args => ({
      contents: `module.exports = require('@dsh-editor/text').codemirror[${JSON.stringify(args.path)}]`,
      loader: 'js',
    }))
  },
}

const clientEntry = find('src/client')
if (clientEntry) {
  const out = await build({
    entryPoints: [clientEntry],
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    external: CLIENT_EXTERNAL,
    plugins: [sharedCodeMirror],
    write: false,
    minify: process.env.NODE_ENV === 'production',
    loader: { '.css': 'text' },
  })
  const code = out.outputFiles[0].text
  writeFileSync(resolve(cwd, 'lib/client.js'), [
    `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
    'var module = { exports: {} }; var exports = module.exports;',
    code,
    'return module.exports; } });',
    '',
  ].join('\n'))
}

console.log(`built ${pkg.name}${hostEntry ? ' host' : ''}${clientEntry ? ' client' : ''}`)
