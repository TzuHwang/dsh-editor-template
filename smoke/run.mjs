// Smoke test: installs the bundle into a fresh DSH profile with `dsh plugin
// add`, boots `dsh web` against a local mock LLM, and drives it in a real
// browser: off by default (DSH unchanged), then turned on in its settings.
// Guards DSH upgrades: unit tests mock DSH, this does not.
//
//   pnpm smoke                 build, then run
//   pnpm smoke --no-build      run against the current lib/ output
//   SMOKE_BROWSER=chromium     Playwright channel (default msedge)
//   SMOKE_KEEP=1               keep the temp directory even on success
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { AI_EDIT_TEXT, startMockLlm, userTurns } from './mock-llm.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const posix = path => path.replaceAll('\\', '/')
const { dshVersion } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const args = new Set(process.argv.slice(2))

// ---- helpers ----

function run(command, commandArgs, options = {}) {
  // npm and pnpm are .cmd shims on Windows, which need a shell; arguments here are fixed strings.
  const result = spawnSync(command, commandArgs, { stdio: 'inherit', shell: process.platform === 'win32', ...options })
  if (result.status !== 0) throw new Error(`${command} ${commandArgs.join(' ')} exited with ${result.status}`)
}

function killTree(child) {
  if (child.exitCode !== null) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGTERM')
}

