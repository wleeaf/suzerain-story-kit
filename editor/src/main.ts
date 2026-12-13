import { mount } from 'svelte'
// Fonts are bundled with the app (no network calls), the type cases of a state printing office:
// Big Shoulders for printed headings (and its stencil cut for big numbers), Barlow Condensed for the small
// printed captions, Libre Franklin for reading, and Courier Prime for everything typed into the form.
import '@fontsource-variable/big-shoulders-display/wght'
import '@fontsource-variable/big-shoulders-stencil-display/wght'
import '@fontsource/barlow-condensed/500'
import '@fontsource/barlow-condensed/600'
import '@fontsource/barlow-condensed/700'
import '@fontsource/barlow-condensed/800'
import '@fontsource-variable/libre-franklin/wght'
import '@fontsource-variable/libre-franklin/wght-italic'
import '@fontsource/courier-prime/400'
import '@fontsource/courier-prime/400-italic'
import '@fontsource/courier-prime/700'
import './app.css'
import App from './App.svelte'
import { loadProject } from './lib/state.svelte.ts'

// The saved project is read before the editor starts, so the first save can't write an empty project over it.
await loadProject()
export default mount(App, { target: document.getElementById('app')! })
