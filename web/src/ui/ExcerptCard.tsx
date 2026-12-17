import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link as Route } from 'wouter'
import { Avatar } from './Avatar'
import { Icon } from './Icon'

interface ExcerptCardProps {
  /** The card's accessible name, for example "View post by kit". */
  label: string
  /** The path in the app that the card opens. */
  href: string
  /** Called on a plain click, before the app follows the path. A click that opens a new tab does not call it. */
  onOpen?: () => void
  /** The author of the excerpted item, shown above it. */
  author: { name: string; picture: string | null }
  /** The words at the foot of the card, for example "View post". */
  foot: string
  /** The start of the item: its own body, drawn with nothing in it that can be clicked or focused. */
  children: ReactNode
  /** Shows the card in blush, as a highlighted chat message is shown. */
  highlight?: boolean
}

/**
 * A card that shows the start of a post and opens it. The author is at the top, then the post's body in a box at most
 * 160px tall, then "View post". The box cuts the body off at its bottom edge, so text, images and preview cards keep
 * their order and an image can be cut part way. When the body is taller than the box, the box's last 36px fade out
 * with a mask, so the card's background shows through in any colour. A short body has no fade and no empty space. The
 * whole card is one link with one name, so it has one tab stop and one focus ring. A 6px margin above and below and a
 * small shadow set the card apart from the chat messages next to it.
 */
export function ExcerptCard({ label, href, onOpen, author, foot, children, highlight = false }: ExcerptCardProps) {
  const windowRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [clipped, setClipped] = useState(false)
  // The body's height changes when its images load, a preview card arrives, a font loads or the width changes. The
  // observer measures again each time.
  useLayoutEffect(() => {
    const view = windowRef.current
    const body = bodyRef.current
    if (!view || !body) return
    const measure = () => setClipped(body.getBoundingClientRect().height > view.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    observer.observe(body)
    measure()
    return () => observer.disconnect()
  }, [])
  return (
    <Route
      href={href}
      onClick={onOpen}
      aria-label={label}
      className={`group my-1.5 block max-w-reading overflow-hidden rounded-card border border-line shadow-sm text-ink no-underline transition-[background-color] duration-500 hover:border-pink hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-pink ${highlight ? 'bg-blush' : 'bg-card'}`}
    >
      <span className="flex min-w-0 items-center gap-2 px-3 pt-3">
        <Avatar name={author.name} picture={author.picture} size="sm" decorative />
        <span className="min-w-0 truncate text-[13px] font-medium">{author.name}</span>
      </span>
      {/* overflow-clip, unlike overflow-hidden, cannot be scrolled by a script, so the box always shows the start. */}
      <div
        ref={windowRef}
        className={`mx-3 mt-2.5 mb-3 max-h-40 overflow-clip ${clipped ? 'mask-b-from-[calc(100%-36px)]' : ''}`}
      >
        <div ref={bodyRef}>{children}</div>
      </div>
      <span className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-mute group-hover:text-sweet">
        {foot}
        <Icon name="chevron-right" size={14} />
      </span>
    </Route>
  )
}

/** The card's place when the post it showed has been deleted. It is not a link. It has the card's margin. */
export function ExcerptUnavailable({ children }: { children: ReactNode }) {
  return (
    <div className="my-1.5 flex max-w-reading items-center gap-2 rounded-card border border-dashed border-line bg-ground p-3.5 text-sm text-mute">
      <Icon name="link" size={16} />
      {children}
    </div>
  )
}
