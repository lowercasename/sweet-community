// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import { ApiError } from '../api'
import { paragraph, post, renderWithQuery, user } from '../test-utils'

vi.mock('../api', async (actual) => ({
  ApiError: (await actual<typeof import('../api')>()).ApiError,
  getPost: vi.fn(),
  listUsers: vi.fn(() => Promise.resolve({ users: [] })),
}))

afterEach(cleanup)

describe('SharedPost', () => {
  it('shows the post as one link named after its author, which opens the post', async () => {
    const { getPost } = await import('../api')
    const { SharedPost } = await import('./SharedPost')
    vi.mocked(getPost).mockResolvedValue(post('p1', user('daniel'), { body_html: paragraph('Rooms are a blank page') }))
    renderWithQuery(<SharedPost postId="p1" href="/?post=p1" />)
    const card = await screen.findByRole('link', { name: 'View post by daniel' })
    expect(card.getAttribute('href')).toBe('/?post=p1')
    expect(card.textContent).toContain('Rooms are a blank page')
    expect(card.textContent).toContain('View post')
  })

  it('says the post is unavailable when the server no longer has it', async () => {
    const { getPost } = await import('../api')
    const { SharedPost } = await import('./SharedPost')
    vi.mocked(getPost).mockRejectedValue(new ApiError(404, 'No such post'))
    renderWithQuery(<SharedPost postId="p1" href="/?post=p1" />)
    await screen.findByText('Post unavailable')
  })

  it('says the post could not be loaded when the request fails for another reason', async () => {
    const { getPost } = await import('../api')
    const { SharedPost } = await import('./SharedPost')
    vi.mocked(getPost).mockRejectedValue(new ApiError(500, 'Something went wrong'))
    renderWithQuery(<SharedPost postId="p1" href="/?post=p1" />)
    // The post query tries a failed request once more before it reports the error.
    await screen.findByText('Could not load the post', undefined, { timeout: 3000 })
  })
})
