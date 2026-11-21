// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import { ROOT, marker, message, paragraph, renderWithQuery, user } from '../test-utils'

/**
 * A visible chat pane marks its group's chat as read. While the pane is watched, the user's read marker on the
 * chat moves to the newest message, so the chat's unread count in the nav is
 * cleared. A pane that is closed or behind another page marks nothing as read.
 */
vi.mock('../api', async (actual) => ({
  ApiError: (await actual<typeof import('../api')>()).ApiError,
  getFrequentReactions: vi.fn(() => Promise.resolve({ emoji: [] })),
  getMessages: vi.fn(),
  createMessage: vi.fn(),
  getRoomNotificationPreference: vi.fn(() => Promise.resolve({ mode: 'all' })),
  listMarkers: vi.fn(),
  setMarker: vi.fn(),
  listMembers: vi.fn(() => Promise.resolve({ members: [] })),
  listUsers: vi.fn(() => Promise.resolve({ users: [] })),
  listGroups: vi.fn(() => Promise.resolve({ groups: [] })),
}))

const mo = user('mo')

afterEach(cleanup)

beforeEach(async () => {
  const { getMessages, listMarkers, setMarker } = await import('../api')
  vi.mocked(getMessages).mockResolvedValue({
    messages: [message('m2', mo, { created_at: 20 }), message('m1', mo, { created_at: 10 })],
    next_before: null,
    next_after: null,
  })
  vi.mocked(listMarkers).mockResolvedValue({ markers: [marker(`chat:${ROOT}`, 10, 1)] })
  vi.mocked(setMarker).mockImplementation((stream, readAt) => Promise.resolve(marker(stream, readAt, 0)))
})

async function draw(watching: boolean) {
  const { ChatPane } = await import('./ChatPane')
  renderWithQuery(<ChatPane groupId={ROOT} watching={watching} />)
  await screen.findByText('m2')
}

describe('ChatPane lines', () => {
  it('groups messages up to fifteen minutes apart, but separates days, longer gaps and different authors', async () => {
    const { getMessages } = await import('../api')
    const at = (day: number, hour: number, minute: number) => new Date(2026, 10, day, hour, minute).getTime()
    vi.mocked(getMessages).mockResolvedValue({
      messages: [
        message('yesterday', mo, { created_at: at(11, 23, 55) }),
        message('midnight', mo, { created_at: at(12, 0, 5) }),
        message('seven minutes later', mo, { created_at: at(12, 0, 12) }),
        message('fifteen minutes later', mo, { created_at: at(12, 0, 27) }),
        message('sixteen minutes later', mo, { created_at: at(12, 0, 43) }),
        message('another author', user('kit'), { created_at: at(12, 0, 44) }),
      ].reverse(),
      next_before: null,
      next_after: null,
    })
    const { ChatPane } = await import('./ChatPane')
    renderWithQuery(<ChatPane groupId={ROOT} watching={false} />)
    await screen.findByText('another author')
    const runs = screen.getAllByRole('article')
    expect(runs).toHaveLength(4)
    expect(runs[1].textContent).toContain('seven minutes later')
    expect(runs[1].textContent).toContain('fifteen minutes later')
    expect(runs[1].querySelectorAll('time')).toHaveLength(1)
    expect(screen.getAllByRole('separator')).toHaveLength(2)
  })

  it('shows joined and added lines on their own, between runs of messages', async () => {
    const { getMessages } = await import('../api')
    const kit = user('kit')
    vi.mocked(getMessages).mockResolvedValue({
      messages: [
        message('m4', mo, { created_at: 40 }),
        message('a3', kit, { created_at: 30, kind: 'added', subject: mo, body_html: '', body_text: '' }),
        message('j2', mo, { created_at: 20, kind: 'joined', body_html: '', body_text: '' }),
        message('m1', mo, { created_at: 10 }),
      ],
      next_before: null,
      next_after: null,
    })
    const { ChatPane } = await import('./ChatPane')
    renderWithQuery(<ChatPane groupId={ROOT} watching={false} />)
    await screen.findByText('mo joined the community')
    expect(screen.getByText('kit added mo to the room')).toBeTruthy()
    // The line separates mo's two messages, so each starts its own run under mo's name.
    expect(screen.getAllByRole('button', { name: 'mo' })).toHaveLength(2)
    // Only the two messages can be replied to. The lines have no Reply.
    expect(screen.getAllByRole('button', { name: 'Reply to this message' })).toHaveLength(2)
  })
})

