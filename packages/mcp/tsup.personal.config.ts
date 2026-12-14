import {fileURLToPath} from 'node:url';
import {defineConfig} from 'tsup';

export default defineConfig({
  entry:['src/personal-server.ts'],format:'esm',outDir:'.cache/personal-mcp',
  esbuildOptions(options) {
    options.alias={'@funnest/charts':fileURLToPath(new URL('../core/src/index.ts',import.meta.url))};
  },
});
