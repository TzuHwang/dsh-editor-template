/** The template's own languages and preview, registered like a project's. */
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import type { TextLanguage, TextPreview } from './registry.ts'

const MARKDOWN = ['md', 'markdown']

export const languages: readonly TextLanguage[] = [
  {
    id: 'plain',
    extensions: ['txt', 'json', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'csv', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'css', 'html', 'xml', 'sh', 'ps1', 'rs', 'go', 'java', 'c', 'h', 'cpp', 'hpp', 'sql', 'log'],
    filenames: ['Dockerfile', 'Makefile', 'LICENSE', '.gitignore', '.gitattributes', '.editorconfig', '.env', '.npmrc'],
  },
  { id: 'markdown', extensions: MARKDOWN, load: () => markdown() },
  { id: 'python', extensions: ['py', 'pyi'], load: () => python() },
]

export const previews: readonly TextPreview[] = [
  {
    id: 'markdown',
    extensions: MARKDOWN,
    render(text, target) {
      // Workspace files are untrusted: sanitize the rendered HTML.
      target.innerHTML = DOMPurify.sanitize(marked.parse(text, { async: false }))
    },
  },
]
