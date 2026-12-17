import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { prepareImages } from '../content/galleries'

interface HtmlContentProps {
  /** HTML that has ALREADY been sanitised by the server (bluemonday). */
  html: string
  /** `small` is for a comment. A smaller font size than the post it replies to. */
  size?: 'body' | 'small'
  /**
   * For a chat message. Images are at most 360px wide. A drawn preview card has a 6px margin above and below, as a
   * shared post card has, so it does not touch the messages next to it.
   */
  chat?: boolean
  /** Called on a click anywhere in the body. Body uses it to route the mention anchors it created without a page load. */
  onClick?: (e: MouseEvent<HTMLDivElement>) => void
  /** Called on a key press in the body, such as Enter on an image. */
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  /**
   * Draws the card for each link preview in the body, a <p data-embed> holding one link. The card is drawn inside the
   * paragraph, and the link stays as the fallback when no card is drawn.
   */
  embed?: (url: string) => ReactNode
  /**
   * Makes the body inert, for an excerpt inside a card that is one link. The browser then keeps every link, image and
   * preview card in it out of the tab order, out of reach of clicks and out of the accessibility tree.
   */
  inert?: boolean
}

/** A chat message's limits on image width, and the margin of a paragraph that shows a preview card. */
const CHAT = '[--image-max-width:360px] [&>p[data-embed]:has(.link-preview)]:my-1.5'

/**
 * Renders server-sanitised HTML with the .content styles from global.css.
 * Runs of adjacent images are wrapped as galleries at render time, and every
 * image loads lazily and, unless the body is inert, can take focus.
 *
 * This is the ONE component in the codebase allowed to use dangerouslySetInnerHTML.
 * It is safe only because every body passes through the server's bluemonday policy
 * before storage. Nothing client-generated may be passed here unsanitised.
 * `pnpm check:atomic` fails if dangerouslySetInnerHTML appears anywhere else.
 */
export function HtmlContent({
  html,
  size = 'body',
  chat = false,
  onClick,
  onKeyDown,
  embed,
  inert = false,
}: HtmlContentProps) {
  const rendered = useMemo(() => prepareImages(html), [html])
  const ref = useRef<HTMLDivElement>(null)
  // The renderer is read through a ref, so a new function on every render does not find the paragraphs again.
  const embedRef = useRef(embed)
  embedRef.current = embed
  const drawCards = embed !== undefined
  const [slots, setSlots] = useState<{ el: Element; url: string }[]>([])
  useLayoutEffect(() => {
    const root = ref.current
    if (!drawCards || !root) {
      setSlots([])
      return
    }
    setSlots(
      [...root.querySelectorAll('p[data-embed]')].flatMap((el) => {
        const url = el.querySelector('a')?.getAttribute('href')
        return url ? [{ el, url }] : []
      }),
    )
  }, [rendered, drawCards])
  return (
    <>
      <div
        ref={ref}
        className={`content ${size === 'small' ? 'text-[15px]' : ''} ${chat ? CHAT : ''}`}
        onClick={onClick}
        onKeyDown={onKeyDown}
        // React 18 does not know the inert attribute, so it is passed as a string. React 19 reads the empty string as
        // false, so an upgrade must pass true. The browser test of the shared post card checks the behaviour.
        {...(inert ? { inert: '' } : {})}
        dangerouslySetInnerHTML={{ __html: rendered }}
      />
      {slots.map((s, i) => createPortal(embedRef.current?.(s.url), s.el, `${i}:${s.url}`))}
    </>
  )
}
