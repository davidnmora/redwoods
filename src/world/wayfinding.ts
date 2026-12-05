// Finding your way in the forest as a whole: the name of where you are, the way to the
// neighbouring groves, and the labels of the zoomed-out view.
//
// Everything here is DOM over the canvas, like the hangings. The place bar only changes its text
// when the place changes. The overview labels are projected through the camera every frame, and
// per frame we write only `transform` (when it moved) and, for the whole layer, `opacity`.

import * as THREE from 'three';
import './wayfinding.css';

export interface WayTree {
	id: string;
	title: string;
	/** Where it stands, and how tall it is. */
	x: number;
	z: number;
	height: number;
}

export interface WayGrove {
	id: string;
	title: string;
	/** Left to right. */
	trees: WayTree[];
}

export interface WayfindingContext {
	/** A full-window element over the canvas; it ignores the pointer except where you opt in. */
	host: HTMLElement;
	/** Left to right, as they stand. */
	groves: WayGrove[];
	camera: THREE.PerspectiveCamera;
	/** Send the squirrel to a spot (same as a tap). */
	goTo(x: number, y: number): void;
	/** Zoom out to the whole forest, or back in. */
	setOverview(on: boolean): void;
}

export interface WayfindingFrame {
	squirrelX: number;
	squirrelY: number;
	/** 0 close in .. 1 fully zoomed out (eased), and which way it is heading. */
	overview: number;
	overviewOn: boolean;
	/** False until the visitor's first input: the welcome text has the top of the page until then. */
	awake: boolean;
	/** CSS pixels of the view. */
	width: number;
	height: number;
}

export interface Wayfinding {
	/** Called once per frame, after the camera has been placed. */
	update(frame: WayfindingFrame): void;
}

// --- tuning ------------------------------------------------------------------------------------
const SWITCH_MARGIN = 1; // a trunk must be this much nearer to take over "where you are"
const BAR_HIDE_AT = 0.3; // the place bar fades while overview is above this
const LABELS_FROM = 0.5; // the overview labels appear above this
const NARROW = 600; // px: phones get shorter titles and steeper labels
const HEIGHT_FRAC = 0.6;
const TIP_LIFT = 2; // world units above a tree's tip that its tick starts
const GAP = 6; // px between the tallest tip of a grove and where its labels start
const MIN_CHARS = 9;
const FONT = 12; // px, for the estimate of how far a label runs

/** How a tree label is laid out: wide screens lean gently, phones lean steeply and say less. */
const LAYOUT = {
	wide: { lean: 26, chars: 30, grove: 15, wrap: 220 },
	narrow: { lean: 55, chars: 26, grove: 12.5, wrap: 120 }
};
type Layout = (typeof LAYOUT)['wide'];

function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	cls: string,
	parent?: HTMLElement,
	text?: string
): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	e.className = cls;
	if (text !== undefined) e.textContent = text;
	parent?.appendChild(e);
	return e;
}

function button(cls: string, parent: HTMLElement, onClick: () => void): HTMLButtonElement {
	const b = el('button', cls, parent);
	b.type = 'button';
	b.addEventListener('click', onClick);
	return b;
}

