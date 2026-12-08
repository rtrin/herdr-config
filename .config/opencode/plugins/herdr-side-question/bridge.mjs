import net from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function socketPath(terminal, home = os.homedir()) {
  if (!/^t[a-z0-9]+$/.test(terminal ?? '')) throw new Error('Only local Herdr terminals are supported.');
  const file = path.join(home, '.local/state/opencode/herdr-side-question', `${terminal}.sock`);
  if (Buffer.byteLength(file) > 103) throw new Error('Home path is too long for a local Unix socket.');
  return file;
}

// Read the *displayed* conversation at request time, not its root or a cached ID.
export function sourceInfo(context, env = process.env, argv = process.argv) {
  if (env.OPENCODE_DB || argv.some(a => a === '--standalone' || a === '--server' || a.startsWith('--server='))) {
    throw new Error('Side questions currently require the default local OpenCode service.');
  }
  const route = context.ui.router.current();
  if (route?.type !== 'session' || !route.sessionID) throw new Error('Open a source conversation first.');
  const info = context.data.session.get(route.sessionID);
  const directory = info?.location?.directory;
  if (!/^ses_[A-Za-z0-9]+$/.test(route.sessionID) || !path.isAbsolute(directory ?? '')) {
    throw new Error('The active conversation location is not available yet.');
  }
  const selected = context.renderer?.getSelection?.()?.getSelectedText();
  if (selected && Buffer.byteLength(selected) > 64 * 1024) throw new Error('Select a shorter passage (maximum 64 KiB).');
  return { sessionID: route.sessionID, directory, ...(selected?.trim() ? { excerpt: selected } : {}) };
}

// A local, owner-only metadata bridge. No prompts, transcripts, or clipboard text
// are written here. Existing source sessions are never navigated or interrupted.
export async function serveBridge(file, readSource, prefill) {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid()) throw new Error('Unsafe bridge directory.');
  await fs.chmod(dir, 0o700);
  let disposed = false;
  let draftApplied = false;
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    socket.setTimeout(2000, () => socket.destroy());
    socket.setEncoding('utf8');
    let input = '';
    let handled = false;
    socket.on('data', async chunk => {
      input += chunk;
      if (Buffer.byteLength(input) > 160 * 1024) return socket.destroy();
      if (handled || !input.includes('\n')) return;
      handled = true;
      try {
        const request = JSON.parse(input.slice(0, input.indexOf('\n')));
        let data;
        if (request.type === 'source') data = readSource();
        else if (request.type === 'prefill' && prefill) {
          if (draftApplied) throw new Error('This pane has already received a side-question draft.');
          draftApplied = true; // Consume before awaiting: no duplicate concurrent/replayed drafts.
          data = await prefill(request.text);
        }
        else throw new Error('Unsupported bridge request.');
        socket.end(`${JSON.stringify({ data })}\n`);
      } catch (error) { socket.end(`${JSON.stringify({ error: error.message })}\n`); }
    });
  });
  const listen = () => new Promise((resolve, reject) => {
    const fail = error => { server.off('listening', ready); reject(error); };
    const ready = () => { server.off('error', fail); resolve(); };
    server.once('error', fail);
    server.once('listening', ready);
    server.listen(file);
  });
  try { await listen(); }
  catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    // Never unlink a listening instance. Only remove an owner-owned stale socket.
    const live = await new Promise(resolve => {
      const probe = net.createConnection(file);
      probe.once('connect', () => { probe.destroy(); resolve(true); });
      probe.once('error', () => resolve(false));
    });
    if (live) throw new Error('An active side-question bridge already owns this terminal.');
    const old = await fs.lstat(file);
    if (!old.isSocket() || old.uid !== process.getuid()) throw new Error('Unsafe stale bridge socket.');
    await fs.unlink(file);
    await listen();
  }
  await fs.chmod(file, 0o600);
  server.on('error', () => {});
  return () => {
    if (disposed) return;
    disposed = true;
    server.close();
  };
}

export function requestBridge(file, request = { type: 'source' }) {
  return new Promise((resolve, reject) => {
    let text = '';
    const socket = net.createConnection(file);
    socket.setEncoding('utf8');
    socket.once('connect', () => socket.write(`${JSON.stringify(request)}\n`));
    socket.setTimeout(2500, () => socket.destroy(new Error('OpenCode metadata request timed out.')));
    socket.on('error', reject);
    socket.on('data', chunk => {
      text += chunk;
      if (Buffer.byteLength(text) > 512 * 1024) socket.destroy(new Error('Invalid OpenCode metadata response.'));
    });
    socket.on('end', () => {
      try {
        const reply = JSON.parse(text);
        if (reply.error) throw new Error(reply.error);
        resolve(reply.data);
      } catch (error) { reject(error); }
    });
  });
}

export const requestSource = file => requestBridge(file);

export function createInputGuard(renderer) {
  const keys = renderer?.keyInput;
  if (!keys?.on || !keys?.off) throw new Error('This OpenCode version lacks the draft input-safety guard.');
  let edited = false;
  const mark = () => { edited = true; }; // Never inspect or store the keystroke/paste contents.
  keys.on('keypress', mark);
  keys.on('paste', mark);
  return {
    untouched: () => !edited,
    dispose: () => { keys.off('keypress', mark); keys.off('paste', mark); },
  };
}

export async function prefillHome(context, text, untouched = () => true) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 140 * 1024 || !text.endsWith('My question: ')) {
    throw new Error('Invalid side-question draft.');
  }
  // Wait for the new TUI to render. Never redirect a session or overwrite its draft.
  await context.renderer.idle();
  const route = context.ui.router.current();
  if (route?.type !== 'home' || route.prompt?.text || !untouched()) throw new Error('The new pane was edited or is no longer on its empty home screen. Draft was not applied.');
  // Installed OpenCode V2 supports route-provided prompt state. This is an
  // internal runtime capability, deliberately NOT the auto-submitting --prompt.
  context.ui.router.navigate({ type: 'home', prompt: { text, files: [], agents: [], pasted: [] } });
  return { prefilled: true };
}
