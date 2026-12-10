import { Board, BoardAccount, BoardLeft, BoardStalled, BoardRunSpend, BoardGroup, BoardSession, Bot, botTitle, changesLine, formatElapsed, formatTokens, hideWorkspaces, isCrossing, isDrifting, limitLine, liveSessions, overlapLine, resumeWord, sessionName, spendLine, statusRank, statusWord, testsLine } from './agentBoard';
import { epicRef, IdeaListEntry, ideaCounts, ideaStatusLabel, typeLabel } from './idea';
import { InboxItem, elapsed, groupByWorkspace, itemDetail, itemName, itemTitle, openableUrl } from './watchInbox';

/**
 * Everything the sidebar page shows, decided here so the page only draws.
 * No vscode import: this runs in plain node tests.
 */

export type SessionNode = { kind: 'session'; session: BoardSession };
export type InboxNode = { kind: 'item'; item: InboxItem };
export type LeftNode = { kind: 'left'; id: string };
export type StalledNode = { kind: 'stalled'; link: string; workspace: string; prompt: string };
export type IdeaNode = { kind: 'idea'; slug: string; file?: string; hidden?: boolean };
export type Tone = 'ask' | 'bad' | 'live' | 'quiet';

export interface UsageWindow {
    name: '5h' | '7d';
    label: string;
    percent: number;
    resets: string;
    warn: string;
}

export interface SessionRow {
    id: string;
    title: string;
    clause: string;
    tooltip: string;
    elapsed: string;
    tone: Tone;
    crossing: boolean;
    front: boolean;
    can: ('chat' | 'allow' | 'fresh' | 'pr')[];
    node: SessionNode;
}

export interface InboxRow {
    key: string;
    name: string;
    detail: string;
    tooltip: string;
    elapsed: string;
    tone: Tone;
    url?: string;
    can: ('work' | 'open' | 'ignore' | 'unblock' | 'pr')[];
    node: InboxNode;
}

/** One card of `corgi agent kanban --json`, the fields the page reads. */
export interface KanbanCard {
    ref?: string;
    key?: string;
    title?: string;
    url?: string;
    workspace?: string;
    column?: string;
    why?: string;
    updatedAt?: string;
    fix?: { running?: boolean; outcome?: string; prs?: string[] };
    standing?: { word?: string };
    now?: { doing?: string; model?: string; agent?: string };
    cost?: { tokens?: number; usd?: number; runs?: number; sessions?: number; minutes?: number; models?: string[]; agents?: string[] };
    feature?: { ref?: string; title?: string };
    after?: string[];
    owner?: string;
    priority?: string;
    due?: string;
    overdue?: boolean;
    waitsFor?: string[];
    triage?: boolean;
    cycle?: string;
    unreviewed?: string;
    links?: { url?: string; source?: string; label?: string }[];
}

export interface KanbanFeature {
    ref: string;
    title?: string;
    workspace?: string;
    url?: string;
    state?: string;
    why?: string;
    waves?: string[][];
    total?: number;
    done?: number;
    cost?: KanbanCard['cost'];
    updatedAt?: string;
}

export interface BoardRow {
    key: string;
    title: string;
    detail: string;
    elapsed: string;
    tone: Tone;
    url?: string;
}

/** A registered workspace as `corgi agent workspaces --json` and `corgi agent watch --json` describe it. */
export interface WorkspaceInfo {
    id: string;
    absPath?: string;
    status?: string;
    /** the agents it tries, first choice first (corgi 2.30); absent = claude */
    agents?: string[];
}

export interface WatchedWorkspace {
    workspace: string;
    action?: string;
    sources?: string[];
    planReview?: string;
}

/** Sessions on one ticket or branch: the group header the page draws when folded by ticket. */
export interface TicketGroup {
    key: string;
    detail: string;
    url?: string;
    rows: SessionRow[];
}

export interface WorkspaceRow {
    id: string;
    detail: string;
    paused: boolean;
    watch: string;
    tone: Tone;
}

export interface LeftRow {
    id: string;
    text: string;
    detail: string;
    elapsed: string;
    done: boolean;
    tone: Tone;
    url?: string;
    node: LeftNode;
}

