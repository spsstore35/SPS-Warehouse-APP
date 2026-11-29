/**
 * Role & permission helpers for the UI. These only decide what to SHOW. The database (RLS) is
 * what actually enforces access.
 */

import type { CalendarItem, Role, StoreTeamId, User } from '../types/inventory';

export const VALID_STORE_TEAM_IDS: StoreTeamId[] = [
  'purchases',
  'troops',
  'inventory',
  'calendar',
  'marketing',
  'budgeting',
];

const SYNTHETIC_EMAIL_SUFFIX = '@noemail.sps.local';

export function isSyntheticNoEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase().endsWith(SYNTHETIC_EMAIL_SUFFIX));
}

export function getPublicUserEmail(email?: string | null): string | undefined {
  const clean = (email || '').trim().toLowerCase();
  if (!clean || isSyntheticNoEmail(clean)) return undefined;
  return clean;
}

export function buildSyntheticNoEmail(
  username?: string | null,
  phone?: string | null,
  fallbackId?: string
): string {
  const rawPart =
    normalizeUsername(username) ||
    normalizePhoneNumber(phone).replace(/[^a-zA-Z0-9]/g, '') ||
    (fallbackId ? fallbackId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) : '') ||
    String(Date.now());
  const safeSlug = rawPart.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32) || 'user';
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${safeSlug}.${suffix}${SYNTHETIC_EMAIL_SUFFIX}`;
}

export function normalizeUsername(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/\s+/g, '_');
}

export function normalizePhoneNumber(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0020') && digits.length >= 13) {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith('20') && digits.length === 12) {
    return `0${digits.slice(2)}`;
  }
  return cleaned.startsWith('+') ? `+${digits}` : digits;
}

export function getPhoneSearchVariants(raw?: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  const compact = trimmed.replace(/[\s\-().]/g, '');
  const digits = compact.replace(/\D/g, '');
  const set = new Set<string>();
  if (trimmed) set.add(trimmed);
  if (compact) set.add(compact);
  if (digits) {
    set.add(digits);
    set.add(`+${digits}`);
    if (digits.startsWith('00') && digits.length > 4) {
      set.add(digits.slice(2));
      set.add(`+${digits.slice(2)}`);
    }
    if (digits.startsWith('01') && digits.length === 11) {
      set.add(`20${digits.slice(1)}`);
      set.add(`+20${digits.slice(1)}`);
      set.add(`0020${digits.slice(1)}`);
    }
    if (digits.startsWith('201') && digits.length === 12) {
      set.add(`0${digits.slice(2)}`);
      set.add(`+${digits}`);
      set.add(`00${digits}`);
    }
    if (digits.startsWith('00201') && digits.length === 14) {
      set.add(`0${digits.slice(4)}`);
      set.add(digits.slice(2));
      set.add(`+${digits.slice(2)}`);
    }
  }
  return Array.from(set).filter((v) => v.length >= 4);
}

/**
 * Normalize raw role strings from DB into strict Role union
 */
export function normalizeRole(raw?: string | null): Role {
  const val = String(raw || '').trim().toLowerCase();
  if (
    val === 'full_admin' ||
    val === 'full-admin' ||
    val.includes('full_admin') ||
    val.includes('full access') ||
    val.includes('full-access')
  ) {
    return 'full_admin';
  }
  if (val === 'admin' || val.includes('admin')) return 'admin';
  if (val === 'leader' || val.includes('leader')) return 'leader';
  return 'worker';
}

export function isUserAdmin(user?: { role?: string; requestedRole?: string } | null): boolean {
  if (!user) return false;
  const role = String(user.role || '').trim().toLowerCase();
  const req = String(user.requestedRole || '').trim().toLowerCase();
  return (
    role === 'full_admin' ||
    role === 'admin' ||
    role.includes('admin') ||
    req === 'full_admin' ||
    req === 'admin' ||
    req.includes('admin')
  );
}

export function isUserLeader(user?: { role?: string; requestedRole?: string } | null): boolean {
  if (!user || isUserAdmin(user)) return false;
  const role = String(user.role || '').trim().toLowerCase();
  const req = String(user.requestedRole || '').trim().toLowerCase();
  return role === 'leader' || role.includes('leader') || req === 'leader' || req.includes('leader');
}

export function isUserStaff(user?: { role?: string; requestedRole?: string } | null): boolean {
  if (!user) return false;
  return !isUserAdmin(user) && !isUserLeader(user);
}

export function getUserAssignedTeams(
  user?: Pick<User, 'id' | 'assignedTeams'> | null
): StoreTeamId[] {
  if (!user) return [];
  return Array.isArray(user.assignedTeams) ? user.assignedTeams : [];
}

export function isExplicitFullAdmin(user?: User | null): boolean {
  if (!user || !isUserAdmin(user)) return false;
  const normRole = normalizeRole(user.role);
  const normReq = normalizeRole(user.requestedRole);
  return normRole === 'full_admin' || normReq === 'full_admin';
}

/**
 * Full-Access Admins see ALL pages across the store regardless of team assignments.
 * Regular Admins ('admin') and Staff ('worker') see pages strictly according to their assigned team(s).
 * Includes bootstrap safety when database has no explicit 'full_admin' yet.
 */
export function isFullAccessAdmin(user?: User | null, _allUsers?: User[]): boolean {
  // Only an explicit full_admin role from the database counts. (The old "no full_admin exists yet,
  // so any admin without teams is promoted" shortcut was removed: the first full_admin is created
  // with the SQL helper in the migration.) The real protection is RLS in the database.
  return isExplicitFullAdmin(user);
}

export function getEffectiveUserRole(user?: User | null, allUsers?: User[]): Role {
  if (!user) return 'worker';
  if (isUserLeader(user)) return 'leader';
  if (isFullAccessAdmin(user, allUsers)) return 'full_admin';
  if (isUserAdmin(user)) return 'admin';
  return 'worker';
}

/** True when the user is the ADMIN of this team (not just a member). Same rule the database uses (team_admin role in that team). */
function isAdminOfTeam(user: User, team: StoreTeamId): boolean {
  if (!isUserAdmin(user)) return false;
  if (Array.isArray(user.adminTeams)) return user.adminTeams.includes(team);
  return getUserAssignedTeams(user).includes(team);
}

const ALL_ADMIN_VIEWS = [
  'inventory',
  'bookings',
  'calendar',
  'board',
  'sourcing',
  'marketing',
  'budgeting',
  'analytics',
  'stock-approvals',
  'account-approvals',
  'add-product',
  'audit-log',
  'public-sales',
] as const;

export function getAllowedViewsForUser(user?: User | null, allUsers?: User[]): Set<string> {
  if (!user) return new Set();
  if (isUserLeader(user)) {
    return new Set(['inventory']);
  }
  if (isFullAccessAdmin(user, allUsers)) {
    return new Set<string>(ALL_ADMIN_VIEWS);
  }

  const isAdmin = isUserAdmin(user);
  const teams = getUserAssignedTeams(user);
  const allowed = new Set<string>(['inventory']);

  if (teams.length === 0) {
    if (!isAdmin) {
      allowed.add('worker-requests');
    }
    return allowed;
  }

  // Anyone in a team can view the Public Booking orders; managing items needs the troops admin (database rule).
  allowed.add('public-sales');
  teams.forEach((team) => {
    switch (team) {
      case 'purchases':
        allowed.add('calendar');
        allowed.add('board');
        allowed.add('sourcing');
        break;
      case 'troops':
        allowed.add('bookings');
        allowed.add('calendar');
        allowed.add('board');
        break;
      case 'inventory':
        allowed.add('calendar');
        allowed.add('board');
        allowed.add('stock-approvals');
        allowed.add('add-product');
        if (isAdminOfTeam(user, 'inventory')) allowed.add('audit-log'); // Stock Audit: inventory admin and full admin only (the database says the same)
        break;
      case 'calendar':
        allowed.add('calendar');
        allowed.add('board');
        break;
      case 'marketing':
        allowed.add('calendar');
        allowed.add('board');
        allowed.add('marketing');
        if (isAdminOfTeam(user, 'marketing')) allowed.add('audit-log'); // Marketing admin sees only the "Product photo requests" part of Stock Audit (the log itself stays inventory admin + full admin in the database)
        break;
      case 'budgeting':
        allowed.add('sourcing'); // view only (see isSourcingViewOnly); database already allows reading only
        allowed.add('bookings');
        allowed.add('calendar');
        allowed.add('board');
        allowed.add('analytics');
        allowed.add('budgeting');
        break;
      default:
        break;
    }
  });

  return allowed;
}

export function canUserAccessView(
  user: User | null | undefined,
  viewId: string,
  allUsers?: User[]
): boolean {
  if (!user) return false;
  return getAllowedViewsForUser(user, allUsers).has(viewId);
}

/** Budgeting people (staff and admins) may LOOK at Sourcing & Operations but never change it. */
export function isSourcingViewOnly(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return false;
  const teams = getUserAssignedTeams(user);
  return teams.includes('budgeting') && !teams.includes('purchases');
}

export function isUserMarketingMember(
  user?: Pick<User, 'id' | 'assignedTeams'> | null
): boolean {
  if (!user) return false;
  return getUserAssignedTeams(user).includes('marketing');
}

/** Full admin, or the admin of the Inventory team (the database lets them change every product field). */
export function canFullEditProducts(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  return isAdminOfTeam(user, 'inventory');
}

/**
 * Photos: full admin, Inventory admin and Marketing admin change a product photo directly.
 * They are also the people who approve photo requests (either team's admin can approve either team's requests).
 */
export function canDirectEditProductMedia(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  return isAdminOfTeam(user, 'inventory') || isAdminOfTeam(user, 'marketing');
}

/** Export CSV of the catalog (it includes stock counts): full admin and everyone in the Inventory team (staff and admins). */
export function canExportCatalogCsv(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  const t = getUserAssignedTeams(user);
  return t.includes('inventory') || t.includes('marketing');
}

/** Inventory staff and Marketing staff cannot change a photo themselves; they send a request. */
export function canRequestProductMedia(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user) || canDirectEditProductMedia(user, allUsers)) return false;
  const teams = getUserAssignedTeams(user);
  return teams.includes('inventory') || teams.includes('marketing');
}

/** Who sees the photo edit button (directly or as a request). Every other role does not. */
export function canEditProductMediaAndColors(user?: User | null, allUsers?: User[]): boolean {
  return canDirectEditProductMedia(user, allUsers) || canRequestProductMedia(user, allUsers);
}

export function getCalendarItemTeams(
  item?: Pick<CalendarItem, 'team' | 'teams' | 'isAllTeams'> | null
): { isAllTeams: boolean; teams: StoreTeamId[] } {
  if (!item) return { isAllTeams: false, teams: [] };
  if (item.isAllTeams || (item.team as unknown as string) === 'all') {
    return { isAllTeams: true, teams: [] };
  }
  const list: StoreTeamId[] = [];
  if (Array.isArray(item.teams)) {
    item.teams.forEach((t) => {
      if (VALID_STORE_TEAM_IDS.includes(t) && !list.includes(t)) {
        list.push(t);
      }
    });
  }
  if (item.team && VALID_STORE_TEAM_IDS.includes(item.team) && !list.includes(item.team)) {
    list.push(item.team);
  }
  return { isAllTeams: false, teams: list };
}

export function canUserSeeCalendarItem(
  user: User | null | undefined,
  item: Pick<CalendarItem, 'team' | 'teams' | 'isAllTeams' | 'createdById' | 'assignedToId'>,
  allUsers?: User[]
): boolean {
  if (!user) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;

  const { isAllTeams, teams } = getCalendarItemTeams(item);
  if (isAllTeams) return true;

  const myTeams = getUserAssignedTeams(user);
  if (teams.length === 0) {
    return (
      myTeams.includes('calendar') ||
      item.createdById === user.id ||
      item.assignedToId === user.id
    );
  }

  return teams.some((t) => myTeams.includes(t));
}

/**
 * Orders (Client Bookings) belong to the Scout Fera2 team (team id 'troops').
 * - Who can START or EDIT an order: full_admin, or a member of Scout Fera2 (staff send a request,
 *   the team_admin of Scout Fera2 or a full_admin approves).
 * - Budgeting (and everybody else) can only LOOK at orders.
 */
export function canUserEditBookings(
  user?: User | null,
  allUsers?: User[]
): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  return getUserAssignedTeams(user).includes('troops'); // only Scout Fera2 staff send order requests
}

/**
 * Who confirms a deposit / full payment (this is also the step that takes stock for the order):
 * full_admin, the team_admin of Scout Fera2 ('troops'), or the team_admin of Budgeting.
 * Staff only send a request.
 */
export function canUserConfirmPayments(
  user?: User | null,
  allUsers?: User[]
): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  if (!isUserAdmin(user)) return false;
  if (Array.isArray(user.adminTeams)) {
    return user.adminTeams.includes('troops') || user.adminTeams.includes('budgeting');
  }
  const teams = getUserAssignedTeams(user);
  return teams.includes('troops') || teams.includes('budgeting');
}

/**
 * Who can create / edit / delete an order directly (no request):
 * full_admin, or the team_admin of Scout Fera2 ('troops'). Same people approve staff requests.
 */
// Who may SEND a deposit/payment confirmation request: Scout Fera2 staff or budgeting staff
// (admins confirm directly, so they never need to send one).
export function canUserRequestPayments(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  const t = getUserAssignedTeams(user);
  return t.includes('troops') || t.includes('budgeting');
}

export function canUserManageOrders(
  user?: User | null,
  allUsers?: User[]
): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  if (!isUserAdmin(user)) return false;
  if (Array.isArray(user.adminTeams)) return user.adminTeams.includes('troops');
  return getUserAssignedTeams(user).includes('troops');
}

// Who may start the purchase for a shortage / low stock: full_admin or purchases admin only.
export function canUserStartShortagePurchase(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  if (!isUserAdmin(user)) return false;
  const teams = Array.isArray(user.adminTeams) ? user.adminTeams : getUserAssignedTeams(user);
  return teams.includes('purchases');
}

// Vendors (suppliers): full_admin or purchases admin (same as the database rule).
export function canUserManageVendors(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  if (!isUserAdmin(user)) return false;
  const teams = Array.isArray(user.adminTeams) ? user.adminTeams : getUserAssignedTeams(user);
  return teams.includes('purchases');
}

export function canUserManageTeamScope(
  user: User | null | undefined,
  teamScope: StoreTeamId,
  allUsers?: User[]
): boolean {
  if (!user || !isUserAdmin(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  // user_teams decides: team_admin only for the teams where this person has that role.
  if (Array.isArray(user.adminTeams)) return user.adminTeams.includes(teamScope);
  return getUserAssignedTeams(user).includes(teamScope);
}

export function getRoleDisplayName(role?: Role | string): string {
  const norm = normalizeRole(role);
  if (norm === 'full_admin') return 'Full-Access Admin';
  if (norm === 'admin') return 'Admin';
  if (norm === 'leader') return 'Scout Leader (Read-Only)';
  return 'Warehouse Staff';
}

/**
 * Scout sub-teams (Ashbal, Kashafeen, ...) the user belongs to, lower-cased. Empty = not assigned to any.
 */
export function getUserSubTeams(user?: Pick<User, 'assignedFare2'> | null): string[] {
  if (!user || !Array.isArray(user.assignedFare2)) return [];
  return user.assignedFare2.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean);
}

/**
 * Is this booking in the user's own sub-team? Full admins, users with no sub-team set, and bookings
 * with no sub-team yet all count as "own" (nobody gets locked out, no warning shown).
 */
export function isBookingInMySubTeam(
  user: User | null | undefined,
  booking?: { troopGroup?: string; assignedFare2?: string } | null
): boolean {
  if (!user || !booking) return true;
  if (isExplicitFullAdmin(user)) return true;
  const mine = getUserSubTeams(user);
  if (mine.length === 0) return true;
  const tg = String(booking.troopGroup || '').trim().toLowerCase();
  const af = String(booking.assignedFare2 || '').trim().toLowerCase();
  const known = ['ashbal', 'zahrat', 'kashafeen', 'morshedat', '3ashera 1', '3ashera 2'];
  const bookingTeam = known.includes(tg) ? tg : known.includes(af) ? af : '';
  if (!bookingTeam) return true;
  return mine.includes(bookingTeam);
}

/**
 * People who can be picked in an order's "Assign" dropdown: only members of the Scout Fera2 (troops)
 * team, not everybody in the app. People already assigned always stay in the list.
 */
export function getAssignableMembers(
  users: User[],
  subTeamId?: string | null,
  alwaysIncludeIds: Array<string | undefined> = []
): User[] {
  const keep = new Set(alwaysIncludeIds.filter(Boolean) as string[]);
  const troopsPeople = users.filter(
    (u) =>
      u.status === 'active' &&
      u.role !== 'leader' &&
      (keep.has(u.id) || isExplicitFullAdmin(u) || getUserAssignedTeams(u).includes('troops'))
  );
  void subTeamId; // everybody in the troops team can be picked, whatever their sub-team
  return troopsPeople.sort((a, b) => a.name.localeCompare(b.name));
}

/** Stock numbers: full admin and every team member (Inventory, Marketing, Troops, Purchases, Budgeting...). Not leaders, not workers without a team. Same rule as the database. */
export function canSeeStockQuantities(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  return getUserAssignedTeams(user).length > 0;
}

/** Who may send a "Request Count Adjustment": full admin, Inventory, Marketing, Troops. Purchases and Budgeting only view. */
export function canRequestStockAdjustment(user?: User | null, allUsers?: User[]): boolean {
  if (!user || isUserLeader(user)) return false;
  if (isFullAccessAdmin(user, allUsers)) return true;
  const t = getUserAssignedTeams(user);
  return t.includes('inventory') || t.includes('marketing') || t.includes('troops');
}
