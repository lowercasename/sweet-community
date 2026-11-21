import type { Group } from './api'

/**
 * The app's paths. To users a group is a room.
 * The root group is Home at `/`. Every other group, including a DM, is a
 * room at `/r/<id>`. A new room is created at `/rooms/new`.
 */
export function groupPath(id: string, rootId?: string): string {
  return id === rootId ? '/' : `/r/${encodeURIComponent(id)}`
}

/** A group's chat, opened at one message. If the message is not loaded, the chat loads the page around it. */
export function messagePath(groupId: string, messageId: string, rootId?: string): string {
  return `${groupPath(groupId, rootId)}?message=${encodeURIComponent(messageId)}`
}

/**
 * A group's view with a post open in its posts pane, beside the group's chat. A post shared in the chat opens here, so
 * the chat stays where it is.
 */
export function postBesideChatPath(groupId: string, postId: string, rootId?: string): string {
  return `${groupPath(groupId, rootId)}?post=${encodeURIComponent(postId)}`
}

export const BROWSE_ROOMS = '/rooms'

export const NEW_ROOM = '/rooms/new'

/** The list of the user's conversations, and the page for starting a new one. */
export const CONVERSATIONS = '/conversations'
export const NEW_CONVERSATION = '/conversations/new'

/** The search page. The `?q=` parameter carries the query. */
export const SEARCH = '/search'

/** The notifications page. */
export const NOTIFICATIONS = '/notifications'

/** The owner's settings page for the community. Name, description, and who may create rooms. */
export const COMMUNITY = '/community'

/** The community's rules. */
export const RULES = '/rules'

/** A user's profile page. */
export const profilePath = (name: string) => `/u/${encodeURIComponent(name)}`

/** A post's own page. */
export const postPath = (id: string) => `/p/${encodeURIComponent(id)}`

/** A room's members page. */
export const membersPath = (g: Group) => `${groupPath(g.id)}/members`