const failures = []
function check(name, condition, detail) {
  console.log(`${condition ? '  ok  ' : '  FAIL'} ${name}${condition || detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  if (!condition) failures.push(name)
}

async function eventually(probe, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await probe()
    if (value || Date.now() > deadline) return value
    await new Promise(resolve => setTimeout(resolve, 200))
  }
}

// ---- DSH runtime, pinned by package.json#dshVersion ----

const runtime = join(root, '.dev', `dsh-${dshVersion}`)
const dshBin = join(runtime, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
if (!existsSync(dshBin)) {
  console.log(`installing @deepseek-ai/dsh@${dshVersion} into ${runtime}`)
  mkdirSync(runtime, { recursive: true })
  writeFileSync(join(runtime, 'package.json'), '{"private":true}\n')
  run('npm', ['install', '--no-audit', '--no-fund', `@deepseek-ai/dsh@${dshVersion}`], { cwd: runtime })
}
if (!args.has('--no-build')) run('pnpm', ['build'], { cwd: root })

// ---- a fresh DSH home, workspace and profile ----

const temp = mkdtempSync(join(tmpdir(), 'dsh-editor-smoke-'))
const home = join(temp, 'home')
const documents = join(temp, 'documents')
const workspace = join(documents, 'deepseek-harness', 'default-workspace')
mkdirSync(workspace, { recursive: true })
writeFileSync(join(workspace, 'notes.md'), '# Notes\r\n\r\nfirst line\r\nsecond line\r\n')
writeFileSync(join(workspace, 'script.py'), 'print("hi")\n')
// Not text: only a self-managed engine (the fixture) can open it.
writeFileSync(join(workspace, 'data.bin'), new Uint8Array([0x00, 0xff, 0x10]))
// Text, but only a project's registration (the text-extension fixture) claims the extension.
writeFileSync(join(workspace, 'notes.smoke'), 'hello smoke\n')
// No extension: the text engine claims it by name.
writeFileSync(join(workspace, 'Dockerfile'), 'FROM scratch\n')
const overlay = join(temp, 'smoke.patch.yml')
writeFileSync(overlay, `- id: workspace-controller\n  config:\n    documentsDirectory: '${posix(documents)}'\n`)

const env = { ...process.env, DSH_HOME: home }
const dsh = (dshArgs, options = {}) => run(process.execPath, [dshBin, ...dshArgs], { cwd: temp, env, shell: false, ...options })
dsh(['--profile', 'smoke', '--from-default-profile', 'web', '--dump-config'], { stdio: 'ignore' })
dsh(['plugin', '--profile', 'smoke', 'add', posix(join(root, 'packages', 'bundle'))])
// An engine registered from outside, as a project does for a format that is not text.
dsh(['plugin', '--profile', 'smoke', 'add', posix(join(root, 'smoke', 'fixtures', 'self-managed-engine'))])
// A language, feature and preview registered from outside, on the template's CodeMirror.
dsh(['plugin', '--profile', 'smoke', 'add', posix(join(root, 'smoke', 'fixtures', 'text-extension'))])

const llm = await startMockLlm(posix(workspace))
let server
let browser
let page
const disk = name => readFileSync(join(workspace, name), 'utf8')

async function boot() {
  const child = spawn(process.execPath, [dshBin, '--profile', 'smoke', '--patch', overlay, '--no-open', '--port', '0'], {
    cwd: temp,
    env: { ...env, DEEPSEEK_BASE_URL: llm.url, DEEPSEEK_API_KEY: 'smoke-not-a-real-key' },
  })
  let log = ''
  const url = await new Promise((resolve, reject) => {
    const onData = (chunk) => {
      log += chunk
      const match = /dsh web: (http:\/\/\S+)/.exec(log)
      if (match) resolve(match[1])
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', code => reject(new Error(`dsh exited (${code}) before serving:\n${log}`)))
    setTimeout(() => reject(new Error(`dsh did not start in time:\n${log}`)), 120_000)
  })
  check('dsh boots with the bundle installed, no inactive entries', !/did not activate/.test(log), log)
  return { child, url }
}

async function openPage(url) {
  await page.goto(url)
  await page.waitForLoadState('networkidle').catch(() => {})
  await eventually(async () => (await page.getByText(/^(新会话|New session)$/).count()) > 0, 30_000)
  for (const name of [/^(继续|Continue)$/, /^(稍后配置|Later|Configure later)$/]) {
    const button = page.getByRole('button', { name })
    if (await button.count()) await button.first().click()
  }
}

/** Open a workspace file from DSH's file tree (Ctrl+Alt+P opens and expands it). */
async function openFromFiles(name) {
  // Ctrl+Alt+P opens (or focuses) the file tree and expands the sidebar; the
  // entry is then the one inside the visible tree, not a tab chip of that file.
  // Shortcuts register shortly after the page settles, so retry a few times.
  const entry = page.locator('[data-rightbar-col]').getByText(name, { exact: true }).filter({ hasNot: page.locator('[role=tab]') })
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.locator('body').click({ position: { x: 640, y: 200 } })
    await page.keyboard.press('Control+Alt+P')
    if (await eventually(async () => (await entry.count()) > 0, 2_000)) break
  }
  await entry.last().click()
}

/** Settings (in the More menu at the foot of DSH's sidebar), on the Editor mode page. */
async function openEditorSettings() {
  await page.getByText(/^(更多|More)$/).last().click()
  await page.getByRole('menuitem', { name: /^(设置|Settings)/ }).click()
  await page.locator('[data-shortcut-modal="settings"] nav button').filter({ hasText: /^(编辑器模式|Editor mode)$/ }).click()
}

const composer = () => page.locator('[contenteditable=true]').filter({ hasNot: page.locator('.cm-line') }).last()

try {
  browser = await chromium.launch({ channel: process.env.SMOKE_BROWSER ?? 'msedge', headless: true })
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1500, height: 900 } })
  page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  // ---- installed but not enabled: DSH unchanged ----
  console.log('off (default)')
  server = await boot()
  // The editor's host routes write files and feed the AI: no credentials, no access.
  for (const route of ['/dsh-editor/write', '/dsh-editor/context']) {
    const { status } = await fetch(new URL(route, server.url), { method: 'POST', body: '{}' })
    check(`a request without credentials is refused: ${route}`, status === 401 || status === 403, status)
  }
  await openPage(server.url)
  const center = page.getByTestId('dsh-editor-center')
  // The editor frames live in a layer of their own, laid over the center.
  const frames = page.getByTestId('dsh-editor-frames')
  await openFromFiles('script.py')
  await page.waitForTimeout(1_500)
  check('off: a file opens in DSH\'s own preview', (await page.locator('.cm-editor').count()) === 0 && (await center.count()) === 0)
  check('off: no context chip', (await page.getByTestId('dsh-editor-context-chip').count()) === 0)
  await composer().click()
  await page.keyboard.type('hello while off')
  await page.keyboard.press('Enter')
  check('off: the AI gets the message without editor context', await eventually(() =>
    userTurns(llm.requests).some(parts => parts.includes('hello while off')))
    && !userTurns(llm.requests).some(parts => parts.some(part => part.includes('editor, beside this chat'))))

  // ---- turn the editor on in Settings → Editor mode ----
  console.log('settings → on')
  await openEditorSettings()
  const toggle = page.getByTestId('dsh-editor-settings-toggle')
  check('Settings has an Editor mode page', await eventually(async () => (await toggle.count()) > 0))
  check('its nav entry shows the document icon', await eventually(async () =>
    (await page.locator('[data-shortcut-modal="settings"] nav button').filter({ hasText: /^(编辑器模式|Editor mode)$/ }).locator('svg[data-dsh-editor-icon]').count()) > 0))
  check('sharing defaults to all sessions in a workspace', await eventually(async () =>
    /^(同一工作区的所有会话|All sessions in a workspace)$/.test((await page.getByTestId('dsh-editor-settings-scope').innerText()).trim())))
  const keepTabsSwitch = page.getByTestId('dsh-editor-settings-keep-tabs').getByRole('switch')
  check('keeping tabs open defaults to off', await eventually(async () => (await keepTabsSwitch.getAttribute('aria-checked')) === 'false'))
  const reloaded = page.waitForEvent('load', { timeout: 15_000 }).then(() => true, () => false)
  await toggle.click()
  check('turning it on saves to the profile', await eventually(() => /enabled: true/.test(readFileSync(join(home, 'profiles', 'smoke', 'cordis.patch.yml'), 'utf8'))))
  check('and reloads the page', await reloaded)

  // ---- on: document in the center, chat on the right ----
  console.log('on')
  await openPage(server.url)
  // The chat is DSH's own conversation embedded in the sidebar tab; its composer is a Lexical editor.
  const chat = page.locator('[data-testid=dsh-chat]:visible')
  const chatInput = chat.locator('[role=textbox][contenteditable=true]')
  const sendFromChat = async (text) => {
    await chatInput.click()
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  }
  // A new session goes straight to the editor, with the chat open beside it.
  await page.getByText(/^(新会话|New session)$/).first().click()
  check('on: a new session shows the center editor', await eventually(async () => (await center.count()) > 0))
  check('on: the chat opens beside it, with DSH\'s own composer', await eventually(async () => (await chatInput.count()) === 1))
  await center.getByRole('button', { name: /^(完整对话|Full conversation)$/ }).click()
  const back = page.getByTestId('dsh-editor-back')
  check('on: full conversation shows DSH\'s start screen for a new session', await eventually(async () => (await center.count()) === 0 && (await back.count()) > 0))
  check('on: meanwhile the chat tab steps aside (one composer per session)', await eventually(async () =>
    (await page.getByTestId('dsh-chat-in-center').count()) > 0 && (await chat.count()) === 0))
  await back.click()
  check('on: back to the editor from there, chat beside it', await eventually(async () => (await center.count()) > 0 && (await chatInput.count()) === 1))
  await sendFromChat('first message from the chat')
  check('on: a new session\'s first message goes from the chat', await eventually(() =>
    userTurns(llm.requests).some(parts => parts.includes('first message from the chat'))))
  check('on: the editor stays after the first message', (await center.count()) > 0)
  // DSH titles the earlier session after the mock's answer.
  await page.getByText(/^(hello while off|ok)$/).first().click()
  check('on: a session with messages shows the center editor', await eventually(async () => (await center.count()) > 0))
  await openFromFiles('notes.md')
  check('on: a file opened from the sidebar lands in the center', await eventually(async () =>
    (await center.locator('[role=tab]').allInnerTexts()).some(text => text.includes('notes.md'))))
  const lines = frames.locator('.cm-line')
  check('on: the file loads in the center editor', await eventually(async () => (await lines.count()) > 2))
  await lines.nth(2).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' edited')
  check('autosave keeps CRLF and the final newline', await eventually(() => disk('notes.md') === '# Notes\r\n\r\nfirst line edited\r\nsecond line\r\n'), disk('notes.md'))
  writeFileSync(join(workspace, 'notes.md'), `${disk('notes.md')}from disk\r\n`)
  check('a change on disk reaches the editor', await eventually(async () => (await lines.allInnerTexts()).includes('from disk')))

  // ---- a project's text registrations (the text-extension fixture) ----
  await openFromFiles('notes.smoke')
  const smokeEditor = frames.locator('.cm-editor')
  check('text: a project\'s language opens its files in the text editor', await eventually(async () =>
    (await lines.allInnerTexts()).includes('hello smoke')))
  check('text: its feature, built on the template\'s CodeMirror, applies', await eventually(async () =>
    await smokeEditor.getAttribute('data-smoke-feature') === 'notes.smoke'))
  check('text: its grammar, loaded later, reaches the open editor', await eventually(async () =>
    await smokeEditor.getAttribute('data-smoke-language') === 'loaded'))
  await frames.locator('.dsh-text-engine__bar button').click()
  check('text: its preview shows beside the source', await eventually(async () =>
    (await frames.getByTestId('smoke-preview').innerText()) === 'HELLO SMOKE'))
  await center.locator('[role=tab]').filter({ hasText: 'notes.smoke' }).getByRole('button').click()
  check('text: the feature stays off other files', await eventually(async () =>
    (await lines.count()) > 2 && await smokeEditor.getAttribute('data-smoke-feature') === null))
  await openFromFiles('Dockerfile')
  check('text: a file without an extension opens by name', await eventually(async () =>
    (await lines.allInnerTexts()).includes('FROM scratch')))
  await center.locator('[role=tab]').filter({ hasText: 'Dockerfile' }).getByRole('button').click()
  check('back on the text file after the named file', await eventually(async () => (await lines.count()) > 2))

  // ---- a self-managed engine (the fixture): it reads and saves itself, the core only mounts it ----
  const diskBytes = () => readFileSync(join(workspace, 'data.bin')).toString('hex')
  const shownBytes = frames.getByTestId('smoke-bin-bytes')
  const append = () => frames.getByTestId('smoke-bin-append').click()
  const notesTab = () => center.locator('[role=tab]').filter({ hasText: 'notes.md' }).click()
  await openFromFiles('data.bin')
  check('self-managed: a file that is not text opens in its engine in the center', await eventually(async () =>
    (await shownBytes.count()) > 0 && (await shownBytes.innerText()) === '00 ff 10'))
  check('self-managed: the core shows no status line for it', (await frames.getByTestId('dsh-editor-status').count()) === 0)
  await append()
  await page.waitForTimeout(1_000)
  check('self-managed: the core does not save it on its own', diskBytes() === '00ff10', diskBytes())
  await page.getByTestId('dsh-editor-open-chat').click()
  check('self-managed: the chat opens beside it', await eventually(async () => (await chatInput.count()) === 1))
  // Clicking the composer moves focus out of the engine, which saves on blur (as the text editor does).
  await sendFromChat('save the binary first')
  check('self-managed: messaging the AI saves it first (the engine saves on blur)', await eventually(() => diskBytes() === '00ff102a'), diskBytes())
  /** What the fixture recorded while closing (undefined until its destroy got that far). */
  const keptWhileClosing = async () => {
    await eventually(async () => await page.evaluate(() => window.__smokeKeptWhileClosing) !== undefined)
    return page.evaluate(() => window.__smokeKeptWhileClosing)
  }
  await append()
  await notesTab()
  check('self-managed: switching tabs waits for its save', await eventually(() => diskBytes() === '00ff102a2a'), diskBytes())
  check('self-managed: its element stays in the page until then', await keptWhileClosing() === true)
  check('self-managed: and then removes it', await eventually(async () =>
    (await frames.locator('.dsh-editor-frame').count()) === 1 && (await shownBytes.count()) === 0))
  check('back on the text file', await eventually(async () => (await lines.count()) > 2))
  await openFromFiles('data.bin')
  check('self-managed: it opens again', await eventually(async () => (await shownBytes.count()) > 0 && (await shownBytes.innerText()) === '00 ff 10 2a 2a'))
  await page.evaluate(() => { window.__smokeKeptWhileClosing = undefined })
  await append()
  await center.locator('[role=tab]').filter({ hasText: 'data.bin' }).getByRole('button').click()
  check('self-managed: closing its tab saves first', await eventually(() => diskBytes() === '00ff102a2a2a'), diskBytes())
  check('self-managed: its element stays in the page meanwhile', await keptWhileClosing() === true)
  check('back on the text file after closing', await eventually(async () => (await lines.count()) > 2))

  await page.getByTestId('dsh-editor-open-chat').click()
  check('the chat tab opens', await eventually(async () => (await chatInput.count()) === 1))
  await lines.nth(2).click()
  check('the chat\'s composer shows the editor context', await eventually(async () =>
    (await chat.getByTestId('dsh-editor-context-chip').count()) > 0))
  await sendFromChat('hello with context')
  check('the AI receives the editor context', await eventually(() =>
    userTurns(llm.requests).some(parts => parts.includes('hello with context') && parts.some(part => part.includes('`notes.md` open')))))

  await sendFromChat('TRIGGER_ASK')
  const blue = chat.getByRole('radio', { name: 'Blue' })
  check('an AI question shows in the chat', await eventually(async () => (await blue.count()) > 0))
  await blue.click()
  await chat.getByRole('button', { name: /^(提交|Submit)$/ }).click()
  check('the answer reaches the AI', await eventually(() =>
    userTurns(llm.requests).some(parts => parts.some(part => part.includes('[tool_result]') && part.includes('Blue')))))

  const toolResults = () => userTurns(llm.requests).flat().filter(part => part.includes('[tool_result]')).length
  await sendFromChat('TRIGGER_WRITE')
  const allow = chat.getByRole('button', { name: /^(允许一次|Allow once)$/ })
  check('an approval request shows in the chat', await eventually(async () => (await allow.count()) > 0))
  const before = toolResults()
  await allow.first().click()
  check('the approved command runs', await eventually(async () => (await allow.count()) === 0 && toolResults() > before))

  await sendFromChat('TRIGGER_EDIT')
  check('an AI edit reaches the center editor', await eventually(async () =>
    (await frames.locator('.cm-line').allInnerTexts()).includes('written by the AI')), 15_000)
  check('the AI edit is on disk', disk('notes.md') === AI_EDIT_TEXT, disk('notes.md'))

  // ---- keep tabs open: inactive tabs stay mounted, hidden ----
  console.log('keep tabs')
  await openEditorSettings()
  await keepTabsSwitch.click()
  check('keeping tabs open saves to the profile', await eventually(() => /keepTabs: true/.test(readFileSync(join(home, 'profiles', 'smoke', 'cordis.patch.yml'), 'utf8'))))
  await openPage(server.url)
  await page.getByText(/^(hello while off|ok)$/).first().click()
  check('keep tabs: the center editor shows after the reload', await eventually(async () => (await center.count()) > 0))
  await openFromFiles('data.bin')
  check('keep tabs: the self-managed file opens', await eventually(async () => (await shownBytes.count()) > 0))
  const mounts = await page.evaluate(() => window.__smokeMounts)
  await notesTab()
  const chip = page.getByTestId('dsh-editor-context-chip')
  check('keep tabs: the text tab shows, and the AI context is its file', await eventually(async () =>
    (await lines.count()) > 2 && (await shownBytes.isVisible()) === false && (await chip.innerText()).includes('notes.md')))
  await center.locator('[role=tab]').filter({ hasText: 'data.bin' }).click()
  check('keep tabs: switching back shows the same view, not a new one', await eventually(async () =>
    await shownBytes.isVisible() && await page.evaluate(() => window.__smokeMounts) === mounts))
  check('keep tabs: the AI context follows the shown tab', await eventually(async () => (await chip.innerText()).includes('data.bin')))

  // ---- the documents stay while the conversation changes within the workspace ----
  console.log('new session')
  const opened = await page.evaluate(() => window.__smokeMounts)
  await page.getByText(/^(新会话|New session)$/).first().click()
  check('new session: the open documents stay in the center', await eventually(async () =>
    (await center.count()) > 0 && (await center.locator('[role=tab]').allInnerTexts()).some(text => text.includes('data.bin')) && await shownBytes.isVisible()))
  check('new session: the same view, not reloaded', await page.evaluate(() => window.__smokeMounts) === opened)
  check('new session: its AI context is the file on screen', await eventually(async () => (await chip.innerText()).includes('data.bin')))

  check('no uncaught page errors', errors.length === 0, errors)
} catch (error) {
  failures.push(String(error?.stack ?? error))
  console.error(error)
} finally {
  if (page !== undefined && failures.length > 0) await page.screenshot({ path: join(temp, 'failure.png') }).catch(() => {})
  await browser?.close().catch(() => {})
  if (server !== undefined) killTree(server.child)
  await llm.close()
}

if (failures.length > 0) {
  console.error(`\nsmoke FAILED (${failures.length}). Kept ${temp} (failure.png, DSH home).`)
  process.exit(1)
}
if (process.env.SMOKE_KEEP) console.log(`kept ${temp}`)
else rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
console.log('\nsmoke passed')
