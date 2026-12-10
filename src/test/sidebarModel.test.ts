import * as assert from 'node:assert';
import { boardGroups, build, ideaRows, inboxRow, mutedLine, sessionRow, ticketGroups, usageWindows, workspaceRows } from '../sidebarModel';
import type { Board, BoardSession } from '../agentBoard';

const now = new Date('2026-09-16T10:00:00Z');
const s = (over: Partial<BoardSession>): BoardSession => ({ id: 'a', label: 'api', status: 'working', statusSince: '2026-09-16T09:50:00Z', ...over });

describe('sidebarModel', () => {
    it('lists idea pages with where they stand and what waits', () => {
        const rows = ideaRows([
            { slug: 'coffee', title: 'Coffee shop scheduling', name: 'coffee', status: 'draft', open: 3, forAgent: 1, updatedAt: '2026-09-16T09:30:00Z', summary: 'shifts for baristas' },
            { slug: 'shop', title: 'Shop', type: 'spec', status: 'building', open: 0, forAgent: 0, sent: [{ kind: 'epic', ref: 'SHOP-12', url: 'https://j/12' }] },
            { slug: 'done', title: 'Done', type: 'rfc', status: 'built', open: 2, forAgent: 2, file: '/a/ideas/done/idea.md' },
        ], now);
        assert.deepStrictEqual(rows.map((r) => [r.title, r.type, r.detail, r.tone, r.elapsed]), [
            ['coffee', 'idea', 'draft · 3 open · 1 waiting on the agent', 'ask', '30m'],
            ['Shop', 'spec', 'building · 0 open · epic SHOP-12', 'live', ''],
            ['Done', 'RFC', 'built · 2 open · 2 waiting on the agent', 'quiet', ''],
        ]);
        assert.deepStrictEqual(rows[0].node, { kind: 'idea', slug: 'coffee' });
        assert.deepStrictEqual(rows[2].node, { kind: 'idea', slug: 'done', file: '/a/ideas/done/idea.md' }, 'the file rides on the node, so Edit needs no corgi idea path');
        assert.ok(rows[0].tooltip.includes('shifts for baristas'));
        assert.deepStrictEqual(build({ inbox: [], hidden: [], bots: [], now }).ideas, []);
        assert.strictEqual(build({ inbox: [], hidden: [], bots: [], now, ideas: [{ slug: 'a', title: 'A', status: 'draft', open: 0, forAgent: 0 }] }).ideas.length, 1);
    });
    it('folds sessions by the daemon groups, the rest under no ticket', () => {
        const rows = [s({ id: 'a', label: 'api' }), s({ id: 'b', label: 'web' }), s({ id: 'c', label: 'api' })].map((x) => sessionRow(x, [], now));
        const groups = ticketGroups([{ key: 'ABC-12', ticket: 'https://tracker/ABC-12', sessions: ['a', 'b', 'zz'], workspaces: ['api', 'web'], branches: ['feature/abc-12', 'feature/abc-12-web'], worktrees: ['/w/api/.corgi/wt'], prs: ['https://forge/p/1'] }], rows);
        assert.deepStrictEqual(groups.map((g) => [g.key, g.rows.map((r) => r.id)]), [['ABC-12', ['a', 'b']], ['', ['c']]]);
        assert.strictEqual(groups[0].detail, 'api, web · 2 branches · 1 worktree · 1 PR');
        assert.strictEqual(groups[0].url, 'https://tracker/ABC-12');
    });
    it('has no ticket groups when the daemon publishes none', () => {
        assert.deepStrictEqual(ticketGroups(undefined, [sessionRow(s({}), [], now)]), []);
        const state = build({ board: { sessions: [s({})] }, inbox: [], hidden: [], bots: [], now });
        assert.deepStrictEqual(state.tickets, []);
    });
    it('names the plan review on a watched workspace', () => {
        const rows = workspaceRows([{ id: 'api' }], [{ workspace: 'api', action: 'fix', planReview: 'risk>=7' }], new Set(), new Set());
        assert.ok(rows[0].detail.endsWith('plan reviewed at risk >=7'), rows[0].detail);
    });
    it('shows the agents a workspace tries, and a session run by another agent', () => {
        const rows = workspaceRows([{ id: 'api', agents: ['claude', 'codex'] }, { id: 'web' }], [], new Set(), new Set());
        assert.strictEqual(rows[0].detail, 'registered · claude → codex');
        assert.strictEqual(rows[1].detail, 'registered');
        assert.ok(sessionRow(s({ agent: 'codex' }), [], now).clause.includes('codex'));
        assert.ok(!sessionRow(s({ agent: 'claude' }), [], now).clause.includes('claude'));
    });
    it('draws two usage windows with when they reset', () => {
        const w = usageWindows({ profile: 'p', limits: { fiveHour: { percent: 12, resetsAt: '2026-09-16T13:00:00Z' }, sevenDay: { percent: 75, resetsAt: '2026-09-21T10:00:00Z' } } }, now);
        assert.deepStrictEqual(w.map((x) => [x.name, x.percent, x.resets]), [['5h', 12, 'resets in 3h'], ['7d', 75, 'resets in 5d']]);
    });
    it('says when the forecast runs out', () => {
        const w = usageWindows({ profile: 'p', limits: { fiveHour: { percent: 40 } }, forecast: { fiveHour: { safe: false, exhaustAt: '2026-09-16T11:30:00Z' } } }, now);
        assert.ok(w[0].warn.startsWith('runs out '));
        assert.strictEqual(w.length, 1);
    });
    it('clamps a percent past 100', () => {
        assert.strictEqual(usageWindows({ profile: 'p', limits: { fiveHour: { percent: 140 } } }, now)[0].percent, 100);
    });
    it('ranks a pending session as ask with allow in can', () => {
        const r = sessionRow(s({ status: 'needs_input', pending: { tool: 'Bash' } }), [], now);
        assert.strictEqual(r.tone, 'ask');
        assert.ok(r.can.includes('allow'));
        assert.ok(r.clause.startsWith('needs you · asks Bash'));
        assert.strictEqual(r.elapsed, '10m');
    });
    it('ranks a drifting session as bad with fresh in can', () => {
        const r = sessionRow(s({ drift: ['context 92%'] }), [], now);
        assert.strictEqual(r.tone, 'bad');
        assert.ok(r.can.includes('fresh'));
        assert.ok(r.clause.startsWith('drifting · context 92%'));
        assert.ok(r.tooltip.includes('drifting:\ncontext 92%'));
    });
    it('a limited session with a plan says when, even under a drift note', () => {
        const r = sessionRow(s({ status: 'limited', limit: 'quota', resumeAt: '2026-09-16T10:31:00Z', drift: ['diff is 20289 lines'] }), [], now);
        assert.ok(r.clause.startsWith('continues '), r.clause);
        assert.ok(r.clause.includes('diff is 20289 lines'));
        assert.strictEqual(sessionRow(s({ status: 'limited', limit: 'overload' }), [], now).clause.split(' · ')[0], 'retrying');
        assert.ok(sessionRow(s({ status: 'limited' }), [], now).clause.startsWith('limited'));
    });
    it('adds pr when the session linked one', () => {
        assert.ok(sessionRow(s({ pr: 'https://x/pr/1' }), [], now).can.includes('pr'));
    });
    it('marks a crossing session and names the other one', () => {
        const r = sessionRow(s({ overlap: [{ session: 'api·2', files: ['a.go'] }] }), [], now);
        assert.ok(r.crossing);
        assert.ok(r.clause.includes('api·2 on a.go'));
    });
    it('uses the bot title when the session runs as a bot', () => {
        assert.strictEqual(sessionRow(s({ bot: 'reviewer' }), [{ name: 'reviewer', title: 'Reviewer bot', workspace: 'api' }], now).title, 'Reviewer bot');
    });
    it('puts the branch, the diff, the tests and the context on the clause', () => {
        const r = sessionRow(s({ branch: 'feat/x', changes: { files: 2, lines: 39 }, tests: { ok: true }, context: { percent: 63 } }), [], now);
        assert.strictEqual(r.clause, 'working · feat/x · 2 files · 39 lines · tests ✓ · ctx 63%');
    });
    it('groups sessions by workspace only when there are two', () => {
        const one: Board = { sessions: [s({ id: '1' })] };
        const two: Board = { sessions: [s({ id: '1' }), s({ id: '2', label: 'web' })] };
        assert.deepStrictEqual(build({ board: one, inbox: [], hidden: [], bots: [], now }).sessions.map((g) => g.workspace), ['']);
        assert.deepStrictEqual(build({ board: two, inbox: [], hidden: [], bots: [], now }).sessions.map((g) => g.workspace), ['api', 'web']);
    });
    it('puts needs-input first inside a workspace', () => {
        const b: Board = { sessions: [s({ id: '1' }), s({ id: '2', status: 'needs_input' })] };
        assert.deepStrictEqual(build({ board: b, inbox: [], hidden: [], bots: [], now }).sessions[0].rows.map((r) => r.id), ['2', '1']);
    });
    it('drops hidden workspaces and counts the rest', () => {
        const b: Board = { sessions: [s({ id: '1' }), s({ id: '2', label: 'web', status: 'needs_input' }), s({ id: '3', status: 'done' })] };
        const st = build({ board: b, inbox: [], hidden: ['web'], bots: [], now });
        assert.strictEqual(st.sessions[0].rows.length, 2);
        assert.deepStrictEqual(st.counts, { inbox: 0, active: 1, board: 0, turn: 0, waiting: 0 });
    });
    it('counts as waiting only sessions stopped on you, whatever else is on the list', () => {
        const b: Board = { sessions: [s({ id: '1' }), s({ id: '2', status: 'needs_input' }), s({ id: '3', status: 'done' })] };
        const st = build({ board: b, inbox: [], hidden: [], bots: [], now });
        assert.strictEqual(st.counts.waiting, 1);
        assert.strictEqual(st.counts.active, 2);
    });
    it('says when corgi is not installed', () => {
        assert.strictEqual(build({ board: undefined, inbox: [], hidden: [], bots: [], now }).installed, true);
        assert.strictEqual(build({ board: undefined, inbox: [], hidden: [], bots: [], now, installed: false }).installed, false);
    });
    it('keeps an account without limits, with a note and its agent', () => {
        const b: Board = { accounts: [{ profile: 'a' }, { profile: 'b', limits: { fiveHour: { percent: 5 } } }, { profile: 'codex', agent: 'codex', limits: { fiveHour: { percent: 61 } } }] };
        const accounts = build({ board: b, inbox: [], hidden: [], bots: [], now }).accounts;
        assert.deepStrictEqual(accounts.map((a) => [a.profile, a.agent, a.windows.length, a.note]), [['a', 'claude', 0, 'usage not read yet'], ['b', 'claude', 1, ''], ['codex', 'codex', 1, '']]);
        assert.strictEqual(accounts[2].windows[0].label, 'Window');
        assert.strictEqual(accounts[1].windows[0].label, 'Session (5h)');
    });
    it('leaves a card out of the board when the inbox shows it, and counts what stays', () => {
        const st = build({ board: undefined, inbox: [{ key: 'k1', workspace: 'api' }], hidden: [], bots: [], now, cards: [{ key: 'k1', ref: 'A-1', column: 'Inbox' }, { key: 'k2', ref: 'A-2', column: 'Ready', updatedAt: '0001-01-01T00:00:00Z' }] });
        assert.deepStrictEqual(st.board.map((g) => [g.column, g.rows.map((r) => r.key)]), [['Ready', ['k2']]]);
        assert.strictEqual(st.counts.board, 1);
        assert.strictEqual(st.board[0].rows[0].elapsed, '');
    });
    it('marks a blocked inbox row bad with unblock, and an issue with work', () => {
        const r = inboxRow({ key: 'k', ref: 'IMP-1', kind: 'issue.new', blocked: 'breaker', url: 'https://t/1' }, now.getTime());
        assert.strictEqual(r.tone, 'bad');
        assert.deepStrictEqual(r.can, ['work', 'open', 'ignore', 'unblock']);
        assert.strictEqual(r.url, 'https://t/1');
        assert.strictEqual(r.name, 'IMP-1');
    });
    it('gives a pull request row the pr action', () => {
        assert.ok(inboxRow({ key: 'k', kind: 'pr.review', pr: 'https://g/p/1' }, now.getTime()).can.includes('pr'));
    });
    it('keeps the wait on the right, not twice', () => {
        const r = inboxRow({ key: 'k', kind: 'issue.new', at: '2026-09-16T08:00:00Z' }, now.getTime());
        assert.strictEqual(r.elapsed, '2h');
        assert.ok(!r.detail.endsWith('2h'));
    });
    it('groups the inbox by workspace only when there are two', () => {
        const st = build({ board: undefined, inbox: [{ key: 'a', workspace: 'api' }, { key: 'b', workspace: 'web' }], hidden: [], bots: [], now });
        assert.deepStrictEqual(st.inbox.map((g) => g.workspace), ['api', 'web']);
        assert.strictEqual(st.counts.inbox, 2);
    });
    it('marks the front session', () => {
        const b: Board = { sessions: [s({ id: '1' }), s({ id: '2' })], frontSession: '2' };
        assert.deepStrictEqual(build({ board: b, inbox: [], hidden: [], bots: [], now }).sessions[0].rows.map((r) => r.front), [false, true]);
    });
    it('lists ended sessions apart', () => {
        const b: Board = { sessions: [s({ id: '1' }), s({ id: '2', status: 'gone' })] };
        const st = build({ board: b, inbox: [], hidden: [], bots: [], now });
        assert.strictEqual(st.sessions[0].rows.length, 1);
        assert.deepStrictEqual(st.ended.map((r) => r.id), ['2']);
    });
    it('groups kanban cards by column in the board order', () => {
        const groups = boardGroups([
            { ref: 'B-2', title: 'later', column: 'Done', workspace: 'api', updatedAt: '2026-09-16T09:00:00Z' },
            { ref: 'A-1', title: 'now', column: 'Running', fix: { running: true }, url: 'https://t/1', now: { doing: 'Edit cmd/x.go', model: 'sonnet-4-5', agent: 'claude' }, cost: { tokens: 1_200_000, usd: 0.4, models: ['sonnet-4-5'] } },
            { ref: 'C-3', column: 'Blocked', why: 'breaker', feature: { ref: 'P-1' }, after: ['TASK-1'], cost: { tokens: 500, agents: ['codex'], models: ['gpt-5-codex'] } },
            { title: 'no ref no key' },
        ], now.getTime(), new Set(), [{ ref: 'P-1', title: 'Ship it', workspace: 'api', state: 'running', why: 'one card runs · 2 left', waves: [['TASK-1'], ['TASK-2', 'TASK-3']], updatedAt: '2026-09-16T09:30:00Z' }]);
        assert.deepStrictEqual(groups.map((g) => g.column), ['Features', 'Running', 'Blocked', 'Done']);
        assert.strictEqual(groups[0].rows[0].title, 'P-1  Ship it');
        assert.strictEqual(groups[0].rows[0].detail, 'api · running · one card runs · 2 left · TASK-1 → TASK-2 + TASK-3');
        assert.strictEqual(groups[0].rows[0].tone, 'live');
        assert.strictEqual(groups[1].rows[0].tone, 'live');
        assert.strictEqual(groups[1].rows[0].url, 'https://t/1');
        assert.strictEqual(groups[1].rows[0].detail, 'now: Edit cmd/x.go · sonnet-4-5 · fix running · 1.2M tok · $0.40 · sonnet-4-5');
        assert.strictEqual(groups[2].rows[0].tone, 'bad');
        assert.strictEqual(groups[2].rows[0].detail, 'breaker · part of P-1 · after TASK-1 · 500 tok · gpt-5-codex · codex');
        assert.strictEqual(groups[3].rows[0].elapsed, '1h');
    });
    it('describes each workspace', () => {
        const rows = workspaceRows([{ id: 'api' }, { id: 'web', status: 'missing' }], [{ workspace: 'api', action: 'fix', sources: ['linear'] }], new Set(['api']), new Set(['web']));
        assert.strictEqual(rows[0].detail, 'supervised · watch fix · linear');
        assert.strictEqual(rows[0].watch, 'fix');
        assert.strictEqual(rows[1].detail, 'paused · missing');
        assert.strictEqual(rows[1].tone, 'bad');
    });
    it('reads the daemon line and the mute', () => {
        const st = build({ inbox: [], hidden: [], bots: [], now, daemon: { pid: 4, version: '2.28.10' }, mutedUntil: '2026-09-16T11:00:00Z\n' });
        assert.strictEqual(st.daemon.running, true);
        assert.strictEqual(st.daemon.version, '2.28.10');
        assert.ok(st.daemon.muted.startsWith('muted until '));
        assert.strictEqual(mutedLine('2026-09-16T09:00:00Z', now), '');
        assert.strictEqual(build({ inbox: [], hidden: [], bots: [], now }).daemon.running, false);
    });
});

