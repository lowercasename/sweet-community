import type { ReactNode } from 'react'
import { Icon } from './Icon'

export function RemovableBadge({
  name,
  onRemove,
  children,
}: {
  name: string
  onRemove: () => void
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={`Remove ${name}`}
      onClick={onRemove}
      className="inline-flex min-h-8 [&_svg]:shrink-0 max-w-full cursor-pointer items-center gap-2 rounded-full border border-line px-2 py-1 text-sm text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-sweet disabled:cursor-default"
    >
      {children}
      <span className="truncate" title={name}>
        {name}
      </span>
      <Icon name="remove" size={14} />
    </button>
  )
}
