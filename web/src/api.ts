// API contract. Requests go to the same origin and use JSON. Timestamps are Unix ms UTC. IDs are UUIDs.

export interface User {
  id: string
  username: string
  /** Avatar URL, or null to show the default donut image. */
  picture: string | null
}

/** What the signed-in user may do to one resource. The server decides this (internal/perm) and the client shows it. */
export interface Can {
  pin?: boolean
  /** Whether this post may move to Home or an open room. */
  move?: boolean
  edit: boolean
  delete: boolean
  /** Whether I may report it to the owner and moderators. True for every member except the author. */
  report: boolean
  /** Whether I may delete it only because of my role in its group. Such a Delete is marked with the shield. */
  delete_by_role?: boolean
}

export type Role = 'owner' | 'moderator' | 'member'

export interface Member extends User {
  role: Role
  joined_at: number
  /** Whether I may remove this user from the instance. The server computes this for each viewer. */
  can: { remove: boolean }
}

/** What the signed-in user may do to a group. */
export interface GroupCan {
  add_members: boolean
  remove_members: boolean
  set_roles: boolean
  transfer: boolean
  rename: boolean
  set_mode: boolean
  delete: boolean
  leave: boolean
  /** Root group only. The result of the instance's group_creation setting for the current user. */
  create_groups?: boolean
  /** Root group only. Whether the current user may edit the instance's settings. */
  manage_instance?: boolean
  /** Root group only. Whether the current user may write the rules. The owner and moderators may. */
  manage_rules?: boolean
  /** Root group only. Whether the current user may write the welcome message. The owner and moderators may. */
  manage_welcome?: boolean
  /** Root group only. Whether the current user reads and closes reports. The owner and moderators do. */
  handle_reports?: boolean
}

export type RoomVisibility = 'open' | 'private'

export type GroupMode = 'posts' | 'chat' | 'both'

/** The instance's settings. */
/**
 * The instance's settings. The owner sets these
 * for the community. Anyone can read them, signed in or not, because the
 * sign-in and join pages show the community's name. `owner_set` is state, not
 * a setting. It is false until the setup link has been used. The name is
 * empty until the owner names the community during onboarding.
 */
export interface Settings {
  group_creation: 'anyone' | 'staff'
  name: string
  description: string
  owner_set: boolean
}

/** A group as its viewer sees it. The group of kind root represents the instance. */
export interface Group {
  visibility: RoomVisibility
  id: string
  kind: 'root' | 'group' | 'dm'
  name: string
  description: string
  /** Rooms support posts, chat or both. A DM has chat only. */
  mode: GroupMode
  created_at: number
  /** A room's picture, or null to show the tile with the room's initial. */
  picture: string | null
  /** When the group's newest live message was sent, or null. Computed by the server. Orders the Messages page. */
  last_message_at: number | null
  /** The viewer's own role in the group. */
  role: Role
  can: GroupCan
  /** DMs only. A DM is named after its members, including members who have hidden it. */
  members?: User[]
  /**
   * DMs only. Set while I have hidden the DM. While it is set, the DM is listed for me under Hidden on All messages,
   * and nothing else of the DM is shown.
   */
  hidden_at?: number | null
}

/** A user as their page shows them: role, join time, and a bio that only they can edit. */
export interface Profile extends User {
  role: Role
  joined_at: number
  bio_html: string
  can: { edit: boolean }
}

export interface Membership {
  group_id: string
  user: User
  role: Role
  joined_at: number
  /** Set while I have hidden a conversation. It is never included for any other user's membership. */
  hidden_at?: number | null
}

export interface UploadedImage {
  id: string
  url: string
  width: number
  height: number
}

export interface Invite {
  code: string
  /** Path of the join page, e.g. /join/abc. */
  url: string
  created_by: User
  created_at: number
  expires_at: number
  /** How many users have joined through the invite. A link works for anyone who has it, for one week. */
  uses: number
}

export interface Session {
  user: User
  /** The session token, for clients that cannot hold the cookie. */
  token: string
}

