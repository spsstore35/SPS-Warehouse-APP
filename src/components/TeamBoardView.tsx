import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BoardColumnStatus,
  Booking,
  CalendarItem,
  CalendarItemType,
  Fare2LeaderAssignment,
  StoreTeamId,
  TeamChangeRequest,
  User,
} from '../types/inventory';
import { STORE_TEAMS, StoreTeamMeta } from './CalendarView';
import { SCOUT_FERA2_LIST, getScoutFare2Meta } from '../utils/scoutFera2';
import {
  canUserSeeCalendarItem,
  getCalendarItemTeams,
  getUserAssignedTeams,
  isFullAccessAdmin,
  isUserAdmin,
  normalizeRole,
  VALID_STORE_TEAM_IDS,
} from '../utils/security';
import { ZoomableAvatar } from './ZoomableAvatar';
import { TeamRequestsPanel } from './TeamRequestsPanel';
import {
  Kanban,
  Users,
  Plus,
  Search,
  Clock,
  AlignLeft,
  MapPin,
  ArrowLeft,
  ArrowRight,
  X,
  Pencil,
  Trash2,
  Download,
  ExternalLink,
  Calendar as CalendarIcon,
  ListTodo,
  UserPlus,
  Lock,
  AlertTriangle,
  CalendarCheck,
  Factory,
  Megaphone,
  CheckCircle2,
  Crown,
  Layers,
  Network,
  ChevronDown,
  Check,
} from 'lucide-react';

interface TeamBoardViewProps {
  items: CalendarItem[];
  users: User[];
  bookings?: Booking[];
  fare2Leaders?: Record<string, Fare2LeaderAssignment>;
  currentUser: User;
  teamRequests?: TeamChangeRequest[];
  onSaveItem: (item: CalendarItem) => void;
  onDeleteItem: (id: string) => void;
  onMoveItemStatus: (id: string, nextStatus: BoardColumnStatus) => void;
  onFare2LeaderChange?: (fare2Id: string, leader: Fare2LeaderAssignment | null) => void;
  onUserTeamsChange?: (userId: string, assignedTeams: StoreTeamId[], assignedFare2: string[]) => void;
  onOpenBooking?: (bookingId: string) => void;
  onOpenSourcing?: () => void;
  onOpenMarketing?: () => void;
  onSubmitTeamRequest?: (
    req: Omit<TeamChangeRequest, 'id' | 'status' | 'requestedById' | 'requestedByName' | 'requestedAt'>
  ) => void;
  onApproveTeamRequest?: (req: TeamChangeRequest, adminNote?: string) => void;
  onRejectTeamRequest?: (req: TeamChangeRequest, adminNote?: string) => void;
  onShowToast?: (msg: string) => void;
}

const TROOP_OPTIONS = [
  'Ashbal',
  'Zahrat',
  'Kashafeen',
  'Morshedat',
  '3ashera 1',
  '3ashera 2',
  'Afrad',
];

const BOARD_COLUMNS: {
  id: BoardColumnStatus;
  title: string;
  emptyText: string;
  headerAccent: string;
}[] = [
  {
    id: 'upcoming',
    title: 'Upcoming',
    emptyText: 'No upcoming cards yet',
    headerAccent: 'text-slate-900',
  },
  {
    id: 'in_progress',
    title: 'In Progress',
    emptyText: 'No cards in progress',
    headerAccent: 'text-blue-900',
  },
  {
    id: 'done',
    title: 'Done',
    emptyText: 'No completed cards yet',
    headerAccent: 'text-emerald-900',
  },
];

