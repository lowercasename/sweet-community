// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { ROOT, comment, mine, nobody, renderWithQuery, reportable, user } from '../test-utils'

/**
 * The menu on a comment shows exactly the actions that the server's can flags
 * allow. The component has no permission rules of its own. Deleting asks for
 * confirmation, then removes the comment from the thread.
 */
vi.mock('../api', () => ({
  getFrequentReactions: vi.fn(() => Promise.resolve({ emoji: [] })),
  getComments: vi.fn(),
  listMarkers: vi.fn(() => Promise.resolve({ markers: [] })),
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComment: vi.fn(() => Promise.resolve()),
  listMembers: vi.fn(() => Promise.resolve({ members: [] })),
  listUsers: vi.fn(() => Promise.resolve({ users: [] })),
  listGroups: vi.fn(() => Promise.resolve({ groups: [] })),
  getMe: vi.fn(() => Promise.resolve({ id: 'kit', username: 'kit', picture: null })),
}))

const kit = user('kit')
const mo = user('mo')

afterEach(cleanup)

beforeEach(async () => {
  const { getComments } = await import('../api')
  vi.mocked(getComments).mockResolvedValue({
    comments: [
      comment('c-kit', 'p1', kit, { can: { edit: false, delete: true, report: true } }), // The viewer is the post's author.
      comment('c-mo', 'p1', mo, { can: mine }), // The viewer is mo.
      comment('c-jo', 'p1', user('jo'), { can: nobody }),
      comment('c-bo', 'p1', user('bo'), { can: reportable }),
    ],
    next_before: null,
  })
})

async function thread() {
  const { CommentThread } = await import('./CommentThread')
  renderWithQuery(<CommentThread postAt={1} postId="p1" groupId={ROOT} replyTo="kit" disabled={false} />)
  await screen.findByText('c-jo says hi')
}

const menuOf = (text: string) => within(screen.getByText(text).closest('article')!).queryByLabelText('Comment options')

describe('CommentThread', () => {
  it('shows which user the reply editor replies to', async () => {
    await thread()
    expect(document.querySelector('[data-placeholder]')?.getAttribute('data-placeholder')).toBe('Reply to kit…')
  })

  it('shows a menu with exactly the actions the can flags allow', async () => {
    await thread()
    fireEvent.click(menuOf('c-mo says hi')!)
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Edit', 'Delete'])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(menuOf('c-kit says hi')!)
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Report', 'Delete'])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(menuOf('c-bo says hi')!)
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Report'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Report' }))
    expect(screen.getByRole('heading', { name: 'Report this comment?', hidden: true })).toBeTruthy()
    expect(menuOf('c-jo says hi')).toBeNull()
  })

  it('asks for confirmation before deleting, then removes the comment', async () => {
    const { deleteComment } = await import('../api')
    await thread()
    fireEvent.click(menuOf('c-mo says hi')!)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { hidden: true })
    expect(deleteComment).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(deleteComment).toHaveBeenCalledWith('c-mo')
    await vi.waitFor(() => expect(screen.queryByText('c-mo says hi')).toBeNull())
    expect(screen.getByText('c-kit says hi')).toBeTruthy()
  })

  it('loads earlier comments in ID order when timestamps match', async () => {
    const { getComments } = await import('../api')
    vi.mocked(getComments).mockReset()
    vi.mocked(getComments)
      .mockResolvedValueOnce({ comments: [comment('c-z', 'p1', mo, { created_at: 20 })], next_before: 'earlier' })
      .mockResolvedValueOnce({ comments: [comment('c-a', 'p1', kit, { created_at: 20 })], next_before: null })
    const { CommentThread } = await import('./CommentThread')
    renderWithQuery(<CommentThread postAt={1} postId="p1" groupId={ROOT} replyTo="kit" disabled={false} />)
    await screen.findByText('c-z says hi')
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier comments' }))
    await screen.findByText('c-a says hi')
    expect(getComments).toHaveBeenLastCalledWith('p1', 'earlier')
    const shown = screen.getAllByText(/says hi/).map((e) => e.textContent)
    expect(shown).toEqual(['c-a says hi', 'c-z says hi'])
    expect(screen.queryByRole('button', { name: 'Load earlier comments' })).toBeNull()
  })
})

describe('CommentThread share comments', () => {
  it('links a share comment to its chat message, named after the chat as it is called now', async () => {
    const { getComments, listGroups } = await import('../api')
    const { group } = await import('../test-utils')
    vi.mocked(listGroups).mockResolvedValue({
      groups: [group(ROOT, 'member'), group('knit', 'member', { name: 'Knitting' })],
    })
    vi.mocked(getComments).mockResolvedValue({
      comments: [
        comment('c1', 'p1', kit, {
          body_html: '',
          body_text: '',
          share: { message_id: 'm1', group_id: ROOT },
          can: mine,
        }),
        comment('c2', 'p1', kit, {
          body_html: '',
          body_text: '',
          share: { message_id: 'm2', group_id: 'knit' },
          can: mine,
        }),
      ],
      next_before: null,
    })
    const { CommentThread } = await import('./CommentThread')
    renderWithQuery(<CommentThread postAt={1} postId="p1" groupId={ROOT} replyTo="kit" disabled={false} />)
    const home = await screen.findByRole('link', { name: 'Home chat' })
    expect(home.getAttribute('href')).toBe('/?message=m1')
    expect(home.closest('p')?.textContent).toBe('Shared in Home chat.')
    expect((await screen.findByRole('link', { name: 'Knitting chat' })).getAttribute('href')).toBe('/r/knit?message=m2')
  })
})
