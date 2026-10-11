/**
 * This project's browser plugin. The editor, layout, AI context and settings
 * come from dsh-editor-template; extend them here through `ctx.editor` and
 * `ctx.editorText`.
 */
import type { CordisContext, EditorService } from '@dsh-editor/core'
import type { TextEditorService } from '@dsh-editor/text'

export const name = 'my-dsh-project'
export const inject = ['editor', 'editorText']

export function apply(ctx: CordisContext): void {
  const editor = ctx.editor as EditorService
  const text = ctx.editorText as TextEditorService
  // The editor's on/off and scope settings come with the template, on DSH's
  // Settings → Editor mode page.

  // Project extensions. Each registration returns its disposer; wrap it in ctx.effect.
  //
  // More files in the text editor, with or without syntax support (a dynamic import
  // loads the grammar only when such a file opens):
  //   ctx.effect(() => text.languages.register({ id: 'rust', extensions: ['rs'], load: () => import('@codemirror/lang-rust').then(m => m.rust()) }))
  //
  // CodeMirror extensions (keymaps, linters, themes) for some or all text files.
  // @codemirror/* imports resolve to the template's CodeMirror (scripts/build.mjs):
  //   ctx.effect(() => text.features.register({ id: 'wrap-off', create: () => [] }))
  //
  // A rendered view beside the source (sanitize HTML: workspace files are untrusted):
  //   ctx.effect(() => text.previews.register({ id: 'csv-table', extensions: ['csv'], render(source, target) { ... } }))
  //
  // A format of your own (it mounts into a DOM element; see EditorEngine in @dsh-editor/core):
  //   ctx.effect(() => editor.engines.register({ id: 'odt', extensions: ['odt'], mount(host, binding) { ... } }))
  //
  // Who shares editor tabs and cursors (select it with the `scope` setting):
  //   ctx.effect(() => editor.scopes.register({ id: 'per-branch', resolveKey: env => ... }))
}