function clip(s: string, n: number): string {
	return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

const SVG_OPEN = '<svg viewBox="0 0 28 28" width="34" height="34" aria-hidden="true" focusable="false" fill="none" ';
const SVG_STROKE = 'stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">';
/** Close in: three small trees, "see the whole forest". */
const SVG_FOREST =
	SVG_OPEN +
	SVG_STROKE +
	'<path d="M5 24 L5 14 M3.6 17 L5 10 L6.4 17"/><path d="M14 24 L14 8 M12.4 13 L14 3.5 L15.6 13"/>' +
	'<path d="M23 24 L23 15 M21.6 18 L23 11 L24.4 18"/><path d="M2 24.5 H26" opacity="0.5"/></svg>';
/** Zoomed out: one tree close up inside a hairline ring, "back to the trees". */
const SVG_TREE =
	SVG_OPEN +
	SVG_STROKE +
	'<circle cx="14" cy="14" r="12.6" opacity="0.55"/><path d="M14 22 L14 8.5 M11.4 14 L14 5.5 L16.6 14 M10.4 18.5 L14 11 L17.6 18.5"/>' +
	'<path d="M9.5 22.2 H18.5" opacity="0.5"/></svg>';

interface TreeLabel {
	tree: WayTree;
	root: HTMLElement;
	text: HTMLElement;
	tick: HTMLElement;
	/** Chars shown at the current layout. */
	shown: number;
	flipped: boolean;
	lastX: number;
	lastY: number;
	/** This frame: where the tip is on screen. */
	px: number;
	tipY: number;
	lastTick: number;
}

interface GroveLabel {
	grove: WayGrove;
	root: HTMLElement;
	text: HTMLElement;
	trees: TreeLabel[];
	lastX: number;
	lastY: number;
}

export function createWayfinding(ctx: WayfindingContext): Wayfinding {
	const { groves, camera } = ctx;
	const reg = groves.flatMap((g, gi) => g.trees.map((t) => ({ tree: t, gi })));
	if (!reg.length) return { update: () => {} };

	const goToTree = (t: WayTree) => ctx.goTo(t.x, t.height * HEIGHT_FRAC);
	const nearestTree = (g: WayGrove, x: number): WayTree =>
		g.trees.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
	const middleTree = (g: WayGrove): WayTree => g.trees[Math.floor((g.trees.length - 1) / 2)];

	// --- the place bar ---------------------------------------------------------------------------
	const bar = el('nav', 'way-bar', ctx.host);
	bar.setAttribute('aria-label', 'where you are');
	bar.setAttribute('inert', '');
	const prev = button('way-side way-prev', bar, () => {
		const g = groves[current.gi - 1];
		if (g) goToTree(nearestTree(g, lastX));
	});
	const prevName = el('span', 'way-name', prev);
	const here = el('div', 'way-here', bar);
	const groveName = el('div', 'way-grove', here);
	const treeName = el('div', 'way-tree', here);
	const next = button('way-side way-next', bar, () => {
		const g = groves[current.gi + 1];
		if (g) goToTree(nearestTree(g, lastX));
	});
	const nextName = el('span', 'way-name', next);
	// a toggle at the bottom right, in both modes
	let zoomedOut = false;
	const whole = button('way-whole', ctx.host, () => ctx.setOverview(!zoomedOut));
	whole.hidden = true;
	const setWhole = (out: boolean) => {
		zoomedOut = out;
		whole.innerHTML = out ? SVG_TREE : SVG_FOREST;
		const name = out ? 'back to the trees' : 'see the whole forest';
		whole.title = name;
		whole.setAttribute('aria-label', name);
		whole.setAttribute('aria-pressed', String(out));
		whole.classList.toggle('out', out);
	};
	setWhole(false);
	let wholeOn = false;
	prev.hidden = true;
	next.hidden = true;

	let current = reg[0];
	let shownTree = '';
	let lastX = reg[0].tree.x;
	let barOn = false;

	const setPlace = () => {
		const g = groves[current.gi];
		if (shownTree === current.tree.id) return;
		shownTree = current.tree.id;
		groveName.textContent = g.title;
		groveName.title = g.title;
		treeName.textContent = current.tree.title;
		treeName.title = current.tree.title;
		const l = groves[current.gi - 1];
		const r = groves[current.gi + 1];
		prev.hidden = !l;
		next.hidden = !r;
		if (l) {
			prevName.textContent = l.title;
			prev.setAttribute('aria-label', 'go left to ' + l.title);
			prev.title = l.title;
		}
		if (r) {
			nextName.textContent = r.title;
			next.setAttribute('aria-label', 'go right to ' + r.title);
			next.title = r.title;
		}
	};

	// --- the overview ----------------------------------------------------------------------------
	const layer = el('div', 'way-labels', ctx.host);
	layer.hidden = true;
	layer.setAttribute('inert', '');

	const pick = (t: WayTree) => {
		goToTree(t);
		ctx.setOverview(false);
	};

	const treeLabels: TreeLabel[] = [];
	const groveLabels: GroveLabel[] = groves.map((g) => {
		const root = button('way-gl', layer, () => pick(middleTree(g)));
		const text = el('span', 'way-gt', root, g.title);
		root.title = g.title;
		root.setAttribute('aria-label', 'go to ' + g.title);
		const trees = g.trees.map((tree) => {
			const b = button('way-tl', layer, () => pick(tree));
			const tick = el('span', 'way-tick', b);
			const t = el('span', 'way-tt', b, tree.title);
			b.title = tree.title;
			b.setAttribute('aria-label', 'go to ' + tree.title);
			const l: TreeLabel = { tree, root: b, text: t, tick, shown: 0, flipped: false, lastX: -1e9, lastY: -1e9, px: 0, tipY: 0, lastTick: -1 };
			treeLabels.push(l);
			return l;
		});
		return { grove: g, root, text, trees, lastX: -1e9, lastY: -1e9 };
	});

	let layout: Layout | null = null;
	const setLayout = (narrow: boolean) => {
		layout = narrow ? LAYOUT.narrow : LAYOUT.wide;
		layer.classList.toggle('narrow', narrow);
		layer.style.setProperty('--lean', layout.lean + 'deg');
		layer.style.setProperty('--wrap', layout.wrap + 'px');
		for (const l of treeLabels) {
			l.shown = Math.min(l.tree.title.length, layout.chars);
			l.text.textContent = clip(l.tree.title, layout.chars);
		}
	};
	setLayout(false);
	let narrow = false;

	const v = new THREE.Vector3();
	let layerOn = false;
	let layerOpacity = -1;
	let controlsOn = false;

	const move = (e: HTMLElement, x: number, y: number) => {
		e.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
	};

	return {
		update(f) {
			// where you are
			lastX = f.squirrelX;
			if (f.awake) {
				let best = current;
				let bestD = Infinity;
				for (const r of reg) {
					const d = Math.abs(r.tree.x - f.squirrelX);
					if (d < bestD) {
						bestD = d;
						best = r;
					}
				}
				if (best !== current && bestD < Math.abs(current.tree.x - f.squirrelX) - SWITCH_MARGIN) current = best;
			}
			setPlace();

			const wantBar = f.awake && f.overview <= BAR_HIDE_AT;
			if (wantBar !== barOn) {
				barOn = wantBar;
				bar.classList.toggle('on', wantBar);
				if (wantBar) bar.removeAttribute('inert');
				else bar.setAttribute('inert', '');
			}

			if (f.overviewOn !== zoomedOut) setWhole(f.overviewOn);
			if (f.awake !== wholeOn) {
				wholeOn = f.awake;
				if (wholeOn) {
					whole.hidden = false;
					requestAnimationFrame(() => whole.classList.toggle('on', wholeOn));
				} else {
					whole.classList.remove('on');
					whole.hidden = true;
				}
			}

			// the zoomed-out view
			const showLayer = f.overview > LABELS_FROM;
			if (showLayer !== layerOn) {
				layerOn = showLayer;
				layer.hidden = !showLayer;
				if (!showLayer) layerOpacity = -1;
			}
			const wantControls = showLayer && f.overviewOn;
			if (wantControls !== controlsOn) {
				controlsOn = wantControls;
				if (wantControls) layer.removeAttribute('inert');
				else layer.setAttribute('inert', '');
			}
			if (!showLayer) return;

			const op = Math.min(1, (f.overview - LABELS_FROM) * 2);
			if (Math.abs(op - layerOpacity) > 0.01) {
				layerOpacity = op;
				layer.style.opacity = op.toFixed(2);
			}

			const nw = f.width <= NARROW;
			if (nw !== narrow) {
				narrow = nw;
				setLayout(nw);
			}
			const lay = layout as Layout;
			const rad = (lay.lean * Math.PI) / 180;
			const cos = Math.cos(rad);
			const sin = Math.sin(rad);

			camera.updateMatrixWorld();
			const w = f.width;
			const h = f.height;
			const boxes: { x: number; half: number; top: number; bottom: number }[] = [];
			groveLabels.forEach((gl, gi) => {
				// all of a grove's labels start from one line just above its tallest tip, with a
				// hairline tick down to each tree, so neighbours run side by side and never cross
				let top = Infinity;
				let sumX = 0;
				for (const l of gl.trees) {
					v.set(l.tree.x, l.tree.height + TIP_LIFT, l.tree.z).project(camera);
					l.tipY = (-v.y * 0.5 + 0.5) * h;
					l.px = (v.x * 0.5 + 0.5) * w;
					sumX += l.px;
					if (l.tipY < top) top = l.tipY;
				}
				const anchor = top - GAP;
				let rise = 0;
				for (const l of gl.trees) {
					// say as much as fits: not off the right edge, not off the top
					const px = l.px;
					const full = Math.min(l.tree.title.length, lay.chars);
					let n = full;
					const bad = (c: number) => {
						const run = c * FONT * 0.5;
						const endX = px + run * cos;
						const endY = anchor - (run * sin + FONT * cos + 4);
						return endY < 8 || endX > w - 10;
					};
					while (n > MIN_CHARS && bad(n)) n--;
					const flip = n <= MIN_CHARS && px + n * FONT * 0.5 * cos > w - 10;
					if (flip !== l.flipped) {
						l.flipped = flip;
						l.root.classList.toggle('flip', flip);
					}
					if (n !== l.shown) {
						l.shown = n;
						l.text.textContent = clip(l.tree.title, n);
					}
					rise = Math.max(rise, n * FONT * 0.5 * sin + FONT * cos + 8);
					if (Math.abs(px - l.lastX) > 0.05 || Math.abs(anchor - l.lastY) > 0.05) {
						l.lastX = px;
						l.lastY = anchor;
						move(l.root, px, anchor);
					}
					const sy = Math.round(Math.max(1, l.tipY - anchor - 2));
					if (sy !== l.lastTick) {
						l.lastTick = sy;
						l.tick.style.transform = `scaleY(${sy})`;
					}
				}
				const textW = gl.grove.title.length * lay.grove * 0.75;
				const half = Math.min(textW, lay.wrap) / 2 + 6;
				const boxH = Math.ceil(textW / lay.wrap) * lay.grove * 1.2 + 8;
				const gx = Math.min(w - half, Math.max(half, sumX / gl.trees.length));
				let gy = Math.max(boxH + 4, anchor - rise - 14);
				// stagger upwards past any grove label already standing in the way
				for (let pass = 0; pass < gi; pass++) {
					const hit = boxes.find((o) => Math.abs(o.x - gx) < o.half + half && gy > o.top - 4 && gy - boxH < o.bottom);
					if (!hit) break;
					gy = hit.top - 8;
				}
				gy = Math.max(boxH + 4, gy);
				boxes.push({ x: gx, half, top: gy - boxH, bottom: gy + 10 });
				if (Math.abs(gx - gl.lastX) > 0.05 || Math.abs(gy - gl.lastY) > 0.05) {
					gl.lastX = gx;
					gl.lastY = gy;
					move(gl.root, gx, gy);
				}
			});
		}
	};
}
