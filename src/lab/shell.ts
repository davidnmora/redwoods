// The page chrome shared by every lab: a top bar, N variants in a grid over one full-window canvas
// host, and a side panel (a bottom sheet on phones) bound to the selected variant. State lives in the
// URL (`?presets=a,b`, `#s=...`, `?shot=1`). The page draws; the shell never touches WebGL.
import { createPane, createPanel, type Panel } from '../params/panel';
import { getPreset } from '../params/presets';
import { diff, resolve, type LooseValues, type ParamDef } from '../params/schema';
import { site } from '../util/url';
import './lab.css';

export interface LabVariant {
	name: string;
	values: Record<string, LooseValues>;
}

export type LabEvent = 'values' | 'structure' | 'select' | 'layout';

export interface LabShell {
	canvasHost: HTMLElement;
	cells(): HTMLElement[];
	variants(): LabVariant[];
	selected(): number;
	shared(): Record<string, LooseValues>;
	onChange(fn: (what: LabEvent) => void): void;
	addAction(label: string, run: () => void): void;
	dispose(): void;
}

export interface LabShellOptions {
	title: string;
	blurb?: string;
	perVariant: ParamDef[];
	shared: ParamDef[];
	maxVariants?: number;
}

interface Variant extends LabVariant {
	el: HTMLElement;
	caption: HTMLButtonElement;
}

interface Saved {
	v: { n: string; d: Record<string, LooseValues> }[];
	s: Record<string, LooseValues>;
	i: number;
}