const TEAM_SOLID_BADGE: Record<StoreTeamId, string> = {
  purchases: 'bg-blue-600 text-white',
  troops: 'bg-emerald-600 text-white',
  inventory: 'bg-amber-500 text-slate-950',
  calendar: 'bg-indigo-600 text-white',
  marketing: 'bg-rose-600 text-white',
  budgeting: 'bg-teal-600 text-white',
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const toDateKey = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const parseDateKey = (dateStr: string): Date => {
  const [y, m, d] = dateStr.split('-').map((v) => parseInt(v, 10));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
};

const formatShortDate = (dateStr: string): string => {
  if (!dateStr) return '';
  return parseDateKey(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
};

const formatDisplayTime = (timeStr?: string): string => {
  if (!timeStr) return '';
  const [hRaw, mRaw] = timeStr.split(':');
  const h = parseInt(hRaw, 10);
  const m = parseInt(mRaw, 10);
  if (isNaN(h) || isNaN(m)) return timeStr;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad2(m)} ${suffix}`;
};

const getTeamMeta = (teamId?: StoreTeamId): StoreTeamMeta | null =>
  STORE_TEAMS.find((t) => t.id === teamId) || null;

const getItemTeamsDisplay = (item: CalendarItem) => {
  const { isAllTeams, teams } = getCalendarItemTeams(item);
  const teamMetas = teams
    .map((id) => getTeamMeta(id))
    .filter((t): t is StoreTeamMeta => Boolean(t));
  return {
    isAllTeams,
    teams,
    teamMetas,
    primaryMeta: teamMetas[0] || null,
  };
};

const getInitials = (name?: string): string => {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const AVATAR_PALETTE = [
  '#2563EB',
  '#059669',
  '#D97706',
  '#4F46E5',
  '#E11D48',
  '#0D9488',
  '#7C3AED',
  '#0284C7',
];

const getAvatarColor = (seed: string, explicitColor?: string): string => {
  if (explicitColor) return explicitColor;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
};

const buildIcsContent = (item: CalendarItem): string => {
  const uid = `${item.id}@sps-warehouse`;
  const { isAllTeams, teamMetas } = getItemTeamsDisplay(item);
  const teamsLabel = isAllTeams ? 'All Teams' : teamMetas.map((t) => t.label).join(', ');
  const descriptionLines = [
    item.itemType === 'task' ? 'Store Task' : 'Store Event',
    teamsLabel ? `Team(s): ${teamsLabel}` : '',
    item.assignedToName ? `Assigned To: ${item.assignedToName}` : '',
    item.troopGroup ? `Scout Branch: ${item.troopGroup}` : '',
    item.notes || '',
  ]
    .filter(Boolean)
    .join('\\n');

  const escapeText = (t: string) =>
    t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const compactDate = (d: string) => d.replace(/-/g, '');
  const nowUtc = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  let dtStart = '';
  let dtEnd = '';

  if (item.allDay || !item.startTime) {
    const endPlusOne = parseDateKey(item.endDate || item.startDate);
    endPlusOne.setDate(endPlusOne.getDate() + 1);
    dtStart = `DTSTART;VALUE=DATE:${compactDate(item.startDate)}`;
    dtEnd = `DTEND;VALUE=DATE:${compactDate(toDateKey(endPlusOne))}`;
  } else {
    const sTime = (item.startTime || '09:00').replace(':', '') + '00';
    const eTime = (item.endTime || item.startTime || '10:00').replace(':', '') + '00';
    dtStart = `DTSTART:${compactDate(item.startDate)}T${sTime}`;
    dtEnd = `DTEND:${compactDate(item.endDate || item.startDate)}T${eTime}`;
  }

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SPS Warehouse//Team Board//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${nowUtc}`,
    dtStart,
    dtEnd,
    `SUMMARY:${escapeText(item.title)}`,
    descriptionLines ? `DESCRIPTION:${escapeText(descriptionLines)}` : '',
    item.location ? `LOCATION:${escapeText(item.location)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
};

const getGoogleCalendarUrl = (item: CalendarItem): string => {
  const compactDate = (d: string) => d.replace(/-/g, '');
  let dates = '';
  if (item.allDay || !item.startTime) {
    const endPlusOne = parseDateKey(item.endDate || item.startDate);
    endPlusOne.setDate(endPlusOne.getDate() + 1);
    dates = `${compactDate(item.startDate)}/${compactDate(toDateKey(endPlusOne))}`;
  } else {
    const sTime = (item.startTime || '09:00').replace(':', '') + '00';
    const eTime = (item.endTime || item.startTime || '10:00').replace(':', '') + '00';
    dates = `${compactDate(item.startDate)}T${sTime}/${compactDate(item.endDate || item.startDate)}T${eTime}`;
  }
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: item.title,
    dates,
    details: item.notes || '',
    location: item.location || '',
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

export const TeamBoardView: React.FC<TeamBoardViewProps> = ({
  items,
  users,
  bookings = [],
  fare2Leaders = {},
  currentUser,
  teamRequests = [],
  onSaveItem,
  onDeleteItem,
  onMoveItemStatus,
  onFare2LeaderChange,
  onUserTeamsChange,
  onOpenBooking,
  onOpenSourcing,
  onOpenMarketing,
  onSubmitTeamRequest,
  onApproveTeamRequest,
  onRejectTeamRequest,
  onShowToast,
}) => {
  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const isAdmin = isUserAdmin(currentUser);
  const fullAccessAdmin = isFullAccessAdmin(currentUser, users);
  const myTeams = useMemo(() => getUserAssignedTeams(currentUser), [currentUser]);

  const scopedItems = useMemo(
    () => items.filter((it) => canUserSeeCalendarItem(currentUser, it, users)),
    [items, currentUser, users]
  );

  const visibleStoreTeams = useMemo(
    () => (fullAccessAdmin ? STORE_TEAMS : STORE_TEAMS.filter((t) => myTeams.includes(t.id))),
    [fullAccessAdmin, myTeams]
  );

  // Top Workspace Tabs: 'board' vs 'people'
  const [activeTab, setActiveTab] = useState<'board' | 'people'>('board');
  const viewRootRef = useRef<HTMLDivElement | null>(null);
  const skipScrollResetRef = useRef(true);

  // Switching view inside the same page keeps the old scroll offset, so a tap on "View board"
  // from further down the people/chart view could land halfway down the board. Put the page back
  // at the top once the board has rendered (sticky header included).
  useEffect(() => {
    if (skipScrollResetRef.current) {
      skipScrollResetRef.current = false;
      return;
    }
    if (activeTab !== 'board') return;
    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      let node: HTMLElement | null = viewRootRef.current?.parentElement ?? null;
      while (node) {
        if (node.scrollHeight > node.clientHeight + 4) node.scrollTop = 0;
        node = node.parentElement;
      }
    };
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(resetScroll);
    });
    return () => cancelAnimationFrame(raf);
  }, [activeTab]);

  // Board filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTeam, setFilterTeam] = useState<StoreTeamId | 'all'>('all');
  const [filterFare2, setFilterFare2] = useState<string>('all');
  const [isHoveringScoutFera2, setIsHoveringScoutFera2] = useState(false);
  const scoutHoverTimeoutRef = useRef<number | null>(null);
  const openScoutFera2Hover = () => {
    if (scoutHoverTimeoutRef.current !== null) {
      window.clearTimeout(scoutHoverTimeoutRef.current);
      scoutHoverTimeoutRef.current = null;
    }
    setIsHoveringScoutFera2(true);
  };
  const closeScoutFera2HoverDelayed = () => {
    if (scoutHoverTimeoutRef.current !== null) {
      window.clearTimeout(scoutHoverTimeoutRef.current);
    }
    scoutHoverTimeoutRef.current = window.setTimeout(() => {
      setIsHoveringScoutFera2(false);
      scoutHoverTimeoutRef.current = null;
    }, 180);
  };
  const [filterType, setFilterType] = useState<'all' | CalendarItemType>('all');
  const [filterMemberName, setFilterMemberName] = useState<string>('all');
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<BoardColumnStatus | null>(null);

  // People & Teams tab state
  const [peopleSubView, setPeopleSubView] = useState<'by-team' | 'chart' | 'all-people'>('by-team');
  // Teams expanded to show every member inside the chart view
  const [expandedChartTeams, setExpandedChartTeams] = useState<StoreTeamId[]>([]);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [peopleFilter, setPeopleFilter] = useState<'all' | 'multi-team' | 'idle' | 'no-team'>('all');

  // Modals: Detail, Edit Confirm, Delete Confirm, Stage Confirm, Member Profile & Form
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const [pendingEditItem, setPendingEditItem] = useState<CalendarItem | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<CalendarItem | null>(null);
  const [pendingStageMove, setPendingStageMove] = useState<{
    item: CalendarItem;
    nextStatus: BoardColumnStatus;
  } | null>(null);
  const [pendingMemberChange, setPendingMemberChange] = useState<
    | {
        kind: 'add-team';
        user: User;
        team: StoreTeamMeta;
        existingTeams: StoreTeamMeta[];
      }
    | {
        kind: 'remove-team';
        user: User;
        team: StoreTeamMeta;
        remainingTeams: StoreTeamMeta[];
      }
    | {
        kind: 'toggle-fare2';
        user: User;
        fare2Id: string;
        adding: boolean;
        existingFare2Ids: string[];
      }
    | {
        kind: 'set-fare2-leader';
        fare2Id: string;
        newUser: User | null;
        previousLeaderName: string | null;
      }
    | null
  >(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CalendarItem | null>(null);

  // Form fields
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<CalendarItemType>('task');
  const [formBoardStatus, setFormBoardStatus] = useState<BoardColumnStatus>('upcoming');
  const [formStartDate, setFormStartDate] = useState(todayKey);
  const [formEndDate, setFormEndDate] = useState(todayKey);
  const [formAllDay, setFormAllDay] = useState(false);
  const [formStartTime, setFormStartTime] = useState('10:00');
  const [formEndTime, setFormEndTime] = useState('12:00');
  const [formTeams, setFormTeams] = useState<StoreTeamId[]>(['purchases']);
  const [formIsAllTeams, setFormIsAllTeams] = useState(false);
  const [formAssignedToId, setFormAssignedToId] = useState('');
  const [formAssignedToName, setFormAssignedToName] = useState('');
  const [formTroop, setFormTroop] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Active non-leader team members
  const activeMembers = useMemo(
    () =>
      users
        .filter((u) => u.status === 'active' && u.role !== 'leader')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );

  // Determine each item's effective column ('upcoming' | 'in_progress' | 'done')
  const getItemColumn = (item: CalendarItem): BoardColumnStatus => {
    if (item.completed || item.boardStatus === 'done') return 'done';
    if (item.boardStatus === 'in_progress') return 'in_progress';
    if (item.boardStatus === 'upcoming') return 'upcoming';
    if (item.startDate <= todayKey && (item.endDate || item.startDate) >= todayKey) {
      return 'in_progress';
    }
    return 'upcoming';
  };

  // Filtered board items (from team-scoped items)
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedItems
      .filter((item) => {
        if (filterTeam !== 'all') {
          const { isAllTeams, teams } = getCalendarItemTeams(item);
          if (!isAllTeams && !teams.includes(filterTeam)) return false;
        }
        if (filterFare2 !== 'all') {
          if ((item.troopGroup || '').trim().toLowerCase() !== filterFare2.toLowerCase()) {
            return false;
          }
        }
        if (filterType !== 'all' && item.itemType !== filterType) return false;
        if (filterMemberName !== 'all') {
          const itemAssignee = (item.assignedToName || '').trim().toLowerCase();
          if (itemAssignee !== filterMemberName.toLowerCase()) return false;
        }
        if (q) {
          const { isAllTeams, teamMetas } = getItemTeamsDisplay(item);
          const fare2Meta = getScoutFare2Meta(item.troopGroup);
          const matchedAssignee = activeMembers.find(
            (u) =>
              (item.assignedToId && u.id === item.assignedToId) ||
              (item.assignedToName &&
                u.name.trim().toLowerCase() === item.assignedToName.trim().toLowerCase())
          );
          const teamsText = isAllTeams
            ? 'all teams'
            : teamMetas.map((tm) => `${tm.label} ${tm.shortLabel}`).join(' ');
          const hay = `${item.title} ${item.itemType} ${item.notes || ''} ${item.location || ''} ${item.troopGroup || ''} ${fare2Meta?.audience || ''} ${teamsText} ${item.assignedToName || ''} ${matchedAssignee?.name || ''} ${matchedAssignee?.email || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [scopedItems, filterTeam, filterFare2, filterType, filterMemberName, searchQuery, activeMembers]);

  const itemsByColumn = useMemo(() => {
    const grouped: Record<BoardColumnStatus, CalendarItem[]> = {
      upcoming: [],
      in_progress: [],
      done: [],
    };
    filteredItems.forEach((item) => {
      grouped[getItemColumn(item)].push(item);
    });
    return grouped;
  }, [filteredItems, todayKey]);

  const detailItem = useMemo(
    () => scopedItems.find((i) => i.id === detailItemId) || null,
    [scopedItems, detailItemId]
  );

  // Build effective teams per user (saved in Supabase profile OR inferred from assigned items/fare2 leaders)
  const effectiveUserTeams = useMemo(() => {
    const map = new Map<string, Set<StoreTeamId>>();
    activeMembers.forEach((u) => {
      const saved = Array.isArray(u.assignedTeams) ? u.assignedTeams : [];
      map.set(u.id, new Set(saved));
    });
    Object.values(fare2Leaders).forEach((leader) => {
      if (leader?.userId && map.has(leader.userId)) {
        map.get(leader.userId)?.add('troops');
      }
    });
    items.forEach((it) => {
      const { teams } = getCalendarItemTeams(it);
      if (teams.length === 0) return;
      const matched = activeMembers.find(
        (u) =>
          (it.assignedToId && u.id === it.assignedToId) ||
          (it.assignedToName &&
            u.name.trim().toLowerCase() === it.assignedToName.trim().toLowerCase())
      );
      if (matched) {
        teams.forEach((tid) => map.get(matched.id)?.add(tid));
      }
    });
    return map;
  }, [activeMembers, fare2Leaders, items]);

  // Visible people: Full-Access Admin sees everyone; Team-scoped users ONLY see members sharing >= 1 of their own teams
  const visibleMembers = useMemo(() => {
    if (fullAccessAdmin) return activeMembers;
    if (myTeams.length === 0) return activeMembers.filter((u) => u.id === currentUser.id);
    const mySet = new Set(myTeams);
    return activeMembers.filter((u) => {
      if (u.id === currentUser.id) return true;
      const uTeams = effectiveUserTeams.get(u.id);
      if (!uTeams || uTeams.size === 0) return false;
      return Array.from(uTeams).some((tid) => mySet.has(tid));
    });
  }, [fullAccessAdmin, activeMembers, myTeams, currentUser.id, effectiveUserTeams]);

  // Pin Team Admins first (golden cards), then alphabetical
  const sortPinnedAdminsFirst = (list: User[]): User[] =>
    [...list].sort((a, b) => {
      const aAdmin = isUserAdmin(a) ? 1 : 0;
      const bAdmin = isUserAdmin(b) ? 1 : 0;
      if (aAdmin !== bAdmin) return bAdmin - aAdmin;
      const aFull = isFullAccessAdmin(a, users) ? 1 : 0;
      const bFull = isFullAccessAdmin(b, users) ? 1 : 0;
      if (aFull !== bFull) return bFull - aFull;
      return a.name.localeCompare(b.name);
    });

  // Build effective Scout Fare2 assignments per user (saved in Supabase profile OR leader assignment)
  const effectiveUserFare2 = useMemo(() => {
    const map = new Map<string, Set<string>>();
    activeMembers.forEach((u) => {
      const saved = Array.isArray(u.assignedFare2) ? u.assignedFare2 : [];
      map.set(u.id, new Set(saved));
    });
    Object.entries(fare2Leaders).forEach(([fare2Id, leader]) => {
      if (leader?.userId && map.has(leader.userId)) {
        map.get(leader.userId)?.add(fare2Id);
      }
    });
    return map;
  }, [activeMembers, fare2Leaders]);

  const toggleUserTeam = (userId: string, teamId: StoreTeamId) => {
    const targetUser = activeMembers.find((m) => m.id === userId);
    const currentTeams = new Set(
      targetUser?.assignedTeams ?? Array.from(effectiveUserTeams.get(userId) || [])
    );
    const wasRemoved = currentTeams.has(teamId);
    if (wasRemoved) {
      currentTeams.delete(teamId);
    } else {
      currentTeams.add(teamId);
    }
    const nextTeamsList = Array.from(currentTeams);

    let nextFare2List = Array.from(effectiveUserFare2.get(userId) || []);
    if (teamId === 'troops' && wasRemoved) {
      nextFare2List = [];
    }

    onUserTeamsChange?.(userId, nextTeamsList, nextFare2List);
  };

  const assignUserToTeam = (userId: string, teamId: StoreTeamId) => {
    const targetUser = activeMembers.find((m) => m.id === userId);
    const currentTeams = new Set(
      targetUser?.assignedTeams ?? Array.from(effectiveUserTeams.get(userId) || [])
    );
    currentTeams.add(teamId);
    const nextTeamsList = Array.from(currentTeams);

    const nextFare2List = Array.from(effectiveUserFare2.get(userId) || []);
    onUserTeamsChange?.(userId, nextTeamsList, nextFare2List);

    const t = getTeamMeta(teamId);
    if (targetUser && t) {
      onShowToast?.(`Assigned ${targetUser.name} to ${t.label}.`);
    }
  };

  const requestAddUserToTeam = (userId: string, teamId: StoreTeamId) => {
    if (!isAdmin) return;
    const user = activeMembers.find((m) => m.id === userId);
    const team = getTeamMeta(teamId);
    if (!user || !team) return;
    const currentSet = effectiveUserTeams.get(userId) || new Set<StoreTeamId>();
    if (currentSet.has(teamId)) return;
    const existingTeams = Array.from(currentSet)
      .map((tid) => getTeamMeta(tid))
      .filter((t): t is StoreTeamMeta => Boolean(t));
    setPendingMemberChange({ kind: 'add-team', user, team, existingTeams });
  };

  const requestRemoveUserFromTeam = (userId: string, teamId: StoreTeamId) => {
    if (!isAdmin) return;
    const user = activeMembers.find((m) => m.id === userId);
    const team = getTeamMeta(teamId);
    if (!user || !team) return;
    const currentSet = effectiveUserTeams.get(userId) || new Set<StoreTeamId>();
    if (!currentSet.has(teamId)) return;
    const remainingTeams = Array.from(currentSet)
      .filter((tid) => tid !== teamId)
      .map((tid) => getTeamMeta(tid))
      .filter((t): t is StoreTeamMeta => Boolean(t));
    setPendingMemberChange({ kind: 'remove-team', user, team, remainingTeams });
  };

  const requestToggleUserFare2 = (userId: string, fare2Id: string) => {
    if (!isAdmin) return;
    const user = activeMembers.find((m) => m.id === userId);
    if (!user) return;
    const currentFare2 = Array.from(
      new Set(user.assignedFare2 ?? Array.from(effectiveUserFare2.get(userId) || []))
    );
    const adding = !currentFare2.includes(fare2Id);
    const existingFare2Ids = currentFare2.filter((id) => id !== fare2Id);
    setPendingMemberChange({
      kind: 'toggle-fare2',
      user,
      fare2Id,
      adding,
      existingFare2Ids,
    });
  };

  const requestSetFare2Leader = (fare2Id: string, userId: string) => {
    if (!isAdmin) return;
    const currentLeader = fare2Leaders[fare2Id];
    if ((currentLeader?.userId || '') === userId) return;
    const newUser = activeMembers.find((m) => m.id === userId) || null;
    setPendingMemberChange({
      kind: 'set-fare2-leader',
      fare2Id,
      newUser,
      previousLeaderName: currentLeader?.userName || null,
    });
  };

  const toggleUserFare2 = (userId: string, fare2Id: string) => {
    const targetUser = activeMembers.find((m) => m.id === userId);
    const currentFare2 = new Set(
      targetUser?.assignedFare2 ?? Array.from(effectiveUserFare2.get(userId) || [])
    );
    const adding = !currentFare2.has(fare2Id);
    if (adding) {
      currentFare2.add(fare2Id);
    } else {
      currentFare2.delete(fare2Id);
    }
    const nextFare2List = Array.from(currentFare2);

    // Ensure user is in Scout Fera2 team when adding a Fare2
    const currentTeams = new Set(
      targetUser?.assignedTeams ?? Array.from(effectiveUserTeams.get(userId) || [])
    );
    if (adding) {
      currentTeams.add('troops');
    }
    const nextTeamsList = Array.from(currentTeams);

    onUserTeamsChange?.(userId, nextTeamsList, nextFare2List);

    const fm = getScoutFare2Meta(fare2Id);
    if (targetUser && fm) {
      onShowToast?.(
        adding
          ? `Assigned ${targetUser.name} to Scout Fera2 → ${fm.label}.`
          : `Removed ${fm.label} from ${targetUser.name}.`
      );
    }
  };

  const handleSetFare2Leader = (fare2Id: string, userId: string) => {
    const user = activeMembers.find((m) => m.id === userId) || null;
    let assignment: Fare2LeaderAssignment | null = null;

    if (user) {
      assignment = { userId: user.id, userName: user.name };
      // Ensure this leader is also linked inside Scout Fera2 team AND assigned to this Fare2
      const currentTeams = new Set(
        user.assignedTeams ?? Array.from(effectiveUserTeams.get(user.id) || [])
      );
      currentTeams.add('troops');
      const nextTeamsList = Array.from(currentTeams);

      const currentF2 = new Set(
        user.assignedFare2 ?? Array.from(effectiveUserFare2.get(user.id) || [])
      );
      currentF2.add(fare2Id);
      const nextF2List = Array.from(currentF2);

      onUserTeamsChange?.(user.id, nextTeamsList, nextF2List);
    }

    onFare2LeaderChange?.(fare2Id, assignment);

    const fMeta = getScoutFare2Meta(fare2Id);
    if (user && fMeta) {
      onShowToast?.(
        `Assigned ${user.name} as responsible for ${fMeta.label} under Scout Fera2.`
      );
    } else if (fMeta) {
      onShowToast?.(`Cleared responsible leader for ${fMeta.label}.`);
    }
  };

  // Open Create Card modal for a specific column
  const openCreateCardModal = (
    targetCol: BoardColumnStatus = 'upcoming',
    presetTeam?: StoreTeamId,
    presetAssignee?: User
  ) => {
    const defaultTeam =
      presetTeam ||
      (filterTeam !== 'all' ? filterTeam : undefined) ||
      (!fullAccessAdmin && myTeams.length > 0 ? myTeams[0] : 'purchases');
    setEditingItem(null);
    setFormTitle('');
    setFormType('task');
    setFormBoardStatus(targetCol);
    setFormStartDate(todayKey);
    setFormEndDate(todayKey);
    setFormAllDay(false);
    setFormStartTime('10:00');
    setFormEndTime('12:00');
    setFormTeams([defaultTeam]);
    setFormIsAllTeams(false);
    setFormAssignedToId(presetAssignee?.id || '');
    setFormAssignedToName(presetAssignee?.name || '');
    setFormTroop('');
    setFormLocation('');
    setFormNotes('');
    setFormError('');
    setIsFormOpen(true);
  };

  const requestEditCard = (item: CalendarItem) => {
    if (getItemColumn(item) === 'done') {
      onShowToast?.('Completed (Done) cards cannot be edited.');
      return;
    }
    setPendingEditItem(item);
  };

  const requestDeleteCard = (item: CalendarItem) => {
    if (getItemColumn(item) === 'in_progress') {
      onShowToast?.('In Progress cards cannot be deleted. Move to Done first.');
      return;
    }
    setPendingDeleteItem(item);
  };

  const openEditCardModal = (item: CalendarItem) => {
    if (getItemColumn(item) === 'done') return;
    const { isAllTeams, teams } = getCalendarItemTeams(item);
    setEditingItem(item);
    setFormTitle(item.title);
    setFormType(item.itemType);
    setFormBoardStatus(getItemColumn(item));
    setFormStartDate(item.startDate);
    setFormEndDate(item.endDate || item.startDate);
    setFormAllDay(item.allDay);
    setFormStartTime(item.startTime || '10:00');
    setFormEndTime(item.endTime || '12:00');
    setFormTeams(teams);
    setFormIsAllTeams(isAllTeams);
    setFormAssignedToId(item.assignedToId || '');
    setFormAssignedToName(item.assignedToName || '');
    setFormTroop(item.troopGroup || '');
    setFormLocation(item.location || '');
    setFormNotes(item.notes || '');
    setFormError('');
    setDetailItemId(null);
    setIsFormOpen(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!formTitle.trim()) {
      setFormError('Please enter a card title.');
      return;
    }
    if (!formStartDate) {
      setFormError('Please choose a date.');
      return;
    }
    const effectiveEndDate = formEndDate && formEndDate >= formStartDate ? formEndDate : formStartDate;
    const nowIso = new Date().toISOString();

    const matchedUser = activeMembers.find(
      (u) =>
        u.id === formAssignedToId ||
        (formAssignedToName.trim() &&
          u.name.trim().toLowerCase() === formAssignedToName.trim().toLowerCase())
    );

    const effectiveTeams = formIsAllTeams ? [] : Array.from(new Set(formTeams));
    const saved: CalendarItem = {
      id: editingItem ? editingItem.id : `cal_${Date.now()}`,
      title: formTitle.trim(),
      itemType: formType,
      startDate: formStartDate,
      endDate: effectiveEndDate,
      startTime: formAllDay ? undefined : formStartTime || '10:00',
      endTime: formAllDay ? undefined : formEndTime || '12:00',
      allDay: formAllDay,
      completed: formBoardStatus === 'done',
      boardStatus: formBoardStatus,
      team: formIsAllTeams ? undefined : effectiveTeams[0] || undefined,
      teams: formIsAllTeams ? undefined : effectiveTeams.length > 0 ? effectiveTeams : undefined,
      isAllTeams: formIsAllTeams,
      assignedToId: matchedUser?.id || formAssignedToId || undefined,
      assignedToName: matchedUser?.name || formAssignedToName.trim() || undefined,
      troopGroup: formTroop || undefined,
      location: formLocation.trim() || undefined,
      notes: formNotes.trim() || undefined,
      createdById: editingItem ? editingItem.createdById : currentUser.id,
      createdByName: editingItem ? editingItem.createdByName : currentUser.name,
      createdAt: editingItem ? editingItem.createdAt : nowIso,
      updatedAt: nowIso,
    };

    if (!isAdmin && onSubmitTeamRequest) {
      const teamLabel = formIsAllTeams
        ? 'All Teams'
        : effectiveTeams.map((id) => getTeamMeta(id)?.shortLabel || id).join(', ') || 'General';
      onSubmitTeamRequest({
        teamScope: effectiveTeams[0] || myTeams[0] || 'calendar',
        entityType: 'calendar_item',
        actionType: editingItem ? 'update' : 'create',
        title: `${editingItem ? 'Edit' : 'Add'} Board Card: ${saved.title}`,
        summary: `Column: ${saved.boardStatus} · Teams: ${teamLabel}${saved.assignedToName ? ` · Assigned: ${saved.assignedToName}` : ''}`,
        payload: { item: saved },
        targetId: saved.id,
      });
      setIsFormOpen(false);
      onShowToast?.('Board card request submitted to Team Admin for approval.');
      return;
    }

    onSaveItem(saved);
    setIsFormOpen(false);
  };

  const handleDownloadIcs = (item: CalendarItem) => {
    const ics = buildIcsContent(item);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${item.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.ics`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onShowToast?.('Calendar file downloaded (.ics).');
  };

  // Request confirmation before changing board stage (Upcoming -> In Progress -> Done)
  const requestStageMove = (item: CalendarItem, nextStatus: BoardColumnStatus) => {
    if (getItemColumn(item) === nextStatus) return;
    setPendingStageMove({ item, nextStatus });
  };

  // Drag & drop handlers
  const handleDropOnColumn = (targetCol: BoardColumnStatus) => {
    setDragOverCol(null);
    if (!draggedItemId) return;
    const item = scopedItems.find((i) => i.id === draggedItemId);
    setDraggedItemId(null);
    if (!item) return;
    requestStageMove(item, targetCol);
  };

  const selectedMember = useMemo(
    () => visibleMembers.find((m) => m.id === selectedMemberId) || null,
    [visibleMembers, selectedMemberId]
  );

  const selectedMemberEvents = useMemo(() => {
    if (!selectedMember) return { current: [] as CalendarItem[], past: [] as CalendarItem[] };
    const nameLower = selectedMember.name.trim().toLowerCase();
    const assigned = scopedItems
      .filter(
        (it) =>
          (it.assignedToId && it.assignedToId === selectedMember.id) ||
          (it.assignedToName && it.assignedToName.trim().toLowerCase() === nameLower)
      )
      .sort((a, b) => b.startDate.localeCompare(a.startDate));

    const current: CalendarItem[] = [];
    const past: CalendarItem[] = [];
    assigned.forEach((it) => {
      const col = getItemColumn(it);
      const isPastDate = (it.endDate || it.startDate) < todayKey;
      if (col === 'done' || isPastDate) {
        past.push(it);
      } else {
        current.push(it);
      }
    });
    return { current, past };
  }, [selectedMember, scopedItems, todayKey]);

  // Helper to get per-user stats across events, tasks, and assigned bookings
  const getUserBookings = (user: User) => {
    const nameLower = user.name.trim().toLowerCase();
    return bookings.filter(
      (b) =>
        (b.depositPaid || b.status !== 'pending') && // unpaid orders do not count for teams
        ((b.assignedToId && b.assignedToId === user.id) ||
          (b.assignedToName && b.assignedToName.trim().toLowerCase() === nameLower))
    );
  };

  const getUserStats = (user: User, teamFilter?: StoreTeamId) => {
    const nameLower = user.name.trim().toLowerCase();
    const userItems = scopedItems.filter((it) => {
      if (teamFilter) {
        const { isAllTeams, teams } = getCalendarItemTeams(it);
        if (!isAllTeams && !teams.includes(teamFilter)) return false;
      }
      return (
        (it.assignedToId && it.assignedToId === user.id) ||
        (it.assignedToName && it.assignedToName.trim().toLowerCase() === nameLower)
      );
    });
    const upcoming = userItems.filter((i) => getItemColumn(i) === 'upcoming').length;
    const inProgress = userItems.filter((i) => getItemColumn(i) === 'in_progress').length;
    const done = userItems.filter((i) => getItemColumn(i) === 'done').length;
    const activeItems = userItems.filter((i) => getItemColumn(i) !== 'done');
    const activeEventsCount = activeItems.filter((i) => i.itemType === 'event').length;
    const activeTasksCount = activeItems.filter((i) => i.itemType === 'task').length;
    const activeBookingsCount = teamFilter
      ? 0
      : getUserBookings(user).filter((b) => b.status !== 'done').length;

    return {
      total: userItems.length,
      upcoming,
      inProgress,
      done,
      activeCount: upcoming + inProgress,
      activeEventsCount,
      activeTasksCount,
      activeBookingsCount,
      items: userItems,
    };
  };

  const unassignedAccounts = useMemo(
    () =>
      visibleMembers.filter(
        (u) => !isFullAccessAdmin(u, users) && (effectiveUserTeams.get(u.id)?.size || 0) === 0
      ),
    [visibleMembers, effectiveUserTeams, users]
  );

  const multiTeamAccounts = useMemo(
    () => visibleMembers.filter((u) => (effectiveUserTeams.get(u.id)?.size || 0) >= 2),
    [visibleMembers, effectiveUserTeams]
  );

  const idleAccounts = useMemo(
    () =>
      visibleMembers.filter((u) => {
        const st = getUserStats(u);
        return st.activeCount === 0 && st.activeBookingsCount === 0;
      }),
    [visibleMembers, scopedItems, bookings, todayKey]
  );

  const doesMemberMatchPeopleFilter = (member: User): boolean => {
    if (peopleFilter === 'multi-team') {
      return (effectiveUserTeams.get(member.id)?.size || 0) >= 2;
    }
    if (peopleFilter === 'idle') {
      const st = getUserStats(member);
      return st.activeCount === 0 && st.activeBookingsCount === 0;
    }
    if (peopleFilter === 'no-team') {
      return !isFullAccessAdmin(member, users) && (effectiveUserTeams.get(member.id)?.size || 0) === 0;
    }
    return true;
  };

  const doesItemMatchQuery = (item: CalendarItem, qLower: string): boolean => {
    const { isAllTeams, teamMetas } = getItemTeamsDisplay(item);
    const fm = getScoutFare2Meta(item.troopGroup);
    const teamsText = isAllTeams ? 'all teams' : teamMetas.map((tm) => `${tm.label} ${tm.shortLabel}`).join(' ');
    const hay = `${item.title} ${item.itemType} ${item.notes || ''} ${item.location || ''} ${item.troopGroup || ''} ${fm?.audience || ''} ${teamsText} ${item.assignedToName || ''}`.toLowerCase();
    return hay.includes(qLower);
  };

  const doesMemberMatchQuery = (member: User, qLower: string): boolean => {
    if (
      member.name.toLowerCase().includes(qLower) ||
      (member.email || '').toLowerCase().includes(qLower) ||
      (member.username || '').toLowerCase().includes(qLower) ||
      (member.phone || '').toLowerCase().includes(qLower)
    ) {
      return true;
    }
    const teams = Array.from(effectiveUserTeams.get(member.id) || new Set<StoreTeamId>());
    if (
      teams.some((tid) => {
        const tm = getTeamMeta(tid);
        return tm ? tm.label.toLowerCase().includes(qLower) || tm.shortLabel.toLowerCase().includes(qLower) : false;
      })
    ) {
      return true;
    }
    const fare2s = Array.from(effectiveUserFare2.get(member.id) || new Set<string>());
    if (
      fare2s.some((fid) => {
        const fm = getScoutFare2Meta(fid);
        return (
          fid.toLowerCase().includes(qLower) ||
          (fm ? `${fm.label} ${fm.audience}`.toLowerCase().includes(qLower) : false)
        );
      })
    ) {
      return true;
    }
    const memberNameLower = member.name.trim().toLowerCase();
    return scopedItems.some((it) => {
      const isAssigned =
        (it.assignedToId && it.assignedToId === member.id) ||
        (it.assignedToName && it.assignedToName.trim().toLowerCase() === memberNameLower);
      return isAssigned && doesItemMatchQuery(it, qLower);
    });
  };

  const filteredPeople = useMemo(() => {
    const q = peopleSearch.trim().toLowerCase();
    const list = visibleMembers.filter((u) => {
      if (!doesMemberMatchPeopleFilter(u)) return false;
      if (!q) return true;
      return doesMemberMatchQuery(u, q);
    });
    return sortPinnedAdminsFirst(list);
  }, [visibleMembers, peopleSearch, peopleFilter, effectiveUserTeams, effectiveUserFare2, scopedItems, bookings, todayKey]);

  return (
    <div ref={viewRootRef} className="space-y-5">
      {/* Top Project Management / Team Board Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Kanban className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Team Board &amp; People
              </h1>
              <p className="text-xs text-slate-500">
                {fullAccessAdmin
                  ? 'Synced directly with Calendar Events & Tasks across all 6 Store Teams'
                  : 'Scoped to your Store Team(s) and All-Teams shared tasks & events'}
              </p>
            </div>

            {/* Two Primary Workspace Tabs: Board | People & Teams */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 ml-0 sm:ml-2">
              <button
                type="button"
                onClick={() => setActiveTab('board')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all min-h-[38px] ${
                  activeTab === 'board'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Kanban className="w-3.5 h-3.5 text-blue-600" />
                <span>Board</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  ({scopedItems.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('people')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all min-h-[38px] ${
                  activeTab === 'people'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>People &amp; Teams</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  ({visibleMembers.length})
                </span>
              </button>
            </div>
          </div>

          {/* Right side: Member Avatar Stack + Add Card CTA */}
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
            {activeTab === 'board' && visibleMembers.length > 0 && (
              <div className="flex items-center gap-1.5">
                <div className="flex items-center -space-x-2">
                  {sortPinnedAdminsFirst(visibleMembers).slice(0, 7).map((member) => {
                    const isSelected =
                      filterMemberName.toLowerCase() === member.name.trim().toLowerCase();
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() =>
                          setFilterMemberName(isSelected ? 'all' : member.name)
                        }
                        title={`Filter cards for ${member.name}`}
                        className={`w-8 h-8 rounded-full overflow-hidden text-white text-[11px] font-black flex items-center justify-center border-2 transition-transform hover:scale-110 hover:z-10 ${
                          isSelected
                            ? 'border-slate-900 ring-2 ring-blue-500 z-10 scale-110'
                            : isUserAdmin(member)
                            ? 'border-amber-400 ring-1 ring-amber-300'
                            : 'border-white'
                        }`}
                        style={{
                          backgroundColor: getAvatarColor(member.name, member.avatarColor),
                        }}
                      >
                        {member.avatarUrl ? <img src={member.avatarUrl} alt="" className="w-full h-full object-cover" /> : getInitials(member.name)}
                      </button>
                    );
                  })}
                </div>
                {filterMemberName !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setFilterMemberName('all')}
                    className="ml-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 flex items-center gap-1"
                  >
                    <span>{filterMemberName}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => openCreateCardModal('upcoming')}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>{isAdmin ? 'Add Card' : 'Request Card'}</span>
            </button>
          </div>
        </div>

        {/* Filter Bar for TAB 1: BOARD */}
        {activeTab === 'board' && (
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tasks, events, account names, or branch..."
                  className="w-full pl-9 pr-8 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-blue-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                  {(['all', 'task', 'event'] as const).map((tp) => (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => setFilterType(tp)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-colors ${
                        filterType === tp
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tp === 'all' ? 'All' : tp === 'task' ? 'Tasks' : 'Events'}
                    </button>
                  ))}
                </div>

                {(filterTeam !== 'all' ||
                  filterFare2 !== 'all' ||
                  filterType !== 'all' ||
                  filterMemberName !== 'all' ||
                  searchQuery.trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterTeam('all');
                      setFilterFare2('all');
                      setFilterType('all');
                      setFilterMemberName('all');
                      setSearchQuery('');
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            </div>

            {/* Team-Scoped Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              <button
                type="button"
                onClick={() => {
                  setFilterTeam('all');
                  setFilterFare2('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 transition-colors ${
                  filterTeam === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {fullAccessAdmin ? 'All Teams' : 'My Team Board'}
              </button>
              {visibleStoreTeams.map((team) => {
                const isSelected = filterTeam === team.id;
                const isScoutFera2Team = team.id === 'troops';
                return (
                  <button
                    key={team.id}
                    type="button"
                    onMouseEnter={isScoutFera2Team ? openScoutFera2Hover : undefined}
                    onMouseLeave={isScoutFera2Team ? closeScoutFera2HoverDelayed : undefined}
                    onClick={() => {
                      const nextTeam = isSelected ? 'all' : team.id;
                      setFilterTeam(nextTeam);
                      if (nextTeam !== 'troops') setFilterFare2('all');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                      isSelected ? team.activeButtonClass : team.chipClass
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isSelected ? 'bg-white' : team.dotClass
                      }`}
                    />
                    <span>{team.shortLabel}</span>
                    {isScoutFera2Team && (
                      <span className="text-[10px] opacity-75 ml-0.5">
                        {filterTeam === 'troops' || filterFare2 !== 'all' || isHoveringScoutFera2
                          ? '▴'
                          : '▾'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 6 Color-Coded Scout Fera2 Sub-Team Filter Bar (shown only when hovering or selecting Scout Fera2) */}
            {(filterTeam === 'troops' || filterFare2 !== 'all' || isHoveringScoutFera2) && (
              <div
                onMouseEnter={openScoutFera2Hover}
                onMouseLeave={closeScoutFera2HoverDelayed}
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none pt-1.5 border-t border-slate-100 animate-in fade-in duration-150"
              >
                <span className="text-[11px] font-bold text-emerald-700 whitespace-nowrap shrink-0 mr-1">
                  Scout Fera2:
                </span>
                {SCOUT_FERA2_LIST.map((f) => {
                  const isSelected = filterFare2.toLowerCase() === f.id.toLowerCase();
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        if (isSelected) {
                          setFilterFare2('all');
                        } else {
                          setFilterTeam('troops');
                          setFilterFare2(f.id);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                        isSelected ? f.activeButtonClass : f.chipClass
                      }`}
                      title={f.label}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isSelected ? 'bg-white' : f.dotClass
                        }`}
                      />
                      <span>{f.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Staff Requests / Admin Approval Queue */}
      {onApproveTeamRequest && onRejectTeamRequest && (
        <TeamRequestsPanel
          currentUser={currentUser}
          users={users}
          teamScopes={fullAccessAdmin ? VALID_STORE_TEAM_IDS : myTeams.length > 0 ? myTeams : ['calendar']}
          requests={teamRequests}
          onApproveRequest={onApproveTeamRequest}
          onRejectRequest={onRejectTeamRequest}
          title="Team Board Change Requests"
        />
      )}

      {/* ================================================================
          TAB 1: TRELLO / KANBAN BOARD (Upcoming | In Progress | Done)
      ================================================================ */}
      {activeTab === 'board' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {BOARD_COLUMNS.map((col, colIndex) => {
            const colItems = itemsByColumn[col.id];
            const isOver = dragOverCol === col.id;

            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverCol !== col.id) setDragOverCol(col.id);
                }}
                onDragLeave={() => {
                  if (dragOverCol === col.id) setDragOverCol(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnColumn(col.id);
                }}
                className={`rounded-2xl p-3.5 border transition-colors flex flex-col gap-3 min-h-[260px] ${
                  isOver
                    ? 'bg-blue-50/70 border-blue-400'
                    : 'bg-slate-100/90 border-slate-200/90'
                }`}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <h2 className={`text-sm font-black tracking-tight ${col.headerAccent}`}>
                      {col.title}
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-xs font-mono tabular-nums font-bold text-slate-700">
                      {colItems.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCreateCardModal(col.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white/80 transition-colors"
                    title={`Add card to ${col.title}`}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Cards List */}
                <div className="space-y-2.5 flex-1">
                  {colItems.length === 0 ? (
                    <div className="py-8 px-3 rounded-xl border border-dashed border-slate-300 bg-white/50 text-center text-xs text-slate-500">
                      {col.emptyText}
                    </div>
                  ) : (
                    colItems.map((item) => {
                      const { isAllTeams, teamMetas } = getItemTeamsDisplay(item);
                      const isOverdue = col.id !== 'done' && (item.endDate || item.startDate) < todayKey;
                      const matchedUser = activeMembers.find(
                        (u) =>
                          (item.assignedToId && u.id === item.assignedToId) ||
                          (item.assignedToName &&
                            u.name.trim().toLowerCase() ===
                              item.assignedToName.trim().toLowerCase())
                      );
                      const assigneeLabel = item.assignedToName || matchedUser?.name;
                      const dateBadgeClass =
                        col.id === 'done' || col.id === 'in_progress'
                          ? 'bg-emerald-600 text-white'
                          : isOverdue
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 text-slate-700 border border-slate-200';

                      return (
                        <div
                          key={item.id}
                          draggable
                          onDragStart={() => setDraggedItemId(item.id)}
                          onDragEnd={() => {
                            setDraggedItemId(null);
                            setDragOverCol(null);
                          }}
                          onClick={() => setDetailItemId(item.id)}
                          className="bg-white rounded-xl border border-slate-200/95 p-3.5 shadow-2xs hover:border-slate-300 hover:shadow-xs transition-all cursor-pointer space-y-2.5 group"
                        >
                          {/* Top Colored Labels Row */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isAllTeams ? (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-900 text-white inline-flex items-center gap-1">
                                <Layers className="w-3 h-3" />
                                <span>All Teams</span>
                              </span>
                            ) : (
                              teamMetas.map((tm) => (
                                <span
                                  key={tm.id}
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${TEAM_SOLID_BADGE[tm.id]}`}
                                >
                                  {tm.shortLabel}
                                </span>
                              ))
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                item.itemType === 'task'
                                  ? 'bg-sky-50 text-sky-900 border-sky-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {item.itemType === 'task' ? 'Task' : 'Event'}
                            </span>
                            {item.troopGroup && (() => {
                              const fare2Meta = getScoutFare2Meta(item.troopGroup);
                              return fare2Meta ? (
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 ${fare2Meta.solidBadgeClass}`}
                                  title={fare2Meta.label}
                                >
                                  <span>{fare2Meta.label}</span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  {item.troopGroup}
                                </span>
                              );
                            })()}
                          </div>

                          {/* Card Title */}
                          <div
                            className={`text-sm font-bold leading-snug ${
                              col.id === 'done'
                                ? 'text-slate-600 line-through decoration-slate-400'
                                : 'text-slate-900'
                            }`}
                          >
                            {item.title}
                          </div>

                          {/* Card Footer Metadata & Quick Move Controls */}
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold font-mono tabular-nums ${dateBadgeClass}`}
                              >
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>{formatShortDate(item.startDate)}</span>
                              </span>

                              {item.notes && (
                                <span
                                  className="text-slate-400 inline-flex items-center"
                                  title="Has notes"
                                >
                                  <AlignLeft className="w-3.5 h-3.5" />
                                </span>
                              )}

                              {item.location && (
                                <span
                                  className="text-slate-400 inline-flex items-center"
                                  title={item.location}
                                >
                                  <MapPin className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {/* Quick Stage Move Buttons for Touch/Mobile & 1-click desktop */}
                              <div
                                className="flex items-center gap-0.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {colIndex > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      requestStageMove(
                                        item,
                                        BOARD_COLUMNS[colIndex - 1].id
                                      )
                                    }
                                    className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
                                    title={`Move back to ${BOARD_COLUMNS[colIndex - 1].title}`}
                                  >
                                    <ArrowLeft className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {colIndex < BOARD_COLUMNS.length - 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      requestStageMove(
                                        item,
                                        BOARD_COLUMNS[colIndex + 1].id
                                      )
                                    }
                                    className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
                                    title={`Move to ${BOARD_COLUMNS[colIndex + 1].title}`}
                                  >
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              {/* Assignee Avatar */}
                              {assigneeLabel && (
                                <ZoomableAvatar
                                  url={matchedUser?.avatarUrl}
                                  name={assigneeLabel}
                                  className="w-7 h-7 rounded-full text-white text-[10px] font-black flex items-center justify-center border border-white shadow-2xs"
                                  style={{
                                    backgroundColor: getAvatarColor(assigneeLabel, matchedUser?.avatarColor),
                                  }}
                                  fallback={getInitials(assigneeLabel)}
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Column Bottom "+ Add another card" Button */}
                <button
                  type="button"
                  onClick={() => openCreateCardModal(col.id)}
                  className="w-full py-2.5 px-3 min-h-[42px] rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-white/90 border border-transparent hover:border-slate-200 flex items-center gap-1.5 transition-all"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add another card</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ================================================================
          TAB 2: PEOPLE & TEAMS DIRECTORY ACROSS ALL 6 STORE TEAMS
      ================================================================ */}
      {activeTab === 'people' && (
        <div className="space-y-4">
          {/* Controls bar for People & Teams (Unified Search + Member Oversight Filters) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPeopleSubView('by-team')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      peopleSubView === 'by-team'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {fullAccessAdmin ? 'By Store Team (6 Teams)' : `My Store Team (${visibleStoreTeams.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeopleSubView('chart')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                      peopleSubView === 'chart'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Network className="w-3.5 h-3.5" />
                    Chart
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeopleSubView('all-people')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      peopleSubView === 'all-people'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {fullAccessAdmin ? `All People (${visibleMembers.length})` : `Team Members (${visibleMembers.length})`}
                  </button>
                </div>
              </div>

              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={peopleSearch}
                  onChange={(e) => setPeopleSearch(e.target.value)}
                  placeholder="Search task, event, account name, team, or Fare2..."
                  className="w-full pl-9 pr-8 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-blue-500"
                />
                {peopleSearch && (
                  <button
                    type="button"
                    onClick={() => setPeopleSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    title="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Member Oversight Filter Pills */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPeopleFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  peopleFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Visible ({visibleMembers.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPeopleFilter('multi-team');
                  setPeopleSubView('all-people');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  peopleFilter === 'multi-team'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-indigo-50/70 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                Multi-Team (2+) ({multiTeamAccounts.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPeopleFilter('idle');
                  setPeopleSubView('all-people');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  peopleFilter === 'idle'
                    ? 'bg-slate-700 text-white border-slate-700'
                    : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Holding Nothing (0 Active) ({idleAccounts.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPeopleFilter('no-team');
                  setPeopleSubView('all-people');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors ${
                  peopleFilter === 'no-team'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : unassignedAccounts.length > 0
                    ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                    : 'bg-white text-slate-500 border-slate-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>No Team Assigned ({unassignedAccounts.length})</span>
              </button>
            </div>
          </div>

          {/* Warning Note Banner whenever any account has 0 teams assigned */}
          {unassignedAccounts.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-xs sm:text-sm font-black text-amber-950">
                    Note: {unassignedAccounts.length} account{unassignedAccounts.length > 1 ? 's have' : ' has'} no team assigned
                  </div>
                  <p className="text-xs text-amber-900">
                    Every active store member should belong to at least 1 of the 6 Store Teams. Tap a member below to inspect their profile and assign a team:
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {unassignedAccounts.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => setSelectedMemberId(u.id)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:border-amber-500 text-[11px] font-bold text-amber-950 shadow-2xs transition-colors"
                      >
                        {u.name} (0 teams)
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPeopleFilter('no-team');
                  setPeopleSubView('all-people');
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black whitespace-nowrap shrink-0"
              >
                Review &amp; Assign Teams
              </button>
            </div>
          )}

          {/* Sub-view A: Grouped by Store Team (Scoped for non-Full Admin) */}
          {peopleSubView === 'by-team' && (() => {
            const q = peopleSearch.trim().toLowerCase();
            const matchingTeams = visibleStoreTeams.filter((team) => {
              if (!q) return true;
              const teamMatches =
                team.label.toLowerCase().includes(q) ||
                team.shortLabel.toLowerCase().includes(q);
              const membersInTeam = visibleMembers.filter(
                (u) => effectiveUserTeams.get(u.id)?.has(team.id) && doesMemberMatchPeopleFilter(u)
              );
              const hasMatchingMember = membersInTeam.some((m) =>
                doesMemberMatchQuery(m, q)
              );
              const teamCards = scopedItems.filter((it) => {
                const { isAllTeams, teams } = getCalendarItemTeams(it);
                return isAllTeams || teams.includes(team.id);
              });
              const hasMatchingCard = teamCards.some((it) => doesItemMatchQuery(it, q));
              const hasMatchingFare2 =
                team.id === 'troops' &&
                SCOUT_FERA2_LIST.some((f) => {
                  const leader = fare2Leaders[f.id];
                  return (
                    `${f.label} ${f.audience}`.toLowerCase().includes(q) ||
                    (leader?.userName || '').toLowerCase().includes(q)
                  );
                });
              return teamMatches || hasMatchingMember || hasMatchingCard || hasMatchingFare2;
            });

            if (matchingTeams.length === 0) {
              return (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  {visibleStoreTeams.length === 0
                    ? 'Your account is not assigned to a Store Team yet.'
                    : `No teams, accounts, tasks, or events match "${peopleSearch}".`}
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {matchingTeams.map((team) => {
                  const allMembersInTeam = visibleMembers.filter((u) =>
                    effectiveUserTeams.get(u.id)?.has(team.id)
                  );
                  const teamMatchesDirectly =
                    !q ||
                    team.label.toLowerCase().includes(q) ||
                    team.shortLabel.toLowerCase().includes(q);
                  const membersInTeam = sortPinnedAdminsFirst(
                    allMembersInTeam.filter((m) => {
                      if (!doesMemberMatchPeopleFilter(m)) return false;
                      if (q && !teamMatchesDirectly) return doesMemberMatchQuery(m, q);
                      return true;
                    })
                  );
                  const unassignedToThisTeam = fullAccessAdmin
                    ? activeMembers.filter((u) => !effectiveUserTeams.get(u.id)?.has(team.id))
                    : [];
                  const teamCards = scopedItems.filter((it) => {
                    const { isAllTeams, teams } = getCalendarItemTeams(it);
                    return isAllTeams || teams.includes(team.id);
                  });
                  const matchingCards = q
                    ? teamCards.filter((it) => doesItemMatchQuery(it, q))
                    : [];
                  const teamOpenCount = teamCards.filter(
                    (it) => getItemColumn(it) !== 'done'
                  ).length;

                  return (
                    <div
                      key={team.id}
                      className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        {/* Team Header */}
                        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`w-3.5 h-3.5 rounded-full shrink-0 ${team.dotClass}`}
                            />
                            <div>
                              <h3 className="text-sm font-black text-slate-900">
                                {team.label}
                              </h3>
                              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                {allMembersInTeam.length} member{allMembersInTeam.length === 1 ? '' : 's'} ·{' '}
                                {teamOpenCount} active card{teamOpenCount === 1 ? '' : 's'}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setFilterTeam(team.id);
                              setActiveTab('board');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 shrink-0"
                          >
                            View Board
                          </button>
                        </div>

                        {/* Matching Tasks / Events Preview when searching */}
                        {q && matchingCards.length > 0 && (
                          <div className="space-y-1.5 p-2.5 rounded-xl bg-blue-50/60 border border-blue-200/80">
                            <div className="text-[10px] font-black uppercase tracking-wider text-blue-800">
                              Matching Tasks / Events ({matchingCards.length})
                            </div>
                            <div className="space-y-1">
                              {matchingCards.slice(0, 4).map((card) => (
                                <button
                                  key={card.id}
                                  type="button"
                                  onClick={() => setDetailItemId(card.id)}
                                  className="w-full text-left px-2 py-1.5 rounded-lg bg-white border border-blue-200/70 hover:border-blue-400 text-xs flex items-center justify-between gap-2"
                                >
                                  <span className="font-bold text-slate-900 truncate">
                                    {card.itemType === 'task' ? 'Task:' : 'Event:'} {card.title}
                                  </span>
                                  {card.assignedToName && (
                                    <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                                      {card.assignedToName}
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Members List inside this Team (Admin Pinned First with Golden Card) */}
                        {membersInTeam.length === 0 ? (
                          <div className="py-5 px-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-center text-xs text-slate-500">
                            {q || peopleFilter !== 'all'
                              ? 'No members in this team match the current filter.'
                              : 'No team members linked yet. Assign someone below or assign a card to this team.'}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {membersInTeam.map((member) => {
                              const isMemberAdmin = isUserAdmin(member);
                              const isMemberFullAdmin = isFullAccessAdmin(member, users);
                              const stats = getUserStats(member, team.id);
                              const globalStats = getUserStats(member);
                              const isHoldingNothing =
                                globalStats.activeCount === 0 && globalStats.activeBookingsCount === 0;
                              const visibleOtherTeams = Array.from(
                                effectiveUserTeams.get(member.id) || new Set<StoreTeamId>()
                              ).filter((tid) => tid !== team.id && (fullAccessAdmin || myTeams.includes(tid)));
                              const memberFare2List = Array.from(
                                effectiveUserFare2.get(member.id) || new Set<string>()
                              );
                              return (
                                <div
                                  key={member.id}
                                  className={
                                    isMemberAdmin
                                      ? 'p-2.5 rounded-xl bg-gradient-to-br from-amber-50 via-yellow-50/90 to-amber-100/80 border-2 border-amber-400 shadow-xs space-y-2 transition-colors'
                                      : 'p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 hover:border-blue-300 space-y-2 transition-colors'
                                  }
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedMemberId(member.id)}
                                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                                      title={`Click to view ${member.name}'s teams, events, tasks & assigned orders`}
                                    >
                                      <ZoomableAvatar
                                        url={member.avatarUrl}
                                        name={member.name}
                                        className={`w-8 h-8 rounded-full text-white text-xs font-black flex items-center justify-center shrink-0 ${
                                          isMemberAdmin ? 'ring-2 ring-amber-400 shadow-xs' : ''
                                        }`}
                                        style={{
                                          backgroundColor: isMemberAdmin
                                            ? '#b45309'
                                            : getAvatarColor(member.name, member.avatarColor),
                                        }}
                                        fallback={getInitials(member.name)}
                                      />
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-blue-700 truncate transition-colors">
                                            {member.name}
                                          </span>
                                          {isMemberAdmin && (
                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400 text-amber-950 text-[9px] font-black uppercase tracking-wide shadow-2xs">
                                              <Crown className="w-2.5 h-2.5" />
                                              {isMemberFullAdmin ? 'Full Admin' : 'Team Admin'}
                                            </span>
                                          )}
                                          {isHoldingNothing && (
                                            <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[9px] font-bold">
                                              0 Active
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                                          {stats.upcoming} upcoming · {stats.inProgress} active · {stats.done} done
                                        </div>
                                      </div>
                                    </button>

                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => openCreateCardModal('upcoming', team.id, member)}
                                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-blue-700 hover:border-blue-300"
                                        title={`Assign new card to ${member.name}`}
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setFilterTeam(team.id);
                                          setFilterMemberName(member.name);
                                          setActiveTab('board');
                                        }}
                                        className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                                        title={`Filter board for ${member.name}`}
                                      >
                                        Cards
                                      </button>
                                    </div>
                                  </div>

                                  {visibleOtherTeams.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-200/60">
                                      <span className="text-[10px] font-bold text-slate-400">
                                        Also in:
                                      </span>
                                      {visibleOtherTeams.map((otid) => {
                                        const otm = getTeamMeta(otid);
                                        if (!otm) return null;
                                        return (
                                          <span
                                            key={otid}
                                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${otm.chipClass}`}
                                          >
                                            {otm.shortLabel}
                                          </span>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {/* Scout Fera2 member -> show & assign specific Scout Fare2 (Ashbal, Zahrat, etc.) */}
                                  {team.id === 'troops' && (isAdmin || memberFare2List.length > 0) && (
                                    <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/70">
                                      {memberFare2List.map((fid) => {
                                        const fm = getScoutFare2Meta(fid);
                                        if (!fm) return null;
                                        return isAdmin ? (
                                          <button
                                            key={fid}
                                            type="button"
                                            onClick={() => requestToggleUserFare2(member.id, fid)}
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border inline-flex items-center gap-1 ${fm.chipClass}`}
                                            title={`Assigned to ${fm.label} — click to remove`}
                                          >
                                            <span className={`w-1.5 h-1.5 rounded-full ${fm.dotClass}`} />
                                            <span>{fm.label}</span>
                                            <X className="w-2.5 h-2.5 opacity-60" />
                                          </button>
                                        ) : (
                                          <span
                                            key={fid}
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border inline-flex items-center gap-1 ${fm.chipClass}`}
                                          >
                                            <span className={`w-1.5 h-1.5 rounded-full ${fm.dotClass}`} />
                                            <span>{fm.label}</span>
                                          </span>
                                        );
                                      })}
                                      {isAdmin && (
                                        <select
                                          value=""
                                          onChange={(e) => {
                                            if (e.target.value) {
                                              requestToggleUserFare2(member.id, e.target.value);
                                            }
                                          }}
                                          className="px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] font-bold text-slate-600 focus:outline-none focus:border-blue-500"
                                        >
                                          <option value="">+ Assign Fare2...</option>
                                          {SCOUT_FERA2_LIST.filter((f) => !memberFare2List.includes(f.id)).map((f) => (
                                            <option key={f.id} value={f.id}>
                                              {f.label}
                                            </option>
                                          ))}
                                        </select>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Scout Fera2: 6 Color-Coded Branches & Leaders ("El Masek") */}
                      {team.id === 'troops' && (
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                          <div className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                            6 Scout Fera2 Color Codes &amp; Leaders
                          </div>
                          <div className="space-y-1.5">
                            {SCOUT_FERA2_LIST.filter((fare2) => {
                              if (!q || teamMatchesDirectly) return true;
                              const leader = fare2Leaders[fare2.id];
                              return (
                                `${fare2.label} ${fare2.audience}`.toLowerCase().includes(q) ||
                                (leader?.userName || '').toLowerCase().includes(q)
                              );
                            }).map((fare2) => {
                              const leader = fare2Leaders[fare2.id];
                              return (
                                <div
                                  key={fare2.id}
                                  className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200/80"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`w-3 h-3 rounded-full shrink-0 ${fare2.dotClass}`}
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-slate-900 truncate">
                                        {fare2.label}
                                      </div>
                                    </div>
                                  </div>
                                  {isAdmin ? (
                                    <select
                                      value={leader?.userId || ''}
                                      onChange={(e) =>
                                        requestSetFare2Leader(fare2.id, e.target.value)
                                      }
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-800 max-w-[145px] focus:outline-none focus:border-blue-500"
                                      title={`Select leader responsible for ${fare2.label} orders`}
                                    >
                                      <option value="">Assign leader...</option>
                                      {activeMembers.map((u) => (
                                        <option key={u.id} value={u.id}>
                                          {u.name}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 truncate max-w-[145px]">
                                      {leader?.userName || 'Unassigned'}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Assign Member to Team Selector (Admin Only) */}
                      {isAdmin && unassignedToThisTeam.length > 0 && (
                        <div className="pt-2 border-t border-slate-100">
                          <div className="flex items-center gap-2">
                            <UserPlus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  requestAddUserToTeam(e.target.value, team.id);
                                }
                              }}
                              className="w-full px-2.5 py-2 min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500"
                            >
                              <option value="">+ Add person to {team.shortLabel}...</option>
                              {unassignedToThisTeam.map((u) => {
                                const currentTeamCount = effectiveUserTeams.get(u.id)?.size || 0;
                                return (
                                  <option key={u.id} value={u.id}>
                                    {u.name}
                                    {currentTeamCount > 0
                                      ? ` (in ${currentTeamCount} team${currentTeamCount > 1 ? 's' : ''})`
                                      : ''}
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Sub-view C: Chart view — the supervisor on top, the 6 teams under him, tap a team to open its leader and members */}
          {peopleSubView === 'chart' && (() => {
            const q = peopleSearch.trim().toLowerCase();

            // The team's own leader: whoever holds team_admin for that team (older rows without adminTeams fall back to their team list)
            const isTeamLead = (member: User, teamId: StoreTeamId): boolean => {
              if (!isUserAdmin(member)) return false;
              if (Array.isArray(member.adminTeams)) return member.adminTeams.includes(teamId);
              return (member.assignedTeams || []).includes(teamId);
            };

            // Root of the chart: the store's supervisor (full admin)
            const chartRoot =
              activeMembers.find((u) => isFullAccessAdmin(u, users)) || currentUser;

            const teamNodes = visibleStoreTeams
              .map((team) => {
                const teamMatchesDirectly =
                  !q ||
                  team.label.toLowerCase().includes(q) ||
                  team.shortLabel.toLowerCase().includes(q);
                const allMembersInTeam = visibleMembers.filter(
                  (u) => u.id !== chartRoot.id && effectiveUserTeams.get(u.id)?.has(team.id)
                );
                const matchingMembers = sortPinnedAdminsFirst(
                  allMembersInTeam.filter((m) => {
                    if (!doesMemberMatchPeopleFilter(m)) return false;
                    if (q && !teamMatchesDirectly) return doesMemberMatchQuery(m, q);
                    return true;
                  })
                );
                const leads = matchingMembers.filter((m) => isTeamLead(m, team.id));
                const leadIds = new Set(leads.map((m) => m.id));
                const teamCards = scopedItems.filter((it) => {
                  const { isAllTeams, teams } = getCalendarItemTeams(it);
                  return isAllTeams || teams.includes(team.id);
                });
                return {
                  team,
                  teamMatchesDirectly,
                  leads,
                  members: matchingMembers.filter((m) => !leadIds.has(m.id)),
                  openCount: teamCards.filter((it) => getItemColumn(it) !== 'done').length,
                };
              })
              .filter(
                (node) =>
                  !q ||
                  node.teamMatchesDirectly ||
                  node.leads.length + node.members.length > 0
              );

            if (teamNodes.length === 0) {
              return (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  {visibleStoreTeams.length === 0
                    ? 'Your account is not assigned to a Store Team yet.'
                    : `No teams or accounts match "${peopleSearch}".`}
                </div>
              );
            }

            const peopleInChart = new Set<string>();
            teamNodes.forEach((node) => {
              node.leads.forEach((m) => peopleInChart.add(m.id));
              node.members.forEach((m) => peopleInChart.add(m.id));
            });
            const chartTeamIds = new Set(teamNodes.map((node) => node.team.id));
            const activeCardsInChart = scopedItems.filter((it) => {
              if (getItemColumn(it) === 'done') return false;
              const { isAllTeams, teams } = getCalendarItemTeams(it);
              return isAllTeams || teams.some((tid) => chartTeamIds.has(tid));
            }).length;

            const toggleTeam = (teamId: StoreTeamId) =>
              setExpandedChartTeams((prev) =>
                prev.includes(teamId) ? prev.filter((id) => id !== teamId) : [...prev, teamId]
              );

            const renderPersonChip = (
              member: User,
              teamId: StoreTeamId,
              isLead: boolean
            ) => {
              const stats = getUserStats(member, teamId);
              const otherTeams = Array.from(
                effectiveUserTeams.get(member.id) || new Set<StoreTeamId>()
              ).filter((tid) => tid !== teamId && (fullAccessAdmin || myTeams.includes(tid)));
              return (
                <div
                  key={member.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMemberId(member.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedMemberId(member.id);
                    }
                  }}
                  className={`w-full flex items-center gap-2 rounded-xl border px-2 py-1.5 text-left cursor-pointer transition-colors ${
                    isLead
                      ? 'bg-gradient-to-br from-amber-50 to-amber-100/70 border-amber-400 hover:border-amber-500'
                      : 'bg-white border-slate-200 hover:border-blue-300'
                  }`}
                  title={`${member.name} — open profile, teams and cards`}
                >
                  <ZoomableAvatar
                    url={member.avatarUrl}
                    name={member.name}
                    className={`w-6 h-6 rounded-full text-white text-[9px] font-black flex items-center justify-center shrink-0 ${
                      isLead ? 'ring-2 ring-amber-400' : ''
                    }`}
                    style={{
                      backgroundColor: isLead
                        ? '#b45309'
                        : getAvatarColor(member.name, member.avatarColor),
                    }}
                    fallback={getInitials(member.name)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-[11px] font-bold text-slate-900">
                        {member.name}
                      </span>
                      {isLead && <Crown className="w-2.5 h-2.5 text-amber-600 shrink-0" />}
                    </div>
                    <div className="truncate text-[9px] text-slate-500 font-mono tabular-nums">
                      {isLead
                        ? 'Team leader'
                        : `${stats.activeCount} active${
                            otherTeams.length > 0
                              ? ` · +${otherTeams.length} team${otherTeams.length > 1 ? 's' : ''}`
                              : ''
                          }`}
                    </div>
                  </div>
                </div>
              );
            };

            const renderTeamBox = (node: (typeof teamNodes)[number], wide: boolean) => {
              const isOpen = expandedChartTeams.includes(node.team.id);
              return (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleTeam(node.team.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleTeam(node.team.id);
                    }
                  }}
                  className="w-full rounded-2xl bg-white border-2 shadow-2xs overflow-hidden cursor-pointer hover:shadow-sm transition-shadow"
                  style={{ borderColor: node.team.hex }}
                  title={`Tap to ${isOpen ? 'close' : 'open'} ${node.team.label}`}
                >
                  <div className="h-1.5 w-full" style={{ backgroundColor: node.team.hex }} />
                  <div className={`flex items-center gap-2 ${wide ? 'px-3 py-2.5' : 'px-2 py-2'}`}>
                    <span
                      className={`rounded-full shrink-0 ${node.team.dotClass} ${
                        wide ? 'w-3 h-3' : 'w-2.5 h-2.5'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`font-black text-slate-900 truncate ${
                          wide ? 'text-sm' : 'text-[11px]'
                        }`}
                        title={node.team.label}
                      >
                        {wide ? node.team.label : node.team.shortLabel}
                      </div>
                      <div
                        className={`text-slate-500 font-mono tabular-nums truncate ${
                          wide ? 'text-[11px]' : 'text-[10px]'
                        }`}
                      >
                        {node.leads.length} leader{node.leads.length === 1 ? '' : 's'} ·{' '}
                        {node.members.length} member{node.members.length === 1 ? '' : 's'}
                        {wide ? ` · ${node.openCount} active` : ''}
                      </div>
                    </div>
                    <ChevronDown
                      className={`shrink-0 text-slate-400 transition-transform ${
                        wide ? 'w-4 h-4' : 'w-3.5 h-3.5'
                      } ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </div>
                </div>
              );
            };

            const renderTeamSubtree = (node: (typeof teamNodes)[number], wide: boolean) => {
              const isOpen = expandedChartTeams.includes(node.team.id);
              if (!isOpen) return null;
              const shownMembers = node.members;
              return (
                <div className="w-full flex flex-col items-center">
                  <span className="h-4 w-px bg-slate-300" />
                  {node.leads.length === 0 ? (
                    <>
                      <div className="w-full rounded-xl border border-dashed border-amber-300 bg-amber-50/60 px-2 py-1.5 text-center text-[10px] font-bold text-amber-900">
                        No team leader assigned
                      </div>
                      <span className="h-3 w-px bg-slate-300" />
                    </>
                  ) : (
                    node.leads.map((lead, index) => (
                      <React.Fragment key={lead.id}>
                        {index > 0 && <span className="h-2 w-px bg-slate-300" />}
                        <div className="w-full">{renderPersonChip(lead, node.team.id, true)}</div>
                      </React.Fragment>
                    ))
                  )}
                  {node.members.length > 0 && (
                    <div className="w-full flex flex-col items-center">
                      {node.leads.length > 0 && <span className="h-3 w-px bg-slate-300" />}
                      {shownMembers.map((member, index) => (
                        <React.Fragment key={member.id}>
                          {index > 0 && <span className="h-2 w-px bg-slate-300" />}
                          <div className="w-full">{renderPersonChip(member, node.team.id, false)}</div>
                        </React.Fragment>
                      ))}
                      <div className="w-full pt-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFilterTeam(node.team.id);
                            setActiveTab('board');
                          }}
                          className={`w-full rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-colors ${
                            wide ? 'text-[11px] py-1.5' : 'text-[10px] py-1'
                          }`}
                        >
                          View board
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            };

            const rootNode = (
              <div className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-slate-900 text-white shadow-md">
                <ZoomableAvatar
                  url={chartRoot.avatarUrl}
                  name={chartRoot.name}
                  className="w-9 h-9 rounded-full bg-slate-700 text-white text-xs font-black flex items-center justify-center shrink-0 ring-2 ring-white/40"
                  fallback={getInitials(chartRoot.name)}
                />
                <div className="text-left">
                  <div className="text-sm font-black leading-tight">{chartRoot.name}</div>
                  <div className="text-[11px] text-slate-300">
                    {isFullAccessAdmin(chartRoot, users) ? 'Store supervisor' : 'Team head'} ·{' '}
                    <span className="font-mono tabular-nums">
                      {teamNodes.length} team{teamNodes.length === 1 ? '' : 's'} ·{' '}
                      {peopleInChart.size} {peopleInChart.size === 1 ? 'person' : 'people'} ·{' '}
                      {activeCardsInChart} active
                    </span>
                  </div>
                </div>
              </div>
            );

            return (
              <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-5">
                <p className="pb-2 text-center text-[11px] font-semibold text-slate-500">
                  Tap a team to open its team leader and members
                </p>
                {/* Phones & small tablets: one column, tap a team to open it */}
                <div className="lg:hidden flex flex-col items-center">
                  {rootNode}
                  {teamNodes.map((node) => (
                    <React.Fragment key={node.team.id}>
                      <span className="h-6 w-px bg-slate-300" />
                      <div className="w-full">
                        {renderTeamBox(node, true)}
                        {renderTeamSubtree(node, true)}
                      </div>
                    </React.Fragment>
                  ))}
                </div>

                {/* Tablet & desktop: the teams hang side by side off one connector line under the supervisor */}
                <div className="hidden lg:block overflow-x-auto">
                  <div className="min-w-[980px] flex flex-col items-center">
                    {rootNode}
                    <span className="h-6 w-px bg-slate-300" />
                    <div className="w-full flex items-start">
                      {teamNodes.map((node, index) => (
                        <div
                          key={node.team.id}
                          className="flex-1 min-w-0 flex flex-col items-center"
                        >
                          <div className="relative h-6 w-full">
                            {index > 0 && (
                              <span className="absolute left-0 top-0 h-px w-1/2 bg-slate-300" />
                            )}
                            {index < teamNodes.length - 1 && (
                              <span className="absolute right-0 top-0 h-px w-1/2 bg-slate-300" />
                            )}
                            <span className="absolute left-1/2 top-0 h-6 w-px -translate-x-1/2 bg-slate-300" />
                          </div>
                          <div className="w-full px-1.5">
                            {renderTeamBox(node, false)}
                            {renderTeamSubtree(node, false)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Sub-view B: People Directory (Scoped by Team, Admin Pinned First with Golden Card) */}
          {peopleSubView === 'all-people' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredPeople.length === 0 ? (
                <div className="col-span-full bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  No matching accounts, tasks, events, or teams found.
                </div>
              ) : (
                filteredPeople.map((member) => {
                  const isMemberAdmin = isUserAdmin(member);
                  const isMemberFullAdmin = isFullAccessAdmin(member, users);
                  const rawUserTeams = effectiveUserTeams.get(member.id) || new Set<StoreTeamId>();
                  const userTeams = fullAccessAdmin
                    ? rawUserTeams
                    : new Set(Array.from(rawUserTeams).filter((tid) => myTeams.includes(tid)));
                  const userFare2List = effectiveUserFare2.get(member.id) || new Set<string>();
                  const stats = getUserStats(member);
                  const q = peopleSearch.trim().toLowerCase();
                  const matchingMemberItems = q
                    ? stats.items.filter((it) => doesItemMatchQuery(it, q))
                    : [];

                  return (
                    <div
                      key={member.id}
                      className={
                        isMemberAdmin
                          ? 'bg-gradient-to-br from-amber-50 via-yellow-50/90 to-amber-100/80 border-2 border-amber-400 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-4'
                          : 'bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-col justify-between gap-4'
                      }
                    >
                      <div className="space-y-3">
                        <button
                          type="button"
                          onClick={() => setSelectedMemberId(member.id)}
                          className="w-full flex items-start justify-between gap-3 text-left group cursor-pointer"
                          title={`Open ${member.name}'s account & event history`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-11 h-11 rounded-full overflow-hidden text-white text-sm font-black flex items-center justify-center shrink-0 ${
                                isMemberAdmin ? 'ring-2 ring-amber-400 shadow-xs' : ''
                              }`}
                              style={{
                                backgroundColor: isMemberAdmin
                                  ? '#b45309'
                                  : getAvatarColor(member.name, member.avatarColor),
                              }}
                            >
                              {member.avatarUrl ? <img src={member.avatarUrl} alt="" className="w-full h-full object-cover" /> : getInitials(member.name)}
                            </span>
                            <div className="min-w-0">
                              <h3 className="text-sm sm:text-base font-black text-slate-900 group-hover:text-blue-700 truncate transition-colors">
                                {member.name}
                              </h3>
                              <p className="text-xs text-slate-500 truncate">
                                {member.email || (member.username ? `@${member.username}` : member.phone || '')}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {isMemberFullAdmin ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400 text-amber-950 text-[10px] font-black shadow-2xs">
                                <Crown className="w-3 h-3" />
                                Pinned · Full Admin
                              </span>
                            ) : normalizeRole(member.role) === 'admin' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400 text-amber-950 text-[10px] font-black shadow-2xs">
                                <Crown className="w-3 h-3" />
                                Pinned · Team Admin
                              </span>
                            ) : null}
                            {userTeams.size === 0 ? (
                              !isMemberFullAdmin && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[10px] font-bold">
                                  No Team Assigned
                                </span>
                              )
                            ) : userTeams.size >= 2 ? (
                              <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                                {userTeams.size} Teams
                              </span>
                            ) : null}
                            {stats.activeCount === 0 && stats.activeBookingsCount === 0 ? (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-bold">
                                Holding Nothing
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                                {stats.activeCount + stats.activeBookingsCount} Active
                              </span>
                            )}
                          </div>
                        </button>

                        {/* Workload Stats */}
                        <div className="grid grid-cols-4 gap-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-center">
                          <div>
                            <div className="text-sm font-black font-mono tabular-nums text-slate-900">
                              {stats.activeEventsCount}
                            </div>
                            <div className="text-[9px] font-bold uppercase text-slate-500">
                              Events
                            </div>
                          </div>
                          <div>
                            <div className="text-sm font-black font-mono tabular-nums text-blue-700">
                              {stats.activeTasksCount}
                            </div>
                            <div className="text-[9px] font-bold uppercase text-blue-700">
                              Tasks
                            </div>
                          </div>
                          <div>
                            <div className="text-sm font-black font-mono tabular-nums text-amber-700">
                              {stats.activeBookingsCount}
                            </div>
                            <div className="text-[9px] font-bold uppercase text-amber-700">
                              Orders
                            </div>
                          </div>
                          <div>
                            <div className="text-sm font-black font-mono tabular-nums text-emerald-700">
                              {stats.done}
                            </div>
                            <div className="text-[9px] font-bold uppercase text-emerald-700">
                              Done
                            </div>
                          </div>
                        </div>

                        {/* Matching Tasks / Events when searching */}
                        {matchingMemberItems.length > 0 && (
                          <div className="space-y-1 p-2.5 rounded-xl bg-blue-50/60 border border-blue-200/80">
                            <div className="text-[10px] font-black uppercase tracking-wider text-blue-800">
                              Matching Tasks / Events ({matchingMemberItems.length})
                            </div>
                            {matchingMemberItems.slice(0, 3).map((it) => (
                              <button
                                key={it.id}
                                type="button"
                                onClick={() => setDetailItemId(it.id)}
                                className="w-full text-left px-2 py-1 rounded-lg bg-white border border-blue-200/70 hover:border-blue-400 text-[11px] font-bold text-slate-900 truncate block"
                              >
                                {it.itemType === 'task' ? 'Task:' : 'Event:'} {it.title}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Assign / Toggle Team Membership */}
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            {fullAccessAdmin
                              ? 'Assigned Team from 6 Teams (tap to toggle)'
                              : 'Assigned Store Teams'}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {fullAccessAdmin ? (
                              STORE_TEAMS.map((team) => {
                                const active = userTeams.has(team.id);
                                return (
                                  <button
                                    key={team.id}
                                    type="button"
                                    onClick={() => {
                                      if (!active) {
                                        requestAddUserToTeam(member.id, team.id);
                                      } else {
                                        requestRemoveUserFromTeam(member.id, team.id);
                                      }
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 transition-colors ${
                                      active
                                        ? team.activeButtonClass
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                    }`}
                                  >
                                    <span
                                      className={`w-2 h-2 rounded-full ${
                                        active ? 'bg-white' : team.dotClass
                                      }`}
                                    />
                                    <span>{team.shortLabel}</span>
                                  </button>
                                );
                              })
                            ) : userTeams.size === 0 ? (
                              <span className="text-[11px] text-slate-400 italic">
                                No Store Teams assigned
                              </span>
                            ) : (
                              visibleStoreTeams
                                .filter((t) => userTeams.has(t.id))
                                .map((team) => (
                                  <span
                                    key={team.id}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 ${team.chipClass}`}
                                  >
                                    <span className={`w-2 h-2 rounded-full ${team.dotClass}`} />
                                    <span>{team.shortLabel}</span>
                                  </span>
                                ))
                            )}
                          </div>
                        </div>

                        {/* If assigned to Scout Fera2 -> assign specific Scout Fare2 (Ashbal, Zahrat, etc.) */}
                        {userTeams.has('troops') && (isAdmin || userFare2List.size > 0) && (
                          <div className="space-y-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                              {isAdmin
                                ? 'Assigned Scout Fare2 (tap to toggle)'
                                : 'Assigned Scout Fare2'}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {isAdmin
                                ? SCOUT_FERA2_LIST.map((f) => {
                                    const active = userFare2List.has(f.id);
                                    return (
                                      <button
                                        key={f.id}
                                        type="button"
                                        onClick={() => requestToggleUserFare2(member.id, f.id)}
                                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 transition-colors ${
                                          active ? f.activeButtonClass : f.chipClass
                                        }`}
                                        title={f.label}
                                      >
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full ${
                                            active ? 'bg-white' : f.dotClass
                                          }`}
                                        />
                                        <span>{f.label}</span>
                                      </button>
                                    );
                                  })
                                : SCOUT_FERA2_LIST.filter((f) => userFare2List.has(f.id)).map((f) => (
                                    <span
                                      key={f.id}
                                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 ${f.chipClass}`}
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full ${f.dotClass}`} />
                                      <span>{f.label}</span>
                                    </span>
                                  ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFilterTeam('all');
                            setFilterMemberName(member.name);
                            setActiveTab('board');
                          }}
                          className="flex-1 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                        >
                          View Cards on Board ({stats.total})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openCreateCardModal(
                              'upcoming',
                              Array.from(userTeams)[0] || 'purchases',
                              member
                            )
                          }
                          className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Assign</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================
          MODAL: CREATE / EDIT CARD
      ================================================================ */}
      {isFormOpen && (
        <div
          onClick={() => setIsFormOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Kanban className="w-5 h-5 text-blue-600" />
                <h2 className="text-base sm:text-lg font-black text-slate-900">
                  {editingItem ? 'Edit Board Card' : 'Add Board Card'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-5 overflow-y-auto space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Title *
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g. Order summer Scout T-shirts batch"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Board Column
                  </label>
                  <select
                    value={formBoardStatus}
                    onChange={(e) => setFormBoardStatus(e.target.value as BoardColumnStatus)}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-500"
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="in_progress">In Progress</option>
                    <option value="done">Done</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormType('task')}
                      className={`py-2.5 min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        formType === 'task'
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <ListTodo className="w-4 h-4" />
                      <span>Task</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormType('event')}
                      className={`py-2.5 min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        formType === 'event'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <CalendarIcon className="w-4 h-4" />
                      <span>Event</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Multi-Team & All Teams Selection */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  Store Team(s) — select 1, multiple, or All Teams
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setFormIsAllTeams((prev) => {
                      const next = !prev;
                      if (next) setFormTeams([]);
                      return next;
                    });
                  }}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-black flex items-center justify-center gap-2 transition-colors ${
                    formIsAllTeams
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>All Store Teams</span>
                  {formIsAllTeams && <Check className="w-3.5 h-3.5" />}
                </button>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {STORE_TEAMS.map((team) => {
                    const active = !formIsAllTeams && formTeams.includes(team.id);
                    return (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => {
                          setFormIsAllTeams(false);
                          setFormTeams((prev) =>
                            prev.includes(team.id)
                              ? prev.filter((id) => id !== team.id)
                              : [...prev, team.id]
                          );
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 transition-colors ${
                          active ? team.activeButtonClass : team.chipClass
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              active ? 'bg-white' : team.dotClass
                            }`}
                          />
                          <span className="truncate">{team.shortLabel}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Assigned Member (Names Only) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Assigned Team Member
                  </label>
                  <select
                    value={formAssignedToId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setFormAssignedToId(uid);
                      const m = visibleMembers.find((u) => u.id === uid);
                      if (m) setFormAssignedToName(m.name);
                    }}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-500"
                  >
                    <option value="">Select Member...</option>
                    {visibleMembers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Or Type Name
                  </label>
                  <input
                    type="text"
                    value={formAssignedToName}
                    onChange={(e) => {
                      setFormAssignedToName(e.target.value);
                      const m = activeMembers.find(
                        (u) => u.name.toLowerCase() === e.target.value.trim().toLowerCase()
                      );
                      setFormAssignedToId(m ? m.id : '');
                    }}
                    placeholder="Team member name..."
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Dates & Time */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    From Date *
                  </label>
                  <input
                    type="date"
                    value={formStartDate}
                    onChange={(e) => {
                      setFormStartDate(e.target.value);
                      if (formEndDate < e.target.value) setFormEndDate(e.target.value);
                    }}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm text-slate-900"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    To Date *
                  </label>
                  <input
                    type="date"
                    value={formEndDate}
                    min={formStartDate}
                    onChange={(e) => setFormEndDate(e.target.value)}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm text-slate-900"
                    required
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formAllDay}
                    onChange={(e) => setFormAllDay(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>All Day</span>
                </label>
                {!formAllDay && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="time"
                      value={formStartTime}
                      onChange={(e) => setFormStartTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                    />
                    <input
                      type="time"
                      value={formEndTime}
                      onChange={(e) => setFormEndTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Scout Fera2 / Branch (Optional)
                  </label>
                  <select
                    value={formTroop}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormTroop(val);
                      const leader = fare2Leaders[val];
                      if (leader && !formAssignedToId) {
                        setFormAssignedToId(leader.userId);
                        setFormAssignedToName(leader.userName);
                      }
                    }}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    <option value="">All Branches / General</option>
                    {TROOP_OPTIONS.map((t) => {
                      const fm = getScoutFare2Meta(t);
                      return (
                        <option key={t} value={t}>
                          {fm ? fm.label : t}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Location (Optional)
                  </label>
                  <input
                    type="text"
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="e.g. SPS Scout Store"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  rows={3}
                  placeholder="Details, checklist items, or order references..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold"
                >
                  {isAdmin
                    ? editingItem
                      ? 'Save Changes'
                      : 'Add Card'
                    : editingItem
                    ? 'Request Edit'
                    : 'Request Card'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================
          MODAL: CARD DETAILS + STAGE SWITCH + MOBILE CALENDAR EXPORT
      ================================================================ */}
      {detailItem && (() => {
        const { isAllTeams: detailIsAll, teamMetas: detailTeams } = getItemTeamsDisplay(detailItem);
        return (
        <div
          onClick={() => setDetailItemId(null)}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="p-5 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {detailIsAll ? (
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-slate-900 text-white inline-flex items-center gap-1">
                      <Layers className="w-3 h-3" />
                      <span>All Teams</span>
                    </span>
                  ) : (
                    detailTeams.map((tm) => (
                      <span
                        key={tm.id}
                        className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${TEAM_SOLID_BADGE[tm.id]}`}
                      >
                        {tm.label}
                      </span>
                    ))
                  )}
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                    {detailItem.itemType === 'task' ? 'Task' : 'Event'}
                  </span>
                </div>
                <h2 className="text-lg font-black text-slate-900 leading-snug">
                  {detailItem.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailItemId(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              {/* Quick Stage Switcher */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Board Stage
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {BOARD_COLUMNS.map((col) => {
                    const isCurrent = getItemColumn(detailItem) === col.id;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => requestStageMove(detailItem, col.id)}
                        className={`py-2.5 px-2 rounded-xl border text-xs font-bold transition-colors ${
                          isCurrent
                            ? col.id === 'done'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : col.id === 'in_progress'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {col.title}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-semibold">Date &amp; Time</div>
                  <div className="font-bold text-slate-900 mt-1 font-mono tabular-nums">
                    {formatShortDate(detailItem.startDate)}
                    {detailItem.endDate && detailItem.endDate !== detailItem.startDate
                      ? ` → ${formatShortDate(detailItem.endDate)}`
                      : ''}
                  </div>
                  <div className="text-slate-600 mt-0.5">
                    {detailItem.allDay
                      ? 'All Day'
                      : `${formatDisplayTime(detailItem.startTime)}${
                          detailItem.endTime ? ` – ${formatDisplayTime(detailItem.endTime)}` : ''
                        }`}
                  </div>
                </div>

                {detailItem.assignedToName && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500 font-semibold">Assigned Member</div>
                    <div className="font-bold text-slate-900 mt-1">
                      {detailItem.assignedToName}
                    </div>
                  </div>
                )}

                {detailItem.location && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500 font-semibold">Location</div>
                    <div className="font-bold text-slate-900 mt-1">{detailItem.location}</div>
                  </div>
                )}

                {detailItem.troopGroup && (() => {
                  const fm = getScoutFare2Meta(detailItem.troopGroup);
                  return (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-slate-500 font-semibold">Scout Fera2</div>
                      <div className="mt-1.5">
                        {fm ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold border ${fm.chipClass}`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: fm.hex }}
                            />
                            <span>{fm.label}</span>
                          </span>
                        ) : (
                          <span className="font-bold text-slate-900">{detailItem.troopGroup}</span>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {detailItem.notes && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
                  {detailItem.notes}
                </div>
              )}

              {/* Connected Workflow Links (Order / Sourcing Batch / Marketing Offer) */}
              {(detailItem.linkedBookingId || detailItem.linkedBatchId || detailItem.linkedOfferId) && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                    Connected Record
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {detailItem.linkedBookingId && onOpenBooking && (
                      <button
                        type="button"
                        onClick={() => {
                          const bid = detailItem.linkedBookingId!;
                          setDetailItemId(null);
                          onOpenBooking(bid);
                        }}
                        className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <CalendarCheck className="w-3.5 h-3.5" />
                        <span>Open Client Order</span>
                      </button>
                    )}
                    {detailItem.linkedBatchId && onOpenSourcing && (
                      <button
                        type="button"
                        onClick={() => {
                          setDetailItemId(null);
                          onOpenSourcing();
                        }}
                        className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Factory className="w-3.5 h-3.5" />
                        <span>Open Sourcing &amp; Purchases Batch</span>
                      </button>
                    )}
                    {detailItem.linkedOfferId && onOpenMarketing && (
                      <button
                        type="button"
                        onClick={() => {
                          setDetailItemId(null);
                          onOpenMarketing();
                        }}
                        className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>Open Marketing Offer</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Mobile Calendar Export */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadIcs(detailItem)}
                  className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  <span>Add to Mobile Calendar (.ics)</span>
                </button>
                <a
                  href={getGoogleCalendarUrl(detailItem)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Google Calendar</span>
                </a>
              </div>
            </div>

            {(() => {
              const detailStage = getItemColumn(detailItem);
              const isDone = detailStage === 'done';
              const isInProgress = detailStage === 'in_progress';

              return (
                <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isDone && (
                      <button
                        type="button"
                        onClick={() => requestEditCard(detailItem)}
                        className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    )}

                    {isInProgress ? (
                      <span
                        className="px-3 py-2 rounded-xl bg-slate-100 text-slate-500 border border-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-not-allowed"
                        title="In Progress cards cannot be deleted. Move to Done first."
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Move to Done to delete</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requestDeleteCard(detailItem)}
                        className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailItemId(null)}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    Close
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
        );
      })()}

      {/* ================================================================
          MODAL: CONFIRM EDIT CARD
      ================================================================ */}
      {pendingEditItem && (
        <div
          onClick={() => setPendingEditItem(null)}
          className="fixed inset-0 z-[60] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-black text-slate-900">Edit Card?</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Are you sure you want to edit{' '}
                <strong className="text-slate-900">"{pendingEditItem.title}"</strong>?
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingEditItem(null)}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingEditItem;
                  setPendingEditItem(null);
                  openEditCardModal(target);
                }}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs sm:text-sm font-bold"
              >
                Yes, Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          MODAL: CONFIRM DELETE CARD
      ================================================================ */}
      {pendingDeleteItem && (
        <div
          onClick={() => setPendingDeleteItem(null)}
          className="fixed inset-0 z-[60] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-black text-rose-700">Delete Card?</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Are you sure you want to permanently delete{' '}
                <strong className="text-slate-900">"{pendingDeleteItem.title}"</strong>?
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isAdmin && onSubmitTeamRequest) {
                    const { teams } = getCalendarItemTeams(pendingDeleteItem);
                    onSubmitTeamRequest({
                      teamScope: teams[0] || myTeams[0] || 'calendar',
                      entityType: 'calendar_item',
                      actionType: 'delete',
                      title: `Delete Board Card: ${pendingDeleteItem.title}`,
                      summary: `Remove "${pendingDeleteItem.title}" (${pendingDeleteItem.startDate}) from Team Board & Calendar`,
                      payload: { id: pendingDeleteItem.id, title: pendingDeleteItem.title },
                      targetId: pendingDeleteItem.id,
                    });
                    setPendingDeleteItem(null);
                    setDetailItemId(null);
                    onShowToast?.('Delete card request submitted to Team Admin for approval.');
                    return;
                  }
                  const id = pendingDeleteItem.id;
                  setPendingDeleteItem(null);
                  setDetailItemId(null);
                  onDeleteItem(id);
                }}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold"
              >
                {!isAdmin && onSubmitTeamRequest ? 'Request Delete' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          MODAL: CONFIRM STAGE CHANGE (Upcoming -> In Progress -> Done)
      ================================================================ */}
      {pendingStageMove && (() => {
        const currentCol = getItemColumn(pendingStageMove.item);
        const currentLabel =
          BOARD_COLUMNS.find((c) => c.id === currentCol)?.title || 'Upcoming';
        const targetLabel =
          BOARD_COLUMNS.find((c) => c.id === pendingStageMove.nextStatus)?.title ||
          'In Progress';

        return (
          <div
            onClick={() => setPendingStageMove(null)}
            className="fixed inset-0 z-[60] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4"
            >
              <div className="space-y-1.5">
                <h3 className="text-base font-black text-slate-900">
                  Move Card to {targetLabel}?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Are you sure you want to move{' '}
                  <strong className="text-slate-900">"{pendingStageMove.item.title}"</strong> from{' '}
                  <strong className="text-slate-800">{currentLabel}</strong> to{' '}
                  <strong
                    className={
                      pendingStageMove.nextStatus === 'done'
                        ? 'text-emerald-700'
                        : pendingStageMove.nextStatus === 'in_progress'
                        ? 'text-blue-700'
                        : 'text-slate-900'
                    }
                  >
                    {targetLabel}
                  </strong>
                  ?
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingStageMove(null)}
                  className="px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isAdmin && onSubmitTeamRequest) {
                      const { teams } = getCalendarItemTeams(pendingStageMove.item);
                      const updatedItem: CalendarItem = {
                        ...pendingStageMove.item,
                        boardStatus: pendingStageMove.nextStatus,
                        completed: pendingStageMove.nextStatus === 'done',
                        updatedAt: new Date().toISOString(),
                      };
                      onSubmitTeamRequest({
                        teamScope: teams[0] || myTeams[0] || 'calendar',
                        entityType: 'calendar_item',
                        actionType: 'update',
                        title: `Move Board Card to ${targetLabel}: ${pendingStageMove.item.title}`,
                        summary: `Stage: ${currentLabel} → ${targetLabel}`,
                        payload: { item: updatedItem },
                        targetId: pendingStageMove.item.id,
                      });
                      setPendingStageMove(null);
                      onShowToast?.('Stage move request submitted to Team Admin for approval.');
                      return;
                    }
                    onMoveItemStatus(pendingStageMove.item.id, pendingStageMove.nextStatus);
                    setPendingStageMove(null);
                  }}
                  className={`px-4 py-2.5 min-h-[42px] rounded-xl text-white text-xs sm:text-sm font-bold ${
                    pendingStageMove.nextStatus === 'done'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : pendingStageMove.nextStatus === 'in_progress'
                      ? 'bg-blue-600 hover:bg-blue-700'
                      : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  {!isAdmin && onSubmitTeamRequest
                    ? `Request Move to ${targetLabel}`
                    : `Yes, Move to ${targetLabel}`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================================================================
          MODAL: MEMBER ACCOUNT & CURRENT / PAST EVENTS HISTORY
      ================================================================ */}
      {selectedMember && (() => {
        const memberTeamsSet = effectiveUserTeams.get(selectedMember.id) || new Set<StoreTeamId>();
        const memberTeams = Array.from(memberTeamsSet);
        const memberFare2List = Array.from(effectiveUserFare2.get(selectedMember.id) || []);
        const currentEventsOnly = selectedMemberEvents.current.filter((e) => e.itemType === 'event');
        const currentTasksOnly = selectedMemberEvents.current.filter((e) => e.itemType === 'task');
        const activeMemberBookings = getUserBookings(selectedMember).filter((b) => b.status !== 'done');
        const totalHoldingNow =
          selectedMemberEvents.current.length + activeMemberBookings.length;

        return (
          <div
            onClick={() => setSelectedMemberId(null)}
            className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              {/* Header */}
              <div className="p-5 border-b border-slate-200 flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <ZoomableAvatar
                    url={selectedMember.avatarUrl}
                    name={selectedMember.name}
                    className="w-12 h-12 rounded-full text-white text-base font-black flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: getAvatarColor(
                        selectedMember.name,
                        selectedMember.avatarColor
                      ),
                    }}
                    fallback={getInitials(selectedMember.name)}
                  />
                  <div className="min-w-0">
                    <h2 className="text-lg font-black text-slate-900 truncate">
                      {selectedMember.name}
                    </h2>
                    <p className="text-xs text-slate-500 truncate">
                      {selectedMember.email ||
                        (selectedMember.username ? `@${selectedMember.username}` : selectedMember.phone || '')}
                    </p>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {isFullAccessAdmin(selectedMember, users) ? (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-300 text-[11px] font-bold">
                          Full-Access Admin (All Pages)
                        </span>
                      ) : normalizeRole(selectedMember.role) === 'admin' ? (
                        <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-900 border border-orange-300 text-[11px] font-bold">
                          Admin (Team-Scoped)
                        </span>
                      ) : null}
                      {memberTeams.map((tid) => {
                        const tm = getTeamMeta(tid);
                        if (!tm) return null;
                        return (
                          <span
                            key={tid}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${TEAM_SOLID_BADGE[tid]}`}
                          >
                            {tm.shortLabel}
                          </span>
                        );
                      })}
                      {memberFare2List.map((fid) => {
                        const f2 = getScoutFare2Meta(fid);
                        if (!f2) return null;
                        return (
                          <span
                            key={fid}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${f2.chipClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${f2.dotClass}`} />
                            {f2.label}
                          </span>
                        );
                      })}
                      {memberTeams.length === 0 && !isFullAccessAdmin(selectedMember, users) && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold">
                          0 Teams Assigned
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMemberId(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto space-y-5 flex-1">
                {/* Warning Note if non-full-admin account has 0 teams */}
                {memberTeams.length === 0 && !isFullAccessAdmin(selectedMember, users) && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-950">
                      <span className="font-black">Note:</span> This account does not belong to any team yet. Every member should be assigned to at least 1 of the 6 Store Teams below.
                    </div>
                  </div>
                )}

                {/* Team Membership Quick Switcher (Full Admin edits all 6; others read-only) */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                      {fullAccessAdmin
                        ? `Assigned Store Teams (${memberTeams.length} of 6 — tap to add/remove)`
                        : `Assigned Store Teams`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {fullAccessAdmin ? (
                      STORE_TEAMS.map((team) => {
                        const active = memberTeamsSet.has(team.id);
                        return (
                          <button
                            key={team.id}
                            type="button"
                            onClick={() =>
                              active
                                ? requestRemoveUserFromTeam(selectedMember.id, team.id)
                                : requestAddUserToTeam(selectedMember.id, team.id)
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 transition-colors ${
                              active
                                ? team.activeButtonClass
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                active ? 'bg-white' : team.dotClass
                              }`}
                            />
                            <span>{team.shortLabel}</span>
                          </button>
                        );
                      })
                    ) : memberTeams.length === 0 ? (
                      <span className="text-xs text-slate-500 italic">No Store Teams assigned</span>
                    ) : (
                      visibleStoreTeams
                        .filter((t) => memberTeamsSet.has(t.id))
                        .map((team) => (
                          <span
                            key={team.id}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 ${team.chipClass}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${team.dotClass}`} />
                            <span>{team.shortLabel}</span>
                          </span>
                        ))
                    )}
                  </div>
                </div>

                {/* Summary Strip */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
                    <div className="text-lg font-black font-mono tabular-nums text-indigo-900">
                      {currentEventsOnly.length}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-indigo-700">
                      Active Events
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                    <div className="text-lg font-black font-mono tabular-nums text-blue-900">
                      {currentTasksOnly.length}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-blue-700">
                      Active Tasks
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                    <div className="text-lg font-black font-mono tabular-nums text-amber-900">
                      {activeMemberBookings.length}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-amber-700">
                      Active Orders
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-lg font-black font-mono tabular-nums text-emerald-900">
                      {selectedMemberEvents.past.length}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-emerald-700">
                      Completed
                    </div>
                  </div>
                </div>

                {/* Section 1: Currently Holding (Events, Tasks, Connected Bookings) */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Currently Holding ({totalHoldingNow})
                  </h3>
                  {totalHoldingNow === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-600 text-center space-y-1">
                      <div className="font-bold text-slate-800">
                        Not holding any active Event, Task, or Order right now.
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Use the button below to assign an Event or Task to {selectedMember.name}.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedMemberEvents.current.map((ev) => {
                        const col = getItemColumn(ev);
                        const tm = getTeamMeta(ev.team);
                        return (
                          <div
                            key={ev.id}
                            className="p-3.5 rounded-xl bg-white border border-slate-200 hover:border-blue-300 transition-colors space-y-2"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedMemberId(null);
                                setDetailItemId(ev.id);
                              }}
                              className="w-full text-left space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {tm && (
                                    <span
                                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${TEAM_SOLID_BADGE[tm.id]}`}
                                    >
                                      {tm.shortLabel}
                                    </span>
                                  )}
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                      ev.itemType === 'event'
                                        ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                        : 'bg-sky-50 text-sky-800 border-sky-200'
                                    }`}
                                  >
                                    {ev.itemType === 'event' ? 'Event' : 'Task'}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                      col === 'in_progress'
                                        ? 'bg-blue-50 text-blue-800 border border-blue-200'
                                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                                    }`}
                                  >
                                    {col === 'in_progress' ? 'In Progress' : 'Upcoming'}
                                  </span>
                                </div>
                                <span className="text-xs font-mono tabular-nums text-slate-500">
                                  {formatShortDate(ev.startDate)}
                                </span>
                              </div>
                              <div className="text-sm font-bold text-slate-900">{ev.title}</div>
                              {ev.notes && (
                                <div className="text-xs text-slate-500 line-clamp-2">{ev.notes}</div>
                              )}
                            </button>

                            {(ev.linkedBookingId || ev.linkedBatchId || ev.linkedOfferId) && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-100">
                                {ev.linkedBookingId && onOpenBooking && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedMemberId(null);
                                      onOpenBooking(ev.linkedBookingId!);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <CalendarCheck className="w-3 h-3" />
                                    <span>Open Linked Order</span>
                                  </button>
                                )}
                                {ev.linkedBatchId && onOpenSourcing && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedMemberId(null);
                                      onOpenSourcing();
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <Factory className="w-3 h-3" />
                                    <span>Open Sourcing Batch</span>
                                  </button>
                                )}
                                {ev.linkedOfferId && onOpenMarketing && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedMemberId(null);
                                      onOpenMarketing();
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-900 text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <Megaphone className="w-3 h-3" />
                                    <span>Open Offer</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {activeMemberBookings.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            if (onOpenBooking) {
                              setSelectedMemberId(null);
                              onOpenBooking(b.id);
                            }
                          }}
                          className="w-full text-left p-3.5 rounded-xl bg-amber-50/40 border border-amber-200 hover:border-amber-400 transition-colors space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-bold">
                              Assigned Client Order
                            </span>
                            <span className="text-[11px] font-mono font-bold text-slate-600 uppercase">
                              {b.status}
                            </span>
                          </div>
                          <div className="text-sm font-bold text-slate-900">
                            Order #{b.bookingNumber} — {b.clientName}
                          </div>
                          <div className="text-xs text-slate-600 font-mono tabular-nums">
                            {b.items.reduce((s, it) => s + it.quantity, 0)} units · {b.total.toFixed(2)} EGP
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 2: Previously Handled / Completed */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Previous &amp; Completed History ({selectedMemberEvents.past.length})
                  </h3>
                  {selectedMemberEvents.past.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-500 text-center">
                      No previous or completed events recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedMemberEvents.past.map((ev) => {
                        const tm = getTeamMeta(ev.team);
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => {
                              setSelectedMemberId(null);
                              setDetailItemId(ev.id);
                            }}
                            className="w-full text-left p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-emerald-300 transition-colors space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {tm && (
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${TEAM_SOLID_BADGE[tm.id]}`}
                                  >
                                    {tm.shortLabel}
                                  </span>
                                )}
                                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" />
                                  {getItemColumn(ev) === 'done' ? 'Done' : 'Past Event'}
                                </span>
                              </div>
                              <span className="text-xs font-mono tabular-nums text-slate-500">
                                {formatShortDate(ev.startDate)}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-slate-800">{ev.title}</div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedMember;
                    const firstTeam = memberTeams[0] || 'purchases';
                    setSelectedMemberId(null);
                    openCreateCardModal('upcoming', firstTeam, target);
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Assign New Event / Task</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMemberId(null)}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* CONFIRM TEAM / FERA2 / LEADER CHANGE MODAL (Green Yes / Red No) */}
      {pendingMemberChange && (() => {
        const dotClass =
          pendingMemberChange.kind === 'add-team' || pendingMemberChange.kind === 'remove-team'
            ? pendingMemberChange.team.dotClass
            : getScoutFare2Meta(pendingMemberChange.fare2Id)?.dotClass || 'bg-emerald-600';

        const headerTitle =
          pendingMemberChange.kind === 'add-team' || pendingMemberChange.kind === 'remove-team'
            ? 'Confirm Team Assignment'
            : pendingMemberChange.kind === 'toggle-fare2'
            ? 'Confirm Scout Fera2 Change'
            : 'Confirm Fera2 Leader Change';

        const handleConfirm = () => {
          if (pendingMemberChange.kind === 'add-team') {
            assignUserToTeam(pendingMemberChange.user.id, pendingMemberChange.team.id);
          } else if (pendingMemberChange.kind === 'remove-team') {
            toggleUserTeam(pendingMemberChange.user.id, pendingMemberChange.team.id);
          } else if (pendingMemberChange.kind === 'toggle-fare2') {
            toggleUserFare2(pendingMemberChange.user.id, pendingMemberChange.fare2Id);
          } else if (pendingMemberChange.kind === 'set-fare2-leader') {
            handleSetFare2Leader(
              pendingMemberChange.fare2Id,
              pendingMemberChange.newUser?.id || ''
            );
          }
          setPendingMemberChange(null);
        };

        return (
          <div className="fixed inset-0 z-[130] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`w-3 h-3 rounded-full ${dotClass}`} />
                  <h3 className="text-base font-black text-slate-900">{headerTitle}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingMemberChange(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3">
                {pendingMemberChange.kind === 'add-team' && (
                  <>
                    <p className="text-sm font-bold text-slate-900">
                      Are you sure you want to add{' '}
                      <span className="text-blue-700">{pendingMemberChange.user.name}</span> to{' '}
                      <span className="underline decoration-slate-300 underline-offset-2">
                        {pendingMemberChange.team.label}
                      </span>
                      ?
                    </p>

                    {pendingMemberChange.existingTeams.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                        <div className="text-xs font-bold text-amber-900">
                          {pendingMemberChange.user.name} is already assigned to{' '}
                          {pendingMemberChange.existingTeams.map((t) => t.label).join(', ')}. Adding
                          them to {pendingMemberChange.team.label} means they will now be in{' '}
                          <span className="font-black">
                            {pendingMemberChange.existingTeams.length + 1} teams
                          </span>
                          .
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {pendingMemberChange.existingTeams.map((t) => (
                            <span
                              key={t.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${t.chipClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${t.dotClass}`} />
                              {t.shortLabel}
                            </span>
                          ))}
                          <span className="text-xs font-black text-amber-700">+</span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${pendingMemberChange.team.chipClass}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${pendingMemberChange.team.dotClass}`}
                            />
                            {pendingMemberChange.team.shortLabel}
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {pendingMemberChange.kind === 'remove-team' && (
                  <>
                    <p className="text-sm font-bold text-slate-900">
                      Are you sure you want to remove{' '}
                      <span className="text-blue-700">{pendingMemberChange.user.name}</span> from{' '}
                      <span className="underline decoration-slate-300 underline-offset-2">
                        {pendingMemberChange.team.label}
                      </span>
                      ?
                    </p>
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                      <div className="text-xs font-bold text-amber-900">
                        {pendingMemberChange.remainingTeams.length > 0
                          ? `They will remain assigned to ${pendingMemberChange.remainingTeams
                              .map((t) => t.label)
                              .join(', ')} (${pendingMemberChange.remainingTeams.length} team${
                              pendingMemberChange.remainingTeams.length > 1 ? 's' : ''
                            }).`
                          : 'They will no longer be assigned to any store team.'}
                      </div>
                      {pendingMemberChange.remainingTeams.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {pendingMemberChange.remainingTeams.map((t) => (
                            <span
                              key={t.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${t.chipClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${t.dotClass}`} />
                              {t.shortLabel}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {pendingMemberChange.kind === 'toggle-fare2' && (() => {
                  const fm = getScoutFare2Meta(pendingMemberChange.fare2Id);
                  const existingMeta = pendingMemberChange.existingFare2Ids
                    .map((id) => getScoutFare2Meta(id))
                    .filter((m): m is NonNullable<ReturnType<typeof getScoutFare2Meta>> => Boolean(m));
                  return (
                    <>
                      <p className="text-sm font-bold text-slate-900">
                        {pendingMemberChange.adding ? (
                          <>
                            Are you sure you want to add{' '}
                            <span className="text-blue-700">{pendingMemberChange.user.name}</span> to{' '}
                            <span className="underline decoration-slate-300 underline-offset-2">
                              {fm?.label || pendingMemberChange.fare2Id}
                            </span>
                            ?
                          </>
                        ) : (
                          <>
                            Are you sure you want to remove{' '}
                            <span className="text-blue-700">{pendingMemberChange.user.name}</span>{' '}
                            from{' '}
                            <span className="underline decoration-slate-300 underline-offset-2">
                              {fm?.label || pendingMemberChange.fare2Id}
                            </span>
                            ?
                          </>
                        )}
                      </p>
                      {pendingMemberChange.adding && existingMeta.length > 0 && fm && (
                        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                          <div className="text-xs font-bold text-amber-900">
                            {pendingMemberChange.user.name} is already assigned to{' '}
                            {existingMeta.map((m) => m.label).join(', ')}. Adding {fm.label} means
                            they will now be in{' '}
                            <span className="font-black">
                              {existingMeta.length + 1} Scout Fera2
                            </span>
                            .
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {existingMeta.map((m) => (
                              <span
                                key={m.id}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${m.chipClass}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${m.dotClass}`} />
                                {m.label}
                              </span>
                            ))}
                            <span className="text-xs font-black text-amber-700">+</span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${fm.chipClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${fm.dotClass}`} />
                              {fm.label}
                            </span>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}

                {pendingMemberChange.kind === 'set-fare2-leader' && (() => {
                  const fm = getScoutFare2Meta(pendingMemberChange.fare2Id);
                  return (
                    <p className="text-sm font-bold text-slate-900">
                      {pendingMemberChange.previousLeaderName && pendingMemberChange.newUser ? (
                        <>
                          Are you sure you want to change the{' '}
                          <span className="underline decoration-slate-300 underline-offset-2">
                            {fm?.label || pendingMemberChange.fare2Id}
                          </span>{' '}
                          leader from{' '}
                          <span className="text-rose-700">
                            {pendingMemberChange.previousLeaderName}
                          </span>{' '}
                          to{' '}
                          <span className="text-blue-700">{pendingMemberChange.newUser.name}</span>?
                        </>
                      ) : pendingMemberChange.newUser ? (
                        <>
                          Are you sure you want to assign{' '}
                          <span className="text-blue-700">{pendingMemberChange.newUser.name}</span>{' '}
                          as leader of{' '}
                          <span className="underline decoration-slate-300 underline-offset-2">
                            {fm?.label || pendingMemberChange.fare2Id}
                          </span>
                          ?
                        </>
                      ) : (
                        <>
                          Are you sure you want to remove{' '}
                          <span className="text-rose-700">
                            {pendingMemberChange.previousLeaderName}
                          </span>{' '}
                          as leader of{' '}
                          <span className="underline decoration-slate-300 underline-offset-2">
                            {fm?.label || pendingMemberChange.fare2Id}
                          </span>
                          ?
                        </>
                      )}
                    </p>
                  );
                })()}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPendingMemberChange(null)}
                    className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-xs transition-colors"
                  >
                    No
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirm}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-xs transition-colors"
                  >
                    Yes
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
