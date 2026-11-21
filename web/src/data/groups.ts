import type { Group, RoomSidebar } from '../api'

/*
 * Views of the user's groups for the nav and the Messages page. Pure functions over the groups in the cache.
 */

/** When a conversation's last message was sent, or when the conversation was created if it has no messages. */
export const activity = (g: Group) => g.last_message_at ?? g.created_at

/** The conversations the user is in, most recent message first. */
export const conversationsOf = (groups: Group[]) =>
  groups.filter((g) => g.kind === 'dm' && g.hidden_at == null).sort((a, b) => activity(b) - activity(a))

/** The conversations the user has hidden, most recent message first. Opening one unhides it. */
export const hiddenOf = (groups: Group[]) =>
  groups.filter((g) => g.kind === 'dm' && g.hidden_at != null).sort((a, b) => activity(b) - activity(a))

/** The user's rooms, sorted alphabetically ignoring case, so the order is stable. */
export const roomsOf = (groups: Group[]) =>
  groups
    .filter((g) => g.kind === 'group')
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

/** A group as a destination in a menu: Home with the house icon, or a room with its picture. */
const destinationOf = (g: Group) => ({
  id: g.id,
  name: g.kind === 'root' ? 'Home' : g.name,
  picture: g.picture,
  icon: g.kind === 'root' ? ('home' as const) : undefined,
})

/** Offer rooms with posts enabled. An existing post can stay in its current room. */
export const postDestinations = (groups: Group[], currentGroupId?: string) =>
  groups
    .filter(
      (g) =>
        (g.kind === 'root' || (g.kind === 'group' && g.visibility === 'open')) &&
        (g.mode !== 'chat' || g.id === currentGroupId),
    )
    .map(destinationOf)

/** The chats a post can be shared in, in the server's order (Post.share_in), as destinations. */
export const chatDestinations = (groups: Group[], ids: string[]) =>
  ids.flatMap((id) => {
    const g = groups.find((x) => x.id === id)
    return g ? [destinationOf(g)] : []
  })

/** Rooms added to navigation, in the same order on desktop and phone. */
export function sidebarRooms(groups: Group[], sidebar: RoomSidebar[] = []) {
  const saved = new Set(sidebar.filter((r) => r.in_sidebar).map((r) => r.group_id))
  return roomsOf(groups).filter((g) => saved.has(g.id))
}
