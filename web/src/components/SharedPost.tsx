import { ApiError } from '../api'
import { useAuthor, usePost } from '../data/hooks'
import { ExcerptCard, ExcerptUnavailable } from '../ui'
import { Body } from './Body'

interface SharedPostProps {
  postId: string
  /** The path that opens the post. */
  href: string
  /** Called when the user clicks the card, before the app follows the path. */
  onOpen?: () => void
  /** Shows the card in blush, while its chat message is highlighted. */
  highlight?: boolean
}

/**
 * The post that a chat message shares. It shows the post's current state, fetched with the post's own permission
 * check, as an excerpt card that opens the post. Nothing is shown while the post loads. A post the server no longer
 * has leaves a note. Any other failure says that the post could not be loaded.
 */
export function SharedPost({ postId, href, onOpen, highlight }: SharedPostProps) {
  const { post, loading, error } = usePost(postId)
  const author = useAuthor(post?.author ?? null)
  if (post && author)
    return (
      <ExcerptCard
        label={`View post by ${author.username}`}
        href={href}
        onOpen={onOpen}
        author={{ name: author.username, picture: author.picture }}
        foot="View post"
        highlight={highlight}
      >
        <Body html={post.body_html} size="small" chat excerpt />
      </ExcerptCard>
    )
  if (loading) return null
  if (error instanceof ApiError && error.status === 404)
    return <ExcerptUnavailable>Post unavailable</ExcerptUnavailable>
  return <ExcerptUnavailable>Could not load the post</ExcerptUnavailable>
}
