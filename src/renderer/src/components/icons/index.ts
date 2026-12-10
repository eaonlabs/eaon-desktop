/**
 * Eaon's icons. Each is a component that draws its glyph (glyphs.ts) as an
 * SVG `size` pixels square in the colour of the text around it, and passes
 * any other prop to the <svg>. Two props change the drawing:
 *
 *  - strokeWidth: how heavy its lines are, in 24ths of the icon (2 unless
 *    given). The glyphs are drawn at 1.5; heavier, their lines widen and their
 *    shapes take an edge of the difference, so an icon sits by 13 to 15px text
 *    with the weight of the text's own strokes.
 *  - fill: anything but 'none' draws the solid version, for the icons that
 *    have one (Play, Square, Star, Heart).
 *
 * The names say what an icon is for in Eaon (ChevronDown, Trash2, …), so
 * which glyph draws it is decided here, once, rather than where it's used.
 */
import { createElement, forwardRef, type ForwardRefExoticComponent, type ReactNode, type RefAttributes, type SVGProps } from 'react'
import { GLYPHS, type Glyph, type GlyphName, type GlyphNode } from './glyphs'

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string
  strokeWidth?: number | string
}
export type IconComponent = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>

/**
 * Ways a glyph is placed: a quarter turn (vertical dots from horizontal
 * ones), a mirror (an arrow the other way), or a quarter larger, for the
 * chevrons, which are drawn small on their grid. `scale` is how much heavier
 * that makes the lines already.
 */
const PLACES = {
  turn: { transform: 'rotate(90 12 12)', scale: 1 },
  mirror: { transform: 'matrix(-1 0 0 1 24 0)', scale: 1 },
  larger: { transform: 'matrix(1.25 0 0 1.25 -3 -3)', scale: 1.25 }
} as const
type Place = keyof typeof PLACES

/** How heavy the glyphs are drawn, in 24ths of the icon. */
const DRAWN = 1.5
/** The most an icon is made heavier: past it, small details close up. */
const HEAVIEST = 1.2

/** The glyph's elements, with what gets heavier made `extra` heavier (see glyphs.ts). */
function draw(nodes: GlyphNode[], extra: number): ReactNode[] {
  return nodes.map(([tag, attributes, children], key) => {
    const { strokeWidth, ...rest } = attributes
    const props: Record<string, unknown> = { key, ...rest }
    if (strokeWidth?.startsWith('+')) {
      const own = Number(strokeWidth.slice(1))
      if (own > 0) props.strokeWidth = own + extra
      else if (extra > 0) Object.assign(props, { stroke: 'currentColor', strokeWidth: extra, strokeLinejoin: 'round' })
      // At the weight it was drawn, a shape takes no line, not even one from the group it sits in.
      else props.stroke = 'none'
    } else if (strokeWidth !== undefined) props.strokeWidth = strokeWidth
    return createElement(tag, props, children ? draw(children, extra) : undefined)
  })
}

