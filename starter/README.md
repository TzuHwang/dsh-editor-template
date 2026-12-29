# my-dsh-project

A DeepSeek Harness (DSH) project built on
[dsh-editor-template](https://github.com/TzuHwang/dsh-editor-template): a text editor with an AI chat
beside it. Copy this folder to start a project, then rename `my-dsh-project` in `package.json`,
`cordis.patch.yml` and `src/`.

## Develop

```sh
pnpm install
pnpm typecheck
pnpm build                       # lib/host.js, lib/client.js
```

Try it in DSH with the template packages from the pinned release plus this checkout:

```sh
pnpm install-command --project "$(pwd)"   # prints the dsh plugin add command
```

## What comes from the template

`cordis.patch.yml` loads the template's packages (editor core, CodeMirror text engine, layout,
AI context) and this project's plugin. The template release is pinned in
`package.json#dshEditor.release` and in the `@dsh-editor/core` and `@dsh-editor/text` dev
dependencies; change all three to upgrade.

Extend in `src/client.ts`:

- `ctx.editorText`: languages (more file types in the text editor, with syntax support loaded
  on demand), features (CodeMirror keymaps, linters, themes) and previews.
- `ctx.editor`: editor engines for formats that are not text, and scope strategies.

Users turn the editor on under Settings → Editor mode.

### CodeMirror in this bundle

CodeMirror refuses extensions made by a second copy of its modules. `scripts/build.mjs`
therefore resolves imports of the modules the template's text bundle carries
(`@dsh-editor/text/package.json#dshEditor.sharedModules`: `@codemirror/state`, `view`,
`language`, …, `@lezer/common`, `highlight`, `lr`) to that bundle at run time; `package.json`
declares it under `dsh.client.external`. Other CodeMirror packages, such as
`@codemirror/lang-rust`, are bundled into this project and build on the shared ones. Install
the shared modules as dev dependencies for their types only, in the major versions the template
uses.

## Release

Build, commit `lib/` on a tag (DSH loads built files; there is no install-time build), and install:

```sh
pnpm install-command --project "github:<owner>/<repo>#<tag>"
```

DSH profiles refuse git dependencies of installed packages, so the template's packages are
installed top level next to this project, never as its dependencies.
