import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { saveJson } from './src/dev/vite-plugin-save';

// Every index.html under lab/ is its own page; no router.
function pages(dir: string, out: Record<string, string> = {}) {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) pages(path, out);
		else if (name === 'index.html') out[relative(__dirname, dir) || 'lab'] = path;
	}
	return out;
}

// The built site is served by GitHub Pages from docs/ on main, at /redwoods/ under the owner's
// github.io address. When it moves to its own domain, build with SITE_BASE=/ instead.
export default defineConfig(({ command }) => ({
	base: process.env.SITE_BASE ?? (command === 'build' ? '/redwoods/' : '/'),
	// Svelte is for the content editor (/edit/, dev only); nothing in the built site uses it.
	plugins: [svelte(), saveJson()],
	build: {
		outDir: 'docs',
		emptyOutDir: true,
		rollupOptions: { input: { main: join(__dirname, 'index.html'), ...pages(join(__dirname, 'lab')) } }
	}
}));
