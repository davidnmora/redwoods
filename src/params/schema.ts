// The params registry: every tweakable module (bark, fog, squirrel gait, ...) declares its
// parameters once, here-style, and everything else is derived from that declaration:
// dev panels, presets on disk, URL state, and the typed values the module itself consumes.
//
//   export const fogParams = defineParams('fog', 'Fog', {
//     density: num(0.4, 0, 1),
//     ...folder('Mist', { drift: num(0.2, 0, 2), tint: color('#e9ecef') })
//   });
//   type Fog = Values<typeof fogParams.schema>;
//
// A module must be a pure function of (values, seed): that is what makes side-by-side
// comparison in the labs possible.

interface Common {
	label?: string;
	/** Panel folder this control is grouped under. */
	folder?: string;
	/** One line shown as a tooltip in the panel. */
	hint?: string;
}

export interface NumSpec extends Common {
	kind: 'num';
	value: number;
	min: number;
	max: number;
	step?: number;
}
export interface ColorSpec extends Common {
	kind: 'color';
	/** '#rrggbb' */
	value: string;
}
export interface BoolSpec extends Common {
	kind: 'bool';
	value: boolean;
}
export interface SelectSpec<T extends string = string> extends Common {
	kind: 'select';
	value: T;
	options: readonly T[];
}
export type Spec = NumSpec | ColorSpec | BoolSpec | SelectSpec;
export type Schema = Record<string, Spec>;

export type ValueOf<P extends Spec> = P extends NumSpec
	? number
	: P extends BoolSpec
		? boolean
		: P extends SelectSpec<infer T>
			? T
			: string;
export type Values<S extends Schema> = { -readonly [K in keyof S]: ValueOf<S[K]> };

/** Untyped values, as they come from a preset file or the URL. */
export type LooseValues = Record<string, number | string | boolean>;

export interface ParamDef<S extends Schema = Schema> {
	/** Stable id: also the folder name under presets/. Lowercase, dashes. */
	id: string;
	title: string;
	schema: S;
	defaults: Values<S>;
}

/** A named set of values for one module, stored at presets/<module>/<name>.json. */
export interface Preset {
	module: string;
	name: string;
	note?: string;
	values: LooseValues;
}

export const num = (value: number, min: number, max: number, opts: Common & { step?: number } = {}): NumSpec => ({
	kind: 'num',
	value,
	min,
	max,
	...opts
});
export const int = (value: number, min: number, max: number, opts: Common = {}): NumSpec => ({
	kind: 'num',
	value,
	min,
	max,
	step: 1,
	...opts
});
export const color = (value: string, opts: Common = {}): ColorSpec => ({ kind: 'color', value, ...opts });
export const bool = (value: boolean, opts: Common = {}): BoolSpec => ({ kind: 'bool', value, ...opts });
export const select = <const T extends string>(value: T, options: readonly T[], opts: Common = {}): SelectSpec<T> => ({
	kind: 'select',
	value,
	options,
	...opts
});

/** Tag a group of specs with the panel folder they belong to. Spread the result into a schema. */
export function folder<S extends Schema>(name: string, specs: S): S {
	const out = {} as Record<string, Spec>;
	for (const [key, spec] of Object.entries(specs)) out[key] = { ...spec, folder: name };
	return out as S;
}

export function defineParams<S extends Schema>(id: string, title: string, schema: S): ParamDef<S> {
	const defaults = {} as Record<string, unknown>;
	for (const [key, spec] of Object.entries(schema)) defaults[key] = spec.value;
	return { id, title, schema, defaults: defaults as Values<S> };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Defaults overlaid with whatever in `loose` is valid: unknown keys dropped, numbers clamped. */
export function resolve<S extends Schema>(def: ParamDef<S>, loose?: Partial<LooseValues> | null): Values<S> {
	const out = { ...def.defaults } as Record<string, unknown>;
	if (!loose) return out as Values<S>;
	for (const [key, spec] of Object.entries(def.schema)) {
		const v = loose[key];
		if (v === undefined) continue;
		if (spec.kind === 'num') {
			const n = Number(v);
			if (Number.isFinite(n)) out[key] = Math.min(spec.max, Math.max(spec.min, n));
		} else if (spec.kind === 'bool') {
			out[key] = v === true || v === 'true' || v === 1;
		} else if (spec.kind === 'color') {
			if (typeof v === 'string' && HEX.test(v)) out[key] = v.toLowerCase();
		} else if (typeof v === 'string' && spec.options.includes(v)) {
			out[key] = v;
		}
	}
	return out as Values<S>;
}

/** Only the values that differ from the defaults: what a URL or a terse preset needs to carry. */
export function diff<S extends Schema>(def: ParamDef<S>, values: Values<S>): LooseValues {
	const out: LooseValues = {};
	for (const key of Object.keys(def.schema)) {
		const v = (values as LooseValues)[key];
		if (v !== (def.defaults as LooseValues)[key]) out[key] = v;
	}
	return out;
}

/** '#rrggbb' to linear-ish [r, g, b] in 0..1 (paint colours are authored and mixed in display space). */
export function rgb(hex: string): [number, number, number] {
	const n = parseInt(hex.slice(1), 16);
	return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
