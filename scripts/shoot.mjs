#!/usr/bin/env node
// Headless screenshots of the dev site, for coding agents that need to SEE the render.
// Run `npm run shoot -- --help` for usage.
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING ??= 'true';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `Usage: npm run shoot -- <path> [more paths...] [options]

Example: npm run shoot -- "/lab/redwood/?shot=1&presets=default,old-growth" --size 1400x900 --wait 1200

Options:
  --size WxH      viewport size (default 1280x800)
  --mobile        390x844 @3x, touch, mobile user agent (PNG is 1170x2532)
  --dpr N         device scale factor (default 1)
  --wait MS       extra settle time after window.__ready (default 600)
  --timeout MS    max wait for window.__ready (default 20000)
  --out DIR       output directory (default shots/, gitignored)
  --name NAME     file name without extension (default derived from path+query)
  --url BASE      use a running server instead of starting Vite
  --frames N      take N screenshots, suffixed -01, -02, ...
  --every MS      delay between frames (default 500)
  --full          full-page screenshot
  --gpu MODE      auto (default), metal, swiftshader or default
  --help          show this help

Pages must set window.__ready = true after their first painted frame.
Exit code is 1 if any page error or console error was seen (PNGs are still written).`;

/** Chromium flag sets to try, fastest first. Metal is hardware; swiftshader is software GL. */
const GPU_MODES = {
	metal: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-webgl'],
	swiftshader: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
	default: []
};

const MOBILE_UA =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

