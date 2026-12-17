import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, type Message as MessageData } from '../api'
import { useGroups, useMessageActions, useMessages } from '../data/hooks'
import { chatStream } from '../data/notifications'
import { ROOT_ID } from '../data/keys'
import { postBesideChatPath, postPath } from '../routes'
import { useReadProgress } from '../hooks/useReadProgress'
import { useStreamStatus } from '../hooks/StreamContext'
import { Alert, Bar, Button, Card, DayDivider, Pane, ReplyStrip, Row, ScrollArea, Stack } from '../ui'
import { sameDay } from '../ui/Time'
import { chatExtensions } from '../editor/extensions'
import { BodyEditor } from './BodyEditor'
import { ChatLine } from './ChatLine'
import { MessageGroup } from './MessageGroup'
import { RoomNotifications } from './RoomNotifications'

interface ChatPaneProps {
  /** The group whose chat this pane shows. */
  groupId: string
  /** Which outer edge is padded. `left` or `right` is used inside a Split. */
  side?: 'left' | 'right' | 'full'
  /** True while the pane is open and not behind another page. A visible pane marks its chat as read. */
  watching: boolean
  /** A message to scroll to and highlight, from a link. If it is not loaded, the page around it is loaded. */
  focusMessage?: string | null
  /** Called once the message has been shown, or when the server says it is not in the chat. */
  onFocused?: () => void
  /** Called when the user clicks a shared post that opens beside the chat. */
  onOpenPost?: () => void
}

const GROUP_WINDOW_MS = 15 * 60_000
const STICK_THRESHOLD_PX = 80

/** Splits messages into runs by one user, each message within GROUP_WINDOW_MS of the previous one. */
function group(list: MessageData[]): MessageData[][] {
  const groups: MessageData[][] = []
  for (const m of list) {
    const last = groups[groups.length - 1]
    const prev = last?.[last.length - 1]
    // A joined or added line stands alone, so the messages on either side of it start separate runs.
    if (
      prev &&
      m.kind === 'message' &&
      prev.kind === 'message' &&
      prev.author.id === m.author.id &&
      m.created_at - prev.created_at <= GROUP_WINDOW_MS &&
      sameDay(m.created_at, prev.created_at)
    )
      last.push(m)
    else groups.push([m])
  }
  return groups
}

