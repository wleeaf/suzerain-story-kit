import { mount } from 'svelte'
// Fonts are bundled with the app (no network calls): IBM Plex Sans for everything, and Courier Prime for the game's
// own words in the previews. Both are under the SIL Open Font License 1.1 (public/licenses).
import '@fontsource-variable/ibm-plex-sans/wght'
import '@fontsource-variable/ibm-plex-sans/wght-italic'
import '@fontsource/courier-prime/400'
import '@fontsource/courier-prime/400-italic'
import '@fontsource/courier-prime/700'
import './app.css'
import App from './App.svelte'
import { loadProject } from './lib/state.svelte.ts'
import { selectTitles } from './lib/dropdown.ts'

// The saved project is read before the editor starts, so the first save can't write an empty project over it.
await loadProject()
selectTitles()
export default mount(App, { target: document.getElementById('app')! })
