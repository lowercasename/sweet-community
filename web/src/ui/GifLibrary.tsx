import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { CommunityGIF } from '../api'
import { Button } from './Button'
import { Heading } from './Heading'
import { Row } from './Row'

export function GifDialog({
  title,
  children,
  onClose,
  busy,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  busy: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      role="dialog"
      aria-label={title}
      className="m-auto max-h-[90dvh] w-[min(94vw,34rem)] rounded-card border border-line bg-card p-4 text-ink backdrop:bg-scrim"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        if (!busy && e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex flex-col gap-3">
        <Row align="center" justify="between">
          <Heading level={2}>{title}</Heading>
          <Button variant="ghost" icon="remove" label="Close" disabled={busy} onClick={onClose} />
        </Row>
        {children}
      </div>
    </dialog>,
    document.body,
  )
}

export function GifPreview({ src }: { src: string }) {
  return <img src={src} alt="" className="max-h-40 w-full rounded-[4px] bg-field object-contain" />
}

export function GifGrid({
  action,
  items,
  onPick,
  onStar,
  onRemove,
  busy,
}: {
  action: 'Send' | 'Insert'
  items: CommunityGIF[]
  onPick: (item: CommunityGIF) => void
  onStar: (item: CommunityGIF) => void
  onRemove: (item: CommunityGIF) => void
  busy: boolean
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.id} className="group/gif relative min-w-0">
          <button
            type="button"
            disabled={busy}
            aria-label={action + ' ' + item.name}
            onClick={() => onPick(item)}
            className="block w-full cursor-pointer rounded-[4px] bg-field hover:ring-2 hover:ring-pink focus-visible:ring-2 focus-visible:ring-pink"
          >
            <img src={item.url} loading="lazy" alt="" className="aspect-[4/3] w-full rounded-[4px] object-contain" />
          </button>
          <div className="absolute top-1 right-1 flex gap-1 pointer-coarse:top-0 pointer-coarse:right-0 pointer-coarse:gap-0 pointer-fine:opacity-0 pointer-fine:group-hover/gif:opacity-100 pointer-fine:group-focus-within/gif:opacity-100 [&_button]:bg-transparent! [&_svg]:rounded-[2px] [&_svg]:bg-card/90 [&_svg]:ring-4 [&_svg]:ring-card/90 [&_button:hover_svg]:text-sweet">
            <Button
              compact
              tooltipPlacement="top"
              variant="ghost"
              icon={item.favourite ? 'star-filled' : 'star'}
              pressed={item.favourite}
              label={item.favourite ? 'Remove from favourites' : 'Add to favourites'}
              disabled={busy}
              onClick={() => onStar(item)}
            />
            {item.can_remove && (
              <Button
                compact
                tooltipPlacement="top"
                variant="ghost"
                icon="trash"
                label={'Remove ' + item.name}
                disabled={busy}
                onClick={() => onRemove(item)}
              />
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
