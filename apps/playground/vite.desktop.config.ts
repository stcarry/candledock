// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import {defaultClientConditions,defineConfig} from 'vite';
export default defineConfig({
  resolve:{conditions:['funnest-source',...defaultClientConditions],dedupe:['preact','react','react-dom']},
  build:{outDir:'dist-desktop',lib:{entry:'src/desktop-entry.ts',name:'CandleDockApp',formats:['iife'],fileName:()=> 'app.js',cssFileName:'app'}},
});
