import { Plugin } from '@opencode/plugin/tui';
import { createInputGuard, prefillHome, serveBridge, socketPath, sourceInfo } from './bridge.mjs';

export default Plugin.define({
  id: 'herdr.side-question',
  async setup(context) {
    if (!process.env.HC_TERMINAL_ID) return;
    let guard;
    try {
      guard = createInputGuard(context.renderer);
      const stop = await serveBridge(socketPath(process.env.HC_TERMINAL_ID), () => sourceInfo(context), text => prefillHome(context, text, guard.untouched));
      return () => { stop(); guard.dispose(); };
    } catch (error) {
      guard?.dispose();
      context.ui.toast.show({ title: 'Herdr side questions', message: error.message, variant: 'error' });
    }
  },
});
