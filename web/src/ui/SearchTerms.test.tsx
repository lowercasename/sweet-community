// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SearchTerms } from './SearchTerms'

function Example() {
  const [value, setValue] = useState('')
  return <SearchTerms value={value} onChange={setValue} />
}
afterEach(cleanup)

it('Pasted terms keep spaces within phrases and ignore empty entries and duplicates', () => {
  render(<Example />)
  const input = screen.getByLabelText('Search terms')
  fireEvent.change(input, { target: { value: ' slow clap, , SLOW CLAP, happy dance,more' } })
  expect(screen.getAllByRole('button')).toHaveLength(2)
  expect(screen.getByRole('button', { name: 'Remove slow clap' })).toBeTruthy()
  expect((input as HTMLInputElement).value).toBe('more')
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(screen.getAllByRole('button')).toHaveLength(2)
})
