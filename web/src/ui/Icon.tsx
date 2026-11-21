import {
  ArrowLeft,
  ArrowUp,
  Play,
  Compass,
  Star,
  LockKeyhole,
  Globe,
  Bell,
  BellOff,
  BellRing,
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  Tag,
  ChevronsLeft,
  GripVertical,
  ChevronsRight,
  EllipsisVertical,
  Forward,
  House,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  Link,
  LoaderCircle,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  MessagesSquare,
  Newspaper,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  ScrollText,
  Flag,
  Shield,
  Search,
  Smile,
  SmilePlus,
  Settings,
  TabletSmartphone,
  Trash2,
  User,
  Users,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react'

export type IconName =
  | 'browse'
  | 'star'
  | 'star-filled'
  | 'globe'
  | 'lock'
  | 'bold'
  | 'italic'
  | 'link'
  | 'home'
  | 'search'
  | 'bell'
  | 'bell-ring'
  | 'bell-off'
  | 'people'
  | 'settings'
  | 'expand'
  | 'collapse'
  | 'posts'
  | 'chat'
  | 'menu'
  | 'logout'
  | 'mail'
  | 'comment'
  | 'image'
  | 'image-plus'
  | 'pencil'
  | 'pin'
  | 'pin-off'
  | 'devices'
  | 'grip'
  | 'remove'
  | 'more'
  | 'trash'
  | 'plus'
  | 'back'
  | 'send'
  | 'tag'
  | 'chevron'
  | 'chevron-right'
  | 'forward'
  | 'play'
  | 'check'
  | 'user'
  | 'spinner'
  | 'reply'
  | 'rules'
  | 'flag'
  | 'shield'
  | 'offline'
  | 'smile'
  | 'smile-plus'

const ICONS: Record<IconName, LucideIcon> = {
  browse: Compass,
  star: Star,
  'star-filled': Star,
  globe: Globe,
  lock: LockKeyhole,
  bold: Bold,
  italic: Italic,
  link: Link,
  home: House,
  search: Search,
  bell: Bell,
  'bell-ring': BellRing,
  'bell-off': BellOff,
  people: Users,
  settings: Settings,
  expand: ChevronsRight,
  collapse: ChevronsLeft,
  posts: Newspaper,
  chat: MessagesSquare,
  menu: Menu,
  logout: LogOut,
  mail: Mail,
  comment: MessageCircle,
  image: ImageIcon,
  'image-plus': ImagePlus,
  pencil: Pencil,
  pin: Pin,
  'pin-off': PinOff,
  devices: TabletSmartphone,
  grip: GripVertical,
  remove: X,
  more: EllipsisVertical,
  trash: Trash2,
  plus: Plus,
  back: ArrowLeft,
  send: ArrowUp,
  tag: Tag,
  chevron: ChevronDown,
  'chevron-right': ChevronRight,
  forward: Forward,
  play: Play,
  check: Check,
  user: User,
  spinner: LoaderCircle,
  reply: Reply,
  rules: ScrollText,
  flag: Flag,
  shield: Shield,
  offline: WifiOff,
  smile: Smile,
  'smile-plus': SmilePlus,
}

interface IconProps {
  name: IconName
  size?: 14 | 16 | 18 | 20 | 22
}

/** A Lucide icon in the current text colour. Decorative. The control around it carries the label. */
export function Icon({ name, size = 18 }: IconProps) {
  const Glyph = ICONS[name]
  return (
    <Glyph
      fill={name === 'star-filled' || name === 'play' ? 'currentColor' : 'none'}
      size={size}
      strokeWidth={2}
      aria-hidden="true"
      focusable="false"
    />
  )
}
