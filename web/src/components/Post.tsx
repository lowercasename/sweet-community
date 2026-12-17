import { useState } from 'react'
import type { Post as PostData } from '../api'
import {
  useAuthor,
  useGroups,
  useMe,
  useMarkers,
  usePostNotificationPreference,
  usePostActions,
  useSharePost,
} from '../data/hooks'
import { chatDestinations, postDestinations } from '../data/groups'
import { ROOT_ID } from '../data/keys'
import { loadDraftDestination } from '../editor/drafts'
import { hasUnread, postStream } from '../data/notifications'
import { postExtensions } from '../editor/extensions'
import { groupPath, messagePath, postPath } from '../routes'
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DestinationMark,
  DestinationPicker,
  Link,
  PinLabel,
  PostHeader,
  PrivateMark,
  Menu,
  type MenuItem,
  Row,
  shieldText,
  Stack,
  Text,
  Tile,
  Time,
} from '../ui'
import { Body } from './Body'
import { BodyEditor } from './BodyEditor'
import { CommentThread } from './CommentThread'
import { PersonName } from './PersonName'
import { AddReaction, Reactions, useToggleReaction } from './Reactions'
import { ReportDialog } from './ReportDialog'

interface PostProps {
  post: PostData
  /** Whether the time links to the post's own page. False on that page. */
  linked?: boolean
  /** Start with the comment thread open, as on the post's page. */
  expanded?: boolean
  /**
   * The group the post was made in, for lists that mix groups, such as a
   * profile page or the post's page. It is shown as a header, as in old Sweet.
   */
  place?: { id: string; name: string; picture?: string | null }
  /** True while offline. Disables saving. */
  disabled: boolean
  /** Resolves when the server has stored the new body. */
  onEdit: (bodyHtml: string, groupId?: string) => Promise<void>
  /** Resolves when the server has deleted the post. The post is then removed from the query cache. */
  onDelete: () => Promise<void>
}