function icon(name: string, glyphName: GlyphName, place?: Place): IconComponent {
  const glyph: Glyph = GLYPHS[glyphName]
  const at = place ? PLACES[place] : null
  // Drawn once per weight: icons repeat down every list.
  const drawn = new Map<string, ReactNode>()
  const body = (solid: boolean, extra: number): ReactNode => {
    const key = `${solid}:${extra}`
    let out = drawn.get(key)
    if (out === undefined) {
      const nodes = draw(solid && glyph.f ? glyph.f : glyph.o, extra)
      out = at ? createElement('g', { transform: at.transform }, nodes) : nodes
      drawn.set(key, out)
    }
    return out
  }
  const Icon = forwardRef<SVGSVGElement, IconProps>(function Icon({ size = 24, strokeWidth = 2, fill, children, ...props }, ref) {
    const solid = fill !== undefined && fill !== 'none' && glyph.f !== undefined
    const weight = Number(strokeWidth)
    const scale = at?.scale ?? 1
    const extra = solid ? 0 : Math.round(Math.min(HEAVIEST, Math.max(0, ((Number.isFinite(weight) ? weight : 2) - DRAWN * scale) / scale)) * 100) / 100
    const labelled = props['aria-label'] !== undefined || props.role !== undefined
    return createElement(
      'svg',
      { ref, xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': labelled ? undefined : true, ...props },
      body(solid, extra),
      children
    )
  })
  Icon.displayName = name
  return Icon
}

export const Activity = icon('Activity', 'WavePulse')
export const AlarmClock = icon('AlarmClock', 'AlarmClock')
export const AlertTriangle = icon('AlertTriangle', 'AlertTriangle')
export const AppWindow = icon('AppWindow', 'Window2')
export const Archive = icon('Archive', 'Archive')
export const ArchiveRestore = icon('ArchiveRestore', 'ArchiveUp')
export const ArrowDown = icon('ArrowDown', 'ArrowDown')
export const ArrowDownRight = icon('ArrowDownRight', 'ArrowDownRight')
export const ArrowDownToLine = icon('ArrowDownToLine', 'Download2')
export const ArrowDownWideNarrow = icon('ArrowDownWideNarrow', 'SortDesc')
export const ArrowLeft = icon('ArrowLeft', 'ArrowLeft')
export const ArrowRight = icon('ArrowRight', 'ArrowRight')
export const ArrowRightLeft = icon('ArrowRightLeft', 'ArrowSwapHorizontal')
export const ArrowUp = icon('ArrowUp', 'ArrowUp')
export const ArrowUpRight = icon('ArrowUpRight', 'ArrowUpRight')
export const AtSign = icon('AtSign', 'AtSign')
export const Atom = icon('Atom', 'Atom')
export const AudioLines = icon('AudioLines', 'AudioBars')
export const Award = icon('Award', 'Medal')
export const Ban = icon('Ban', 'Ban')
export const BarChart3 = icon('BarChart3', 'ChartBar')
export const Bell = icon('Bell', 'Bell')
export const Bike = icon('Bike', 'Bicycle')
export const Binary = icon('Binary', 'Binary')
export const Bird = icon('Bird', 'CodeFile')
export const BookOpen = icon('BookOpen', 'BookOpen')
export const Bookmark = icon('Bookmark', 'Bookmark')
export const Bot = icon('Bot', 'Robot')
export const Boxes = icon('Boxes', 'Box5')
export const Braces = icon('Braces', 'Braces')
export const Brain = icon('Brain', 'Brain')
export const Bug = icon('Bug', 'Bug')
export const Bus = icon('Bus', 'Bus')
export const Cable = icon('Cable', 'Plug2')
export const Calendar = icon('Calendar', 'Calendar')
export const CalendarClock = icon('CalendarClock', 'CalendarClock')
export const CalendarDays = icon('CalendarDays', 'CalendarDays')
export const Camera = icon('Camera', 'Camera')
export const CandlestickChart = icon('CandlestickChart', 'Candle')
export const Car = icon('Car', 'Car')
export const CaseSensitive = icon('CaseSensitive', 'MatchCase')
export const ChartLine = icon('ChartLine', 'ChartLine')
export const Check = icon('Check', 'Check')
export const ChevronDown = icon('ChevronDown', 'AngleDown', 'larger')
export const ChevronLeft = icon('ChevronLeft', 'AngleLeft', 'larger')
export const ChevronRight = icon('ChevronRight', 'AngleRight', 'larger')
export const ChevronUp = icon('ChevronUp', 'AngleUp', 'larger')
export const ChevronsDownUp = icon('ChevronsDownUp', 'ChevronsIn')
export const ChevronsUpDown = icon('ChevronsUpDown', 'ChevronExpandY')
export const Chrome = icon('Chrome', 'Chrome')
export const Circle = icon('Circle', 'Record')
export const CircleAlert = icon('CircleAlert', 'AlertCircle')
export const CircleCheck = icon('CircleCheck', 'CheckCircle')
export const CircleDashed = icon('CircleDashed', 'CircleDashed')
export const CircleHelp = icon('CircleHelp', 'HelpCircle')
export const CircleMinus = icon('CircleMinus', 'MinusCircle')
export const CircleSlash = icon('CircleSlash', 'SlashCircle')
export const CircleX = icon('CircleX', 'XCircle')
export const ClipboardCopy = icon('ClipboardCopy', 'ClipboardText')
export const Clock = icon('Clock', 'Clock')
export const Clock3 = icon('Clock3', 'Clock')
export const Cloud = icon('Cloud', 'Cloud')
export const CloudUpload = icon('CloudUpload', 'CloudUp')
export const Code = icon('Code', 'Code')
export const Code2 = icon('Code2', 'Code')
export const CodeXml = icon('CodeXml', 'Code')
export const Coffee = icon('Coffee', 'Coffee')
export const Cog = icon('Cog', 'Gear')
export const Columns2 = icon('Columns2', 'RowHorizontal')
export const Columns3 = icon('Columns3', 'Kanban')
export const Compass = icon('Compass', 'Compass')
export const Container = icon('Container', 'Docker')
export const Copy = icon('Copy', 'Copy')
export const CornerDownLeft = icon('CornerDownLeft', 'Reply2')
export const CornerDownRight = icon('CornerDownRight', 'Reply2', 'mirror')
export const Cpu = icon('Cpu', 'Cpu')
export const CreditCard = icon('CreditCard', 'CreditCard')
export const Database = icon('Database', 'Database')
export const DatabaseBackup = icon('DatabaseBackup', 'DriverRefresh')
export const DollarSign = icon('DollarSign', 'DollarSign')
export const Download = icon('Download', 'Download')
export const Droplet = icon('Droplet', 'Droplet')
export const Ellipsis = icon('Ellipsis', 'Dots')
export const Eraser = icon('Eraser', 'Eraser')
export const ExternalLink = icon('ExternalLink', 'ArrowUpRightSquare')
export const Eye = icon('Eye', 'Eye')
export const EyeOff = icon('EyeOff', 'EyeSlash')
export const File = icon('File', 'File')
export const FileArchive = icon('FileArchive', 'FileZip')
export const FileAudio = icon('FileAudio', 'AudioSquare')
export const FileCode2 = icon('FileCode2', 'CodeFile')
export const FileDiff = icon('FileDiff', 'FileDiff')
export const FileDown = icon('FileDown', 'FileDown')
export const FilePen = icon('FilePen', 'Edit')
export const FilePenLine = icon('FilePenLine', 'Edit')
export const FilePlus2 = icon('FilePlus2', 'FilePlus')
export const FileSearch = icon('FileSearch', 'Search')
export const FileText = icon('FileText', 'FileText')
export const FileUp = icon('FileUp', 'FileUp')
export const FileWarning = icon('FileWarning', 'AlertSquare')
export const Files = icon('Files', 'Files')
export const Film = icon('Film', 'Film')
export const Fingerprint = icon('Fingerprint', 'Fingerprint')
export const Flag = icon('Flag', 'Flag')
export const FlaskConical = icon('FlaskConical', 'Flask')
export const Folder = icon('Folder', 'Folder')
export const FolderClosed = icon('FolderClosed', 'Folder')
export const FolderInput = icon('FolderInput', 'FolderMove')
export const FolderLock = icon('FolderLock', 'FolderLock')
export const FolderOpen = icon('FolderOpen', 'FolderOpened')
export const FolderPlus = icon('FolderPlus', 'FolderPlus')
export const FolderSearch = icon('FolderSearch', 'FolderSearch')
export const FolderTree = icon('FolderTree', 'FolderTree')
export const Footprints = icon('Footprints', 'Walk')
export const Gamepad2 = icon('Gamepad2', 'Gamepad')
export const Gauge = icon('Gauge', 'Gauge')
export const Gem = icon('Gem', 'Diamonds')
export const Ghost = icon('Ghost', 'Ghost')
export const GitBranch = icon('GitBranch', 'GitBranch')
export const GitBranchPlus = icon('GitBranchPlus', 'GitBranchPlus')
export const GitCommitHorizontal = icon('GitCommitHorizontal', 'GitCommit')
export const GitCompareArrows = icon('GitCompareArrows', 'GitCompare')
export const GitMerge = icon('GitMerge', 'GitMerge')
export const GitPullRequest = icon('GitPullRequest', 'GitPull')
export const GitPullRequestClosed = icon('GitPullRequestClosed', 'GitPullClosed')
export const GitPullRequestCreate = icon('GitPullRequestCreate', 'GitPullCreate')
export const GitPullRequestDraft = icon('GitPullRequestDraft', 'GitPullDraft')
export const Github = icon('Github', 'Github')
export const Globe = icon('Globe', 'Globe')
export const GraduationCap = icon('GraduationCap', 'GraduationCap')
export const GripVertical = icon('GripVertical', 'Grip')
export const Hammer = icon('Hammer', 'Sledgehammer')
export const Hand = icon('Hand', 'Hand')
export const HardDrive = icon('HardDrive', 'HardDrive')
export const Hash = icon('Hash', 'Hashtag')
export const Heart = icon('Heart', 'Heart')
export const HeartPulse = icon('HeartPulse', 'HeartPulse')
export const Hexagon = icon('Hexagon', 'Hexagon')
export const History = icon('History', 'History')
export const Hourglass = icon('Hourglass', 'Hourglass')
export const House = icon('House', 'House')
export const Image = icon('Image', 'Image')
export const ImagePlus = icon('ImagePlus', 'ImagePlus')
export const Inbox = icon('Inbox', 'Inbox')
export const Info = icon('Info', 'InfoCircle')
export const KeyRound = icon('KeyRound', 'Key')
export const Keyboard = icon('Keyboard', 'Keyboard')
export const Landmark = icon('Landmark', 'Bank')
export const Laptop = icon('Laptop', 'Laptop')
export const LayoutGrid = icon('LayoutGrid', 'Element3')
export const LayoutPanelTop = icon('LayoutPanelTop', 'Element4', 'turn')
export const LibraryBig = icon('LibraryBig', 'Book4')
export const Lightbulb = icon('Lightbulb', 'Bulb')
export const Link2 = icon('Link2', 'Link2')
export const List = icon('List', 'UnorderedList')
export const ListChecks = icon('ListChecks', 'CheckListNotes')
export const ListFilter = icon('ListFilter', 'Sort')
export const ListPlus = icon('ListPlus', 'ListPlus')
export const ListTodo = icon('ListTodo', 'Checklist')
export const ListTree = icon('ListTree', 'ListTree')
export const Loader = icon('Loader', 'Loader')
export const Loader2 = icon('Loader2', 'Loader')
export const LoaderCircle = icon('LoaderCircle', 'Loader')
export const Lock = icon('Lock', 'Lock')
export const LockOpen = icon('LockOpen', 'LockOpen')
export const LogIn = icon('LogIn', 'Login')
export const LogOut = icon('LogOut', 'Logout')
export const Mail = icon('Mail', 'Envelope')
export const MailOpen = icon('MailOpen', 'EnvelopeOpen2')
export const MapPin = icon('MapPin', 'Pin2')
export const Maximize2 = icon('Maximize2', 'Maximize')
export const MemoryStick = icon('MemoryStick', 'MemoryStick')
export const MessageCircleMore = icon('MessageCircleMore', 'MessageDots')
export const MessageCircleQuestion = icon('MessageCircleQuestion', 'MessageQuestion')
export const MessageSquare = icon('MessageSquare', 'Message')
export const MessageSquarePlus = icon('MessageSquarePlus', 'MessagePlus')
export const MessageSquareQuote = icon('MessageSquareQuote', 'QuoteUpSquare')
export const MessageSquareText = icon('MessageSquareText', 'MessageText2')
export const MessagesSquare = icon('MessagesSquare', 'Messages')
export const Mic = icon('Mic', 'Microphone')
export const MicOff = icon('MicOff', 'MicrophoneSlash')
export const Minimize2 = icon('Minimize2', 'Minimize')
export const Minus = icon('Minus', 'Minus')
export const Monitor = icon('Monitor', 'Monitor')
export const MonitorPlay = icon('MonitorPlay', 'GlobePointer')
export const MonitorSmartphone = icon('MonitorSmartphone', 'MonitorMobbile')
export const Moon = icon('Moon', 'Moon')
export const MoreHorizontal = icon('MoreHorizontal', 'Dots')
export const MoreVertical = icon('MoreVertical', 'Dots', 'turn')
export const MousePointer2 = icon('MousePointer2', 'Pointer')
export const MousePointerClick = icon('MousePointerClick', 'Cursor')
export const Music = icon('Music', 'Music')
export const Navigation = icon('Navigation', 'Pointer', 'mirror')
export const Network = icon('Network', 'Sitemap')
export const NotebookPen = icon('NotebookPen', 'Notebook')
export const OctagonX = icon('OctagonX', 'XCircle')
export const Package = icon('Package', 'Box')
export const PackageSearch = icon('PackageSearch', 'BoxSearch')
export const Palette = icon('Palette', 'Palette2')
export const PanelBottom = icon('PanelBottom', 'SidebarBottom')
export const PanelLeft = icon('PanelLeft', 'SidebarLeft')
export const PanelRight = icon('PanelRight', 'SidebarRight')
export const PanelTop = icon('PanelTop', 'SidebarTop')
export const Paperclip = icon('Paperclip', 'Paperclip')
export const Pause = icon('Pause', 'Pause')
export const PauseCircle = icon('PauseCircle', 'PauseCircle')
export const Pencil = icon('Pencil', 'Pen')
export const PencilLine = icon('PencilLine', 'PenLine')
export const PhoneOff = icon('PhoneOff', 'PhoneHangUp')
export const Pin = icon('Pin', 'Thumbtack')
export const PinOff = icon('PinOff', 'ThumbtackOff')
export const Pipette = icon('Pipette', 'Pipette')
export const Plane = icon('Plane', 'Airplane')
export const Play = icon('Play', 'Play')
export const Plug = icon('Plug', 'Plug')
export const Plus = icon('Plus', 'Plus')
export const Power = icon('Power', 'Power')
export const Puzzle = icon('Puzzle', 'Puzzle')
export const Quote = icon('Quote', 'QuoteDown')
export const Receipt = icon('Receipt', 'Receipt')
export const Redo2 = icon('Redo2', 'Redo')
export const RefreshCw = icon('RefreshCw', 'Refresh2')
export const Regex = icon('Regex', 'Regex')
export const Repeat = icon('Repeat', 'Repeat3')
export const Replace = icon('Replace', 'Convertshape')
export const Reply = icon('Reply', 'Reply')
export const Rocket = icon('Rocket', 'Rocket')
export const RotateCcw = icon('RotateCcw', 'RotateLeft')
export const RotateCcwSquare = icon('RotateCcwSquare', 'UndoSquare')
export const RotateCw = icon('RotateCw', 'RotateRight')
export const Rows2 = icon('Rows2', 'RowVertical')
export const Rows3 = icon('Rows3', 'RowVertical')
export const Scan = icon('Scan', 'Expand')
export const ScanSearch = icon('ScanSearch', 'EyeScan')
export const ScrollText = icon('ScrollText', 'NoteText')
export const Search = icon('Search', 'Search')
export const Send = icon('Send', 'Send')
export const SendHorizontal = icon('SendHorizontal', 'Send2')
export const Server = icon('Server', 'Server')
export const Settings = icon('Settings', 'Gear')
export const Settings2 = icon('Settings2', 'Sliders')
export const Sheet = icon('Sheet', 'Grid9')
export const Shield = icon('Shield', 'Shield2')
export const ShieldAlert = icon('ShieldAlert', 'ShieldAlert')
export const ShieldCheck = icon('ShieldCheck', 'ShieldCheck')
export const Ship = icon('Ship', 'Ship')
export const ShoppingBag = icon('ShoppingBag', 'ShoppingBag')
export const SlidersHorizontal = icon('SlidersHorizontal', 'Setting4')
export const Smartphone = icon('Smartphone', 'Mobile')
export const Sparkles = icon('Sparkles', 'Sparkles')
export const Speaker = icon('Speaker', 'Speaker')
export const Square = icon('Square', 'Stop')
export const SquareArrowOutUpRight = icon('SquareArrowOutUpRight', 'ArrowUpRightSquare')
export const SquareCode = icon('SquareCode', 'CodeSquare')
export const SquareDashedMousePointer = icon('SquareDashedMousePointer', 'CursorSquare')
export const SquareMenu = icon('SquareMenu', 'MenuSquare')
export const SquarePen = icon('SquarePen', 'PenSquare')
export const SquarePlus = icon('SquarePlus', 'SquarePlus')
export const SquareSlash = icon('SquareSlash', 'SlashSquare')
export const SquareTerminal = icon('SquareTerminal', 'TerminalSquare')
export const Star = icon('Star', 'Star')
export const Sun = icon('Sun', 'Sun')
export const Tablet = icon('Tablet', 'Tablet')
export const Target = icon('Target', 'Target')
export const Terminal = icon('Terminal', 'TerminalSquare')
export const TerminalSquare = icon('TerminalSquare', 'TerminalSquare')
export const Thermometer = icon('Thermometer', 'Temperature')
export const ThumbsDown = icon('ThumbsDown', 'ThumbDown')
export const ThumbsUp = icon('ThumbsUp', 'ThumbUp')
export const Ticket = icon('Ticket', 'Ticket')
export const Timer = icon('Timer', 'Stopwatch')
export const TrainFront = icon('TrainFront', 'Tram')
export const Trash2 = icon('Trash2', 'Trash3')
export const TrendingDown = icon('TrendingDown', 'TrendDown')
export const TrendingUp = icon('TrendingUp', 'TrendUp')
export const Triangle = icon('Triangle', 'Triangle')
export const TriangleAlert = icon('TriangleAlert', 'AlertTriangle')
export const Truck = icon('Truck', 'Truck')
export const Type = icon('Type', 'Text')
export const Undo2 = icon('Undo2', 'Undo')
export const UnfoldVertical = icon('UnfoldVertical', 'ChevronExpandY')
export const Upload = icon('Upload', 'Upload2')
export const User = icon('User', 'User')
export const UserPlus = icon('UserPlus', 'UserAdd')
export const UserRound = icon('UserRound', 'User')
export const Users = icon('Users', 'Users')
export const UsersRound = icon('UsersRound', 'Users3')
export const Utensils = icon('Utensils', 'ForkKnife')
export const Video = icon('Video', 'Video')
export const Wallet = icon('Wallet', 'Wallet')
export const Wand2 = icon('Wand2', 'WandSparkle')
export const WholeWord = icon('WholeWord', 'WholeWord')
export const WrapText = icon('WrapText', 'WrapLines')
export const Wrench = icon('Wrench', 'Wrench')
export const X = icon('X', 'X')
export const Zap = icon('Zap', 'BoltLightning')
export const ZoomIn = icon('ZoomIn', 'SearchZoomIn')
export const ZoomOut = icon('ZoomOut', 'SearchZoomOut')
