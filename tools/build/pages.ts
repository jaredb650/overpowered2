import type { Plugin } from 'vite';

/** Only the published site changes its start page. Local game tools still boot at /. */
export function publicPages(): Plugin {
  return {
    name: 'op2-public-pages',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const game = bundle['index.html'];
        const landing = bundle['landing/index.html'];
        if (game?.type !== 'asset' || landing?.type !== 'asset' ||
          typeof game.source !== 'string' || typeof landing.source !== 'string') {
          throw new Error('Missing game or landing page in the Pages build');
        }
        // The game fetches models, audio and textures relative to its original document root.
        this.emitFile({
          type: 'asset', fileName: 'play/index.html',
          source: game.source.replace('<head>', '<head>\n    <base href="../" />'),
        });
        // Keep /landing/ for bookmarks and email confirmation links. The homepage is static HTML.
        game.source = landing.source.replaceAll('="../', '="./');
      },
    },
  };
}
