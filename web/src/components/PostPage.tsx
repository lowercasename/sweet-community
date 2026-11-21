import type { Group, Post as PostData } from '../api'
import { usePost, usePostActions } from '../data/hooks'
import { useStreamStatus } from '../hooks/StreamContext'
import { groupPath } from '../routes'
import { Button, Card, Measure, Pane, Row, ScrollArea, Stack, Text } from '../ui'
import { Post } from './Post'

interface PostPageProps {
  postId: string
  groups: Group[]
  onGo: (path: string) => void
  /**
   * Set when the post is open in a group's posts pane, beside the group's chat. The page then has a Back to posts
   * button that calls it, and deleting the post calls it too.
   */
  onBack?: () => void
  /** Which side of a Split the page is on. */
  side?: 'left' | 'right' | 'full'
}

/**
 * The page for a single post at `/p/<id>`. It shows
 * the post with its comment thread open. The bar above it is rendered by
 * Home. The bar shows the post's author and links back to the post's group.
 * Notifications link to this page. A deleted post and a post in a group the
 * user is not in are both shown as not found.
 */
export function PostPage({ postId, groups, onGo, onBack, side }: PostPageProps) {
  const { post, loading, error } = usePost(postId)
  if (post) return <Loaded post={post} groups={groups} onGo={onGo} onBack={onBack} side={side} />
  return (
    <Pane side={side}>
      {onBack && <BackToPosts onBack={onBack} />}
      <ScrollArea>
        <Measure>
          <Card>
            {loading && !error ? (
              <Text variant="secondary">Loading…</Text>
            ) : (
              <Stack gap={2}>
                <Text variant="secondary">This post has been deleted, or it is in a room you are not a member of.</Text>
                {!onBack && (
                  <Row>
                    <Button variant="secondary" onClick={() => onGo('/')}>
                      Home
                    </Button>
                  </Row>
                )}
              </Stack>
            )}
          </Card>
        </Measure>
      </ScrollArea>
    </Pane>
  )
}

/** The row at the top of a post open beside a chat, which returns the posts pane to the feed. */
function BackToPosts({ onBack }: { onBack: () => void }) {
  return (
    <Row>
      <Button variant="ghost" icon="back" onClick={onBack}>
        Back to posts
      </Button>
    </Row>
  )
}

function Loaded({
  post,
  groups,
  onGo,
  onBack,
  side,
}: {
  post: PostData
  groups: Group[]
  onGo: (path: string) => void
  onBack?: () => void
  side?: PostPageProps['side']
}) {
  const status = useStreamStatus()
  const actions = usePostActions(post.group_id)
  const root = groups.find((g) => g.kind === 'root')
  const back = groupPath(post.group_id, root?.id)
  const room = groups.find((g) => g.id === post.group_id)
  const place = room && room.kind !== 'root' ? { id: room.id, name: room.name, picture: room.picture } : undefined
  return (
    <>
      <Pane side={side}>
        {onBack && <BackToPosts onBack={onBack} />}
        <ScrollArea>
          <Measure>
            <Post
              post={post}
              place={place}
              linked={false}
              expanded
              disabled={status === 'offline'}
              onEdit={(html, destination) => actions.edit(post.id, html, destination)}
              onDelete={async () => {
                await actions.remove(post.id)
                if (onBack) onBack()
                else onGo(back)
              }}
            />
          </Measure>
        </ScrollArea>
      </Pane>
    </>
  )
}
