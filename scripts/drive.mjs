#!/usr/bin/env node
// Drives a page like a visitor would (keys, pointer, waits) and takes screenshots along the way,
// for coding agents that need to SEE behaviour, not just a first frame. Run with --help.
//
// The pages expose a few hooks for this (see CLAUDE.md): window.__ready, __squirrel, __world,
// __friends, __overview.
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING ??= 'true';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `Usage: npm run drive -- <path> [options] -- <step> [<step> ...]

Example (go to an item, look, zoom out, look again):
  npm run drive -- "/#ugly-notes" -- "wait 5000" "shot arrived" "overview on" "wait 3000" "shot whole"

Example (run and jump on the bare tree in the movement lab, three frames of the jump):
  npm run drive -- "/lab/motion/?shot=1&view=8" -- "down ArrowRight" "wait 300" "down Space" "frames jump 3 90" "up Space" "up ArrowRight" "state"

Steps (each one quoted argument):
  wait MS                 let time pass
  key NAME [MS]           press a key (hold it MS if given). Names as in KeyboardEvent.key; Space for the space bar
  down NAME / up NAME     hold and release a key across other steps
  move X,Y [X,Y ...]      move the pointer through these points (CSS pixels), smoothly
  drag X,Y X,Y            press, move, release
  click X,Y               click (or tap, with --mobile) at a point; "click SELECTOR" clicks an element
  hover SELECTOR          hover an element
  shot NAME [X,Y,W,H]     screenshot to shots/NAME.png, optionally of just a rectangle
  frames NAME N MS        N screenshots MS apart: NAME-01.png ...
  overview on|off         zoom out to the whole forest, or back (home page)
  goto ground X           put the squirrel on the ground at world x (home page)
  goto perch N [ALONG]    put it on limb N (an index into __world.perches), ALONG 0..1 of the way out
  goto item ID            put it on the limb beside a hanging card
  state                   print where the squirrel is and what it is holding
  eval JS                 run JS in the page and print the result

Options:
  --size WxH    viewport (default 1300x800)
  --mobile      390x844 @2x, touch
  --out DIR     where screenshots go (default shots/, gitignored)
  --url BASE    use a running server instead of starting Vite
  --help

Console errors and page errors are printed as they happen (shader compile errors arrive that
way). Exit code 1 if there were any.`;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		size: { type: 'string', default: '1300x800' },
		mobile: { type: 'boolean', default: false },
		out: { type: 'string', default: 'shots' },
		url: { type: 'string' },
		help: { type: 'boolean', default: false }
	}
});
if (values.help || positionals.length === 0) {
	console.log(HELP);
	process.exit(values.help ? 0 : 1);
}
const [path, ...steps] = positionals;
const out = resolve(root, values.out);
mkdirSync(out, { recursive: true });

let server;
let base = values.url;
if (!base) {
	server = await createServer({ root, logLevel: 'error', server: { port: 0 } });
	await server.listen();
	base = server.resolvedUrls.local[0].replace(/\/$/, '');
}

/** Hardware GL if it works here, else whatever Chromium picks. */
async function launch() {
	for (const args of [['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-webgl'], []]) {
		const browser = await chromium.launch({ args });
		const page = await browser.newPage();
		const ok = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
		await page.close();
		if (ok) return browser;
		await browser.close();
	}
	throw new Error('WebGL2 is not available in headless Chromium here (try: npx playwright install chromium)');
}
const browser = await launch();
const [w, h] = values.size.split('x').map(Number);
const context = await browser.newContext(
	values.mobile
		? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
		: { viewport: { width: w, height: h } }
);
const page = await context.newPage();
let failed = false;
page.on('console', (m) => {
	if (m.type() !== 'error') return;
	failed = true;
	console.log('console error:', m.text().slice(0, 800));
});
page.on('pageerror', (e) => {
	failed = true;
	console.log('page error:', e.message);
});

await page.goto(base + path);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 20000 }).catch(() => console.log('warning: window.__ready never became true'));