/** Console noise that is not actionable (SwiftShader readback perf hints). */
const IGNORED_CONSOLE = /GL Driver Message \(OpenGL, Performance/;

function die(message) {
	console.error(message);
	process.exit(1);
}

/** @param {string} value @param {string} flag */
function int(value, flag) {
	const n = Number(value);
	if (!Number.isFinite(n) || n < 0) die(`Invalid value for ${flag}: ${value}`);
	return n;
}

/** @param {string} path */
function nameFromPath(path) {
	const base = path.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '');
	const [p, query] = base.split('?');
	const clean = (s) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
	const name = [clean(p) || 'index', query ? clean(query) : ''].filter(Boolean).join('_');
	return name.slice(0, 100);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Open a throwaway page and check WebGL2 + float render targets work.
 * @param {import('playwright').Browser} browser
 * @returns {Promise<string | null>} renderer string, or null when unusable
 */
async function probe(browser) {
	const page = await browser.newPage();
	try {
		return await page.evaluate(() => {
			const gl = document.createElement('canvas').getContext('webgl2');
			if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
			const dbg = gl.getExtension('WEBGL_debug_renderer_info');
			return String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
		});
	} finally {
		await page.close();
	}
}

/** @param {string} gpu */
async function launch(gpu) {
	const order = gpu === 'auto' ? ['metal', 'swiftshader', 'default'] : [gpu];
	for (const mode of order) {
		if (!GPU_MODES[mode]) die(`Unknown --gpu mode: ${mode}`);
		let browser;
		try {
			browser = await chromium.launch({ headless: true, args: GPU_MODES[mode] });
		} catch (error) {
			if (/Executable doesn't exist|playwright install/i.test(String(error?.message))) {
				die("Chromium is not installed for Playwright. Run:\n\n\tnpx playwright install chromium\n");
			}
			throw error;
		}
		const renderer = await probe(browser).catch(() => null);
		if (renderer) return { browser, mode, renderer };
		await browser.close();
		console.warn(`gpu mode "${mode}": WebGL2 unavailable, trying next`);
	}
	die('No Chromium GPU mode gave a working WebGL2 context with EXT_color_buffer_float.');
}

async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			size: { type: 'string', default: '1280x800' },
			mobile: { type: 'boolean', default: false },
			dpr: { type: 'string', default: '1' },
			wait: { type: 'string', default: '600' },
			timeout: { type: 'string', default: '20000' },
			out: { type: 'string', default: 'shots' },
			name: { type: 'string' },
			url: { type: 'string' },
			frames: { type: 'string', default: '1' },
			every: { type: 'string', default: '500' },
			full: { type: 'boolean', default: false },
			gpu: { type: 'string', default: 'auto' },
			help: { type: 'boolean', default: false }
		}
	});

	if (values.help || positionals.length === 0) {
		console.log(HELP);
		process.exit(values.help ? 0 : 1);
	}

	const sizeMatch = /^(\d+)x(\d+)$/.exec(values.size);
	if (!sizeMatch) die(`Invalid --size "${values.size}", expected WxH`);
	let viewport = { width: Number(sizeMatch[1]), height: Number(sizeMatch[2]) };
	let dpr = Number(values.dpr) || 1;
	const wait = int(values.wait, '--wait');
	const timeout = int(values.timeout, '--timeout');
	const frames = Math.max(1, int(values.frames, '--frames'));
	const every = int(values.every, '--every');
	const outDir = resolve(root, values.out);
	mkdirSync(outDir, { recursive: true });

	/** @type {import('playwright').BrowserContextOptions} */
	const contextOptions = {};
	if (values.mobile) {
		viewport = { width: 390, height: 844 };
		dpr = 3;
		Object.assign(contextOptions, { isMobile: true, hasTouch: true, userAgent: MOBILE_UA });
	}
	Object.assign(contextOptions, { viewport, deviceScaleFactor: dpr });

	let server = null;
	let base = values.url;
	if (!base) {
		server = await createServer({ root, logLevel: 'warn', server: { host: '127.0.0.1', port: 5173, strictPort: false, open: false } });
		await server.listen();
		base = server.resolvedUrls?.local[0] ?? `http://127.0.0.1:${server.config.server.port}/`;
	}

	const { browser, mode, renderer } = await launch(values.gpu);
	console.log(`gpu: ${mode} (${renderer})`);

	let failed = false;
	try {
		const context = await browser.newContext(contextOptions);
		for (const [index, path] of positionals.entries()) {
			const label = path;
			const url = /^https?:\/\//.test(path) ? path : new URL(path.replace(/^\/?/, '/'), base).href;
			const page = await context.newPage();
			page.on('console', (msg) => {
				const type = msg.type();
				if (type !== 'error' && type !== 'warning') return;
				const text = msg.text();
				if (IGNORED_CONSOLE.test(text)) return;
				const loc = msg.location();
				const where = loc?.url ? ` (${loc.url.replace(/^https?:\/\/[^/]+/, '')}:${loc.lineNumber})` : '';
				console.log(`[${label}] console.${type}: ${text}${where}`);
				if (type === 'error') failed = true;
			});
			page.on('pageerror', (error) => {
				console.log(`[${label}] pageerror: ${error.stack || error.message}`);
				failed = true;
			});

			const started = Date.now();
			let ready = false;
			try {
				await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
				await page.waitForFunction(() => window.__ready === true, null, { timeout });
				ready = true;
			} catch (error) {
				const msg = String(error?.message).split('\n')[0];
				console.log(`[${label}] WARNING: window.__ready never became true (${msg}). Screenshot taken anyway.`);
				failed = true;
			}
			const readyMs = Date.now() - started;
			await sleep(wait);

			const stem = values.name ?? nameFromPath(path);
			const baseName = values.name && positionals.length > 1 ? `${stem}-${index + 1}` : values.name ? stem : positionals.length > 1 ? `${stem}-${index + 1}` : stem;
			for (let frame = 1; frame <= frames; frame++) {
				if (frame > 1) await sleep(every);
				const file = join(outDir, `${baseName}${frames > 1 ? `-${String(frame).padStart(2, '0')}` : ''}.png`);
				await page.screenshot({ path: file, fullPage: values.full });
				console.log(`${file}  (${ready ? `ready in ${readyMs}ms` : `NOT ready after ${readyMs}ms`})`);
			}
			await page.close();
		}
	} finally {
		await browser.close();
		await server?.close();
	}
	process.exit(failed ? 1 : 0);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