export function Post({ post, linked = true, expanded = false, place, disabled, onEdit, onDelete }: PostProps) {
  const { pin } = usePostActions(post.group_id)
  const [pinning, setPinning] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)
  const togglePin = async () => {
    setPinning(true)
    setPinError(null)
    try {
      await pin(post.id, !post.pinned)
    } catch (e) {
      setPinError(e instanceof Error ? e.message : 'Could not update pin')
    } finally {
      setPinning(false)
    }
  }
  const [optionsOpen, setOptionsOpen] = useState(false)
  const preference = usePostNotificationPreference(post.id, optionsOpen)
  const [notificationError, setNotificationError] = useState<string | null>(null)
  const [savingPreference, setSavingPreference] = useState(false)
  const follow = async (following: boolean) => {
    setSavingPreference(true)
    setNotificationError(null)
    try {
      await preference.set(following)
    } catch (e) {
      setNotificationError(e instanceof Error ? e.message : 'Could not save your choice')
    } finally {
      setSavingPreference(false)
    }
  }
  const author = useAuthor(post.author)
  const [editing, setEditing] = useState(false)
  const { data: me } = useMe()
  const { groups } = useGroups()
  const choices = postDestinations(groups, post.group_id)
  const draft = `post-edit:${post.id}`
  const [destination, setDestination] = useState(post.group_id)
  const [saving, setSaving] = useState(false)
  const valid = !post.can.move || choices.some((g) => g.id === destination)
  const [open, setOpen] = useState(expanded)
  // Other users' comments the user has not read. The dot shows on the comments button while the comments are closed.
  const unread = hasUnread(useMarkers().markers, postStream(post.id))
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [reactionError, setReactionError] = useState<string | null>(null)
  const toggleReaction = useToggleReaction()
  const react = async (emoji: string) => setReactionError(await toggleReaction('post', post.id, post.reactions, emoji))
  const [reporting, setReporting] = useState(false)
  // Share in chat. The server names the chats in share_in. The confirmation links to the new message.
  const share = useSharePost()
  const shareChoices = chatDestinations(groups, post.share_in)
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  const [shared, setShared] = useState<{ name: string; path: string } | null>(null)
  const shareIn = async (chat: (typeof shareChoices)[number]) => {
    setSharing(true)
    setShareError(null)
    setShared(null)
    try {
      const m = await share(post.id, chat.id)
      setShared({ name: chat.name, path: messagePath(chat.id, m.id, ROOT_ID) })
    } catch (e) {
      setShareError(e instanceof Error ? e.message : 'Could not share the post')
    } finally {
      setSharing(false)
    }
  }

  const save = async (bodyHtml: string) => {
    if (!valid) throw new Error('Choose a room before saving')
    setSaving(true)
    try {
      await onEdit(bodyHtml, post.can.move ? destination : undefined)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }
  const startEditing = () => {
    setDestination(post.can.move && me ? (loadDraftDestination(me.id, draft) ?? post.group_id) : post.group_id)
    setEditing(true)
  }

  const remove = async () => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await onDelete()
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Could not delete the post')
      setConfirming(false)
    } finally {
      setDeleting(false)
    }
  }

  // The server decides what this user can do and sends it as the post's can flags.
  const items: MenuItem[] = preference.data
    ? [
        {
          label: preference.data.following ? 'Mute discussion' : 'Follow discussion',
          icon: preference.data.following ? 'bell-off' : 'bell',
          onSelect: () => void follow(!preference.data!.following),
        },
      ]
    : [
        {
          label: preference.error ? 'Could not load discussion settings' : 'Loading discussion settings…',
          disabled: true,
          onSelect: () => {},
        },
      ]
  if (post.can.pin)
    items.push({
      label: post.pinned ? 'Unpin post' : 'Pin post',
      icon: post.pinned ? 'pin-off' : 'pin',
      shield: shieldText.rolesDo,
      onSelect: () => void togglePin(),
    })
  if (post.can.edit) items.push({ label: 'Edit', icon: 'pencil', onSelect: startEditing })
  if (post.can.report) items.push({ label: 'Report', icon: 'flag', onSelect: () => setReporting(true) })
  if (post.can.delete)
    items.push({
      label: 'Delete',
      icon: 'trash',
      danger: true,
      shield: post.can.delete_by_role ? shieldText.rolesDo : undefined,
      onSelect: () => setConfirming(true),
    })

  const when = (
    <>
      <Time at={post.created_at} format="date" />
      {post.edited_at != null && (
        <Text as="span" variant="small">
          {' · edited'}
        </Text>
      )}
    </>
  )

  return (
    <Card
      as="article"
      head={
        editing && post.can.move ? (
          <DestinationPicker
            value={destination}
            choices={choices}
            disabled={disabled || saving || choices.length === 0}
            onChange={setDestination}
          />
        ) : place ? (
          <PostHeader>
            <Tile name={place.name} picture={place.picture} />
            <Row gap={1} align="center" wrap="never">
              {post.pinned ? (
                <PinLabel label="Pinned in" />
              ) : (
                <Text as="span" variant="small">
                  Posted in
                </Text>
              )}{' '}
              <Row gap={1} align="center" wrap="never">
                <Link href={groupPath(place.id)}>
                  <Text as="span" variant="body" weight="bold">
                    {place.name}
                  </Text>
                </Link>
                {post.group_visibility === 'private' && <PrivateMark />}
              </Row>
            </Row>
          </PostHeader>
        ) : (
          post.pinned && (
            <PostHeader>
              <PinLabel />
            </PostHeader>
          )
        )
      }
    >
      <Stack gap={3}>
        <Stack gap={2}>
          <Row justify="between" align="start" wrap="never">
            <Row gap={2} align="center">
              <PersonName user={author} avatar="md" />
              <Text as="span" variant="small">
                {linked ? <Link href={postPath(post.id)}>{when}</Link> : when}
              </Text>
            </Row>
            {items.length > 0 && !editing && !disabled && (
              <Menu
                label="Post options"
                items={items}
                reveal
                disabled={savingPreference || pinning}
                onOpenChange={setOptionsOpen}
              />
            )}
          </Row>
          {editing && !valid && choices.length > 0 && (
            <Alert tone="error">That room is no longer available. Choose another room to save.</Alert>
          )}
          {editing ? (
            // The stored HTML is passed to the editor as its input. There is no separate document format.
            <BodyEditor
              groupId={destination}
              extensions={postExtensions}
              size="post"
              submitLabel="Save"
              initialHtml={post.body_html}
              draft={draft}
              draftDestination={{ value: destination, initial: post.group_id, onChange: setDestination }}
              disabled={disabled || !valid}
              onSubmit={save}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <Body html={post.body_html} />
          )}
          {pinError && <Alert tone="error">{pinError}</Alert>}
          {notificationError && <Alert tone="error">{notificationError}</Alert>}
          {deleteError && <Alert tone="error">{deleteError}</Alert>}
        </Stack>
        <Row justify="between" align="start" wrap="never">
          <Row gap={1} align="center">
            <Button
              variant="ghost"
              icon="comment"
              count={post.comment_count}
              label={open ? 'Hide comments' : 'Show comments'}
              dot={!open && unread}
              pressed={open}
              onClick={() => setOpen((o) => !o)}
            />
            <Reactions reactions={post.reactions} disabled={disabled} onToggle={(emoji) => void react(emoji)} />
            <AddReaction disabled={disabled} onPick={(emoji) => void react(emoji)} />
          </Row>
          {/* Sharing is secondary to commenting and reacting, so it is an icon at the end of the row. */}
          {shareChoices.length > 0 && (
            <Menu
              icon="forward"
              label={sharing ? 'Sharing…' : 'Share in chat'}
              disabled={disabled || sharing}
              items={shareChoices.map((chat) => ({
                label: `Share in ${chat.name} chat`,
                mark: <DestinationMark destination={chat} />,
                onSelect: () => void shareIn(chat),
              }))}
            />
          )}
        </Row>
        {reactionError && <Alert tone="error">{reactionError}</Alert>}
        {shareError && <Alert tone="error">{shareError}</Alert>}
        {shared && (
          <Alert>
            <Row gap={2} align="center" justify="between" wrap="never">
              <Text as="span" variant="small">
                Shared in {shared.name} chat. <Link href={shared.path}>View chat</Link>
              </Text>
              <Button variant="ghost" icon="remove" label="Dismiss" compact onClick={() => setShared(null)} />
            </Row>
          </Alert>
        )}
        {open && (
          <CommentThread
            postAt={post.created_at}
            postId={post.id}
            groupId={post.group_id}
            replyTo={author.username}
            disabled={disabled}
          />
        )}
      </Stack>
      <ConfirmDialog
        open={confirming}
        title="Delete this post?"
        confirmLabel="Delete"
        icon="trash"
        busy={deleting}
        onConfirm={() => void remove()}
        onClose={() => setConfirming(false)}
      >
        <Text variant="secondary">
          This will also delete all the comments made on this post. This action cannot be undone.
        </Text>
      </ConfirmDialog>
      <ReportDialog
        kind="post"
        id={post.id}
        author={author.username}
        open={reporting}
        onClose={() => setReporting(false)}
      />
    </Card>
  )
}