export interface Post {
  id: string
  group_id: string
  group_visibility: RoomVisibility
  author: User
  body_html: string
  body_text: string
  created_at: number
  /** Unix ms of the last edit, or null if never edited. */
  edited_at: number | null
  pinned: boolean
  comment_count: number
  reactions: Reaction[]
  /** The ids of the chats the post can be shared in, in menu order. The server decides them. */
  share_in: string[]
  can: Can
}

/** One emoji on a post, comment or message, with the ids of the users who chose it, in the order they did. */
export interface Reaction {
  emoji: string
  user_ids: string[]
}

/** An item's reactions after a change, as the reactions event carries them. A comment's has its post's id. */
export interface Reactions {
  id: string
  kind: 'post' | 'comment' | 'message'
  group_id: string
  post_id?: string
  reactions: Reaction[]
}

/** The emoji the signed-in user reacts with most, at most six, the most used first. */
export function getFrequentReactions(): Promise<{ emoji: string[] }> {
  return request('/api/me/reactions')
}

/** Adds or removes the signed-in user's emoji on a post, comment or message. */
export function setReaction(kind: Reactions['kind'], id: string, emoji: string, reacted: boolean): Promise<Reactions> {
  return request<Reactions>(`/api/${kind}s/${id}/reactions`, json('PUT', { emoji, reacted }))
}

export interface Comment {
  id: string
  post_id: string
  group_id: string
  /** The post's author may delete any comment on the post. The server has already included that in `can`. */
  post_author_id: string
  author: User
  body_html: string
  body_text: string
  created_at: number
  edited_at: number | null
  reactions: Reaction[]
  /** Set on the comment that records a share of the post. It names the chat message that shares the post. */
  share: { message_id: string; group_id: string } | null
  can: Can
}

export interface Message {
  edited_at: number | null
  id: string
  group_id: string
  author: User
  body_html: string
  body_text: string
  created_at: number
  /** The message this one replies to, or null. */
  reply_to: ReplyTo | null
  /** A message, or a joined or added line in the chat. A line has no body. Its author joined, or added the subject. */
  kind: 'message' | 'joined' | 'added'
  subject: User | null
  reactions: Reaction[]
  /** Set on a message that shares a post. The message has no body. The post is fetched for display. */
  share: { post_id: string } | null
  can: Can
}

/**
 * A snippet of the message a reply answers, built by the server from the original. Once the original is deleted, the
 * author is null, the text is empty and deleted is true.
 */
export interface ReplyTo {
  id: string
  author: User | null
  text: string
  deleted: boolean
  /** The original shares a post, so its text is empty. */
  shared: boolean
}

/**
 * A notification for the current user. It has the actor, the kind and the group, and
 * for a comment, the post. Opening it marks it read.
 */
export interface Notification {
  scope?: string
  /** All the activity the notification holds. It only grows, so it is the notification's version. */
  activity_count?: number
  /** The activity since the notification was last made unread, which the list shows. */
  updates?: number
  group_kind?: Group['kind']
  id: string
  user_id: string
  kind: 'comment' | 'added' | 'mention' | 'joined' | 'topic_post' | 'message' | 'reply' | 'report'
  /** Report notifications do not identify the reporter. */
  actor: User | null
  group_id: string
  post_id: string | null
  /** The topic, for a post in a topic I follow. */
  topic_id?: string | null
  /** The chat message a mention or reply is in, for scrolling to it. */
  message_id?: string | null
  /** The kind of item reported, for a report notification. */
  report_kind?: ReportKind | null
  created_at: number
  /** When I opened the notification, or null if I have not opened it. */
  read_at: number | null
}

/** The kinds of item a member can report. */
export type ReportKind = 'post' | 'comment' | 'message'

/** One member's report of an item. */
export interface ReportBy {
  id: string
  reason: string
  created_at: number
}

/**
 * One reported item with its open reports, for the owner and moderators. `body_html`
 * is the copy kept when the item was first reported. `deleted` says the item has been deleted since. `can.open` says
 * whether I can open the item where it is.
 */