export function ChatPane({
  groupId,
  side = 'full',
  watching,
  focusMessage = null,
  onFocused,
  onOpenPost,
}: ChatPaneProps) {
  const status = useStreamStatus()
  const { messages, loading, error, hasEarlier, loadEarlier, hasNewer, loadingNewer, loadNewer, show } =
    useMessages(groupId)
  const { send: sendMessage, remove } = useMessageActions(groupId)
  const chatGroup = useGroups().groups.find((g) => g.id === groupId)
  // In a conversation, the report dialog says that moderators will see the reported message.
  const conversation = chatGroup?.kind === 'dm'
  // A shared post opens in this group's posts pane, beside the chat. A group with no posts pane opens the post's page.
  const postHref = (postId: string) =>
    chatGroup?.mode === 'both' ? postBesideChatPath(groupId, postId, ROOT_ID) : postPath(postId)

  // A message a clicked quote names. It is set only when the message is not loaded yet.
  const [seeking, setSeeking] = useState<string | null>(null)
  // The message that a link or a quote asks the chat to show. The ref lets a finished request check that it is still
  // the one asked for.
  const target = focusMessage ?? seeking
  const targetRef = useRef(target)
  targetRef.current = target

  const scrollRef = useRef<HTMLDivElement>(null)
  // Nothing is marked read while the chat looks for a message, because the messages drawn meanwhile are replaced.
  useReadProgress(
    scrollRef,
    chatStream(groupId),
    watching && !target,
    `${messages.length}:${messages.at(-1)?.created_at}`,
  )
  // Scroll to new messages only while the user is already at the bottom.
  const stickRef = useRef(true)
  // The scroll height before an older page was prepended, used to keep the view from jumping.
  const prependRef = useRef<number | null>(null)
  // Last known scroll position, restored after the pane was hidden.
  const topRef = useRef(0)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (prependRef.current != null) {
      el.scrollTop += el.scrollHeight - prependRef.current
      prependRef.current = null
    } else if (stickRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el || el.clientHeight === 0) return // The pane is hidden, so there is nothing to measure.
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD_PX
    topRef.current = el.scrollTop
  }

  // The pane is hidden with display: none while closed or behind another
  // page, and the browser loses its scroll position. When the pane has a size
  // again, or the divider changes its width, restore the view. Scroll to the
  // bottom if the view was following new messages, otherwise to the saved
  // position.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      if (el.clientHeight === 0) return
      el.scrollTop = stickRef.current ? el.scrollHeight : topRef.current
    })
    ro.observe(el)
    // The list grows after it is drawn when an image, a preview card or a shared post loads. A view that follows new
    // messages stays at the bottom. Any other view is left where it is, and the browser keeps its place.
    const grown = new ResizeObserver(() => {
      if (el.clientHeight > 0 && stickRef.current) el.scrollTop = el.scrollHeight
    })
    if (el.firstElementChild) grown.observe(el.firstElementChild)
    return () => {
      ro.disconnect()
      grown.disconnect()
    }
  }, [])

  const earlier = async () => {
    prependRef.current = scrollRef.current?.scrollHeight ?? null
    await loadEarlier()
  }
  // A newer page arrives below the view, which stays where it is.
  const newer = async () => {
    stickRef.current = false
    await loadNewer()
  }

  // The message being looked up and the state of its request. The effect that shows a message explains the states.
  const [lookup, setLookup] = useState<{ id: string; state: 'waiting' | 'arrived' | 'failed' } | null>(null)
  // Ends the search for the linked or quoted message.
  const endSearch = () => {
    setLookup(null)
    if (target === focusMessage) onFocused?.()
    else setSeeking(null)
  }
  // A failed request to show a message or the newest messages, with the action that tries it again.
  const [failure, setFailure] = useState<{ message: string; retry?: () => void } | null>(null)
  const latest = async () => {
    const stuck = stickRef.current
    stickRef.current = true
    setFailure(null)
    if (target) endSearch()
    try {
      await show(null)
    } catch (e) {
      // The view stays where it was.
      stickRef.current = stuck
      setFailure({ message: (e as Error).message, retry: () => void latest() })
    }
  }
  // The pane mounts again when the user comes back from another room or conversation. A chat left showing a window
  // of older history then opens at the newest messages.
  useEffect(() => {
    if (hasNewer && !focusMessage) void latest()
    // Only the state when the pane mounts decides this.
  }, [])

  // The message being replied to, attached above the editor until the reply is sent or cancelled.
  const [replyId, setReplyId] = useState<string | null>(null)
  const replying = messages.find((message) => message.id === replyId)
  // The message a quote or a link scrolled to, highlighted briefly.
  const [highlight, setHighlight] = useState<string | null>(null)
  const send = async (bodyHtml: string) => {
    stickRef.current = true // The user's own message always scrolls into view.
    await sendMessage(bodyHtml, replyId ?? undefined)
    setReplyId(null)
    setFailure(null)
    // A window of older history does not include the new message, so the chat returns to the newest messages.
    if (hasNewer) void latest()
  }
  // Scrolls to a message, if it is loaded, and highlights it for a moment. The view stops following new
  // messages first. Otherwise the re-render for the highlight scrolled back to the bottom, and the quote
  // needed several clicks.
  const jump = (id: string): boolean => {
    const el = document.getElementById(`message-${id}`)
    if (!el) return false
    stickRef.current = false
    el.scrollIntoView({ block: 'center' })
    // The position is saved, so the view returns to the message when the pane is resized or shown again.
    topRef.current = scrollRef.current?.scrollTop ?? 0
    setHighlight(id)
    window.setTimeout(() => setHighlight((h) => (h === id ? null : h)), 1500)
    return true
  }
  const quoted = (id: string) => {
    if (!jump(id)) setSeeking(id)
  }
  // Shows the message that a link or a quote names, once the first page has loaded and the pane is visible. A
  // message that is not loaded is looked up with the page around it. A waiting lookup is not started again when new
  // messages arrive. A failed one waits for Try again. When the page has arrived but the message is still not drawn,
  // the search ends. That happens for a joined or added line, which has no message element.
  const loadedSpan = `${messages[0]?.id}:${messages.at(-1)?.id}:${messages.length}`
  useEffect(() => {
    if (!target || loading || !watching) return
    if (jump(target)) return endSearch()
    if (lookup?.id === target) {
      if (lookup.state === 'arrived') endSearch()
      return
    }
    setLookup({ id: target, state: 'waiting' })
    setFailure(null)
    const settle = (state: 'arrived' | 'failed') => setLookup((l) => (l?.id === target ? { id: target, state } : l))
    show({ around: target }).then(
      // A page that a later call replaced does not count. The later call settles the lookup.
      (replaced) => {
        if (replaced) settle('arrived')
      },
      (e: Error) => {
        if (targetRef.current !== target) return
        setFailure(
          e instanceof ApiError && e.status === 404
            ? { message: e.message }
            : { message: e.message, retry: () => setLookup(null) },
        )
        // The server says that the message is not in this chat, so there is nothing to try again.
        if (e instanceof ApiError && e.status === 404) endSearch()
        else settle('failed')
      },
    )
    // jump, show and endSearch are recreated each render, and only these values decide whether to act again.
  }, [target, loading, watching, loadedSpan, lookup])

  const runs = group(messages)
  return (
    <Pane side={side} flush tour="chat">
      <Card fill flush>
        {!conversation && <RoomNotifications groupId={groupId} />}
        <ScrollArea ref={scrollRef} pad="inner" onScroll={onScroll}>
          <Stack gap={3}>
            {hasEarlier && (
              <Row>
                <Button variant="secondary" busy={loading} onClick={() => void earlier()}>
                  Load earlier
                </Button>
              </Row>
            )}
            {!loading && messages.length === 0 && <Alert>Nobody has said anything yet. Say hello.</Alert>}
            {runs.map((run, index) => (
              <Fragment key={run[0].id}>
                {(index === 0 || !sameDay(run[0].created_at, runs[index - 1][0].created_at)) && (
                  <DayDivider at={run[0].created_at} />
                )}
                {run[0].kind === 'message' ? (
                  <MessageGroup
                    messages={run}
                    onDelete={remove}
                    onReply={(message) => setReplyId(message.id)}
                    onJump={quoted}
                    highlight={highlight}
                    conversation={conversation}
                    postHref={postHref}
                    onOpenPost={onOpenPost}
                  />
                ) : (
                  <ChatLine line={run[0]} />
                )}
              </Fragment>
            ))}
            {hasNewer && (
              <Row>
                <Button variant="secondary" busy={loadingNewer} onClick={() => void newer()}>
                  Load newer
                </Button>
                <Button variant="ghost" onClick={() => void latest()}>
                  Go to latest
                </Button>
              </Row>
            )}
          </Stack>
        </ScrollArea>
        <Bar as="footer" edge="footer">
          {/* Failures show above the editor, which is always in view, whichever part of the chat is shown. */}
          <Stack gap={2}>
            {error && <Alert tone="error">{error.message}</Alert>}
            {failure && <Alert tone="error">{failure.message}</Alert>}
            {failure?.retry && (
              <Row>
                <Button variant="secondary" onClick={failure.retry}>
                  Try again
                </Button>
              </Row>
            )}
            <BodyEditor
              groupId={groupId}
              extensions={chatExtensions}
              size="line"
              enterSubmits
              images="attached"
              submitLabel="Send"
              disabled={status === 'offline'}
              onSubmit={send}
              draft={`message:${groupId}`}
              head={
                replyId && (
                  <ReplyStrip
                    author={replying?.author.username}
                    text={replying?.body_text}
                    shared={replying?.share != null}
                    onCancel={() => setReplyId(null)}
                  />
                )
              }
              onEscape={replyId ? () => setReplyId(null) : undefined}
              focus={replyId ?? undefined}
            />
          </Stack>
        </Bar>
      </Card>
    </Pane>
  )
}