describe('a card says its plan', () => {
    it('shows owner, priority, due date, blockers, triage, cycle and links', () => {
        const [group] = boardGroups([{
            ref: 'TASK-3', key: 'task:3', title: 'Ship the limits', column: 'Inbox', owner: 'anna', priority: 'urgent', due: '2026-12-01',
            overdue: true, waitsFor: ['TASK-1'], triage: true, cycle: '2026-W47', unreviewed: 'no review for 2 days',
            links: [{ url: 'https://acme.atlassian.net/browse/ABC-12', source: 'jira', label: 'ABC-12' }, { url: 'javascript:alert(1)', label: 'bad' }],
        }], Date.now());
        const row = group.rows[0];
        assert.strictEqual(row.detail, 'waits for your yes · urgent · @anna · late 2026-12-01 · waits for TASK-1 · no review for 2 days · 2026-W47 · ABC-12');
        assert.strictEqual(row.tone, 'bad');
    });

    it('stays quiet for a plain card', () => {
        const [group] = boardGroups([{ ref: 'TASK-4', key: 'task:4', column: 'Inbox' }], Date.now());
        assert.strictEqual(group.rows[0].detail, '');
        assert.strictEqual(group.rows[0].tone, 'quiet');
    });
});

describe('your turn', () => {
    const now = new Date('2026-10-23T12:00:00Z');
    const board: Board = {
        sessions: [],
        left: [
            { id: 'k1#0', workspace: 'acme', ref: 'ABC-1', text: 'Run the migration on staging.', kind: 'other', at: '2026-10-23T10:00:00Z' },
            { id: 'k1#1', workspace: 'acme', ref: 'ABC-1', text: 'Wait for CI.', kind: 'ci', at: '2026-10-23T10:00:00Z', doneAt: '2026-10-23T11:00:00Z', doneBy: 'checks ✓' },
        ],
        stalled: [{ workspace: 'acme', ref: 'acme/api#7', link: 'https://github.com/acme/api/pull/7', why: 'approved, checks ✓, not merged for 2 days', action: 'merge', since: '2026-10-21T12:00:00Z' }],
        runSpend: { weekUSD: 15.71, weekRuns: 19, nothingUSD: 0.77, nothingRuns: 3, mergedPulls: 5, perMergedPull: 3.14, failedRuns: 2, skippedChecks: 5, days: [{ day: '2026-10-22', usd: 2, runs: 1 }, { day: '2026-10-23', usd: 4, runs: 2 }] },
        selfCheck: { headline: '19 unattended runs in 7 days: 1 thing worth a look', lines: ['3 runs skipped a check: no database'] },
    };
    it('puts the open items first, says who closed the rest, and counts what waits', () => {
        const state = build({ board, inbox: [], hidden: [], bots: [], now });
        assert.deepStrictEqual(state.turn.left.map((l) => [l.id, l.done]), [['k1#0', false], ['k1#1', true]]);
        assert.strictEqual(state.turn.left[1].detail, 'done · checks ✓ · ABC-1 · acme');
        assert.strictEqual(state.turn.stalled[0].action, 'merge');
        assert.deepStrictEqual(state.turn.stalled[0].node, { kind: 'stalled', link: 'https://github.com/acme/api/pull/7', workspace: 'acme', prompt: '' });
        assert.strictEqual(state.counts.turn, 2);
        assert.strictEqual(state.turn.check?.lines.length, 1);
    });
    it('says the week in one line, with the days drawn to scale', () => {
        const state = build({ board, inbox: [], hidden: [], bots: [], now });
        assert.strictEqual(state.turn.spend?.line, 'This week $16 · 19 runs · 5 merged · $3.14 per merged PR');
        assert.strictEqual(state.turn.spend?.detail, '$0.77 on 3 that found nothing · 2 failed · 5 skipped a check');
        assert.deepStrictEqual(state.turn.spend?.days.map((d) => d.height), [50, 100]);
    });
    it('is empty on a board from before corgi 2.32', () => {
        const state = build({ board: { sessions: [] }, inbox: [], hidden: [], bots: [], now });
        assert.deepStrictEqual([state.turn.left, state.turn.stalled, state.turn.spend, state.counts.turn], [[], [], undefined, 0]);
    });
});

describe('sidebarModel idea shelves', () => {
    it('carries the workspace and the hidden mark of a page', () => {
        const rows = ideaRows([
            { slug: 'a', title: 'A', status: 'draft', open: 0, forAgent: 0, workspace: 'web' },
            { slug: 'b', title: 'B', status: 'draft', open: 0, forAgent: 0, hidden: true },
        ], new Date('2026-09-16T10:00:00Z'));
        assert.deepStrictEqual(rows.map((r) => [r.workspace, r.hidden]), [['web', false], ['', true]]);
        assert.deepStrictEqual(rows[1].node, { kind: 'idea', slug: 'b', hidden: true });
    });
});