export interface Report {
  kind: ReportKind
  id: string
  group_id: string
  group_kind: Group['kind']
  group_name: string
  /** The post, for a post or a comment. */
  post_id: string | null
  author: User
  body_html: string
  deleted: boolean
  /** A share's message or comment. Neither has a body. */
  shared: boolean
  reports: ReportBy[]
  can: { open: boolean }
}

export interface NotificationPage {
  notifications: Notification[]
  next_before: string | null
}

/**
 * How far I have read in a stream. The stream is `notifications` or `chat:<group id>`. There is one row per stream of
 * mine, whether or not I have read it. The marker only moves forward.
 */
export interface Marker {
  user_id: string
  stream: string
  read_at: number
  /**
   * How many items in the stream are newer than read_at. For a chat, this counts other users' messages. For
   * notifications, it counts notifications. The server computes the count.
   */
  unread: number
}

/**
 * One search result. It has the kind of item, the group, the author, and an excerpt with
 * its matches marked.
 */
export interface Hit {
  kind: 'post' | 'comment' | 'message'
  id: string
  group_id: string
  post_id: string | null
  author: User
  created_at: number
  /** Plain text. Each match is wrapped in \x01 and \x02. */
  excerpt: string
}

export interface MessagePage {
  messages: Message[]
  next_before: string | null
  /** The cursor for the next newer page. Null when the page reaches the newest message. */
  next_after: string | null
}

/**
 * Which page of a chat to fetch. Null is the newest page. `before` is the page before a cursor. `from` is the page
 * that starts at a cursor's message and goes forward. `around` is the page around one message.
 */
export type MessageCursor = { before: string } | { from: string } | { around: string } | null

export interface PostPage {
  /** Pins accompany the first page of a group feed. Author lists have none. */
  pinned?: Post[]
  posts: Post[]
  next_before: string | null
}

export class ApiError extends Error {
  status: number
  /** Fields of the error response other than `error`. For example, a refused sign-in names the unverified address. */
  body: Record<string, unknown>
  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.body = body
  }
}

/** Shown for an error that the server did not describe, such as a proxy's error page. It names no status code. */
const GENERIC_ERROR = 'Something went wrong. Try again in a moment.'
/** Shown when the request could not be sent at all. */
const CONNECTION_ERROR = 'Could not connect. Check your connection and try again.'

/**
 * The error for a failed response. The server's own error sentence is shown as it is. Anything else, such as the
 * page a proxy sends when the server is down, becomes GENERIC_ERROR, because a status code means nothing to the user.
 */
function errorFrom(status: number, contentType: string, text: string): ApiError {
  if (contentType.includes('application/json')) {
    try {
      const body = JSON.parse(text) as Record<string, unknown>
      if (typeof body.error === 'string') return new ApiError(status, body.error, body)
      return new ApiError(status, GENERIC_ERROR, body)
    } catch {
      // Not JSON after all.
    }
  }
  return new ApiError(status, GENERIC_ERROR)
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
    })
  } catch {
    throw new ApiError(0, CONNECTION_ERROR)
  }
  if (res.status === 204) return undefined as T
  const type = res.headers.get('content-type') ?? ''
  const text = await res.text()
  if (!res.ok) throw errorFrom(res.status, type, text)
  // An accepted request with nothing to return (for example, when a link has been emailed) has no body.
  if (text === '') return undefined as T
  // A page instead of data is usually an outdated server answering with the app's HTML.
  if (!type.includes('application/json')) throw new ApiError(res.status, GENERIC_ERROR)
  return JSON.parse(text) as T
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const g = (groupId: string) => `/api/groups/${encodeURIComponent(groupId)}`

/**
 * Removes a user from the instance. Their posts, comments and messages stay, under a
 * removed name.
 */
