import { View, div } from 'gpui-kit';
import { appHome, checking, exec, focused, nextCommand, notify, panes, run } from 'herdr';

export default class SideQuestion extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        cx.notify(); // End this old instance's loop after a hot reload.
        if (command !== 'open') continue;
        try {
          const source = focused();
          const pane = panes().find(p => p.pane === source?.pane);
          if (!source?.terminal || !pane || pane.terminal !== source.terminal || !/^t[a-z0-9]+$/.test(source.terminal)) {
            throw new Error('Focus a local OpenCode terminal pane first.');
          }
          // Explicitly copy even when the person's copy-on-select preference is off.
          // Otherwise ask OpenCode for its own rendered text selection, not an
          // unrelated old clipboard value.
          if (source.selection) run('terminal.copy');
          const result = await exec('node', [
            `${appHome()}/mods/side-question/open.mjs`, source.terminal, source.pane, source.selection ? 'native' : 'renderer',
          ]);
          if (result.code !== 0) throw new Error(result.stderr.trim() || 'Could not open the side session.');
          notify({ title: 'Side question ready', body: 'Add your question in the right-hand draft, then press Enter.', level: 'success' });
        } catch (error) {
          notify({ title: 'Side question', body: String(error.message ?? error), level: 'error' });
        }
      }
    });
  }
  render() { return div(); }
}
