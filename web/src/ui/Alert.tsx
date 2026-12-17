import type { ReactNode } from 'react'
import { Button } from './Button'

interface AlertProps {
  /** `notice` is low-key information. `warning` is a limitation. `error` is a failure. */
  tone?: 'notice' | 'warning' | 'error'
  children?: ReactNode
  /** Shows a Dismiss button at the end of the strip. The button calls this. */
  onDismiss?: () => void
}

const TONES: Record<NonNullable<AlertProps['tone']>, string> = {
  notice: 'border-line bg-field text-mute',
  warning: 'border-blush-line bg-blush text-ink',
  error: 'border-blush-line bg-blush text-sweet',
}

/**
 * A notice set apart from the content around it. A short strip with its own
 * background, for information, a limitation or a failure. All three use
 * one shape, so a notice is always distinguishable from the content it is about.
 * A notice that can be dismissed has its Dismiss button at the end, as the reply strip has its Cancel button.
 */
export function Alert({ tone = 'notice', children, onDismiss }: AlertProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-[4px] border text-sm ${TONES[tone]} ${onDismiss ? 'flex items-center gap-1 py-0.5 pr-0.5 pl-3' : 'px-3 py-1.5'}`}
    >
      {onDismiss ? (
        <>
          <span className="min-w-0 flex-1">{children}</span>
          <Button variant="ghost" icon="remove" label="Dismiss" compact onClick={onDismiss} />
        </>
      ) : (
        children
      )}
    </div>
  )
}