function encodeState(state: Saved): string {
	const bytes = new TextEncoder().encode(JSON.stringify(state));
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeState(text: string): Saved | null {
	try {
		const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
		const state = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as Saved;
		return Array.isArray(state.v) && state.v.length > 0 ? state : null;
	} catch {
		return null;
	}
}

/** Columns that make equal cells as large as possible (by their shorter side) for n cells in w x h. */
export function bestColumns(n: number, w: number, h: number): number {
	let best = 1;
	let bestScore = -1;
	for (let c = 1; c <= n; c++) {
		const r = Math.ceil(n / c);
		const cw = w / c;
		const ch = h / r;
		const score = Math.min(cw, ch) * 1e6 + cw * ch;
		if (score > bestScore) {
			bestScore = score;
			best = c;
		}
	}
	return best;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
}

export function createLabShell(root: HTMLElement, opts: LabShellOptions): LabShell {
	const max = opts.maxVariants ?? 6;
	const params = new URLSearchParams(location.search);
	const shot = params.get('shot') === '1';
	const listeners: ((what: LabEvent) => void)[] = [];
	const emit = (what: LabEvent) => listeners.forEach((fn) => fn(what));

	// --- DOM
	root.classList.add('lab-root');
	root.classList.toggle('lab-shot', shot);
	const host = el('div', 'lab-host');
	const bar = el('header', 'lab-bar');
	const back = el('a', 'lab-back', '← labs');
	back.href = site('/lab/');
	bar.append(back, el('h1', 'lab-title', opts.title));
	if (opts.blurb) bar.append(el('p', 'lab-blurb', opts.blurb));
	const actions = el('div', 'lab-actions');
	const addBtn = el('button', 'lab-btn', '+ variant');
	const removeBtn = el('button', 'lab-btn', 'remove');
	actions.append(addBtn, removeBtn);
	bar.append(actions);
	const grid = el('div', 'lab-grid');
	const side = el('aside', 'lab-side');
	const sheetHandle = el('button', 'lab-sheet-handle', 'parameters');
	const sideBody = el('div', 'lab-side-body');
	side.append(sheetHandle, sideBody);
	root.append(host, bar, grid, side);

	// --- state
	const sharedDefs = opts.shared;
	const variantDefs = opts.perVariant;
	const sharedValues: Record<string, LooseValues> = {};
	const variants: Variant[] = [];
	let selected = 0;

	const base = (def: ParamDef): LooseValues => {
		const preset = getPreset(def.id, 'default');
		return resolve(def, preset?.values) as LooseValues;
	};
	function makeVariant(name: string, values: Record<string, LooseValues>): Variant {
		const cell = el('div', 'lab-cell');
		const caption = el('button', 'lab-caption');
		cell.append(caption);
		const v: Variant = { name, values, el: cell, caption };
		caption.textContent = name;
		caption.addEventListener('click', () => {
			const i = variants.indexOf(v);
			if (i !== selected) return select(i);
			const next = prompt('Variant name', v.name)?.trim();
			if (next) {
				v.name = next;
				caption.textContent = next;
				saveSoon();
			}
		});
		return v;
	}
	const fromDiffs = (d: Record<string, LooseValues> | undefined, fallback: boolean) =>
		Object.fromEntries(
			variantDefs.map((def) => [def.id, d?.[def.id] || !fallback ? resolve(def, d?.[def.id]) : base(def)])
		) as Record<string, LooseValues>;

	const saved = location.hash.startsWith('#s=') ? decodeState(location.hash.slice(3)) : null;
	if (saved) {
		for (const item of saved.v.slice(0, max)) variants.push(makeVariant(String(item.n ?? 'variant'), fromDiffs(item.d, false)));
		for (const def of sharedDefs) sharedValues[def.id] = resolve(def, saved.s?.[def.id]) as LooseValues;
		selected = Math.min(variants.length - 1, Math.max(0, Number(saved.i) || 0));
	} else {
		for (const def of sharedDefs) sharedValues[def.id] = base(def);
		const names = (params.get('presets') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
		const first = variantDefs[0];
		if (names.length && first) {
			for (const name of names.slice(0, max)) {
				const values = fromDiffs({}, false);
				const p = getPreset(first.id, name);
				if (p) values[first.id] = resolve(first, p.values) as LooseValues;
				variants.push(makeVariant(name, values));
			}
		} else {
			const hasDefault = !!first && !!getPreset(first.id, 'default');
			variants.push(makeVariant(hasDefault ? 'default' : 'variant 1', fromDiffs({}, true)));
		}
	}

	// --- URL
	let urlTimer = 0;
	function saveSoon() {
		clearTimeout(urlTimer);
		urlTimer = window.setTimeout(() => {
			const state: Saved = {
				v: variants.map((v) => ({
					n: v.name,
					d: Object.fromEntries(variantDefs.map((d) => [d.id, diff(d, v.values[d.id] as never)]))
				})),
				s: Object.fromEntries(sharedDefs.map((d) => [d.id, diff(d, sharedValues[d.id] as never)])),
				i: selected
			};
			history.replaceState(null, '', `${location.pathname}${location.search}#s=${encodeState(state)}`);
		}, 250);
	}

	// --- panels
	const pane = createPane(sideBody);
	const working: Record<string, LooseValues> = {};
	const panels: Panel[] = [];
	let queued = false;
	function valuesChanged() {
		saveSoon();
		if (queued) return;
		queued = true;
		queueMicrotask(() => {
			queued = false;
			emit('values');
		});
	}
	for (const def of variantDefs) {
		working[def.id] = { ...variants[selected].values[def.id] };
		panels.push(
			createPanel(sideBody, def, working[def.id], {
				pane,
				expanded: true,
				onChange(key) {
					variants[selected].values[def.id][key] = working[def.id][key];
					valuesChanged();
				}
			})
		);
	}
	for (const def of sharedDefs) {
		panels.push(createPanel(sideBody, def, sharedValues[def.id], { pane, expanded: false, onChange: valuesChanged }));
	}

	// --- structure
	function sync() {
		grid.replaceChildren(...variants.map((v) => v.el));
		variants.forEach((v, i) => v.el.classList.toggle('is-selected', i === selected));
		addBtn.disabled = variants.length >= max;
		removeBtn.disabled = variants.length <= 1;
		relayout();
	}
	function loadSelected() {
		variantDefs.forEach((def, i) => panels[i].setValues(variants[selected].values[def.id]));
	}
	function select(i: number) {
		if (i === selected || i < 0 || i >= variants.length) return;
		selected = i;
		variants.forEach((v, k) => v.el.classList.toggle('is-selected', k === i));
		loadSelected();
		saveSoon();
		emit('select');
	}
	function structure() {
		sync();
		saveSoon();
		emit('structure');
	}
	addBtn.addEventListener('click', () => {
		if (variants.length >= max) return;
		const src = variants[selected];
		const copy = Object.fromEntries(variantDefs.map((d) => [d.id, { ...src.values[d.id] }]));
		variants.push(makeVariant(`${src.name} copy`, copy));
		selected = variants.length - 1;
		loadSelected();
		structure();
	});
	removeBtn.addEventListener('click', () => {
		if (variants.length <= 1) return;
		variants.splice(selected, 1);
		selected = Math.min(selected, variants.length - 1);
		loadSelected();
		structure();
	});

	// --- layout
	function relayout() {
		const w = grid.clientWidth;
		const h = grid.clientHeight;
		const n = variants.length;
		const cols = bestColumns(n, w, h);
		grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
		grid.style.gridTemplateRows = `repeat(${Math.ceil(n / cols)}, minmax(0, 1fr))`;
		emit('layout');
	}
	const resizeObserver = new ResizeObserver(relayout);
	resizeObserver.observe(grid);
	sheetHandle.addEventListener('click', () => {
		const open = side.classList.toggle('is-open');
		sheetHandle.setAttribute('aria-expanded', String(open));
	});
	sheetHandle.setAttribute('aria-expanded', 'false');

	// Selection by clicking a cell: hit-test on the host so cells never swallow pointer events.
	const onPointerDown = (e: PointerEvent) => {
		const i = variants.findIndex((v) => {
			const r = v.el.getBoundingClientRect();
			return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
		});
		if (i >= 0) select(i);
	};
	host.addEventListener('pointerdown', onPointerDown);

	sync();

	return {
		canvasHost: host,
		cells: () => variants.map((v) => v.el),
		variants: () => variants.map((v) => ({ name: v.name, values: v.values })),
		selected: () => selected,
		shared: () => sharedValues,
		onChange: (fn) => void listeners.push(fn),
		addAction(label, run) {
			const b = el('button', 'lab-btn', label);
			b.addEventListener('click', run);
			actions.append(b);
		},
		dispose() {
			clearTimeout(urlTimer);
			resizeObserver.disconnect();
			host.removeEventListener('pointerdown', onPointerDown);
			panels.forEach((p) => p.dispose());
			pane.dispose();
			listeners.length = 0;
			root.replaceChildren();
			root.classList.remove('lab-root', 'lab-shot');
		}
	};
}
