import { useEffect } from 'react'
import type { Group, User } from '../api'
import { useLocation } from 'wouter'
import { useGroups, useUnreadPlaces } from '../data/hooks'
import { useLayout } from '../hooks/useLayout'
import { Alert, Rail, Split, Stack } from '../ui'
import { ChatPane } from './ChatPane'
import { PostPage } from './PostPage'
import { PostsPane } from './PostsPane'
import { SweetColophon } from './SweetColophon'

interface GroupViewProps {
  group: Group
  /** True while the view is behind another page. The view stays mounted, so its scroll position and uploads are kept. */
  hidden: boolean
  /**
   * A chat message to scroll to, from a link. The chat pane is shown if it is hidden. A group whose chat is turned off
   * says so above its posts.
   */
  focusMessage?: string | null
  /** Called once the chat has shown the message, or could not find it, or the user dismisses the note. */
  onFocused?: () => void
  /** A post to show in the posts pane in place of the feed, beside the chat. A post shared in the chat opens here. */
  openPost?: string | null
  /** Returns the posts pane to the feed. */
  onClosePost?: () => void
}

/**
 * The label for a group in the nav and at the top of its view. A conversation
 * is labelled with the other user's name.
 */
export function groupLabel(g: Group, me: User): string {
  if (g.kind !== 'dm') return g.name
  return (g.members ?? []).find((u) => u.id !== me.id)?.username ?? 'Just you'
}

/**
 * A group's panes. When the group's mode is both, the posts and chat panes are
 * shown side by side, laid out exactly as for the root group. Otherwise one
 * pane takes the whole width. Home renders the bar above the panes (GroupBar),
 * because the bar stays mounted after the view unmounts.
 */
export function GroupView({
  group,
  hidden,
  focusMessage = null,
  onFocused,
  openPost = null,
  onClosePost,
}: GroupViewProps) {
  const { layout, narrow, ratio, setLayout, setRatio } = useLayout()
  const { groups } = useGroups()
  const [, navigate] = useLocation()
  const both = group.mode === 'both'
  const show = layout === 'both' ? 'both' : layout === 'posts' ? 'left' : 'right'
  // Home's feed ends with the release and the source code link. A room's does not.
  const foot = group.kind === 'root' ? <SweetColophon /> : undefined
  // A notification for a chat message opens the chat, on a phone in place of the posts.
  useEffect(() => {
    if (focusMessage && both && show === 'left') setLayout(narrow ? 'chat' : 'both')
  }, [focusMessage, both, show, narrow, setLayout])
  // Opening a post beside the chat shows the posts pane, on a phone in place of the chat. The user can switch back to
  // the chat while the post stays open. A newly opened post shows the posts pane. So does a click on a shared post in
  // the chat, because opening the post that is already open does not change the address.
  const showPost = () => {
    if (both && show === 'right') setLayout(narrow ? 'posts' : 'both')
  }
  useEffect(() => {
    if (openPost) showPost()
    // Only the opened post decides this.
  }, [openPost])
  const rails = !narrow
  const unread = useUnreadPlaces().get(group.id)

  return (
    <Stack gap={0} fill hidden={hidden}>
      {both ? (
        <Split
          tour="divider"
          show={show}
          ratio={ratio}
          onRatio={setRatio}
          onCollapse={(side) => setLayout(side === 'left' ? 'chat' : 'posts')}
          leftRail={
            rails ? (
              <Rail
                side="left"
                icon="posts"
                label="Posts"
                dot={unread?.feed === true}
                onOpen={() => setLayout('both')}
              />
            ) : undefined
          }
          rightRail={
            rails ? (
              <Rail
                side="right"
                icon="chat"
                label="Chat"
                dot={unread?.chat === true}
                onOpen={() => setLayout('both')}
              />
            ) : undefined
          }
          left={
            <>
              {openPost && (
                <PostPage
                  // Each post gets its own page, so one post's editors and unsent text never stay on another's.
                  key={openPost}
                  postId={openPost}
                  groups={groups}
                  onGo={navigate}
                  onBack={onClosePost}
                  side={show === 'both' ? 'left' : 'full'}
                />
              )}
              {/* The feed stays mounted while a post is open, so its scroll position and unsent post are kept. */}
              <Stack gap={0} fill hidden={openPost != null}>
                <PostsPane
                  groupId={group.id}
                  side={show === 'both' ? 'left' : 'full'}
                  watching={!hidden && show !== 'right' && openPost == null}
                  foot={foot}
                />
              </Stack>
            </>
          }
          right={
            <ChatPane
              groupId={group.id}
              side={show === 'both' ? 'right' : 'full'}
              watching={!hidden && show !== 'left'}
              focusMessage={focusMessage}
              onFocused={onFocused}
              onOpenPost={showPost}
            />
          }
        />
      ) : group.mode === 'posts' ? (
        <PostsPane
          groupId={group.id}
          watching={!hidden}
          foot={foot}
          notice={
            focusMessage && (
              <Alert onDismiss={onFocused}>
                This message is in {group.kind === 'root' ? 'Home chat' : "the room's chat"}, which is turned off.
              </Alert>
            )
          }
        />
      ) : (
        <ChatPane groupId={group.id} watching={!hidden} focusMessage={focusMessage} onFocused={onFocused} />
      )}
    </Stack>
  )
}
