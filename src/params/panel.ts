// Builds a Tweakpane panel from a module's param schema, with a compact preset row on top.
// Values are mutated in place; the module reads them every frame (or on onChange).
import { Pane } from 'tweakpane';
import { canSave, getPreset, listPresets, onPresetsChange, savePreset, slug } from './presets';
import { diff, resolve, type LooseValues, type ParamDef, type Spec } from './schema';

export interface PanelOptions {
	onChange(key: string): void;
	title?: string;
	expanded?: boolean;
	/** Put the module into this pane as a collapsible folder instead of making a pane of its own. */
	pane?: Pane;
}

export interface Panel {
	/** Re-read `values` into the controls (after changing them from outside). */
	refresh(): void;
	dispose(): void;
	/** Replace the bound values in place (same object), refresh, without calling onChange. */
	setValues(v: LooseValues): void;
}

const STYLE = `
:root {
	--tp-base-background-color: #f3f0ea;
	--tp-base-shadow-color: transparent;
	--tp-container-background-color: rgba(85, 88, 94, 0.07);
	--tp-container-background-color-hover: rgba(85, 88, 94, 0.12);
	--tp-container-background-color-focus: rgba(85, 88, 94, 0.16);
	--tp-container-background-color-active: rgba(85, 88, 94, 0.2);
	--tp-container-foreground-color: #3a3d42;
	--tp-groove-foreground-color: rgba(85, 88, 94, 0.3);
	--tp-input-background-color: rgba(85, 88, 94, 0.1);
	--tp-input-background-color-hover: rgba(85, 88, 94, 0.16);
	--tp-input-background-color-focus: rgba(85, 88, 94, 0.2);
	--tp-input-background-color-active: rgba(85, 88, 94, 0.24);
	--tp-input-foreground-color: #3a3d42;
	--tp-button-background-color: rgba(85, 88, 94, 0.14);
	--tp-button-background-color-hover: rgba(85, 88, 94, 0.22);
	--tp-button-background-color-focus: rgba(85, 88, 94, 0.26);
	--tp-button-background-color-active: rgba(85, 88, 94, 0.32);
	--tp-button-foreground-color: #3a3d42;
	--tp-label-foreground-color: #55585e;
	--tp-monitor-background-color: rgba(85, 88, 94, 0.08);
	--tp-monitor-foreground-color: #55585e;
	--tp-blade-border-radius: 0;
	--tp-container-horizontal-padding: 6px;
}
.tp-dfwv { font-family: system-ui, sans-serif; }
.rw-presets { display: flex; gap: 3px; padding: 3px 0 5px; align-items: stretch; }
.rw-presets select, .rw-presets button {
	font: 11px system-ui, sans-serif; color: #3a3d42; background: rgba(85, 88, 94, 0.12);
	border: 0; border-radius: 0; height: 22px; padding: 0 6px; cursor: pointer; min-width: 0;
}
.rw-presets select { flex: 1 1 auto; }
.rw-presets button:hover, .rw-presets select:hover { background: rgba(85, 88, 94, 0.22); }
.rw-presets button { flex: 0 0 auto; }
`;

let styled = false;
function injectStyle() {
	if (styled) return;
	styled = true;
	const el = document.createElement('style');
	el.textContent = STYLE;
	document.head.appendChild(el);
}

export function createPane(container: HTMLElement): Pane {
	injectStyle();
	return new Pane({ container });
}

/** 'barkStrokeCount' becomes 'bark stroke count'. */
function words(key: string): string {
	return key
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/[_-]+/g, ' ')
		.toLowerCase();
}

function stepFor(spec: { min: number; max: number; step?: number }): number {
	if (spec.step) return spec.step;
	return Math.pow(10, Math.floor(Math.log10((spec.max - spec.min) / 200)));
}

function bindingParams(spec: Spec, key: string): Record<string, unknown> {
	const params: Record<string, unknown> = { label: spec.label ?? words(key) };
	if (spec.kind === 'num') Object.assign(params, { min: spec.min, max: spec.max, step: stepFor(spec) });
	if (spec.kind === 'select') params.options = Object.fromEntries(spec.options.map((o) => [o, o]));
	if (spec.kind === 'color') params.view = 'color';
	return params;
}

