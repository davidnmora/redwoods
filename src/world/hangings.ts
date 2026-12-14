// The things hanging in the trees: one per content item, each a small paper card on a pencil
// string from a limb of the redwood that stands for its content tree. When the squirrel arrives,
// the card grows and its words come in beside it, in the world, never in a modal.
//
// Everything here is DOM over the canvas. Per frame we only write `transform` and `opacity`, and
// only for what is on screen; there are no layout reads.

import { site } from '../util/url';
import * as THREE from 'three';
import { SIZE_SCALE, type Forest, type Item } from '../content/forest';
import type { Climbable } from './climb';
import type { SquirrelState } from './motion';
import './hangings.css';

export interface HangingsContext {
	/** A full-window element over the canvas for anything drawn in the DOM. */
	host: HTMLElement;
	forest: Forest;
	world: Climbable;
	/** Index into `world.trunks` of the redwood that stands for a content tree. */
	trunkOf(treeId: string): number;
	camera: THREE.PerspectiveCamera;
	/** Send the squirrel to a spot (same as a tap). */
	goTo(x: number, y: number): void;
	/** How far a limb is bowed at a point along it just now, so what hangs from it goes with it. */
	sagAt?(perch: number, x: number): number;
}

export interface HangingsFrame {
	squirrel: SquirrelState;
	time: number;
	dt: number;
	/** CSS pixels of the view. */
	width: number;
	height: number;
	/** 0 close in .. 1 zoomed right out to the whole forest (eased). */
	overview: number;
}

export interface HangingsResult {
	/** The item the squirrel has arrived at, if any: where it hangs, so the view can frame it. */
	focus: { id: string; x: number; y: number } | null;
	/** 0..1: how much the rest of the scene should quieten. */
	quiet: number;
}

export interface Hangings {
	/** Called once per frame, after the camera has been placed. */
	update(frame: HangingsFrame): HangingsResult;
	/** Where an item hangs: the point on its limb above it, and which limb that is. */
	spot(itemId: string): { x: number; y: number; perch: number } | null;
}

// --- tuning ------------------------------------------------------------------------------------
const PX = 100; // design pixels per world unit: cards are laid out at this scale, then scaled
const ENTER = 3.5;
const LEAVE = 5.5;
const MAX_ENTER_SPEED = 6;
const GROW = 1.6;
const DIM = 0.35;
const FOG_FROM = 14; // below the tallest tip, where cards begin to fade
const FOG_TO = 4;
const CROWN_TOP = 12; // nothing hangs in the top of the tree
const SPACING = 4.5;
const RISE = 3.2; // the most one card hangs above the one before it in its tree's list
const HEIGHT_PULL = 0.5; // how firmly a card keeps to its place in that order, against the scatter
const TEXT_W = 330;
// zoomed out: cards keep a floor on screen, and grow under the pointer
const OV_FROM = 0.3; // below this, focus is decided as close in; above OV_TO, nothing is focused
const OV_TO = 0.5;
const FLOOR_W = 34; // px: the least a card is wide on screen when zoomed out
const FLOOR_SHORT = 22;
const PEEK_W = 150; // px: how wide a hovered card gets (see hangings.css)

// --- placement -----------------------------------------------------------------------------------
function hash(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0) / 4294967296;
}

interface Spot {
	perch: number;
	dir: -1 | 1;
	x: number;
	/** The string's top, on the limb. */
	y: number;
	z: number;
	/** World length of the string. */
	string: number;
}

function pictureOf(item: Item) {
	return item.media.find((m) => m.type === 'image' || m.type === 'gif');
}

interface CardSize {
	w: number;
	h: number;
	/** The item's own size (sm..xl) as a scale; 1 is md. */
	k: number;
}

/** Design pixels, border box. */
function cardSize(item: Item): CardSize {
	const k = SIZE_SCALE[item.size ?? 'md'];
	if (item.kind === 'short') return { w: 190 * k, h: 332 * k, k };
	if (!pictureOf(item)) return { w: 200 * k, h: 120 * k, k };
	// 16:9 for videos, 4:3 for the rest
	return { w: 300 * k, h: (item.kind === 'video' ? 300 * (9 / 16) + 12 : 300 * 0.75 + 12) * k, k };
}