export async function removeUser(userId: string): Promise<void> {
  await request(`/api/users/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

export function getMe(): Promise<User> {
  return request<User>('/api/me')
}

export function listGroups(): Promise<{ groups: Group[] }> {
  return request('/api/groups')
}

export function createGroup(
  name: string,
  visibility: RoomVisibility,
  members: string[] = [],
  description = '',
  mode: GroupMode = 'posts',
): Promise<Group> {
  return request<Group>('/api/groups', json('POST', { name, visibility, members, description, mode }))
}

export function updateGroup(
  groupId: string,
  patch: { name?: string; description?: string; mode?: GroupMode },
): Promise<Group> {
  return request<Group>(g(groupId), json('PUT', patch))
}

/** Sets a room's picture to an uploaded image's ID, or to null to show the tile. Only the owner can do this. */
export function setGroupPicture(groupId: string, imageId: string | null): Promise<Group> {
  return request<Group>(`${g(groupId)}/picture`, json('PUT', { image_id: imageId }))
}

export function getSettings(): Promise<Settings> {
  return request<Settings>('/api/settings')
}

export function setSettings(s: Pick<Settings, 'group_creation' | 'name' | 'description'>): Promise<Settings> {
  return request<Settings>('/api/settings', json('PUT', s))
}

/**
 * Used by the setup link's page. Creates the owner's account with a fresh instance's one-time token and returns a
 * signed-in session.
 */
/** Sets up the owner's account from the setup link. There is no password. One can be added on Settings later. */
export function setup(token: string, username: string, email: string): Promise<Session> {
  return request<Session>('/api/setup', json('POST', { token, username, email }))
}

/** Opens the conversation with one user. Returns the existing conversation if there is one, or creates a new one. */
export function openDM(userId: string): Promise<Group> {
  return request<Group>('/api/groups', json('POST', { kind: 'dm', members: [userId] }))
}

export async function deleteGroup(groupId: string): Promise<void> {
  await request(g(groupId), { method: 'DELETE' })
}

export function listMembers(groupId: string): Promise<{ members: Membership[] }> {
  return request(`${g(groupId)}/members`)
}

export function addMember(groupId: string, userId: string): Promise<Membership> {
  return request<Membership>(`${g(groupId)}/members`, json('POST', { user_id: userId }))
}

/** The owner sets a member's role to member or moderator. Setting the role to owner transfers the group. */
export function setMemberRole(groupId: string, userId: string, role: Role): Promise<Membership> {
  return request<Membership>(`${g(groupId)}/members/${encodeURIComponent(userId)}`, json('PUT', { role }))
}

/** Removes a user from a group, or leaves the group when the user is yourself. */
/**
 * For a room, removes the membership and returns nothing. For a conversation, hides it for that user and returns the
 * membership with `hidden_at` set.
 */
export function removeMember(groupId: string, userId: string): Promise<Membership | undefined> {
  return request<Membership | undefined>(`${g(groupId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

export function getPosts(groupId: string, before?: string | null, limit = 20): Promise<PostPage> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (before != null) params.set('before', String(before))
  return request<PostPage>(`${g(groupId)}/posts?${params}`)
}

/**
 * Fetches one post by its ID, for the post's page when its feed is not loaded. Returns 404 when the post is deleted
 * or I may not see it.
 */
export function getPost(id: string): Promise<Post> {
  return request<Post>(`/api/posts/${encodeURIComponent(id)}`)
}

export function createPost(groupId: string, bodyHtml: string): Promise<Post> {
  return request<Post>(`${g(groupId)}/posts`, json('POST', { body_html: bodyHtml }))
}

export function updatePost(id: string, bodyHtml: string, groupId?: string): Promise<Post> {
  return request<Post>(`/api/posts/${encodeURIComponent(id)}`, json('PUT', { body_html: bodyHtml, group_id: groupId }))
}

export async function deletePost(id: string): Promise<void> {
  await request(`/api/posts/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function getMessages(groupId: string, cursor: MessageCursor = null, limit = 50): Promise<MessagePage> {
  const params = new URLSearchParams({ ...cursor, limit: String(limit) })
  return request<MessagePage>(`${g(groupId)}/messages?${params}`)
}

export function createMessage(groupId: string, bodyHtml: string, replyTo?: string): Promise<Message> {
  return request<Message>(`${g(groupId)}/messages`, json('POST', { body_html: bodyHtml, reply_to: replyTo ?? null }))
}

export async function deleteMessage(id: string): Promise<void> {
  await request(`/api/messages/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function listNotifications(before?: string | null, limit = 30): Promise<NotificationPage> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (before != null) params.set('before', String(before))
  return request<NotificationPage>(`/api/notifications?${params}`)
}

/** The result of clearing notifications. Clearing removed every notification of mine up to the time `before`. */
export interface Cleared {
  user_id: string
  before: number
}

/** Marks a notification read when it is opened. The response is the notification, now read. */
export function readNotification(id: string, before?: number, revision?: number): Promise<Notification> {
  return request<Notification>(
    `/api/notifications/${encodeURIComponent(id)}/read${before === undefined ? '' : `?before=${before}${revision === undefined ? '' : `&revision=${revision}`}`}`,
    { method: 'PUT' },
  )
}

/** Permanently deletes my read and unread notifications. */
export function clearNotifications(): Promise<Cleared> {
  return request<Cleared>('/api/notifications', { method: 'DELETE' })
}

/** Returns the matches from the groups I am a member of, best match first, up to fifty. */
export function search(q: string): Promise<{ hits: Hit[] }> {
  return request(`/api/search?q=${encodeURIComponent(q)}`)
}

export function listMarkers(): Promise<{ markers: Marker[] }> {
  return request('/api/markers')
}

/**
 * Records that I have read this stream up to this time. The server caps the time at the current time and never moves
 * a marker back.
 */
export function setMarker(stream: string, readAt: number): Promise<Marker> {
  return request<Marker>(`/api/markers/${encodeURIComponent(stream)}`, json('PUT', { read_at: readAt }))
}

/** A page of a post's comments, as listComments in internal/api/comments.go returns it. */
export interface CommentPage {
  comments: Comment[]
  next_before: string | null
}

export function getComments(postId: string, before?: string | null, limit = 50): Promise<CommentPage> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (before != null) params.set('before', String(before))
  return request<CommentPage>(`/api/posts/${encodeURIComponent(postId)}/comments?${params}`)
}

export function createComment(postId: string, bodyHtml: string): Promise<Comment> {
  return request<Comment>(`/api/posts/${encodeURIComponent(postId)}/comments`, json('POST', { body_html: bodyHtml }))
}

/** Shares a post in a chat. The server writes the message and the comment that links back to it together. */
export function sharePost(postId: string, groupId: string): Promise<{ message: Message; comment: Comment }> {
  return request(`/api/posts/${encodeURIComponent(postId)}/share`, json('POST', { group_id: groupId }))
}

export function updateComment(id: string, bodyHtml: string): Promise<Comment> {
  return request<Comment>(`/api/comments/${encodeURIComponent(id)}`, json('PUT', { body_html: bodyHtml }))
}

export async function deleteComment(id: string): Promise<void> {
  await request(`/api/comments/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function login(username: string, password: string): Promise<Session> {
  return request<Session>('/api/login', json('POST', { username, password }))
}

/**
 * My own account: the email address, whether it is verified, a new address that is waiting
 * to be confirmed, and whether the account has a password. A password is optional.
 */
export interface Account {
  email: string | null
  email_verified: boolean
  pending_email: string | null
  has_password: boolean
}

/** Creates an account with no password and sends the first sign-in email. Its code works in this browser. */
export function register(code: string, username: string, email: string): Promise<{ email: string }> {
  return request('/api/register', json('POST', { code, username, email }))
}

/**
 * Asks for a sign-in email, with a link and a code. The login is a username or an email address. The server answers
 * the same whether or not an account matches.
 */
export async function requestSignin(login: string): Promise<void> {
  await request('/api/signin/email', json('POST', { login }))
}

/** Signs in with the code from a sign-in email. It works only in the browser that asked for the email. */
export function signinWithCode(code: string): Promise<Session> {
  return request<Session>('/api/signin/code', json('POST', { code }))
}

/** Signs in with the token from a sign-in link. The link's page calls it when its button is pressed. */
export function signinWithLink(token: string): Promise<Session> {
  return request<Session>('/api/signin/link', json('POST', { token }))
}

/** Replaces the mistyped address of an account that has just joined. It works only in the browser that joined. */
export async function changeJoiningAddress(email: string): Promise<void> {
  await request('/api/signin/address', json('POST', { email }))
}

/** Confirms a changed address with the token from the link sent to it. It signs nobody in. */
export function confirmEmail(token: string): Promise<{ email: string }> {
  return request('/api/verify', json('POST', { token }))
}

/**
 * My own settings: whether the weekly digest is on or off. `welcomed` is true once I
 * have closed the welcome dialog. Sending it as true records that. The server never sets it back to false.
 */
export interface MySettings {
  push_comments: boolean
  push_mentions: boolean
  push_conversations: boolean
  digest: 'weekly' | 'off'
  welcomed: boolean
}

export type MySettingsUpdate = Partial<Omit<MySettings, 'welcomed'>> & { welcomed?: true }

export function getMySettings(): Promise<MySettings> {
  return request('/api/me/settings')
}

/** Saves my settings. A save without `welcomed` leaves it as it is. */
export function setMySettings(s: MySettingsUpdate): Promise<MySettings> {
  return request<MySettings>('/api/me/settings', json('PUT', s))
}

/** Returns the server's public key for web push, or a 404 when push is not set up. */
export function getPushKey(account: string): Promise<{ key: string }> {
  return request('/api/push/key?account=' + encodeURIComponent(account))
}

/**
 * Registers this device's push subscription, as the browser describes it. The server stores it so that it can send
 * this device push notifications for mentions and replies.
 */
export function subscribePush(
  sub: PushSubscriptionJSON,
  account: string,
  mode: 'check' | 'restore' | 'enable',
): Promise<void> {
  return request('/api/push/subscriptions', json('POST', { ...sub, account, mode }))
}

export function unsubscribePush(endpoint: string, account: string): Promise<void> {
  return request('/api/push/subscriptions', json('DELETE', { endpoint, account }))
}

export function getAccount(): Promise<Account> {
  return request('/api/me/account')
}

export function changeEmail(email: string): Promise<Account> {
  return request<Account>('/api/me/email', json('PUT', { email }))
}

/** Sets a password, or changes the one the account has. Every other device is signed out. */
export async function setPassword(password: string): Promise<void> {
  await request('/api/me/password', json('PUT', { password }))
}

/** Removes the password, so the account signs in by email only. Every other device is signed out. */
export async function removePassword(): Promise<void> {
  await request('/api/me/password', { method: 'DELETE' })
}

/**
 * The release the server was built from, such as v1.2.3, the build's own identifier, and
 * the address of the source code it runs.
 */
export function getVersion(): Promise<{ release: string; build: string; source_url: string }> {
  return request('/api/version')
}

export async function logout(): Promise<void> {
  await fetch('/api/logout', { method: 'POST' })
}

export async function logoutEverywhere(): Promise<void> {
  await fetch('/api/logout-all', { method: 'POST' })
}

/**
 * A text the owner and moderators write for every member: the rules or the welcome message. An empty body means the
 * community has none.
 */
export interface CommunityText {
  body_html: string
}

export function getRules(): Promise<CommunityText> {
  return request('/api/rules')
}

/** Writes the rules, for the owner and moderators. An empty body clears them. */
export function setRules(bodyHtml: string): Promise<CommunityText> {
  return request<CommunityText>('/api/rules', json('PUT', { body_html: bodyHtml }))
}

export function getWelcome(): Promise<CommunityText> {
  return request('/api/welcome')
}

/** Writes the welcome message, for the owner and moderators. An empty body clears it. */
export function setWelcome(bodyHtml: string): Promise<CommunityText> {
  return request<CommunityText>('/api/welcome', json('PUT', { body_html: bodyHtml }))
}

/** Reports a post, comment or message to the owner and moderators. Reporting the same item again changes nothing. */
export function createReport(kind: ReportKind, id: string, reason: string): Promise<void> {
  return request<void>('/api/reports', json('POST', { kind, id, reason }))
}

/** The items with open reports, the newest report first. For the owner and moderators. */
export function listReports(): Promise<{ reports: Report[] }> {
  return request('/api/reports')
}

/** Closes every open report of an item. `delete` also deletes the item. */
export function closeReport(kind: ReportKind, id: string, action: 'dismiss' | 'delete'): Promise<void> {
  return request<void>(`/api/reports/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
  })
}

/** Who created an invite link, and the rules the person agrees to by joining. */
export function getInvite(code: string): Promise<{ invited_by: string; rules_html: string }> {
  return request(`/api/invites/${encodeURIComponent(code)}`)
}

export function createInvite(): Promise<Invite> {
  return request<Invite>('/api/invites', { method: 'POST' })
}

export function listInvites(): Promise<{ invites: Invite[] }> {
  return request('/api/invites')
}

export async function revokeInvite(code: string): Promise<void> {
  await fetch(`/api/invites/${encodeURIComponent(code)}`, { method: 'DELETE' })
}

/** Lists every user on the instance: the root group's members with their roles. */
export function listUsers(): Promise<{ users: Member[] }> {
  return request('/api/users')
}

/** Fetches one user by username. Returns 404 when no user has that name, or when the user has been removed. */
export function getProfile(name: string): Promise<Profile> {
  return request<Profile>(`/api/users/${encodeURIComponent(name)}`)
}

/** Sets my bio, which is a body like any other. An empty body clears it. The response is my profile. */
export function setBio(bodyHtml: string): Promise<Profile> {
  return request<Profile>('/api/me/bio', json('PUT', { body_html: bodyHtml }))
}

/** Returns one user's posts, newest first, from the groups I am a member of. */
export function getUserPosts(name: string, before?: string | null, limit = 20): Promise<PostPage> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (before != null) params.set('before', String(before))
  return request<PostPage>(`/api/users/${encodeURIComponent(name)}/posts?${params}`)
}

/**
 * An upload fails when no data has been sent for UPLOAD_STALL_MS, or when the server has not answered UPLOAD_ANSWER_MS
 * after the last byte. A phone that loses its connection would otherwise show the upload forever.
 */
const UPLOAD_STALL_MS = 30_000
const UPLOAD_ANSWER_MS = 60_000

/**
 * Uploads an image and reports the fraction sent so far. It uses XMLHttpRequest, because fetch reports no upload
 * progress. Errors are the same as request's. `signal` stops the upload, such as when its editor is closed.
 */
export function uploadImage(
  file: Blob,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<UploadedImage> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiError(0, CONNECTION_ERROR))
      return
    }
    const xhr = new XMLHttpRequest()
    const stop = () => xhr.abort()
    signal?.addEventListener('abort', stop, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    const giveUpAfter = (ms: number) => {
      clearTimeout(timer)
      timer = setTimeout(stop, ms)
    }
    xhr.open('POST', '/api/images')
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.upload.onprogress = (e) => {
      giveUpAfter(UPLOAD_STALL_MS)
      if (e.lengthComputable) onProgress?.(e.loaded / e.total)
    }
    xhr.upload.onload = () => giveUpAfter(UPLOAD_ANSWER_MS)
    xhr.onloadend = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
    xhr.onload = () => {
      const type = xhr.getResponseHeader('content-type') ?? ''
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(errorFrom(xhr.status, type, xhr.responseText))
        return
      }
      try {
        resolve(JSON.parse(xhr.responseText) as UploadedImage)
      } catch {
        reject(new ApiError(xhr.status, GENERIC_ERROR))
      }
    }
    xhr.onerror = xhr.onabort = () => reject(new ApiError(0, CONNECTION_ERROR))
    const form = new FormData()
    form.append('file', file, file instanceof File ? file.name : 'image')
    giveUpAfter(UPLOAD_STALL_MS)
    xhr.send(form)
  })
}

