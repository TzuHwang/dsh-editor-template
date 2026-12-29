/**
 * Browser half of @dsh-editor/text: registers the CodeMirror engine and
 * provides `ctx.editorText` (a {@link TextEditorService}), where the template's
 * languages and preview are registered and a project adds its own.
 *
 * The module also exports `codemirror`, the CodeMirror modules this bundle
 * carries, for projects' bundles to build on (see shared.ts).
 */
import type { CordisContext, EditorService } from '@dsh-editor/core'
import { languages, previews } from './builtins.ts'
import { createTextEngine } from './engine.ts'
import { TextEditorService } from './registry.ts'

export { codemirror } from './shared.ts'

export const name = 'dsh-editor-text'
export const inject = ['editor']

export function apply(ctx: CordisContext): void {
  const editor = ctx.editor as EditorService
  const text = new TextEditorService()
  for (const language of languages) ctx.effect(() => text.languages.register(language), `dsh-editor: text language ${language.id}`)
  for (const preview of previews) ctx.effect(() => text.previews.register(preview), `dsh-editor: text preview ${preview.id}`)
  ctx.effect(() => editor.engines.register(createTextEngine(text)), 'dsh-editor: text engine')
  ctx.effect(() => ctx.reflect.provide('editorText', text), 'dsh-editor: text service')
}
