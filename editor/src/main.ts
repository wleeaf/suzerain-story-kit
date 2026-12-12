import { mount } from 'svelte'
// Fonts are bundled with the app (no network calls): Fraunces for display and dialogue,
// Public Sans for the interface, IBM Plex Mono for typewritten labels and code.
import '@fontsource-variable/fraunces/opsz.css'
import '@fontsource-variable/fraunces/opsz-italic.css'
import '@fontsource-variable/public-sans/wght.css'
import '@fontsource-variable/public-sans/wght-italic.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import './app.css'
import App from './App.svelte'

export default mount(App, { target: document.getElementById('app')! })
