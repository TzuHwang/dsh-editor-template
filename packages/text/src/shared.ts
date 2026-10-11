/**
 * The CodeMirror and Lezer modules this bundle carries, for projects to build on.
 *
 * CodeMirror refuses extensions made by a second copy of its modules ("multiple
 * instances of @codemirror/state"), and a grammar tagged by a second
 * @lezer/highlight is not highlighted. A project's bundle therefore maps these
 * imports to this object (`require('@dsh-editor/text').codemirror[id]`, see
 * starter/scripts/build.mjs) instead of bundling its own copies. The ids are
 * listed in package.json#dshEditor.sharedModules, which the build reads.
 */
import * as autocomplete from '@codemirror/autocomplete'
import * as commands from '@codemirror/commands'
import * as language from '@codemirror/language'
import * as lint from '@codemirror/lint'
import * as search from '@codemirror/search'
import * as state from '@codemirror/state'
import * as view from '@codemirror/view'
import * as common from '@lezer/common'
import * as highlight from '@lezer/highlight'
import * as lr from '@lezer/lr'

export const codemirror: Readonly<Record<string, object>> = {
  '@codemirror/autocomplete': autocomplete,
  '@codemirror/commands': commands,
  '@codemirror/language': language,
  '@codemirror/lint': lint,
  '@codemirror/search': search,
  '@codemirror/state': state,
  '@codemirror/view': view,
  '@lezer/common': common,
  '@lezer/highlight': highlight,
  '@lezer/lr': lr,
}
