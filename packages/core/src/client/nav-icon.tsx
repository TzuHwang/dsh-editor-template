/** The editor's icon in DSH's settings navigation (the `settings.section.icon` slot). */

/** A page with a folded corner and two lines of text, drawn like DSH's outline icons. */
export function NavIcon({ size }: { readonly size: number }) {
  return (
    <svg
      data-dsh-editor-icon=""
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M9.5 1.5H4C3.44772 1.5 3 1.94772 3 2.5V13.5C3 14.0523 3.44772 14.5 4 14.5H12C12.5523 14.5 13 14.0523 13 13.5V5L9.5 1.5Z" />
      <path d="M9.5 1.5V5H13" />
      <path d="M5.5 8.5H10.5" />
      <path d="M5.5 11H8.5" />
    </svg>
  )
}
