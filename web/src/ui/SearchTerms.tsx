import { useId, useRef } from 'react'
import { RemovableBadge } from './RemovableBadge'

export function searchTerms(value: string) {
  const terms: string[] = []
  for (const part of value.split(',')) {
    const term = part.trim()
    if (term && !terms.some((t) => t.toLowerCase() === term.toLowerCase())) terms.push(term)
  }
  return terms
}

export function SearchTerms({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  // The text after the last comma is still being edited.
  const start = value.lastIndexOf(',') + 1
  const terms = searchTerms(value.slice(0, start))
  const draft = value.slice(start)
  function change(text: string) {
    const end = text.lastIndexOf(',') + 1
    const completed = searchTerms(value.slice(0, start) + text.slice(0, end))
    onChange(completed.map((term) => term + ',').join('') + text.slice(end).trimStart())
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-mute">
        Search terms
      </label>
      <div
        className="flex min-h-10 flex-wrap items-center gap-1 rounded-[4px] border border-input bg-card px-2 py-1 focus-within:border-pink"
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.focus()
        }}
      >
        {terms.map((term, i) => (
          <RemovableBadge
            key={term}
            name={term}
            onRemove={() => {
              onChange([...terms.filter((_, index) => index !== i), draft].join(','))
              ref.current?.focus()
            }}
          />
        ))}
        <input
          id={id}
          ref={ref}
          className="min-w-0 flex-[1_1_6rem] bg-transparent px-1 text-ink outline-none"
          aria-describedby={id + '-hint'}
          value={draft}
          maxLength={Math.max(0, 200 - start)}
          autoComplete="off"
          enterKeyHint="enter"
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const atEnd = e.currentTarget.selectionStart === draft.length
            if (e.key === 'Enter' || (e.key === ',' && atEnd)) {
              e.preventDefault()
              change(draft + ',')
            }
          }}
        />
      </div>
      <span id={id + '-hint'} className="text-xs text-mute">
        Optional. Press comma or Enter after each term.
      </span>
    </div>
  )
}
