import * as vscode from 'vscode';

import { cleanRoomName, roomHtml } from './agentRoomsHtml';
import { runCorgi } from './corgiExec';

/**
 * A room beside the code: the messages people and agents left there, who can
 * be named with @, and a box to write the next one. It reads through
 * `corgi agent room` and posts through it; the daemon hands a named session
 * its message, so no terminal is touched from here.
 */

type RoomInfo = { name: string; messages?: number };
type Place = { room: string; kind: string; title: string; agents?: string[]; messages?: number };
type Rooms = { rooms?: RoomInfo[]; places?: Place[]; agents?: unknown[]; me?: string };

const ROOM_POLL_MS = 3000;
const AGENTS_EVERY = 2;

const lastLine = (r: { stdout: string; stderr: string }) => (r.stderr || r.stdout).trim().split('\n').pop() ?? '';

async function rooms(): Promise<Rooms | undefined> {
    const r = await runCorgi(['agent', 'room', '--json']);
    if (!r.ok) {
        return undefined;
    }
    try {
        return JSON.parse(r.stdout) as Rooms;
    } catch {
        return undefined;
    }
}

export async function pickRoom(): Promise<void> {
    const answer = await rooms();
    if (!answer) {
        void vscode.window.showWarningMessage('corgi could not list the rooms. Is the corgi agent set up on this machine?');
        return;
    }
    const places = answer.places ?? [];
    const named = new Set(places.map((p) => p.room));
    const count = (n?: number) => (n ? `${n} message${n === 1 ? '' : 's'}` : '');
    type Item = vscode.QuickPickItem & { room?: string };
    const items: Item[] = [
        ...places.map((p) => ({ label: `$(${p.kind === 'ticket' ? 'issues' : 'folder'}) ${p.title}`, description: [(p.agents ?? []).map((a) => `@${a}`).join(' ') || 'no live session', count(p.messages)].filter(Boolean).join(' · '), room: p.room })),
        ...(answer.rooms ?? []).filter((r) => !named.has(r.name)).map((r) => ({ label: `$(comment-discussion) ${r.name}`, description: count(r.messages), room: r.name })),
        { label: '$(add) New room…' },
    ];
    const picked = await vscode.window.showQuickPick(items, { placeHolder: 'A room to open beside the code' });
    if (!picked) {
        return;
    }
    if (picked.room) {
        RoomPanel.show(picked.room);
        return;
    }
    const raw = await vscode.window.showInputBox({ prompt: 'Room name, like plans/search', validateInput: (v) => (!v.trim() || cleanRoomName(v) ? undefined : 'Letters, digits, - and / only') });
    const name = raw ? cleanRoomName(raw) : undefined;
    if (name) {
        RoomPanel.show(name);
    }
}

export class RoomPanel {
    private static readonly open = new Map<string, RoomPanel>();
    private readonly panel: vscode.WebviewPanel;
    private poll: NodeJS.Timeout | undefined;
    private disposed = false;
    private reading = false;
    private turn = 0;

    static show(name: string): void {
        const have = RoomPanel.open.get(name);
        if (have) {
            have.panel.reveal();
            return;
        }
        RoomPanel.open.set(name, new RoomPanel(name));
    }

    private constructor(private readonly name: string) {
        this.panel = vscode.window.createWebviewPanel('corgi.agentRoom', `# ${name}`, vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
        this.panel.webview.html = roomHtml(name);
        this.panel.onDidDispose(() => this.dispose());
        this.panel.onDidChangeViewState(() => {
            if (this.panel.visible) {
                void this.read();
            }
        });
        this.panel.webview.onDidReceiveMessage((m: { type: string; text?: string; thread?: string }) => {
            if (m.type === 'send' && m.text?.trim()) {
                void this.send(m.text.trim(), m.thread);
            }
        });
        void this.read();
        this.poll = setInterval(() => void this.read(), ROOM_POLL_MS);
    }

    private async read(): Promise<void> {
        if (this.disposed || this.reading || !this.panel.visible) {
            return;
        }
        this.reading = true;
        try {
            if (this.turn++ % AGENTS_EVERY === 0) {
                const answer = await rooms();
                if (answer && !this.disposed) {
                    void this.panel.webview.postMessage({ type: 'agents', agents: answer.agents ?? [], me: answer.me ?? '' });
                }
            }
            const r = await runCorgi(['agent', 'room', 'read', this.name, '--json', '--max', '200']);
            if (this.disposed) {
                return;
            }
            if (!r.ok) {
                void this.panel.webview.postMessage({ type: 'error', text: lastLine(r) });
                return;
            }
            const out = JSON.parse(r.stdout) as { messages?: unknown[] };
            void this.panel.webview.postMessage({ type: 'room', messages: out.messages ?? [] });
        } catch {
            // a line that was not JSON: the next poll reads again
        } finally {
            this.reading = false;
        }
    }

    private async send(text: string, thread?: string): Promise<void> {
        const args = ['agent', 'room', 'post', this.name];
        if (thread && /^[A-Za-z0-9_-]{1,40}$/.test(thread)) {
            args.push('--thread', thread);
        }
        const r = await runCorgi([...args, '--', text]);
        if (!r.ok) {
            void this.panel.webview.postMessage({ type: 'error', text: lastLine(r) });
            return;
        }
        void this.panel.webview.postMessage({ type: 'sent' });
        await this.read();
    }

    private dispose(): void {
        this.disposed = true;
        if (this.poll) {
            clearInterval(this.poll);
        }
        RoomPanel.open.delete(this.name);
    }
}