describe('ChatPane replies', () => {
  it('keeps the selected reply in the server cache when its author changes or the message is deleted', async () => {
    const { ChatPane } = await import('./ChatPane')
    const { applyEvent } = await import('../data/apply')
    const { createMessage } = await import('../api')
    const { qc } = renderWithQuery(<ChatPane groupId={ROOT} watching={false} />)
    await screen.findByText('m2')
    fireEvent.click(screen.getAllByRole('button', { name: 'Reply to this message' })[1])
    expect(screen.getByText(/Replying to/).textContent).toContain('mo')
    applyEvent(qc, 'message', message('m2', { ...mo, username: 'morgan' }, { created_at: 20 }))
    await vi.waitFor(() => expect(screen.getByText(/Replying to/).textContent).toContain('morgan'))
    applyEvent(qc, 'message_delete', { id: 'm2', group_id: ROOT })
    await screen.findByText('Replying to an unavailable message')
    const editor = (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor
    await act(async () => {
      editor.commands.setContent(paragraph('Answer'))
    })
    vi.mocked(createMessage).mockRejectedValueOnce(new Error('Message is unavailable'))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText('Message is unavailable')
    expect(createMessage).toHaveBeenCalledWith(ROOT, paragraph('Answer'), 'm2')
  })

  it('attaches the message to the editor on Reply, and Cancel reply removes it', async () => {
    await draw(true)
    fireEvent.click(screen.getAllByRole('button', { name: 'Reply to this message' })[1])
    expect(screen.getByText(/Replying to/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reply' }))
    expect(screen.queryByText(/Replying to/)).toBeNull()
  })
})

describe('ChatPane message links', () => {
  /** The newest page holds m2 and m1. The page around a1 holds a1 and a0, with newer and older pages beyond it. */
  async function linked(around: () => Promise<unknown>) {
    const { getMessages } = await import('../api')
    vi.mocked(getMessages).mockImplementation((_, cursor) => {
      if (cursor && 'around' in cursor) return around() as ReturnType<typeof getMessages>
      if (cursor && 'from' in cursor)
        return Promise.resolve({ messages: [message('b5', mo)], next_before: 'c3', next_after: null })
      return Promise.resolve({
        messages: [message('m2', mo, { created_at: 20 }), message('m1', mo, { created_at: 10 })],
        next_before: 'c1',
        next_after: null,
      })
    })
    const onFocused = vi.fn()
    const { ChatPane } = await import('./ChatPane')
    // Like Home, the host clears the link once the chat has shown its message.
    function Host() {
      const [focus, setFocus] = useState<string | null>('a1')
      return (
        <ChatPane
          groupId={ROOT}
          watching
          focusMessage={focus}
          onFocused={() => {
            onFocused()
            setFocus(null)
          }}
        />
      )
    }
    const { qc } = renderWithQuery(<Host />)
    return { getMessages: vi.mocked(getMessages), onFocused, qc }
  }
  const aroundA1 = () =>
    Promise.resolve({ messages: [message('a1', mo), message('a0', mo)], next_before: 'c0', next_after: 'c3' })

  it('loads the page around a message that is not loaded, in one request', async () => {
    const { getMessages, onFocused } = await linked(aroundA1)
    await screen.findByText('a1')
    // The newest page, then the page around the message.
    expect(getMessages).toHaveBeenCalledTimes(2)
    expect(getMessages).toHaveBeenLastCalledWith(ROOT, { around: 'a1' })
    expect(screen.queryByText('m2')).toBeNull()
    await vi.waitFor(() => expect(onFocused).toHaveBeenCalledOnce())
  })

  it('loads newer messages below the window until it reaches the newest', async () => {
    const { getMessages } = await linked(aroundA1)
    fireEvent.click(await screen.findByRole('button', { name: 'Load newer' }))
    await screen.findByText('b5')
    expect(getMessages).toHaveBeenCalledWith(ROOT, { from: 'c3' })
    expect(screen.queryByRole('button', { name: 'Load newer' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Go to latest' })).toBeNull()
  })

  it('refetches the newest page when the message of the shown window has since been deleted', async () => {
    const { ApiError } = await import('../api')
    const { keys } = await import('../data/keys')
    let deleted = false
    const { qc } = await linked(() =>
      deleted ? Promise.reject(new ApiError(404, 'This message was deleted or is not in this chat')) : aroundA1(),
    )
    await screen.findByText('a1')
    deleted = true
    await act(() => qc.invalidateQueries({ queryKey: keys.messages(ROOT) }))
    await screen.findByText('m2')
    expect(screen.queryByText('This message was deleted or is not in this chat')).toBeNull()
  })

  it('opens at the newest messages when the pane mounts on a window of older history', async () => {
    const { getMessages } = await import('../api')
    const { keys } = await import('../data/keys')
    const { ChatPane } = await import('./ChatPane')
    renderWithQuery(<ChatPane groupId={ROOT} watching />, (qc) =>
      qc.setQueryData(keys.messages(ROOT), {
        pages: [{ messages: [message('a1', mo)], next_before: 'c0', next_after: 'c3' }],
        pageParams: [{ around: 'a1' }],
      }),
    )
    await screen.findByText('m2')
    expect(screen.queryByText('a1')).toBeNull()
    expect(getMessages).toHaveBeenLastCalledWith(ROOT, null)
    expect(screen.queryByRole('button', { name: 'Load newer' })).toBeNull()
  })

  it('looks up the message once while new messages arrive', async () => {
    const { applyEvent } = await import('../data/apply')
    let found: (page: unknown) => void = () => {}
    const { getMessages, qc } = await linked(() => new Promise((resolve) => (found = resolve)))
    await vi.waitFor(() => expect(getMessages).toHaveBeenLastCalledWith(ROOT, { around: 'a1' }))
    await act(async () => applyEvent(qc, 'message', message('m3', mo, { created_at: 30 })))
    await screen.findByText('m3')
    await act(async () => found(await aroundA1()))
    await screen.findByText('a1')
    expect(getMessages.mock.calls.filter(([, c]) => c && 'around' in c)).toHaveLength(1)
  })

  it('refetches the newest page once Load newer has reached the newest message', async () => {
    const { keys } = await import('../data/keys')
    const { getMessages, qc } = await linked(aroundA1)
    fireEvent.click(await screen.findByRole('button', { name: 'Load newer' }))
    await screen.findByText('b5')
    getMessages.mockClear()
    await act(() => qc.invalidateQueries({ queryKey: keys.messages(ROOT) }))
    // The refetch starts from the newest page, not from the cursor that Load newer used.
    expect(getMessages.mock.calls[0]).toEqual([ROOT, null])
  })

  it('marks nothing read from the messages drawn before the linked message is shown', async () => {
    const { listMarkers, setMarker } = await import('../api')
    // Every observed message counts as seen at once.
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private seen: IntersectionObserverCallback) {}
        observe(target: Element) {
          this.seen([{ target, isIntersecting: true } as IntersectionObserverEntry], this as never)
        }
        disconnect() {}
      },
    )
    let found: (page: unknown) => void = () => {}
    await linked(() => new Promise((resolve) => (found = resolve)))
    await screen.findByText('m2')
    await vi.waitFor(() => expect(listMarkers).toHaveBeenCalled())
    await act(async () =>
      found({ messages: [message('a1', mo, { created_at: 15 })], next_before: 'c0', next_after: 'c3' }),
    )
    await screen.findByText('a1')
    await vi.waitFor(() => expect(setMarker).toHaveBeenCalled(), { timeout: 3000 })
    expect(vi.mocked(setMarker).mock.calls.map(([, readAt]) => readAt)).toEqual([15])
    vi.unstubAllGlobals()
  })

  it('shows why a message cannot be shown and stops looking', async () => {
    const { ApiError } = await import('../api')
    const { getMessages, onFocused } = await linked(() =>
      Promise.reject(new ApiError(404, 'This message was deleted or is not in this chat')),
    )
    await screen.findByText('This message was deleted or is not in this chat')
    await vi.waitFor(() => expect(onFocused).toHaveBeenCalledOnce())
    expect(screen.getByText('m2')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(getMessages.mock.calls.filter(([, c]) => c && 'around' in c)).toHaveLength(1)
  })

  it('keeps looking for the message after a failed request when Try again is pressed', async () => {
    const { ApiError } = await import('../api')
    let calls = 0
    const { onFocused } = await linked(() =>
      calls++ === 0 ? Promise.reject(new ApiError(0, 'Could not connect.')) : aroundA1(),
    )
    await screen.findByText('Could not connect.')
    expect(onFocused).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('a1')
    await vi.waitFor(() => expect(onFocused).toHaveBeenCalledOnce())
    expect(screen.queryByText('Could not connect.')).toBeNull()
  })
})
