// Smoke-test fixture: registers a language, a feature and a preview for `.smoke`
// files through `ctx.editorText`, as a project does. Its CodeMirror comes from
// the template's text bundle, the way a project's build maps @codemirror/*
// imports (starter/scripts/build.mjs); an extension from a second copy would be
// skipped. Written in the client bundle format DSH loads, so it needs no build.
window.__ModuleLoader__.load({ id: 'dsh-editor-smoke-text-extension', factory: (require) => {
  const { EditorView } = require('@dsh-editor/text').codemirror['@codemirror/view']
  const marker = (name, value) => EditorView.editorAttributes.of({ [`data-smoke-${name}`]: value })

  return {
    name: 'dsh-editor-smoke-text-extension',
    inject: ['editorText'],
    apply(ctx) {
      const text = ctx.editorText
      // A grammar that arrives later, as a dynamic import does; it marks the editor instead of highlighting.
      ctx.effect(() => text.languages.register({
        id: 'smoke',
        extensions: ['smoke'],
        load: () => new Promise(resolve => setTimeout(() => resolve(marker('language', 'loaded')), 200)),
      }), 'dsh-editor smoke: language')
      ctx.effect(() => text.features.register({
        id: 'smoke-feature',
        extensions: ['smoke'],
        create: ({ path }) => marker('feature', path),
      }), 'dsh-editor smoke: feature')
      ctx.effect(() => text.previews.register({
        id: 'smoke-preview',
        extensions: ['smoke'],
        render(source, target) {
          const shown = target.ownerDocument.createElement('p')
          shown.dataset.testid = 'smoke-preview'
          shown.textContent = source.toUpperCase()
          target.append(shown)
        },
      }), 'dsh-editor smoke: preview')
    },
  }
} })