function button(text: string, title: string, onClick: () => void): HTMLButtonElement {
	const b = document.createElement('button');
	b.type = 'button';
	b.textContent = text;
	b.title = title;
	b.addEventListener('click', onClick);
	return b;
}

export function createPanel(
	container: HTMLElement,
	def: ParamDef,
	values: LooseValues,
	opts: PanelOptions
): Panel {
	injectStyle();
	const ownPane = !opts.pane;
	const pane = opts.pane ?? new Pane({ container, title: opts.title ?? def.title, expanded: opts.expanded ?? true });
	const root = ownPane ? pane : pane.addFolder({ title: opts.title ?? def.title, expanded: opts.expanded ?? false });
	const refreshers: { refresh(): void }[] = [];

	// One control per spec: ungrouped first, then folders in order of first appearance.
	const groups = new Map<string, string[]>();
	for (const [key, spec] of Object.entries(def.schema)) {
		const g = spec.folder ?? '';
		if (!groups.has(g)) groups.set(g, []);
		groups.get(g)!.push(key);
	}
	const ordered = [...groups.entries()].sort(([a], [b]) => (a === '' ? -1 : 0) - (b === '' ? -1 : 0));
	for (const [name, keys] of ordered) {
		const parent = name === '' ? root : root.addFolder({ title: name, expanded: true });
		for (const key of keys) {
			const spec = def.schema[key];
			const b = parent.addBinding(values, key, bindingParams(spec, key));
			if (spec.hint) b.element.title = spec.hint;
			b.on('change', () => opts.onChange(key));
			refreshers.push(b);
		}
	}

	// Preset row.
	const row = document.createElement('div');
	row.className = 'rw-presets';
	const select = document.createElement('select');
	select.title = 'Presets';
	function fillSelect(current: string) {
		select.replaceChildren(new Option('(custom)', ''));
		for (const p of listPresets(def.id)) select.add(new Option(p.name, p.name));
		select.value = current;
		if (select.value !== current) select.value = '';
	}
	function matching(): string {
		const now = JSON.stringify(diff(def, resolve(def, values)));
		return listPresets(def.id).find((p) => JSON.stringify(diff(def, resolve(def, p.values))) === now)?.name ?? '';
	}
	function assign(next: LooseValues, notify: boolean) {
		const changed: string[] = [];
		for (const key of Object.keys(def.schema)) {
			if (values[key] !== next[key]) changed.push(key);
			values[key] = next[key];
		}
		refresh();
		if (notify) changed.forEach((key) => opts.onChange(key));
	}
	function refresh() {
		refreshers.forEach((r) => r.refresh());
	}
	select.addEventListener('change', () => {
		const p = getPreset(def.id, select.value);
		if (p) assign(resolve(def, p.values), true);
	});
	row.append(select);
	async function store(name: string) {
		const prev = getPreset(def.id, name);
		try {
			await savePreset({ module: def.id, name, ...(prev?.note ? { note: prev.note } : {}), values: diff(def, resolve(def, values)) });
			fillSelect(name);
		} catch (err) {
			alert(String(err));
		}
	}
	if (canSave) {
		row.append(
			button('save', 'Overwrite the chosen preset', () => {
				if (select.value) void store(select.value);
				else saveAs();
			}),
			button('save as', 'Save as a new preset', saveAs)
		);
	}
	function saveAs() {
		const name = slug(prompt('Preset name', select.value || '') ?? '');
		if (name) void store(name);
	}
	const copy = button('copy', 'Copy the changed values as JSON', () => {
		void navigator.clipboard
			?.writeText(JSON.stringify(diff(def, resolve(def, values)), null, '\t'))
			.then(() => {
				copy.textContent = 'copied';
				setTimeout(() => (copy.textContent = 'copy'), 1200);
			});
	});
	row.append(
		button('reset', 'Back to defaults', () => {
			assign({ ...def.defaults } as LooseValues, true);
			fillSelect(matching());
		}),
		copy
	);
	const content = root.element.querySelector(ownPane ? '.tp-rotv_c' : '.tp-fldv_c') ?? root.element;
	content.prepend(row);
	fillSelect(matching());
	const offList = onPresetsChange(() => fillSelect(select.value));

	return {
		refresh,
		setValues(v) {
			assign(resolve(def, v), false);
			fillSelect(matching());
		},
		dispose() {
			offList();
			if (ownPane) pane.dispose();
			else root.dispose();
		}
	};
}