/** Changes the signed-in user's username. The old name is free for anyone at once. */
export function setUsername(username: string): Promise<User> {
  return request<User>('/api/me/username', json('PUT', { username }))
}

export function setPicture(imageId: string | null): Promise<User> {
  return request<User>('/api/me/picture', json('PUT', { image_id: imageId }))
}

/**
 * A link's preview card, as the server keeps it. `image` is the address of Sweet's copy of the page's picture. The
 * card shows the page's domain, read from `url`. `player` is the page's player for its video or audio, or null.
 */
export interface LinkPreview {
  url: string
  title: string
  description: string
  image: string | null
  player: LinkPlayer | null
}

/** A player that a page gives: an https address to show in a frame, and the width and height that give its shape. */
export interface LinkPlayer {
  url: string
  width: number
  height: number
}

/** The preview of a link, or null when the page gives none. The server fetches the page the first time it is asked. */
export function getLinkPreview(url: string): Promise<LinkPreview | null> {
  return request<LinkPreview | null>(`/api/previews?url=${encodeURIComponent(url)}`)
}

export interface PostNotificationPreference {
  user_id: string
  post_id: string
  following: boolean
  muted: boolean
}
export type RoomNotificationMode = 'all' | 'mentions' | 'off'
export interface RoomNotificationPreference {
  user_id: string
  group_id: string
  mode: RoomNotificationMode
}
export function getPostNotificationPreference(id: string): Promise<PostNotificationPreference> {
  return request(`/api/posts/${encodeURIComponent(id)}/notifications`)
}
export function setPostNotificationPreference(id: string, following: boolean): Promise<PostNotificationPreference> {
  return request(`/api/posts/${encodeURIComponent(id)}/notifications`, json('PUT', { following }))
}
export function getRoomNotificationPreference(id: string): Promise<RoomNotificationPreference> {
  return request(`/api/groups/${encodeURIComponent(id)}/notifications`)
}
export function setRoomNotificationPreference(
  id: string,
  mode: RoomNotificationMode,
): Promise<RoomNotificationPreference> {
  return request(`/api/groups/${encodeURIComponent(id)}/notifications`, json('PUT', { mode }))
}
export function readAllNotifications(): Promise<Marker> {
  return request('/api/notifications/read', { method: 'PUT' })
}

