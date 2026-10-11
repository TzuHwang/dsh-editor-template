/**
 * What the text engine draws a file with: its language, extra CodeMirror
 * extensions and an optional preview, each chosen by file extension and
 * registered through the `editorText` service. The template registers its own
 * the same way; a project adds a format (e.g. `rs`) or a linter without
 * replacing the engine.
 *
 * A registration applies to editors mounted after it; open ones keep what they
 * were mounted with.
 */
import type { Extension } from '@codemirror/state'

/** Syntax support for some file extensions. */
export interface TextLanguage {
  /** Unique language id. */
  readonly id: string
  /** Lower-case extensions without the dot. The text engine opens these files. */
  readonly extensions: readonly string[]
  /**
   * The CodeMirror language support; omitted, the files open as plain text. A promise
   * (e.g. a dynamic import) loads the grammar only once a file needs it; the editor
   * shows plain text until it arrives.
   */
  readonly load?: () => Extension | Promise<Extension>
}

/** The file a feature is created for. */
export interface TextFeatureContext {
  /** Workspace-relative (or absolute) path. */
  readonly path: string
  /** Lower-case extension without the dot. */
  readonly extension: string
}

/** CodeMirror extensions (keymaps, linters, themes, decorations) for some or all files. */
export interface TextFeature {
  /** Unique feature id. */
  readonly id: string
  /** Lower-case extensions without the dot; omitted, every file the text engine opens. */
  readonly extensions?: readonly string[]
  /** Called once per mounted editor. */
  create(context: TextFeatureContext): Extension
}

/** A rendered view of the file, offered beside the source. */
export interface TextPreview {
  /** Unique preview id. */
  readonly id: string
  /** Lower-case extensions without the dot. The text engine opens these files. */
  readonly extensions: readonly string[]
  /**
   * Draw `text` into `target`, which is empty. Called each time the preview shows and
   * when the file changes on disk meanwhile. Workspace files are untrusted: sanitize HTML.
   */
  render(text: string, target: HTMLElement): void
}

/** Registrations of one kind, in registration order. */
export class Registrations<T extends { readonly id: string }> {
  private readonly items: T[] = []

  constructor(private readonly kind: string) {}

  /** Add one; returns the function that removes it. Ids are unique per kind. */
  register(item: T): () => void {
    if (this.items.some(existing => existing.id === item.id)) {
      throw new Error(`dsh-editor: text ${this.kind} "${item.id}" is already registered`)
    }
    this.items.push(item)
    return () => {
      const index = this.items.indexOf(item)
      if (index >= 0) this.items.splice(index, 1)
    }
  }

  /** Every registration, in registration order. */
  values(): readonly T[] {
    return this.items
  }

  /** The latest registration claiming `extension`: a later one shadows an earlier one until it unregisters. */
  latestFor(extension: string, claims: (item: T) => readonly string[] | undefined): T | undefined {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!
      if (claims(item)?.includes(extension) === true) return item
    }
    return undefined
  }
}

/** `ctx.editorText`: what the text engine draws each file with. */
export class TextEditorService {
  readonly languages = new Registrations<TextLanguage>('language')
  readonly features = new Registrations<TextFeature>('feature')
  readonly previews = new Registrations<TextPreview>('preview')

  /** The language for an extension; the latest registration claiming it wins. */
  languageFor(extension: string): TextLanguage | undefined {
    return this.languages.latestFor(extension, language => language.extensions)
  }

  /** The preview for an extension; the latest registration claiming it wins. */
  previewFor(extension: string): TextPreview | undefined {
    return this.previews.latestFor(extension, preview => preview.extensions)
  }

  /** Every feature that applies to an extension, in registration order. */
  featuresFor(extension: string): readonly TextFeature[] {
    return this.features.values().filter(feature => feature.extensions === undefined || feature.extensions.includes(extension))
  }

  /** The extensions the text engine opens: every language's and every preview's. */
  claimedExtensions(): readonly string[] {
    return [...new Set([
      ...this.languages.values().flatMap(language => language.extensions),
      ...this.previews.values().flatMap(preview => preview.extensions),
    ])]
  }
}
