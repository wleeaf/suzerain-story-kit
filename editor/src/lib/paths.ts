// Paths as the writer's computer writes them: backslashes on Windows (the setting chosen in Set up).
import { app } from './state.svelte.ts';
export const osPath = (path: string) => (app.setup.os === 'windows' ? path.replaceAll('/', '\\') : path);
