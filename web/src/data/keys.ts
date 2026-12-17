/** Query keys. Users and groups are instance-wide. Feeds, chats and member lists are per group. Comments are per post. A post page is per post. */
/** The root group's fixed id (perm.Root on the server). The root group is the instance itself. */
export const ROOT_ID = '00000000-0000-7000-8000-000000000000'

export const keys = {
  gifs: ['gifs'] as const,
  devicePush: (id?: string) => ['devicePush', id] as const,
  me: ['me'] as const,
  /** A link's preview card, by address. */
  preview: (url: string) => ['preview', url] as const,
  users: ['users'] as const,
  groups: ['groups'] as const,
  roomSidebar: ['roomSidebar'] as const,
  members: (groupId: string) => ['members', groupId] as const,
  posts: (groupId: string) => ['posts', groupId] as const,
  /** One post, for its page. applyEvent keeps it in sync with the feed that contains it. */
  post: (id: string) => ['post', id] as const,
  comments: (postId: string) => ['comments', postId] as const,
  messages: (groupId: string) => ['messages', groupId] as const,
  invites: ['invites'] as const,
  postNotifications: (id: string) => ['postNotifications', id] as const,
  roomNotifications: (id: string) => ['roomNotifications', id] as const,
  notifications: ['notifications'] as const,
  profile: (name: string) => ['profile', name] as const,
  userPosts: (name: string) => ['userPosts', name] as const,
  search: (q: string) => ['search', q] as const,
  markers: ['markers'] as const,
  settings: ['settings'] as const,
  account: ['account'] as const,
  frequentReactions: ['frequentReactions'] as const,
  mySettings: ['mySettings'] as const,
  version: ['version'] as const,
  rules: ['rules'] as const,
  welcome: ['welcome'] as const,
  reports: ['reports'] as const,
}
