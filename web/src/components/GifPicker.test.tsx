// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { renderWithQuery } from '../test-utils'
import { listGIFs } from '../api'
import { GifPicker } from './GifPicker'

vi.mock('../api', () => ({ listGIFs: vi.fn() }))
afterEach(cleanup)

it('Search matches words across an image name and search terms even beyond the first page', async () => {
  const gifs = Array.from({ length: 25 }, (_, i) => ({
    id: String(i),
    width: 1,
    height: 1,
    url: '/img/' + i,
    name: i === 24 ? 'Slow clap' : 'Wave ' + i,
    tags: 'applause',
    can_remove: false,
    favourite: false,
  }))
  vi.mocked(listGIFs).mockResolvedValue({ gifs })
  renderWithQuery(<GifPicker onPick={vi.fn()} onClose={vi.fn()} />)
  await screen.findByText('Show more')
  expect(screen.queryByRole('button', { name: 'Insert Slow clap' })).toBeNull()
  const search = screen.getByLabelText('Search community library')
  fireEvent.change(search, { target: { value: 'CLAP applause' } })
  expect(screen.getByRole('button', { name: 'Insert Slow clap' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Insert Wave 1' })).toBeNull()
  expect(screen.queryByText('Slow clap')).toBeNull()
  fireEvent.click(screen.getByText('Favourites'))
  expect(screen.queryByRole('button', { name: 'Insert Slow clap' })).toBeNull()
  expect(screen.getByText('No matching images.')).toBeTruthy()
})
