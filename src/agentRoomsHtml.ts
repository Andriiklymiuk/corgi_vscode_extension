// The room webview page. Pure, so it can be tested without vscode.
export const ROOM_NAME = /^[a-z0-9][a-z0-9-]{0,39}(\/[a-z0-9][a-z0-9-]{0,39}){0,3}$/;

export function cleanRoomName(raw: string): string | undefined {
    const name = raw.trim().toLowerCase().replace(/^#/, '').replace(/[^a-z0-9/]+/g, '-').replace(/-*\/-*/g, '/').replace(/^[-/]+|[-/]+$/g, '');
    return ROOM_NAME.test(name) ? name : undefined;
}

export function roomHtml(name: string): string {
    const title = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font: 13px var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); display: flex; flex-direction: column; height: 100vh; }
  #who { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 14px; border-bottom: 1px solid var(--vscode-panel-border); min-height: 22px; }
  .agent { font: inherit; font-size: 12px; cursor: pointer; border: 1px solid var(--vscode-panel-border); border-radius: 4px; padding: 2px 8px; background: transparent; color: var(--vscode-foreground); }
  .agent small { color: var(--vscode-descriptionForeground); }
  .none { color: var(--vscode-descriptionForeground); font-size: 12px; }
  #log { flex: 1; overflow: auto; padding: 4px 0; }
  .thread { padding: 10px 14px; border-bottom: 1px solid var(--vscode-panel-border); }
  .m { margin: 0 0 6px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; }
  .m.reply { margin-left: 22px; }
  .by { font-weight: 600; }
  .by.bot { color: var(--vscode-textLink-foreground); }
  .at, .note { color: var(--vscode-descriptionForeground); font-size: 12px; font-weight: 400; }
  .mention { color: var(--vscode-textLink-foreground); font-weight: 600; }
  .dot { display: inline-block; width: 6px; height: 6px; border-radius: 3px; background: var(--vscode-textLink-foreground); margin-right: 6px; }
  .dot.waits { background: var(--vscode-editorWarning-foreground); }
  .link { font: inherit; font-size: 12px; cursor: pointer; border: 0; padding: 0; background: transparent; color: var(--vscode-textLink-foreground); }
  #replying { padding: 4px 14px; font-size: 12px; color: var(--vscode-descriptionForeground); }
  #bar { display: flex; gap: 6px; padding: 8px 10px; border-top: 1px solid var(--vscode-panel-border); }
  textarea { flex: 1; resize: none; min-height: 38px; max-height: 140px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 4px; padding: 8px; }
  #send { font: inherit; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 4px; padding: 0 12px; cursor: pointer; }
  #err { color: var(--vscode-errorForeground); padding: 4px 14px; font-size: 12px; }
</style></head><body>
<div id="who"></div>
<div id="log"></div>
<div id="err" hidden></div>
<div id="replying" hidden></div>
<div id="bar">
  <textarea id="box" placeholder="Message # ${title} - @ names an agent, Enter sends"></textarea>
  <button id="send">Send</button>
</div>
<script>
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  const log = $('log'), box = $('box'), err = $('err'), who = $('who'), replying = $('replying');
  let agents = [], messages = [], me = '', thread = '';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const handle = (n) => String(n ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const words = (t) => {
    const re = /(^|[\\s(,;:>])(@[a-z0-9][a-z0-9._-]*)/gi;
    let out = '', at = 0;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const from = m.index + m[1].length;
      out += esc(t.slice(at, from)) + '<span class="mention">' + esc(m[2]) + '</span>';
      at = from + m[2].length;
    }
    return out + esc(t.slice(at));
  };
  const state = (a) => a.busy || (a.status === 'working' ? 'working' : a.status === 'needs_input' ? 'waits on you' : 'idle');
  const clock = (at) => { const d = new Date(at); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  const live = () => {
    const out = {};
    for (const a of agents) {
      if (!a.busy && a.status !== 'working' && a.status !== 'needs_input') continue;
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (!(m.to || []).includes(a.handle)) continue;
        (out[m.id] = out[m.id] || []).push(a);
        break;
      }
    }
    return out;
  };
  const line = (m, reply, lines) => {
    const bot = m.via === 'agent' || agents.some((a) => a.handle === handle(m.by));
    const mine = me && (m.by === me || handle(m.by) === handle(me));
    let h = '<div class="m' + (reply ? ' reply' : '') + '"><span class="by' + (bot ? ' bot' : '') + '">' + esc(mine ? 'You' : m.by) + '</span> <span class="at">' + esc(clock(m.at)) + '</span>\\n' + words(m.text || '');
    if (m.data !== undefined && m.data !== null) h += '\\n<span class="note">' + esc((m.shape || 'data') + ' ' + JSON.stringify(m.data)) + '</span>';
    if ((m.to || []).length) h += '\\n<span class="note">Sent to ' + esc(m.to.map((t) => '@' + t).join(', ')) + '</span>';
    for (const a of lines[m.id] || []) h += '\\n<span class="note"><span class="dot' + (a.status === 'needs_input' ? ' waits' : '') + '"></span>' + esc(a.name + ' · ' + state(a)) + '</span>';
    return h + '</div>';
  };
  const draw = () => {
    const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    who.innerHTML = agents.length ? agents.map((a) => '<button class="agent" data-h="' + esc(a.handle) + '">@' + esc(a.handle) + ' <small>' + esc([a.workspace !== a.handle ? a.workspace : '', state(a)].filter(Boolean).join(' · ')) + '</small></button>').join('') : '<span class="none">No session is live to name.</span>';
    const roots = messages.filter((m) => !m.thread || !messages.some((r) => r.id === m.thread));
    const lines = live();
    log.innerHTML = roots.map((r) => '<div class="thread">' + line(r, false, lines) + messages.filter((m) => m.thread === r.id).map((m) => line(m, true, lines)).join('') + '<button class="link" data-t="' + esc(r.id) + '">Reply in a thread</button></div>').join('') || '<div class="thread none">Nothing here yet. Write @ and the name of an agent to ask it something.</div>';
    if (pinned) log.scrollTop = log.scrollHeight;
    const root = messages.find((m) => m.id === thread);
    replying.hidden = !root;
    replying.innerHTML = root ? 'Replying to ' + esc(root.by) + ': ' + esc((root.text || '').slice(0, 80)) + ' <button class="link" data-t="">stop</button>' : '';
  };
  document.body.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.h) { box.value += (box.value && !box.value.endsWith(' ') ? ' ' : '') + '@' + b.dataset.h + ' '; box.focus(); }
    if (b.dataset.t !== undefined) { thread = b.dataset.t; draw(); box.focus(); }
  });
  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m.type === 'room') { messages = m.messages || []; err.hidden = true; draw(); }
    if (m.type === 'agents') { agents = m.agents || []; me = m.me || ''; draw(); }
    if (m.type === 'error') { err.textContent = m.text || ''; err.hidden = !m.text; }
    if (m.type === 'sent') { box.value = ''; thread = ''; log.scrollTop = log.scrollHeight; }
  });
  const send = () => { const t = box.value.trim(); if (t) vscode.postMessage({ type: 'send', text: t, thread }); };
  $('send').onclick = send;
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  draw();
</script></body></html>`;
}