function place(
	id: string,
	perches: number[],
	taken: { x: number; y: number; k: number }[],
	used: number[],
	size: CardSize,
	world: Climbable,
	ceiling: number,
	/** Where the card's centre would like to be, by its place in the tree's list. */
	want: number,
	/** The centre of the card before it in the list: this one hangs higher. */
	above: number
): Spot | null {
	let best: Spot | null = null;
	let bestScore = Infinity;
	// Keep the order and the cards apart if we can; else let the order slip before letting them
	// overlap (a busy tree runs out of room higher up).
	const tries = [
		{ spacing: SPACING, ordered: true },
		{ spacing: SPACING * 0.6, ordered: true },
		{ spacing: SPACING * 0.6, ordered: false },
		{ spacing: 0, ordered: true },
		{ spacing: 0, ordered: false }
	];
	for (const { spacing, ordered } of tries) {
		for (let k = 0; k < 48; k++) {
			const r = (n: number) => hash(`${id}:${k}:${n}`);
			const pi = perches[Math.floor(r(0) * perches.length)];
			const perch = world.perches[pi];
			const x = perch.rootX + (perch.tipX - perch.rootX) * (0.35 + 0.5 * r(1));
			const y = perch.yAt(x);
			const string = 1.4 + 0.8 * r(2);
			const centre = y - string - size.h / PX / 2;
			if (y > ceiling - CROWN_TOP || centre - size.h / PX / 2 < 1.5) continue;
			if (ordered && centre < above) continue;
			if (taken.some((t) => Math.hypot(t.x - x, t.y - centre) < (spacing * (t.k + size.k)) / 2)) continue;
			const score =
				r(3) * 0.6 + Math.abs(centre - want) * HEIGHT_PULL + (used[perch.dir > 0 ? 1 : 0] > used[perch.dir > 0 ? 0 : 1] ? 0.3 : 0);
			if (score < bestScore) {
				bestScore = score;
				best = { perch: pi, dir: perch.dir, x, y, z: perch.zAt(x), string };
			}
		}
		if (best) break;
	}
	return best;
}

// --- the cards ------------------------------------------------------------------------------------
interface Hung {
	item: Item;
	spot: Spot;
	/** Design size of the card (border box) and the string above it, in design pixels. */
	w: number;
	h: number;
	stringPx: number;
	/** World centre of the card. */
	cx: number;
	cy: number;
	/** The swing of the card on its string, degrees, and how fast it is changing. */
	swing: number;
	swingV: number;
	/** Which side of the card the squirrel was on last frame, to notice it brushing past. */
	passed: number;
	root: HTMLElement;
	sway: HTMLElement;
	text: HTMLElement | null;
	textIn: HTMLElement | null;
	live: boolean;
	faint: boolean;
	focused: boolean;
	/** Zoomed-out styling is on, which side the title keeps to, and whether the card grows upwards. */
	ov: boolean;
	edge: number;
	up: boolean;
	/** 1 / on-screen scale, as last written for the hover size. */
	k: number;
	textLive: boolean;
	textOn: boolean;
	side: 'left' | 'right' | 'below';
	/** 0..1 focus amount, eased. */
	a: number;
	opacity: number;
	textOpacity: number;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	parent?.appendChild(e);
	return e;
}

function picture(item: Item, w: number, h: number, parent: HTMLElement, lazy = true): void {
	const media = pictureOf(item);
	const box = el('div', 'pic', parent);
	if (!media) {
		box.className = 'pic';
		const tag = el('div', 'tag', box);
		tag.textContent = item.title;
		return;
	}
	const img = el('img', undefined, box);
	img.alt = media.alt || item.title;
	img.decoding = 'async';
	if (lazy) img.loading = 'lazy';
	img.draggable = false;
	img.width = w;
	img.height = h;
	img.src = site(media.src);
	img.addEventListener('error', () => {
		img.remove();
		const tag = el('div', 'tag', box);
		tag.textContent = item.title;
	});
}