export interface RoomSidebar {
  user_id: string
  group_id: string
  in_sidebar: boolean
}

export function listRoomSidebar(): Promise<{ rooms: RoomSidebar[] }> {
  return request('/api/me/room-sidebar')
}

export function setRoomSidebar(groupId: string, inSidebar: boolean): Promise<RoomSidebar> {
  return request(`/api/groups/${groupId}/sidebar`, { method: 'PUT', body: JSON.stringify({ in_sidebar: inSidebar }) })
}

export function setPostPinned(id: string, pinned: boolean): Promise<Post> {
  return request<Post>(`/api/posts/${encodeURIComponent(id)}/pin`, json('PUT', { pinned }))
}

export function updateMessage(id: string, bodyHtml: string): Promise<Message> {
  return request<Message>(`/api/messages/${encodeURIComponent(id)}`, json('PUT', { body_html: bodyHtml }))
}

export interface CommunityGIF extends UploadedImage {
  name: string
  tags: string
  favourite: boolean
  can_remove: boolean
}

export const listGIFs = () => request<{ gifs: CommunityGIF[] }>('/api/gifs')
export const shareGIF = (id: string, name: string, tags: string) =>
  request<void>('/api/gifs/' + id, json('POST', { name, tags }))
export const removeGIF = (id: string) => request<void>('/api/gifs/' + id, { method: 'DELETE' })
export const favouriteGIF = (id: string, value: boolean) =>
  request<void>('/api/gifs/' + id + '/favourite', { method: value ? 'PUT' : 'DELETE' })
