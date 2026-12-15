import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'

// The Story Kit's version, as its main-menu line shows it ("Suzerain Story Kit 0.1.0"): the runtime's own constant.
function kitVersion(): string {
  try { return /const string Version = "([^"]+)"/.exec(readFileSync(new URL('../runtime/Plugin.cs', import.meta.url), 'utf8'))?.[1] ?? '0.1.0'; }
  catch { return '0.1.0'; }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte()],
  define: { __KIT_VERSION__: JSON.stringify(kitVersion()) },
})