export function createHangings(ctx: HangingsContext): Hangings {
	const { world, camera, host } = ctx;
	const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const ceiling = world.trunks.reduce((m, t) => Math.max(m, t.height), 0);
	const fogFrom = ceiling - FOG_FROM;
	const fogTo = ceiling - FOG_TO;

	// -- build
	const hung: Hung[] = [];
	/** The piece the visitor asked to go to, until they have been and gone. */
	let asked: Hung | null = null;
	const byId = new Map<string, Hung>();
	for (const grove of ctx.forest.groves) {
		for (const tree of grove.trees) {
			const trunk = ctx.trunkOf(tree.id);
			let perches = world.perches.flatMap((p, i) => (p.tree === trunk ? [i] : []));
			if (perches.length === 0) {
				// a tree with no limbs of its own: borrow the nearest
				const x = world.trunks[trunk]?.xAt(0) ?? 0;
				perches = world.perches
					.map((p, i) => ({ i, d: Math.abs(p.rootX - x) }))
					.sort((a, b) => a.d - b.d)
					.slice(0, 4)
					.map((p) => p.i);
			}
			if (perches.length === 0) continue;
			const taken: { x: number; y: number; k: number }[] = [];
			const used = [0, 0];
			// A tree's list reads from the ground up: the first piece hangs lowest, each one after it
			// a little higher, as far as the limbs allow.
			const heights = perches.flatMap((pi) => {
				const p = world.perches[pi];
				return [0.35, 0.85].map((along) => p.yAt(p.rootX + (p.tipX - p.rootX) * along));
			});
			const low = Math.min(...heights);
			const high = Math.max(low, Math.min(Math.max(...heights), ceiling - CROWN_TOP));
			const rise = Math.min(RISE, (high - low) / Math.max(1, tree.items.length - 1));
			let above = -Infinity;
			let placed = 0;
			for (const item of tree.items) {
				const size = cardSize(item);
				const want = low - 2.5 + rise * placed++;
				const spot = place(item.id, perches, taken, used, size, world, ceiling, want, above);
				if (!spot) continue;
				used[spot.dir > 0 ? 1 : 0]++;
				const cy = spot.y - spot.string - size.h / PX / 2;
				above = Math.max(above, cy + 0.25);
				taken.push({ x: spot.x, y: cy, k: size.k });

				const root = el('div', 'hang');
				root.dataset.itemId = item.id;
				root.dataset.world = `${spot.x.toFixed(2)},${spot.y.toFixed(2)}`;
				root.dataset.cy = cy.toFixed(2);
				const sway = el('div', 'sway', root);
				const stringPx = spot.string * PX;
				const string = el('div', 'string', sway);
				string.style.height = `${stringPx}px`;
				el('div', 'knot', sway);
				const card = el('div', 'card', sway);
				card.style.cssText = `left:${-size.w / 2}px;top:${stringPx}px;width:${size.w}px;height:${size.h}px`;
				card.style.setProperty('--cw', String(size.w));
				card.tabIndex = 0;
				card.setAttribute('role', 'button');
				card.setAttribute('aria-label', item.title);
				picture(item, size.w, size.h, card);
				// its title, shown beside the card when it is hovered or focused zoomed out
				const peek = el('span', 'peek', card);
				peek.textContent = item.title;
				peek.setAttribute('aria-hidden', 'true');

				// more pictures, hung smaller to the side the words are not on
				const extras = item.media.filter((m) => (m.type === 'image' || m.type === 'gif') && m !== pictureOf(item));
				extras.slice(0, 3).forEach((m, i) => {
					const ex = el('div', 'extra', sway);
					const ew = 120;
					const eh = item.kind === 'short' ? 200 : 90;
					const dx = size.w / 2 + 40 + ew / 2 + i * 14;
					const dy = stringPx * (0.6 + 0.3 * i) + 10 + i * 40;
					ex.style.cssText = `left:calc(var(--dir, 1) * ${dx}px);top:0`;
					const s2 = el('div', 'string', ex);
					s2.style.height = `${dy}px`;
					const c2 = el('div', 'card', ex);
					c2.style.cssText = `left:${-ew / 2}px;top:${dy}px;width:${ew}px;height:${eh}px`;
					picture({ ...item, media: [m] }, ew, eh, c2);
				});

				const h: Hung = {
					item,
					spot,
					w: size.w,
					h: size.h,
					stringPx,
					cx: spot.x,
					cy,
					swing: 0,
					swingV: 0,
					passed: 0,
					root,
					sway,
					text: null,
					textIn: null,
					live: false,
					faint: false,
					focused: false,
					ov: false,
					edge: 0,
					up: false,
					k: -1,
					textLive: false,
					textOn: false,
					side: 'right',
					a: 0,
					opacity: -1,
					textOpacity: -1
				};
				const go = () => {
					if (h.focused) return;
					asked = h;
					const perch = world.perches[spot.perch];
					const x = Math.max(perch.minX, Math.min(perch.maxX, spot.x - perch.dir * 1));
					ctx.goTo(x, perch.yAt(x));
				};
				card.addEventListener('click', go);
				card.addEventListener('keydown', (e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						go();
					}
				});
				host.appendChild(root);
				hung.push(h);
				byId.set(item.id, h);
			}
		}
	}

	function buildText(h: Hung): void {
		const text = el('div', 'hang-text');
		const box = el('div', 'in', text);
		box.style.setProperty('--w', `${TEXT_W}px`);
		const meta = [h.item.kind, h.item.date, h.item.meta?.duration, h.item.meta?.views].filter(Boolean).join(' · ');
		el('p', 'kind', box).textContent = meta;
		el('h2', undefined, box).textContent = h.item.title;
		if (h.item.blurb) el('p', undefined, box).textContent = h.item.blurb;
		const people = (h.item.with ?? [])
			.map((id) => ctx.forest.people?.find((person) => person.id === id))
			.filter((person) => person !== undefined);
		if (people.length > 0) {
			const line = el('p', 'with', box);
			line.append('made with ');
			people.forEach((person, i) => {
				if (i > 0) line.append(i === people.length - 1 ? ' & ' : ', ');
				if (person.url) {
					const a = el('a', undefined, line);
					a.href = person.url;
					a.target = '_blank';
					a.rel = 'noopener';
					a.textContent = person.name;
				} else line.append(person.name);
			});
		}
		if (h.item.links.length > 0) {
			const list = el('ul', 'links', box);
			for (const link of h.item.links) {
				const a = el('a', undefined, el('li', undefined, list));
				a.href = link.url;
				a.target = '_blank';
				a.rel = 'noopener';
				a.textContent = link.label;
			}
		}
		host.appendChild(text);
		h.text = text;
		h.textIn = box;
	}

	// a guess at the height of the words on a phone, so they can be kept on screen without a layout read
	function estimate(item: Item): number {
		const title = Math.ceil(item.title.length / 28);
		const blurb = item.blurb ? Math.min(4, Math.ceil(item.blurb.length / 38)) : 0;
		return 44 + title * 24 + blurb * 21 + (item.links.length > 0 ? 28 : 0);
	}

	// -- deep links
	let deepLinked = false;
	function goToItem(id: string): void {
		const h = byId.get(id);
		if (!h) return;
		asked = h;
		const perch = world.perches[h.spot.perch];
		const x = Math.max(perch.minX, Math.min(perch.maxX, h.spot.x - perch.dir * 1));
		ctx.goTo(x, perch.yAt(x));
	}
	addEventListener('hashchange', () => {
		const id = decodeURIComponent(location.hash.slice(1));
		if (byId.get(id)?.focused === false) goToItem(id);
	});

	// -- per frame
	const v = new THREE.Vector3();
	let current: Hung | null = null;
	let quiet = 0;
	const result: HangingsResult = { focus: null, quiet: 0 };

	function update(frame: HangingsFrame): HangingsResult {
		const { squirrel: sq, dt, width, height } = frame;
		if (!deepLinked) {
			deepLinked = true;
			if (location.hash.length > 1) goToItem(decodeURIComponent(location.hash.slice(1)));
		}

		// who is the squirrel with?
		const still = Math.hypot(sq.vx, sq.vy) < MAX_ENTER_SPEED;
		const canArrive = sq.hold.kind !== 'air' && still;
		let near: Hung | null = null;
		let nearD = ENTER;
		for (const h of hung) {
			const d = Math.hypot(sq.x - h.spot.x, sq.y - (h.spot.y - h.spot.string));
			if (canArrive && d < nearD) {
				near = h;
				nearD = d;
			}
		}
		// The piece that was asked for (a tap on its card, or its address) wins over a neighbour that
		// happens to hang a little nearer: cards crowd in the busy trees.
		if (asked) {
			const d = Math.hypot(sq.x - asked.spot.x, sq.y - (asked.spot.y - asked.spot.string));
			if (canArrive && d < ENTER + 1) near = asked;
			else if (current === asked && d > LEAVE) asked = null;
		}
		let next = current;
		const ovw = frame.overview;
		if (ovw > OV_TO) next = null; // zoomed out: nothing is "with" the squirrel
		else if (ovw >= OV_FROM) next = current; // mid-zoom: leave things as they are
		else if (current) {
			const d = Math.hypot(sq.x - current.spot.x, sq.y - (current.spot.y - current.spot.string));
			if (d > LEAVE) next = near;
			else if (near && near !== current && (near === asked || (current !== asked && nearD < d))) next = near;
		} else next = near;
		if (next !== current) {
			if (current) current.focused = false;
			current = next;
			if (current) {
				current.focused = true;
				history.replaceState(null, '', `#${current.item.id}`);
			}
		}

		const target = current ? 1 : 0;
		quiet += (target - quiet) * (1 - Math.exp(-dt * 3));
		const ovk = Math.max(0, Math.min(1, (ovw - 0.05) / 0.55));
		const ovBlend = ovk * ovk * (3 - 2 * ovk); // the floor under the card size, eased in with the zoom
		const hush = Math.max(0, Math.min(1, (ovw - OV_FROM) / (OV_TO - OV_FROM)));
		const quietNow = quiet * (1 - hush);
		const ovMode = ovw > OV_TO;
		const mobile = width < 560;
		const k = 1 - Math.exp(-dt * 6);

		for (const h of hung) {
			// project the string's top and a point one unit above it
			const sag = ctx.sagAt ? ctx.sagAt(h.spot.perch, h.spot.x) : 0;
			v.set(h.spot.x, h.spot.y - sag, h.spot.z).project(camera);
			const px = (v.x * 0.5 + 0.5) * width;
			const py = (-v.y * 0.5 + 0.5) * height;
			const behind = v.z > 1;
			const y0 = v.y;
			v.set(h.spot.x, h.spot.y - sag + 1, h.spot.z).project(camera);
			const ppu = Math.abs(v.y - y0) * 0.5 * height;

			const target = h.focused ? 1 : 0;
			h.a += (target - h.a) * k;
			if (Math.abs(h.a - target) < 0.002) h.a = target;
			const grow = 1 + (GROW - 1) * h.a * h.a * (3 - 2 * h.a);
			let s = (ppu / PX) * grow;
			if (ovBlend > 0) {
				// h.w already carries the item's size, so a bigger card keeps a bigger floor
				const floor = (h.item.kind === 'short' ? FLOOR_SHORT / 190 : FLOOR_W / (pictureOf(h.item) ? 300 : 200));
				if (floor > s) s += (floor - s) * ovBlend;
			}

			// on screen, or nearly? The card hangs below its anchor; the words are beside it.
			const reach = (h.stringPx + h.h + h.w) * s;
			const on =
				!behind &&
				ppu > 0 &&
				px > -reach &&
				px < width + reach &&
				py > -reach * 0.2 &&
				py < height + reach &&
				(h.a > 0 || h.focused || ppu > 1);
			if (on !== h.live) {
				h.live = on;
				h.root.classList.toggle('live', on);
			}
			if (!on) {
				if (h.textLive) {
					h.textLive = false;
					h.text?.classList.remove('live');
				}
				continue;
			}

			// fog at the top of the forest, and the quiet while something is in focus
			const f = Math.max(0, Math.min(1, (h.spot.y - fogFrom) / (fogTo - fogFrom)));
			const fog = 1 - f * f * (3 - 2 * f);
			const opacity = fog * (1 - (1 - DIM) * quietNow * (1 - h.a));
			if (Math.abs(opacity - h.opacity) > 0.004) {
				h.opacity = opacity;
				h.root.style.opacity = opacity.toFixed(3);
			}
			// zoomed out: hover and keyboard focus grow the card in CSS; script only says how big a pixel is
			if (ovMode !== h.ov) {
				h.ov = ovMode;
				h.root.classList.toggle('ov', ovMode);
			}
			if (ovMode || ovw > 0.05) {
				const k = 1 / s;
				if (Math.abs(k - h.k) > h.k * 0.01) {
					h.k = k;
					h.root.style.setProperty('--k', k.toFixed(4));
				}
			}
			if (ovMode) {
				const edge = px < PEEK_W ? -1 : px > width - PEEK_W ? 1 : 0;
				if (edge !== h.edge) {
					h.edge = edge;
					h.root.classList.toggle('el', edge < 0);
					h.root.classList.toggle('er', edge > 0);
				}
				const low = py + h.stringPx * s + h.h * Math.max(s, PEEK_W / h.w) > height - 30;
				if (low !== h.up) {
					h.up = low;
					h.root.classList.toggle('up', low);
				}
			}
			const faint = fog < 0.15;
			if (faint !== h.faint) {
				h.faint = faint;
				h.root.classList.toggle('faint', faint);
			}
			if (h.focused !== h.root.classList.contains('focus')) h.root.classList.toggle('focus', h.focused);

			h.root.style.transform = `translate3d(${px.toFixed(2)}px,${py.toFixed(2)}px,0) scale(${s.toFixed(4)})`;
			// Nothing swings by itself. A card is set going only by the squirrel, landing on its limb
			// or brushing past, and it settles again within a second or so.
			if (!reduced) {
				const onLimb = sq.hold.kind === 'perch' && sq.hold.perch === h.spot.perch;
				const side = Math.sign(sq.x - h.spot.x);
				const near = Math.abs(sq.y - h.spot.y) < 2.5 || Math.abs(sq.y - h.cy) < 2.5;
				if (onLimb && sq.sinceLand < dt * 1.5) h.swingV += Math.min(60, sq.impact * 3) * (sq.vx < 0 ? -1 : 1);
				if (h.passed !== 0 && side !== 0 && side !== h.passed && near && (onLimb || sq.hold.kind === 'air')) {
					h.swingV += Math.max(-45, Math.min(45, sq.vx * 3));
				}
				h.passed = side;
				h.swingV += (-h.swing * 55 - h.swingV * 6.5) * dt;
				h.swing = Math.max(-7, Math.min(7, h.swing + h.swingV * dt));
				if (Math.abs(h.swing) > 0.01 || Math.abs(h.swingV) > 0.01) {
					h.sway.style.transform = `rotate(${h.swing.toFixed(3)}deg)`;
				} else if (h.swing !== 0) {
					h.swing = 0;
					h.swingV = 0;
					h.sway.style.transform = '';
				}
			}

			// the words
			if (h.a > 0.01 && !h.text) buildText(h);
			const text = h.text;
			if (!text || !h.textIn) continue;
			if (h.a <= 0.01) {
				if (h.textLive) {
					h.textLive = false;
					text.classList.remove('live', 'on');
					h.textOn = false;
				}
				continue;
			}
			if (!h.textLive) {
				h.textLive = true;
				text.classList.add('live');
				// choose the side with more room, once per arrival
				const side = mobile ? 'below' : px > width / 2 ? 'left' : 'right';
				h.side = side;
				text.classList.remove('left', 'right', 'below');
				text.classList.add(side);
				h.root.style.setProperty('--dir', side === 'left' ? '1' : '-1');
				h.textIn.style.setProperty('--w', `${Math.min(TEXT_W, width - 24)}px`);
			}
			const half = h.w * 0.5 * s;
			const cardY = py + (h.stringPx + h.h * 0.5) * s;
			let tx: number;
			let ty: number;
			if (h.side === 'below') {
				const pw = Math.min(TEXT_W, width - 24);
				tx = Math.max(pw / 2 + 12, Math.min(width - pw / 2 - 12, px));
				// below the card, but never so low that the words run off the bottom of the view
				ty = Math.min(py + (h.stringPx + h.h) * s + 14, height - estimate(h.item) - 12);
			} else {
				tx = px + (h.side === 'left' ? -half - 12 : half + 12);
				ty = cardY;
			}
			text.style.transform = `translate3d(${tx.toFixed(1)}px,${ty.toFixed(1)}px,0)`;
			const to = Math.max(0, (h.a - 0.35) / 0.65) * fog;
			if (Math.abs(to - h.textOpacity) > 0.004) {
				h.textOpacity = to;
				text.style.opacity = to.toFixed(3);
			}
			const interactive = h.focused && h.a > 0.6;
			if (interactive !== h.textOn) {
				h.textOn = interactive;
				text.classList.toggle('on', interactive);
			}
		}

		result.focus = current ? { id: current.item.id, x: current.cx, y: current.cy } : null;
		result.quiet = quietNow;
		return result;
	}

	const spot = (itemId: string) => {
		const h = hung.find((one) => one.item.id === itemId);
		return h ? { x: h.spot.x, y: h.spot.y, perch: h.spot.perch } : null;
	};
	return { update, spot };
}
