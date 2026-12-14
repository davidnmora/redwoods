// The content editor: content/forest.json as tables, one per tree. Dev only: it is not among the
// pages the build collects (vite.config.ts), and it saves through the dev server.
import { mount } from 'svelte';
import Editor from './Editor.svelte';

mount(Editor, { target: document.getElementById('app') as HTMLElement });
window.__ready = true;
