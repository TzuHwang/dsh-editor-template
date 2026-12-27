/**
 * The center's editor frames, kept outside the center's React tree.
 *
 * An iframe (a self-managed engine's, e.g. LibreOffice) reloads whenever it
 * leaves the DOM or moves in it, and the center does not stay mounted while
 * the conversation changes: DSH drops `main.conversation` while no session is
 * selected (a new session's start), and may remount it for another session.
 * So the frames live in one layer of the page, fixed over the center's anchor
 * element while a center shows them, hidden (still mounted) while none does.
 * They are released only when the tabs' scope changes (another workspace, by
 * default) or the layout goes.
 *
 * Each frame mounts into its own element in the layer, so a closing frame that
 * keeps its element (hidden) until it finishes, e.g. a self-managed engine
 * saving, is not cut off. Only the active tab's frame is mounted, or, with
 * `keepTabs`, every tab activated since it opened stays mounted.
 */

/** Mount the editor frame for a path; returns its detach function. */
export type AttachFrame = (host: HTMLElement, sessionId: string, path: string, workspaceRoot: string | undefined) => () => void

/** What the center shows. */
export interface FramesState {
  readonly key: string
  readonly sessionId: string
  readonly workspaceRoot: string | undefined
  readonly active: string | null
  readonly open: readonly string[]
}

/** One mounted frame: its element in the layer and its detach function. */
interface Mounted {
  readonly element: HTMLDivElement
  readonly detach: () => void
}

/** Detach a frame; its element leaves the layer once the frame removed everything it kept. */
function release(mounted: Mounted): void {
  const { element } = mounted
  element.style.display = 'none'
  mounted.detach()
  removeWhenEmpty(element)
}

function removeWhenEmpty(element: HTMLElement): void {
  if (element.firstChild === null) {
    element.remove()
    return
  }
  const observer = new MutationObserver(() => {
    if (element.firstChild !== null) return
    observer.disconnect()
    element.remove()
  })
  observer.observe(element, { childList: true })
}

export class CenterFrames {
  private readonly layer: HTMLDivElement
  /** Mounted frames by path, all of the scope `key`. */
  private readonly frames = new Map<string, Mounted>()
  private key: string | null = null
  private anchor: HTMLElement | null = null
  private raf = 0
  private rect = ''

  constructor(private readonly attach: AttachFrame, private readonly keepTabs: boolean, document: Document) {
    this.layer = document.createElement('div')
    this.layer.dataset.dshEditorFrames = ''
    this.layer.dataset.testid = 'dsh-editor-frames'
    Object.assign(this.layer.style, { position: 'fixed', display: 'none', overflow: 'hidden' })
    document.body.append(this.layer)
  }

  /** The scope whose frames are mounted, null before any. */
  get scope(): string | null {
    return this.key
  }

  /** Show the frames for `state` over `anchor`. */
  sync(anchor: HTMLElement, state: FramesState): void {
    const { frames } = this
    // Another scope, other documents; the same scope under another session keeps its frames.
    if (this.key !== state.key) {
      this.releaseAll()
      this.key = state.key
    }
    const { active, open } = state
    for (const [path, frame] of frames) {
      if (path !== active && !(this.keepTabs && open.includes(path))) {
        release(frame)
        frames.delete(path)
      }
    }
    if (active !== null && !frames.has(active)) {
      const element = this.layer.ownerDocument.createElement('div')
      element.style.height = '100%'
      this.layer.append(element)
      frames.set(active, { element, detach: this.attach(element, state.sessionId, active, state.workspaceRoot) })
    }
    for (const [path, frame] of frames) frame.element.style.display = path === active ? '' : 'none'
    this.anchorTo(anchor, active !== null)
  }

  /** The center left or changed: hide the frames, keep them mounted. */
  unanchor(anchor: HTMLElement): void {
    if (this.anchor !== anchor) return
    this.anchor = null
    cancelAnimationFrame(this.raf)
    this.layer.style.display = 'none'
  }

  dispose(): void {
    if (this.anchor !== null) this.unanchor(this.anchor)
    this.releaseAll()
    this.key = null
    removeWhenEmpty(this.layer)
  }

  private releaseAll(): void {
    for (const frame of this.frames.values()) release(frame)
    this.frames.clear()
  }

  private anchorTo(anchor: HTMLElement, visible: boolean): void {
    this.layer.style.display = visible ? '' : 'none'
    if (this.anchor === anchor) return
    cancelAnimationFrame(this.raf)
    this.anchor = anchor
    this.rect = ''
    this.track()
  }

  /** Follow the anchor's box every frame: sidebars and headers move it without resizing it. */
  private readonly track = (): void => {
    const { anchor } = this
    if (anchor === null) return
    const box = anchor.getBoundingClientRect()
    const rect = `${box.left},${box.top},${box.width},${box.height}`
    if (rect !== this.rect) {
      this.rect = rect
      Object.assign(this.layer.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
    }
    this.raf = requestAnimationFrame(this.track)
  }
}
