import type { Plugin } from 'vite';
import { tokensToCss } from './tokens.ts';

const ID = 'virtual:tokens.css';
const RESOLVED = `\0${ID}`;

/** Serves `src/styles/tokens.ts` as a stylesheet, so there is no copy to keep in step. */
export function tokensPlugin(): Plugin {
  return {
    name: 'bookpadel-tokens',
    resolveId: (id) => (id === ID ? RESOLVED : undefined),
    load: (id) => (id === RESOLVED ? tokensToCss() : undefined),
    handleHotUpdate({ file, server }) {
      if (!file.endsWith('/styles/tokens.ts')) return;
      const module = server.moduleGraph.getModuleById(RESOLVED);
      if (module) server.moduleGraph.invalidateModule(module);
      server.ws.send({ type: 'full-reload' });
      return [];
    },
  };
}