export interface StalledRow {
    title: string;
    detail: string;
    elapsed: string;
    action: 'merge' | 'work';
    url: string;
    node: StalledNode;
}

/** One idea page in the sidebar: its name, where it stands, what waits. */
export interface IdeaRow {
    slug: string;
    title: string;
    /** "idea", "spec", "HLD", "RFC": the pill after the name. */
    type: string;
    detail: string;
    tooltip: string;
    elapsed: string;
    tone: Tone;
    node: IdeaNode;
    /** The workspace it belongs to: the sidebar groups by it. */
    workspace: string;
    /** Put away with corgi idea hide: shown only under Show hidden. */
    hidden: boolean;
}

export interface SpendView {
    line: string;
    detail: string;
    days: { day: string; usd: number; height: number }[];
}

export interface YourTurn {
    left: LeftRow[];
    stalled: StalledRow[];
    spend?: SpendView;
    check?: { headline: string; lines: string[] };
    open: number;
}

export interface DaemonInfo {
    pid?: number;
    version?: string;
}

export interface SidebarState {
    daemon: { running: boolean; version: string; muted: string };
    accounts: { profile: string; agent: string; sessions: number; windows: UsageWindow[]; note: string }[];
    inbox: { workspace: string; rows: InboxRow[] }[];
    board: { column: string; rows: BoardRow[] }[];
    sessions: { workspace: string; rows: SessionRow[] }[];
    /** The same live sessions folded by ticket or branch; empty when the daemon publishes no groups. */
    tickets: TicketGroup[];
    ended: SessionRow[];
    workspaces: WorkspaceRow[];
    /** Idea pages (`corgi idea list`), the last changed first. */
    ideas: IdeaRow[];
    turn: YourTurn;
    /** `waiting` is sessions stopped on you right now: the one number worth a badge on the icon. */
    counts: { inbox: number; active: number; board: number; turn: number; waiting: number };
    profiles: string[];
    /** False when the corgi binary is not on the machine: the page shows how to install it. */
    installed: boolean;
}

/** "resets in 40m" / "resets in 3h" / "resets in 5d"; "" without a time ahead. */
function resetsIn(at: string | undefined, now: Date): string {
    if (!at) {
        return '';
    }
    const ms = Date.parse(at) - now.getTime();
    if (Number.isNaN(ms) || ms <= 0) {
        return '';
    }
    const minutes = Math.round(ms / 60_000);
    if (minutes < 60) {
        return `resets in ${minutes}m`;
    }
    const hours = Math.round(minutes / 60);
    if (hours < 48) {
        return `resets in ${hours}h`;
    }
    return `resets in ${Math.round(hours / 24)}d`;
}

const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));

