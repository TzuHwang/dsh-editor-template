import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EngineRegistry } from '../../core/src/engines.ts'
import { createTextEngine } from '../src/engine.ts'
import { TextEditorService, type TextFeature, type TextPreview } from '../src/registry.ts'
import { codemirror } from '../src/shared.ts'

const preview = (id: string, extensions: string[]): TextPreview => ({ id, extensions, render: () => {} })
const feature = (id: string, extensions?: string[]): TextFeature => ({ id, ...extensions === undefined ? {} : { extensions }, create: () => [] })

describe('TextEditorService', () => {
  it('a later language shadows an earlier one for the same extension until it unregisters', () => {
    const text = new TextEditorService()
    text.languages.register({ id: 'plain', extensions: ['md', 'txt'] })
    const remove = text.languages.register({ id: 'markdown', extensions: ['md'] })
    expect(text.languageFor('md')?.id).toBe('markdown')
    expect(text.languageFor('txt')?.id).toBe('plain')
    remove()
    expect(text.languageFor('md')?.id).toBe('plain')
    expect(text.languageFor('rs')).toBeUndefined()
  })

  it('refuses a second registration with the same id', () => {
    const text = new TextEditorService()
    text.previews.register(preview('markdown', ['md']))
    expect(() => text.previews.register(preview('markdown', ['markdown']))).toThrow(/already registered/)
    text.features.register(feature('lint'))
    expect(() => text.features.register(feature('lint'))).toThrow(/already registered/)
  })

  it('applies every matching feature in registration order; one without extensions applies to all', () => {
    const text = new TextEditorService()
    text.features.register(feature('everywhere'))
    text.features.register(feature('python-lint', ['py']))
    const removeKeys = text.features.register(feature('keys', ['py', 'md']))
    expect(text.featuresFor('py').map(f => f.id)).toEqual(['everywhere', 'python-lint', 'keys'])
    expect(text.featuresFor('md').map(f => f.id)).toEqual(['everywhere', 'keys'])
    removeKeys()
    expect(text.featuresFor('md').map(f => f.id)).toEqual(['everywhere'])
  })

  it('the engine opens what languages and previews claim, as they come and go', () => {
    const text = new TextEditorService()
    const engines = new EngineRegistry()
    engines.register(createTextEngine(text))
    expect(engines.resolve('a/b.rs')).toBeUndefined()
    const remove = text.languages.register({ id: 'rust', extensions: ['rs'] })
    text.previews.register(preview('csv-table', ['csv']))
    expect(engines.resolve('a/b.rs')?.id).toBe('text')
    expect(engines.resolve('data.csv')?.id).toBe('text')
    remove()
    expect(engines.resolve('a/b.rs')).toBeUndefined()
  })
})

describe('shared CodeMirror modules', () => {
  it('are the ones package.json lists for projects\' builds', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { dshEditor: { sharedModules: string[] } }
    expect(Object.keys(codemirror).sort()).toEqual([...manifest.dshEditor.sharedModules].sort())
  })
})
