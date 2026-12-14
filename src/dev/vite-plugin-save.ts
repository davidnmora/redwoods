// Dev-server-only middleware that lets the playground write JSON back to the repo:
//   PUT    /__save/presets/<slug>/<slug>.json   (and /__save/content/<slug>.json)  body = JSON
//   DELETE /__save/presets/<slug>/<slug>.json
// Anything outside those two shapes is refused, so the endpoint cannot touch other files.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import type { Plugin } from 'vite';

const MAX_BYTES = 2 * 1024 * 1024;
const SLUG = '[a-z0-9][a-z0-9-]*';
const PRESET_PATH = new RegExp(`^presets/(${SLUG})/(${SLUG})\\.json$`);
const CONTENT_PATH = new RegExp(`^content/(${SLUG})\\.json$`);

function send(res: ServerResponse, status: number, body: unknown) {
	res.statusCode = status;
	res.setHeader('Content-Type', 'application/json');
	res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
	return new Promise((done, fail) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on('data', (chunk: Buffer) => {
			size += chunk.length;
			if (size > MAX_BYTES) {
				fail(new Error('body too large'));
				req.destroy();
			} else chunks.push(chunk);
		});
		req.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
		req.on('error', fail);
	});
}

export function saveJson(): Plugin {
	const root = resolve(process.cwd());
	// Files we just wrote: the page already knows their content, so skip the HMR full reload.
	const recent = new Map<string, number>();
	return {
		name: 'redwoods-save-json',
		apply: 'serve',
		enforce: 'post',
		hotUpdate({ file }) {
			const at = recent.get(file);
			if (at !== undefined && Date.now() - at < 3000) return [];
		},
		configureServer(server) {
			server.middlewares.use('/__save', async (req, res) => {
				try {
					const path = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
					const isPreset = PRESET_PATH.exec(path);
					const ok = isPreset || CONTENT_PATH.test(path);
					if (!ok) return send(res, 400, { ok: false, error: 'path not allowed' });
					if (req.method === 'DELETE' && !isPreset) return send(res, 400, { ok: false, error: 'path not allowed' });
					const file = join(root, path);
					if (req.method === 'PUT') {
						let data: unknown;
						try {
							data = JSON.parse(await readBody(req));
						} catch (err) {
							const big = err instanceof Error && err.message === 'body too large';
							return send(res, big ? 413 : 400, { ok: false, error: big ? 'body too large' : 'invalid JSON' });
						}
						await mkdir(dirname(file), { recursive: true });
						recent.set(file, Date.now());
						await writeFile(file, JSON.stringify(data, null, '\t') + '\n');
						// No hot update goes out for this write (see above), so drop the old copy by hand:
						// a page that loads after this gets what was just saved.
						for (const env of Object.values(server.environments)) env.moduleGraph.onFileChange(file);
						return send(res, 200, { ok: true, path });
					}
					if (req.method === 'DELETE') {
						recent.set(file, Date.now());
						await rm(file, { force: true });
						return send(res, 200, { ok: true, path });
					}
					res.setHeader('Allow', 'PUT, DELETE');
					send(res, 405, { ok: false, error: 'method not allowed' });
				} catch (err) {
					send(res, 500, { ok: false, error: String(err) });
				}
			});
		}
	};
}