export function usageWindows(a: BoardAccount, now: Date): UsageWindow[] {
    const out: UsageWindow[] = [];
    const five = a.limits?.fiveHour;
    if (five && typeof five.percent === 'number') {
        const f = a.forecast?.fiveHour;
        const runsOut = f && f.safe === false && f.exhaustAt ? new Date(f.exhaustAt) : undefined;
        const warn = runsOut && !Number.isNaN(runsOut.getTime()) ? `runs out ${runsOut.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
        // codex logs one window, the fuller of its two; it has no name of its own.
        out.push({ name: '5h', label: a.agent === 'codex' ? 'Window' : 'Session (5h)', percent: clamp(five.percent), resets: resetsIn(five.resetsAt, now), warn });
    }
    const seven = a.limits?.sevenDay;
    if (seven && typeof seven.percent === 'number') {
        out.push({ name: '7d', label: 'Weekly (7d)', percent: clamp(seven.percent), resets: resetsIn(seven.resetsAt, now), warn: '' });
    }
    return out;
}

/** Sessions grouped by workspace, alphabetically; needs-input first within each. */
export function groupSessions(board: Board | undefined): { label: string; sessions: BoardSession[] }[] {
    const groups = new Map<string, BoardSession[]>();
    for (const s of liveSessions(board)) {
        const key = s.label || s.display || '?';
        groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    return [...groups.entries()]
        .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
        .map(([label, sessions]) => ({
            label,
            sessions: sessions.sort((a, b) => (statusRank[a.status ?? ''] ?? 9) - (statusRank[b.status ?? ''] ?? 9)),
        }));
}

/** The daemon's groups as page rows; sessions on no ticket land last under an empty key. */
export function ticketGroups(groups: BoardGroup[] | null | undefined, rows: SessionRow[]): TicketGroup[] {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const taken = new Set<string>();
    const out: TicketGroup[] = [];
    for (const g of groups ?? []) {
        const members = (g.sessions ?? []).map((id) => byId.get(id)).filter((r): r is SessionRow => !!r);
        if (!members.length) {
            continue;
        }
        members.forEach((r) => taken.add(r.id));
        const bits = [
            g.workspaces?.length ? g.workspaces.join(', ') : '',
            g.branches?.length && g.branches.length !== 1 ? `${g.branches.length} branches` : g.branches?.[0] && g.branches[0] !== g.key ? g.branches[0] : '',
            g.worktrees?.length ? `${g.worktrees.length} worktree${g.worktrees.length === 1 ? '' : 's'}` : '',
            g.prs?.length ? `${g.prs.length} PR${g.prs.length === 1 ? '' : 's'}` : '',
            g.attempts ? `${g.attempts} attempts` : '',
        ].filter(Boolean);
        const url = [g.ticket, ...(g.prs ?? [])].find((u) => u && /^https:\/\//.test(u));
        out.push({ key: g.key, detail: bits.join(' · '), url, rows: members });
    }
    const rest = rows.filter((r) => !taken.has(r.id));
    if (out.length && rest.length) {
        out.push({ key: '', detail: '', rows: rest });
    }
    return out;
}

export function sessionRow(s: BoardSession, bots: Bot[], now: Date, front = ''): SessionRow {
    const bot = s.bot ? bots.find((b) => b.name === s.bot) : undefined;
    const drifting = isDrifting(s);
    const crossing = isCrossing(s);
    // A limit with a plan says when, before anything else: a drift note or a
    // status word would read as something to do, and there is nothing to do.
    const meta = [resumeWord(s, now) || (drifting ? 'drifting' : statusWord(s.status))];
    // After the status, one of: the drift reason, who else is on its files,
    // the permission, the note, the limit, what it is doing, the branch.
    if (drifting) {
        meta.push(s.drift![0]);
    } else if (crossing) {
        meta.push(`⚠ ${overlapLine(s)}`);
    } else if (s.pending?.tool) {
        meta.push(`asks ${s.pending.tool}`);
    } else if (s.note) {
        meta.push(`"${s.note}"`);
    } else if (limitLine(s, now)) {
        meta.push(limitLine(s, now));
    } else if (s.detail) {
        meta.push(s.detail);
    } else if (s.branch) {
        meta.push(s.branch);
    }
    for (const line of [changesLine(s), testsLine(s), spendLine(s)]) {
        if (line) {
            meta.push(line);
        }
    }
    if (typeof s.context?.percent === 'number' && s.context.percent > 0) {
        meta.push(`ctx ${s.context.percent}%`);
    }
    if (s.agent && s.agent !== 'claude') {
        meta.push(s.agent);
    }
    const tooltip = [
        s.display || s.label,
        s.cwd,
        s.branch ? `branch ${s.branch}` : '',
        s.profile ? `account ${s.profile}` : '',
        s.host?.kind,
        s.summary ? `\n${s.summary}` : '',
        s.pr ? `\n${s.pr}` : '',
        drifting ? `\ndrifting:\n${s.drift!.join('\n')}` : '',
        s.changes?.touched?.length ? `\ntouching: ${s.changes.touched.join(', ')}` : '',
        crossing ? `\ncrossing streams:\n${(s.overlap ?? []).map((o) => (o.sameCheckout ? `same checkout as ${o.session}` : `${o.session} on ${(o.files ?? []).join(', ')}`)).join('\n')}` : '',
        s.tests ? `\n${testsLine(s)}${s.tests.at ? ` · ${formatElapsed(s.tests.at, now)}` : ''}` : '',
        s.spend?.tokens ? `\nspent ${formatTokens(s.spend.tokens)} tokens${s.spend.turns ? ` over ${s.spend.turns} turns` : ''}${s.cap ? ` · budget ${formatTokens(s.cap)}` : ''}${s.overCap ? ' · OVER BUDGET' : ''}` : '',
    ].filter(Boolean).join('\n');
    const tone: Tone = drifting || s.overCap ? 'bad' : s.status === 'needs_input' ? 'ask' : s.status === 'working' ? 'live' : 'quiet';
    const can: SessionRow['can'] = ['chat'];
    if (s.pending) {
        can.push('allow');
    }
    if (drifting) {
        can.push('fresh');
    }
    if (s.pr) {
        can.push('pr');
    }
    return {
        id: s.id,
        title: bot ? botTitle(bot) : s.title || sessionName(s),
        clause: meta.join(' · '),
        tooltip,
        elapsed: formatElapsed(s.statusSince, now),
        tone,
        crossing,
        front: !!front && s.id === front,
        can,
        node: { kind: 'session', session: s },
    };
}

export function inboxRow(item: InboxItem, now: number): InboxRow {
    const url = openableUrl(item);
    const issue = (item.kind ?? '').startsWith('issue.') || item.kind === 'task';
    const can: InboxRow['can'] = [];
    if (issue) {
        can.push('work');
    }
    if (url) {
        can.push('open');
    }
    can.push('ignore');
    if (item.blocked) {
        can.push('unblock');
    }
    if (item.pr) {
        can.push('pr');
    }
    // itemDetail ends with the wait; the row shows that on its right instead.
    const waited = elapsed(item.at, now);
    let detail = itemDetail(item, now);
    if (waited && detail.endsWith(waited)) {
        detail = detail.slice(0, -waited.length).replace(/ · $/, '');
    }
    return {
        key: item.key,
        name: itemTitle(item),
        detail,
        tooltip: [item.title ? `${itemName(item)} · ${item.title}` : itemName(item), item.author && item.body ? `${item.author}: ${item.body}` : '', item.blocked ? `blocked: ${item.blocked}` : ''].filter(Boolean).join('\n'),
        elapsed: waited,
        tone: item.blocked ? 'bad' : item.session ? 'ask' : 'quiet',
        url,
        can,
        node: { kind: 'item', item },
    };
}

/** The kanban's column order; anything else lands after these. */
export const boardColumns = ['Features', 'Inbox', 'Ready', 'Running', 'Blocked', 'Review', 'Done'];

export function planClause(c: KanbanCard): string {
    const bits: string[] = [];
    if (c.triage) {
        bits.push('waits for your yes');
    }
    if (c.priority) {
        bits.push(c.priority);
    }
    if (c.owner) {
        bits.push(`@${c.owner}`);
    }
    if (c.due) {
        bits.push(`${c.overdue ? 'late' : 'due'} ${c.due}`);
    }
    if (c.waitsFor?.length) {
        bits.push(`waits for ${c.waitsFor.join(', ')}`);
    }
    if (c.unreviewed) {
        bits.push(c.unreviewed);
    }
    if (c.cycle) {
        bits.push(c.cycle);
    }
    for (const l of c.links ?? []) {
        if (l.label && /^https?:\/\//.test(l.url ?? '')) {
            bits.push(l.label);
        }
    }
    return bits.join(' · ');
}

export function costClause(cost: KanbanCard['cost']): string {
    if (!cost || !(cost.tokens || cost.usd)) {
        return '';
    }
    const tok = cost.tokens ?? 0;
    const bits = [tok >= 1_000_000 ? `${(tok / 1_000_000).toFixed(1)}M tok` : tok >= 1000 ? `${Math.round(tok / 1000)}k tok` : tok ? `${tok} tok` : ''];
    if (cost.usd) {
        bits.push(`$${cost.usd.toFixed(2)}`);
    }
    if (cost.minutes && cost.minutes >= 1) {
        const hours = Math.floor(cost.minutes / 60);
        const rest = cost.minutes % 60;
        bits.push(hours ? (rest ? `${hours}h ${rest}m` : `${hours}h`) : `${rest}m`);
    }
    if (cost.models?.length) {
        bits.push(cost.models.join(', '));
    }
    if (cost.agents?.some((a) => a !== 'claude')) {
        bits.push(cost.agents.join(' + '));
    }
    return bits.filter(Boolean).join(' · ');
}

export function featureRow(f: KanbanFeature, now: number): BoardRow {
    const order = (f.waves ?? []).map((w) => w.join(' + ')).join(' → ');
    const tone: Tone = f.state === 'blocked' ? 'bad' : f.state === 'running' ? 'live' : f.state === 'done' ? 'quiet' : 'ask';
    const detail = [f.workspace, [f.state, f.why].filter(Boolean).join(' · '), order, costClause(f.cost)].filter(Boolean).join(' · ');
    const url = f.url && /^https:\/\//.test(f.url) ? f.url : undefined;
    return { key: `${f.workspace ?? ''}/${f.ref}`, title: `${f.ref}  ${f.title ?? ''}`.trim(), detail, elapsed: elapsed(f.updatedAt, now), tone, url };
}

/**
 * Cards by column, in the board's own order, newest first inside one. A
 * card the inbox section already shows (same key) is left out: it would be
 * the same line twice on one page.
 */
export function boardGroups(cards: KanbanCard[], now: number, shown: ReadonlySet<string> = new Set(), features: KanbanFeature[] = []): { column: string; rows: BoardRow[] }[] {
    const groups = new Map<string, BoardRow[]>();
    if (features.length) {
        groups.set('Features', features.filter((f) => f && f.ref).map((f) => featureRow(f, now)));
    }
    for (const c of cards) {
        if (!c.ref && !c.key) {
            continue;
        }
        if (c.key && shown.has(c.key)) {
            continue;
        }
        const column = c.column || 'Inbox';
        const running = !!c.fix?.running || column === 'Running';
        const tone: Tone = column === 'Blocked' || c.overdue ? 'bad' : running ? 'live' : column === 'Ready' || c.triage || c.unreviewed ? 'ask' : 'quiet';
        const live = c.now?.doing ? `now: ${[c.now.doing, c.now.model, c.now.agent && c.now.agent !== 'claude' ? c.now.agent : ''].filter(Boolean).join(' · ')}` : '';
        const part = c.feature?.ref ? `part of ${c.feature.ref}${c.after?.length ? ` · after ${c.after.join(', ')}` : ''}` : '';
        const detail = [c.workspace, live || c.why || c.standing?.word, c.fix?.running ? 'fix running' : c.fix?.prs?.length ? `PR ${c.fix.prs[c.fix.prs.length - 1]}` : '', part, planClause(c), costClause(c.cost)].filter(Boolean).join(' · ');
        const url = c.url && /^https:\/\//.test(c.url) ? c.url : undefined;
        groups.set(column, [...(groups.get(column) ?? []), { key: c.key || c.ref!, title: c.ref ? `${c.ref}  ${c.title ?? ''}`.trim() : c.title ?? '', detail, elapsed: elapsed(c.updatedAt, now), tone, url }]);
    }
    const rank = (col: string) => {
        const i = boardColumns.indexOf(col);
        return i < 0 ? boardColumns.length : i;
    };
    return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b)).map(([column, rows]) => ({ column, rows }));
}

/** Registered workspaces with what the daemon does for each. */
export function workspaceRows(list: WorkspaceInfo[], watched: WatchedWorkspace[], running: Set<string>, paused: Set<string>): WorkspaceRow[] {
    return list.map((w) => {
        const watch = watched.find((x) => x.workspace === w.id);
        const isPaused = paused.has(w.id);
        const bits = [isPaused ? 'paused' : running.has(w.id) ? 'supervised' : 'registered'];
        if (watch) {
            bits.push(`watch ${watch.action ?? 'notify'}${watch.sources?.length ? ` · ${watch.sources.join(', ')}` : ''}`);
            if (watch.planReview) {
                bits.push(watch.planReview === 'always' ? 'plan reviewed first' : `plan reviewed at ${watch.planReview.replace('risk', 'risk ')}`);
            }
        }
        if (w.agents?.length) {
            bits.push(w.agents.join(' → '));
        }
        if (w.status && w.status !== 'ok') {
            bits.push(w.status);
        }
        return { id: w.id, detail: bits.join(' · '), paused: isPaused, watch: watch?.action ?? '', tone: w.status && w.status !== 'ok' ? 'bad' : running.has(w.id) ? 'live' : 'quiet' };
    });
}

/** "muted until 3:30 PM" while a mute holds; "" otherwise. */
export function mutedLine(until: string | undefined, now: Date): string {
    if (!until) {
        return '';
    }
    const at = new Date(until.trim());
    if (Number.isNaN(at.getTime()) || at <= now) {
        return '';
    }
    return `muted until ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

export interface BuildInput {
    board?: Board;
    inbox: InboxItem[];
    hidden: readonly string[];
    bots: Bot[];
    now: Date;
    installed?: boolean;
    daemon?: DaemonInfo;
    mutedUntil?: string;
    cards?: KanbanCard[];
    features?: KanbanFeature[];
    workspaces?: WorkspaceInfo[];
    watched?: WatchedWorkspace[];
    running?: string[];
    paused?: string[];
    ideas?: IdeaListEntry[];
}

/** Idea pages as rows: building ones live, a draft with an open conversation asks, the rest quiet. */
export function ideaRows(list: IdeaListEntry[], now: Date): IdeaRow[] {
    return list.filter((i) => i && i.slug).map((i) => {
        const open = i.open ?? 0;
        const forAgent = i.forAgent ?? 0;
        const epic = epicRef(i.sent);
        const detail = [ideaStatusLabel(i.status), ideaCounts(open, forAgent), epic ? `epic ${epic}` : ''].filter(Boolean).join(' · ');
        return {
            slug: i.slug,
            title: i.name || i.title || i.slug,
            type: typeLabel(i.type),
            detail,
            tooltip: [i.title || i.name || i.slug, i.summary, i.workspace ? `workspace ${i.workspace}` : '', i.tags?.length ? i.tags.join(', ') : ''].filter(Boolean).join('\n'),
            elapsed: formatElapsed(i.updatedAt, now),
            tone: i.status === 'building' ? 'live' : i.status !== 'built' && open > 0 && forAgent < open ? 'ask' : 'quiet',
            node: { kind: 'idea', slug: i.slug, ...(i.file ? { file: i.file } : {}), ...(i.hidden ? { hidden: true } : {}) },
            workspace: i.workspace ?? '',
            hidden: Boolean(i.hidden),
        };
    });
}

export function build(input: BuildInput): SidebarState {
    const { inbox, hidden, bots, now } = input;
    const shown = hideWorkspaces(input.board, hidden);
    const front = shown?.frontSession ?? '';
    const groups = groupSessions(shown);
    const sessions = groups.length === 1
        ? [{ workspace: '', rows: groups[0].sessions.map((s) => sessionRow(s, bots, now, front)) }]
        : groups.map((g) => ({ workspace: g.label, rows: g.sessions.map((s) => sessionRow(s, bots, now, front)) }));
    const inboxGroups = groupByWorkspace(inbox);
    const inboxOut = inboxGroups.length === 1
        ? [{ workspace: '', rows: inboxGroups[0].items.map((i) => inboxRow(i, now.getTime())) }]
        : inboxGroups.map((g) => ({ workspace: g.workspace, rows: g.items.map((i) => inboxRow(i, now.getTime())) }));
    const live = liveSessions(shown);
    const tickets = ticketGroups(shown?.groups, sessions.flatMap((g) => g.rows));
    const ended = (shown?.sessions ?? []).filter((s) => s && s.id && s.status === 'gone').map((s) => sessionRow(s, bots, now));
    const accounts = shown?.accounts ?? [];
    const cards = input.cards ?? [];
    const inboxKeys = new Set(inbox.map((i) => i.key));
    const board = boardGroups(cards, now.getTime(), inboxKeys, input.features ?? []);
    const boardCount = board.filter((g) => g.column !== 'Done').reduce((n, g) => n + g.rows.length, 0);
    const turn = yourTurn(shown, now);
    return {
        daemon: { running: !!input.daemon?.pid, version: input.daemon?.version ?? '', muted: mutedLine(input.mutedUntil, now) },
        accounts: accounts.filter((a) => a.profile).map((a) => ({ profile: a.profile, agent: a.agent || 'claude', sessions: a.sessions ?? 0, windows: usageWindows(a, now), note: a.note ?? (usageWindows(a, now).length ? '' : 'usage not read yet') })),
        inbox: inboxOut,
        board,
        sessions,
        tickets,
        ended,
        workspaces: workspaceRows(input.workspaces ?? [], input.watched ?? [], new Set(input.running ?? []), new Set(input.paused ?? [])),
        ideas: ideaRows(input.ideas ?? [], now),
        turn,
        counts: { inbox: inbox.length, active: live.filter((s) => s.status === 'working' || s.status === 'needs_input').length, board: boardCount, turn: turn.open + turn.stalled.length, waiting: live.filter((s) => s.status === 'needs_input').length },
        profiles: accounts.map((a) => a.profile).filter(Boolean),
        installed: input.installed !== false,
    };
}

function usd(n: number): string {
    return n >= 10 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`;
}

export function leftRow(l: BoardLeft, now: Date): LeftRow {
    const done = !!l.doneAt;
    const where = [l.ref || l.title, l.workspace].filter(Boolean).join(' · ');
    return {
        id: l.id,
        text: l.text,
        detail: done ? `done · ${l.doneBy || 'closed'}${where ? ' · ' + where : ''}` : where,
        elapsed: formatElapsed(l.at, now),
        done,
        tone: done ? 'quiet' : l.kind === 'merge' ? 'ask' : 'quiet',
        url: l.url,
        node: { kind: 'left', id: l.id },
    };
}

export function stalledRow(p: BoardStalled, now: Date): StalledRow {
    return {
        title: p.ref,
        detail: p.why,
        elapsed: formatElapsed(p.since, now),
        action: p.action === 'merge' ? 'merge' : 'work',
        url: p.link,
        node: { kind: 'stalled', link: p.link, workspace: p.workspace ?? '', prompt: p.prompt ?? '' },
    };
}

export function spendView(s: BoardRunSpend | null | undefined): SpendView | undefined {
    if (!s || !s.weekRuns) {
        return undefined;
    }
    const days = (s.days ?? []).map((d) => ({ day: d.day, usd: d.usd }));
    const max = Math.max(0.01, ...days.map((d) => d.usd));
    const bits = [`${s.weekRuns} run${s.weekRuns === 1 ? '' : 's'}`];
    if (s.mergedPulls) {
        bits.push(`${s.mergedPulls} merged`);
    }
    if (s.perMergedPull) {
        bits.push(`${usd(s.perMergedPull)} per merged PR`);
    }
    const detail = [s.nothingRuns ? `${usd(s.nothingUSD)} on ${s.nothingRuns} that found nothing` : '', s.failedRuns ? `${s.failedRuns} failed` : '', s.skippedChecks ? `${s.skippedChecks} skipped a check` : ''].filter(Boolean).join(' · ');
    return {
        line: `This week ${usd(s.weekUSD)} · ${bits.join(' · ')}`,
        detail,
        days: days.map((d) => ({ ...d, height: Math.round((d.usd / max) * 100) })),
    };
}

export function yourTurn(board: Board | undefined, now: Date): YourTurn {
    const left = (board?.left ?? []).filter((l) => l && l.id).map((l) => leftRow(l, now));
    left.sort((a, b) => Number(a.done) - Number(b.done));
    const stalled = (board?.stalled ?? []).filter((p) => p && p.link).map((p) => stalledRow(p, now));
    const check = board?.selfCheck?.lines?.length ? { headline: board.selfCheck.headline ?? '', lines: board.selfCheck.lines } : undefined;
    return { left, stalled, spend: spendView(board?.runSpend), check, open: left.filter((l) => !l.done).length };
}
