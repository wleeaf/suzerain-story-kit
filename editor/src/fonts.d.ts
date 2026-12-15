// The font packages are CSS only (their exports add the .css extension themselves); importing one loads its @font-face rules.
declare module '@fontsource/*';
declare module '@fontsource-variable/*';
/** The Story Kit's version (runtime/Plugin.cs), set by vite.config.ts. */
declare const __KIT_VERSION__: string;
