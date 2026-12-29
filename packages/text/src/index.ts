/**
 * Types of `ctx.editorText`. Runtime crosses packages only through the
 * `editorText` Cordis service (and the `codemirror` module export); import from
 * here with `import type`.
 */
export type {
  Registrations,
  TextEditorService,
  TextFeature,
  TextFeatureContext,
  TextLanguage,
  TextPreview,
} from './registry.ts'
