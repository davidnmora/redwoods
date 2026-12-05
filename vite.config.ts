import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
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

export default defineConfig({
	plugins: [saveJson()],
	build: {
		rollupOptions: { input: { main: join(__dirname, 'index.html'), ...pages(join(__dirname, 'lab')) } }
	}
});