const key = (name) => (name === 'Space' ? ' ' : name);
const xy = (text) => text.split(',').map(Number);
const STATE = () => {
	const s = window.__squirrel;
	if (!s) return 'no squirrel on this page';
	const held = s.hold.kind === 'perch' ? `limb ${s.hold.perch}` : s.hold.kind === 'trunk' ? `trunk ${s.hold.tree}` : s.hold.kind;
	return `${held} at ${s.x.toFixed(1)},${s.y.toFixed(1)} moving ${s.vx.toFixed(1)},${s.vy.toFixed(1)}  ${location.hash}`;
};

for (const step of steps) {
	const [verb, ...rest] = step.trim().split(/\s+/);
	const tail = step.trim().slice(verb.length).trim();
	switch (verb) {
		case 'wait':
			await page.waitForTimeout(Number(rest[0]));
			break;
		case 'key':
			await page.keyboard.down(key(rest[0]));
			await page.waitForTimeout(Number(rest[1] ?? 40));
			await page.keyboard.up(key(rest[0]));
			break;
		case 'down':
			await page.keyboard.down(key(rest[0]));
			break;
		case 'up':
			await page.keyboard.up(key(rest[0]));
			break;
		case 'move':
			for (const p of rest) await page.mouse.move(...xy(p), { steps: 16 });
			break;
		case 'drag': {
			await page.mouse.move(...xy(rest[0]));
			await page.mouse.down();
			await page.mouse.move(...xy(rest[1]), { steps: 16 });
			await page.mouse.up();
			break;
		}
		case 'click':
			if (/^\d+,\d+$/.test(tail)) await (values.mobile ? page.touchscreen.tap(...xy(tail)) : page.mouse.click(...xy(tail)));
			else await page.click(tail);
			break;
		case 'hover':
			await page.hover(tail);
			break;
		case 'shot': {
			const file = join(out, `${rest[0]}.png`);
			const clip = rest[1] ? (([x, y, width, height]) => ({ x, y, width, height }))(xy(rest[1])) : undefined;
			await page.screenshot({ path: file, clip });
			console.log(file);
			break;
		}
		case 'frames':
			for (let i = 1; i <= Number(rest[1]); i++) {
				const file = join(out, `${rest[0]}-${String(i).padStart(2, '0')}.png`);
				await page.screenshot({ path: file });
				console.log(file);
				await page.waitForTimeout(Number(rest[2] ?? 100));
			}
			break;
		case 'overview':
			await page.evaluate((on) => window.__overview?.(on), rest[0] !== 'off');
			break;
		case 'goto':
			console.log(
				await page.evaluate(
					([what, a, b]) => {
						const s = window.__squirrel;
						const world = window.__world;
						if (!s) return 'no squirrel on this page';
						const onLimb = (i, x) => {
							const p = world.perches[i];
							s.hold = { kind: 'perch', perch: i };
							s.x = Math.min(p.maxX, Math.max(p.minX, x));
							s.y = p.yAt(s.x);
						};
						s.vx = s.vy = 0;
						if (what === 'ground') {
							s.hold = { kind: 'ground' };
							s.x = Number(a);
							s.y = 0;
						} else if (what === 'perch') {
							const p = world.perches[Number(a)];
							onLimb(Number(a), p.rootX + (p.tipX - p.rootX) * Number(b ?? 0.5));
						} else if (what === 'item') {
							const card = document.querySelector(`.hang[data-item-id="${a}"]`);
							if (!card) return `no card for item "${a}"`;
							const [x, y] = card.dataset.world.split(',').map(Number);
							let best = -1;
							let off = Infinity;
							world.perches.forEach((p, i) => {
								if (x < p.minX || x > p.maxX) return;
								const d = Math.abs(p.yAt(x) - y);
								if (d < off) [off, best] = [d, i];
							});
							onLimb(best, x - world.perches[best].dir);
						}
						return `squirrel put at ${s.x.toFixed(1)},${s.y.toFixed(1)}`;
					},
					rest
				)
			);
			break;
		case 'state':
			console.log(await page.evaluate(STATE));
			break;
		case 'eval':
			console.log(await page.evaluate(tail));
			break;
		default:
			console.log(`unknown step "${step}" (see --help)`);
			failed = true;
	}
}

await browser.close();
await server?.close();
process.exit(failed ? 1 : 0);
