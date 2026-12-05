// A coast redwood, first pass. Rough on purpose: it exists to give the renderer and the lab
// something real to chew on, and every decision in it is a slider.
//
// What it tries to hold on to: the trunk is the tree. A wide, fluted, buttressed column of
// fibrous bark in reds, browns and blacks (old fire reaches up one side), bare for a long way
// up, then a narrow crown of short drooping branches carrying flat sprays of needles.
//
// Units are roughly metres. Pure function of (params, seed): no Three.js, no globals.

import { color, defineParams, folder, int, num, rgb, type Values } from '../params/schema';
import { createSurfaceSampler, PaintBuilder, type PaintData, type Pigment } from '../paint/data';
import { createRandom, noise2 } from '../util/random';
import { add, clamp, cross, lerp, mix, normalize, scale, smoothstep, sub, type RGB, type Vec3 } from '../util/vec';

export const redwoodParams = defineParams('redwood', 'Redwood', {
	seed: int(7, 1, 999),
	...folder('Trunk', {
		height: num(62, 15, 110, { step: 1 }),
		girth: num(2.1, 0.4, 5, { hint: 'Radius a little above the ground' }),
		taper: num(0.85, 0.3, 1.8, { hint: 'Lower = holds its width higher up' }),
		flare: num(1.3, 0, 3, { hint: 'Extra spread of the buttressed base' }),
		flareHeight: num(4, 1, 12),
		flutes: int(6, 0, 12, { hint: 'Lobes of the buttress' }),
		lean: num(0.02, 0, 0.15, { step: 0.005 }),
		meander: num(0.35, 0, 1.5, { hint: 'How far the trunk wanders off straight' })
	}),
	...folder('Bark', {
		furrows: int(11, 3, 24, { hint: 'Ridges round the trunk' }),
		furrowDepth: num(0.1, 0, 0.3),
		twist: num(0.25, -1, 1, { hint: 'Spiral of the grain' }),
		barkRed: color('#ad6238', { hint: 'The cinnamon under-bark, where a strip has come away' }),
		barkBrown: color('#6b4a3b'),
		barkBlack: color('#2a2321'),
		barkLight: color('#dccbb8'),
		barkSilver: color('#a39a92', { hint: 'Weathered outer bark' }),
		redness: num(0.6, 0, 1),
		silver: num(0.7, 0, 1, { hint: 'How much of the outer bark has weathered to grey' }),
		plates: int(170, 0, 600, { hint: 'Shaggy strips of bark standing off the trunk' }),
		plateLength: num(6.5, 1, 16),
		plateWidth: num(0.5, 0.1, 1.5),
		plateLift: num(0.14, 0, 0.5, { hint: 'How far the loose end of a strip peels away' }),
		knots: int(6, 0, 30),
		char: num(0.6, 0, 1, { hint: 'Old fire scar up one side' }),
		charHeight: num(13, 0, 40),
		fibres: int(1300, 0, 4000, { hint: 'Long bark strokes' }),
		fibreLength: num(5, 0.5, 12),
		fibreWidth: num(0.15, 0.04, 0.6)
	}),
	...folder('Crown', {
		crownStart: num(0.56, 0.15, 0.9, { hint: 'How far up the first live branches are' }),
		branches: int(38, 0, 90),
		branchLength: num(8.5, 2, 20),
		crownTaper: num(0.75, 0, 1, { hint: 'Branches shorten towards the top' }),
		droop: num(0.4, 0, 1),
		upturn: num(0.18, 0, 0.6),
		stubs: int(7, 0, 24, { hint: 'Broken dead branches below the crown' })
	}),
	...folder('Foliage', {
		sprays: int(6, 0, 12, { hint: 'Per branch' }),
		spraySize: num(3, 0.8, 7),
		sprayDroop: num(0.35, 0, 1),
		leafDeep: color('#2c4a3d'),
		leafMid: color('#4d6e50'),
		leafLight: color('#98ae83'),
		needles: int(1500, 0, 5000, { hint: 'Foliage strokes' }),
		needleSize: num(1.5, 0.4, 4)
	})
});

export type RedwoodParams = Values<typeof redwoodParams.schema>;

const TAU = Math.PI * 2;
const UP: Vec3 = [0, 1, 0];

/** The tree's bones, for anything that climbs it: all in the tree's own space. */
export interface RedwoodSkeleton {
	height: number;
	/** The trunk's centre and average radius at even steps of height, ground to tip. */
	trunk: { x: number; y: number; z: number; r: number }[];
	/** Each limb's spine from the trunk outwards. `live` limbs carry foliage; the rest are stubs. */
	limbs: { spine: Vec3[]; live: boolean }[];
}

export interface RedwoodData extends PaintData {
	skeleton: RedwoodSkeleton;
}

/**
 * A limb asked for by whoever places the tree, on top of the ones it grows by itself: one that
 * reaches out to meet a neighbour's, say. `angle` is round the trunk in the tree's own space,
 * `height` up from the ground, `length` out from the bark.
 */
export interface ExtraLimb {
	angle: number;
	height: number;
	length: number;
}

export function createRedwood(p: RedwoodParams, extras: ExtraLimb[] = []): RedwoodData {
	const random = createRandom(p.seed);
	const seed = p.seed * 31;
	const paint = new PaintBuilder(random);
	const H = p.height;

	const red = rgb(p.barkRed);
	const brown = rgb(p.barkBrown);
	const black = rgb(p.barkBlack);
	const pale = rgb(p.barkLight);
	const silver = rgb(p.barkSilver);

	// --- the trunk as a function: where its centre is, and how wide, at any height ----------
	random(); // (kept so older seeds still give the same tree)
	const leanAngle = 0; // always towards local +x: whoever places the tree turns it to aim the lean
	const meanderPhase = [random() * TAU, random() * TAU];
	const centre = (t: number): Vec3 => {
		const drift = t * t * H * p.lean;
		return [
			Math.cos(leanAngle) * drift + Math.sin(t * 4.1 + meanderPhase[0]) * p.meander * t,
			t * H,
			Math.sin(leanAngle) * drift + Math.sin(t * 3.3 + meanderPhase[1]) * p.meander * t
		];
	};
	const flutePhase = random() * TAU;
	const charAngle = random() * TAU;
	/** 0 in a furrow .. 1 on a ridge */
	const ridge = (angle: number, y: number) => {
		const wander = (noise2(y * 0.11, angle * 0.6, seed) - 0.5) * 2.4;
		return 0.5 + 0.5 * Math.cos(angle * p.furrows + p.twist * y * 0.25 + wander);
	};
	const radius = (t: number, angle: number) => {
		const y = t * H;
		const column = p.girth * (0.035 + 0.965 * Math.pow(1 - t, p.taper));
		const foot = Math.exp(-y / p.flareHeight);
		const lobes = p.flutes > 0 ? 0.62 + 0.38 * Math.cos(angle * p.flutes + flutePhase + Math.sin(angle * 2) * 0.7) : 1;
		const lumps = 1 + (noise2(angle * 1.4 + 9, y * 0.09, seed + 3) - 0.5) * 0.14;
		const bark = 1 + p.furrowDepth * (ridge(angle, y) - 0.5) * 2 * (1 - 0.7 * t);
		return (column * lumps + p.flare * foot * lobes) * bark;
	};
	const surface = (t: number, angle: number): Vec3 => {
		const c = centre(t);
		const r = radius(t, angle);
		return [c[0] + Math.cos(angle) * r, c[1], c[2] + Math.sin(angle) * r];
	};
	/** 0..1: how burnt the bark is here. A scar is widest at the ground and closes to a point. */
	const charred = (angle: number, y: number) => {
		if (p.char <= 0 || p.charHeight <= 0) return 0;
		let away = Math.abs(angle - charAngle) % TAU;
		if (away > Math.PI) away = TAU - away;
		const reach = p.charHeight * (0.75 + 0.5 * noise2(angle * 2.2, 4.2, seed + 5));
		const width = 1.25 * p.char * Math.max(0, 1 - y / reach);
		const scar = smoothstep(width, width * 0.55, away) * (width > 0 ? 1 : 0);
		const soot = p.char * 0.35 * smoothstep(reach * 0.5, 0, y); // all round the foot
		return clamp(Math.max(scar, soot));
	};
	const barkPigment = (angle: number, y: number, jitter = 0): Pigment => {
		const v = clamp(ridge(angle, y) + jitter);
		// Broad vertical patches of redder and browner bark, like panels of the trunk.
		const patch = noise2(angle * 1.7 + 20, y * 0.045, seed + 1);
		const warm = mix(brown, red, clamp(smoothstep(0.25, 0.75, patch) * 0.8 + p.redness - 0.4));
		// The outer bark weathers to silver-grey on the crests; the warm colour is what shows on
		// the flanks, where strips have come away.
		const weather = p.silver * smoothstep(0.45, 0.9, v) * (0.55 + 0.45 * noise2(angle * 3.1 + 2, y * 0.07, seed + 7));
		let light = mix(mix(warm, pale, v * v * 0.3), silver, weather);
		let dark = mix(mix(black, warm, 0.3 + 0.4 * v), mix(silver, black, 0.55), weather * 0.6);
		const furrow = smoothstep(0.34, 0.1, v);
		light = mix(light, black, furrow * 0.72);
		dark = mix(dark, black, furrow * 0.8);
		const burn = charred(angle, y);
		light = mix(light, mix(black, brown, 0.12), burn * 0.92);
		dark = mix(dark, black, burn);
		return { light, dark };
	};

	// --- trunk mesh: tall thin facets, so the fibre of the bark is in the geometry itself -----
	const sides = Math.max(12, p.furrows * 3);
	const rings = 30;
	const trunkId = 0.2 + random() * 0.2;
	// Rings bunch up near the ground, where the shape changes fastest.
	const ringT = (i: number) => Math.pow(i / rings, 1.6) * 0.985;
	for (let i = 0; i < rings; i++) {
		const t0 = ringT(i);
		const t1 = ringT(i + 1);
		const stagger = 0;
		for (let s = 0; s < sides; s++) {
			const a0 = ((s + stagger) / sides) * TAU;
			const a1 = ((s + 1 + stagger) / sides) * TAU;
			const mid = (a0 + a1) / 2;
			const outward: Vec3 = [Math.cos(mid), 0.15, Math.sin(mid)];
			const y = ((t0 + t1) / 2) * H;
			const q00 = surface(t0, a0);
			const q01 = surface(t0, a1);
			const q10 = surface(t1, a0);
			const q11 = surface(t1, a1);
			// One pigment per facet column, so colour runs up the trunk in streaks, not in bricks.
			const pigment = barkPigment(mid, y);
			paint.triangle(q00, q01, q10, pigment, trunkId, outward);
			paint.triangle(q01, q11, q10, pigment, trunkId, outward);
		}
	}
	// the tip
	{
		const t0 = ringT(rings);
		const top = centre(1);
		for (let s = 0; s < sides; s++) {
			const a0 = (s / sides) * TAU;
			const a1 = ((s + 1) / sides) * TAU;
			paint.triangle(surface(t0, a0), surface(t0, a1), top, barkPigment(a0, H), trunkId, [Math.cos(a0), 0.3, Math.sin(a0)]);
		}
	}

	// --- plates: the shag. Long strips of bark hung from their top end, the bottom peeling free.
	// Each is its own "thing", so the pencil draws its edge.
	for (let i = 0; i < p.plates; i++) {
		const t0 = Math.pow(random(), 1.3) * 0.82;
		const angle = random() * TAU;
		const length = Math.min(p.plateLength * random.range(0.45, 1.5) * (1 - 0.5 * t0), (0.95 - t0) * H);
		const width = p.plateWidth * random.range(0.6, 1.5) * (1 - 0.45 * t0);
		// Most hang true; now and then one has torn loose and lies across the others.
		const slant = random() < 0.07 ? random.range(-0.4, 0.4) : random.range(-0.05, 0.05);
		const lift = p.plateLift * random.range(0.5, 1.6);
		const kind = random();
		let pigment: Pigment =
			kind < 0.55
				? { light: mix(silver, pale, random.range(0.1, 0.5)), dark: mix(silver, brown, 0.55) }
				: kind < 0.88
					? { light: mix(red, pale, random.range(0.05, 0.35)), dark: mix(brown, red, 0.45) }
					: { light: mix(brown, silver, 0.3), dark: mix(black, brown, 0.4) };
		const burn = charred(angle, t0 * H);
		if (burn > 0) pigment = { light: mix(pigment.light, mix(black, brown, 0.15), burn * 0.9), dark: mix(pigment.dark, black, burn) };
		const id = 0.22 + random() * 0.7;
		const segments = 3;
		const left: Vec3[] = [];
		const right: Vec3[] = [];
		for (let k = 0; k <= segments; k++) {
			const f = k / segments;
			const t = t0 + (length * f) / H;
			const c = centre(t);
			const a = angle + (slant * length * (1 - f)) / Math.max(1, radius(t, angle));
			const r = radius(t, a) + 0.03 + lift * (1 - f);
			const half = ((width / 2) * Math.sin(Math.PI * (0.08 + 0.84 * f))) / r;
			left.push([c[0] + Math.cos(a - half) * r, c[1], c[2] + Math.sin(a - half) * r]);
			right.push([c[0] + Math.cos(a + half) * r, c[1], c[2] + Math.sin(a + half) * r]);
		}
		const outward: Vec3 = [Math.cos(angle), 0.1, Math.sin(angle)];
		for (let k = 0; k < segments; k++) {
			paint.triangle(left[k], right[k], left[k + 1], pigment, id, outward);
			paint.triangle(right[k], right[k + 1], left[k + 1], pigment, id, outward);
		}
	}
	// Knots and old branch scars: small dark hollows.
	for (let i = 0; i < p.knots; i++) {
		const t = random.range(0.03, 0.6);
		const angle = random() * TAU;
		const size = random.range(0.25, 0.6);
		paint.stroke(
			surface(t, angle),
			[random.range(-0.3, 0.3), 1, random.range(-0.3, 0.3)],
			[Math.cos(angle), 0, Math.sin(angle)],
			size,
			size * 0.75,
			{ light: mix(black, brown, 0.25), dark: black },
			0.92,
			0.6
		);
	}

	// --- bark fibres: long strokes dragged up the trunk --------------------------------------
	for (let i = 0; i < p.fibres; i++) {
		const t = Math.pow(random(), 1.5) * 0.9; // most of them low, where the bark is thick
		const angle = random() * TAU;
		const y = t * H;
		const position = surface(t, angle);
		const above = surface(Math.min(1, t + 0.02), angle + p.twist * 0.02);
		const tangent = normalize(add(sub(above, position), [random.range(-0.05, 0.05), 0, random.range(-0.05, 0.05)]));
		const normal: Vec3 = [Math.cos(angle), 0, Math.sin(angle)];
		const base = barkPigment(angle, y, random.range(-0.25, 0.25));
		// A few strokes are pure accent: a black furrow, or a pale strip where the bark has peeled.
		const accent = random();
		let pigment = base;
		if (accent < 0.2) pigment = { light: mix(black, base.dark, 0.3), dark: black };
		else if (accent > 0.9) pigment = { light: mix(base.light, pale, 0.6), dark: base.light };
		else if (accent > 0.9 - 0.3 * p.silver) pigment = { light: mix(silver, pale, 0.25), dark: mix(silver, brown, 0.4) };
		const length = p.fibreLength * random.range(0.35, 1.5) * (1 - 0.5 * t);
		const width = p.fibreWidth * random.range(0.6, 1.6);
		paint.stroke(position, tangent, normal, length, width, pigment, random.range(0.45, 0.95), 0.25);
	}

	// --- branches -----------------------------------------------------------------------------
	const leafDeep = rgb(p.leafDeep);
	const leafMid = rgb(p.leafMid);
	const leafLight = rgb(p.leafLight);
	const foliage: { a: Vec3; b: Vec3; c: Vec3; area: number; normal: Vec3; tangent: Vec3; pigment: Pigment; limb: number; along: number }[] = [];
	let riding = -1; // the limb whatever is being added rides on, and how far out
	let ridingAt = 0;
	const branchBark: Pigment = { light: mix(brown, red, 0.3), dark: mix(black, brown, 0.3) };
	let widest = p.girth + p.flare;
	const limbs: RedwoodSkeleton['limbs'] = [];

	/** A tapering limb along a drooping path. Returns the points of its spine. */
	function limb(t: number, angle: number, length: number, droop: number, upturn: number, id: number) {
		const out: Vec3 = [Math.cos(angle), 0, Math.sin(angle)];
		const root = surface(t, angle);
		const segments = 5;
		const spine: Vec3[] = [];
		for (let k = 0; k <= segments; k++) {
			const f = k / segments;
			const drop = -droop * length * Math.pow(f, 1.4) + upturn * length * Math.pow(f, 3.2);
			spine.push(add(add(root, scale(out, length * f - 0.3)), [0, drop, 0]));
		}
		const side = cross(UP, out);
		const thick = 0.07 + 0.035 * length;
		for (let k = 0; k < segments; k++) {
			const r0 = thick * (1 - k / segments) + 0.03;
			const r1 = thick * (1 - (k + 1) / segments) + 0.03;
			const corners = (centre: Vec3, r: number): Vec3[] => [
				add(centre, scale(UP, r)),
				add(centre, scale(side, r)),
				add(centre, scale(UP, -r)),
				add(centre, scale(side, -r))
			];
			const c0 = corners(spine[k], r0);
			const c1 = corners(spine[k + 1], r1);
			for (let s = 0; s < 4; s++) {
				const n = sub(c0[s], spine[k]);
				const outward = add(n, sub(c0[(s + 1) % 4], spine[k]));
				const f0 = k / segments;
				const f1 = (k + 1) / segments;
				paint.triangle(c0[s], c0[(s + 1) % 4], c1[s], branchBark, id, outward, [f0, f0, f1]);
				paint.triangle(c0[(s + 1) % 4], c1[(s + 1) % 4], c1[s], branchBark, id, outward, [f0, f1, f1]);
			}
		}
		return { spine, out, side };
	}

	/** A flat, ragged, drooping spray of needles: the redwood's leaf, seen from far off. */
	function spray(root: Vec3, direction: Vec3, length: number, id: number) {
		const u = normalize([direction[0], 0, direction[2]]);
		const v = cross(UP, u);
		const tint = random();
		const pigment: Pigment = {
			light: mix(leafMid, leafLight, 0.35 + 0.65 * tint),
			dark: mix(leafDeep, leafMid, 0.35 * tint)
		};
		const droop = p.sprayDroop * random.range(0.6, 1.4);
		const halfWidth = length * random.range(0.2, 0.34);
		const ridgeHeight = length * random.range(0.05, 0.14);
		const segments = 4;
		const spine: Vec3[] = [];
		const left: Vec3[] = [];
		const right: Vec3[] = [];
		for (let k = 0; k <= segments; k++) {
			const f = k / segments;
			const centre = add(add(root, scale(u, length * f)), [0, -droop * length * Math.pow(f, 1.5), 0]);
			spine.push(add(centre, [0, ridgeHeight * Math.sin(Math.PI * Math.min(1, f * 1.2)), 0]));
			const swell = Math.pow(f, 0.6) * Math.pow(1 - f, 0.75) * 2.1;
			for (const sideSign of [-1, 1]) {
				const spike = (k + (sideSign > 0 ? 1 : 0)) % 2 ? random.range(1.05, 1.5) : random.range(0.5, 0.8);
				const w = halfWidth * swell * spike;
				const sweep = length * 0.1 * spike * (f > 0 && f < 1 ? 1 : 0);
				(sideSign < 0 ? left : right).push(add(add(centre, scale(v, sideSign * w)), scale(u, sweep)));
			}
		}
		for (let k = 0; k < segments; k++) {
			const tangent = normalize(sub(spine[k + 1], spine[k]));
			for (const edge of [left, right]) {
				for (const [a, b, c] of [
					[spine[k], edge[k], spine[k + 1]],
					[edge[k], edge[k + 1], spine[k + 1]]
				] as [Vec3, Vec3, Vec3][]) {
					const tri = paint.triangle(a, b, c, pigment, id, [u[0] * 0.3, 1, u[2] * 0.3]);
					if (tri) foliage.push({ ...tri, tangent, pigment, limb: riding, along: ridingAt });
				}
			}
		}
	}

	const golden = Math.PI * (3 - Math.sqrt(5));
	const turn = random() * TAU;
	for (let i = 0; i < p.branches; i++) {
		const f = (i + random.range(-0.4, 0.4)) / Math.max(1, p.branches - 1);
		const t = lerp(p.crownStart, 0.975, clamp(f));
		const angle = turn + i * golden + random.range(-0.4, 0.4);
		const up = (t - p.crownStart) / (1 - p.crownStart);
		// Short at the very bottom of the crown too: the lowest branches are thin and shaded out.
		const shape = (1 - p.crownTaper * Math.pow(up, 1.3)) * (0.55 + 0.45 * smoothstep(0, 0.18, up));
		const length = p.branchLength * shape * random.range(0.65, 1.2);
		const id = 0.45 + random() * 0.5;
		grow(t, angle, length, p.droop * random.range(0.6, 1.3), p.upturn * random.range(0.5, 1.4), id, shape);
	}
	/** A live limb with its sprays. Everything on it is marked as riding on it, so it can bend. */
	function grow(t: number, angle: number, length: number, droop: number, upturn: number, id: number, shape: number) {
		riding = limbs.length;
		paint.ride(riding, 0);
		const { spine, out, side } = limb(t, angle, length, droop, upturn, id);
		limbs.push({ spine, live: true });
		widest = Math.max(widest, length + p.spraySize);
		for (let s = 0; s < p.sprays; s++) {
			const along = p.sprays > 1 ? 0.22 + (0.78 * s) / (p.sprays - 1) : 1;
			ridingAt = along;
			paint.ride(riding, along);
			const index = Math.min(spine.length - 2, Math.floor(along * (spine.length - 1)));
			const local = along * (spine.length - 1) - index;
			const root = add(spine[index], scale(sub(spine[index + 1], spine[index]), local));
			const atTip = s === p.sprays - 1;
			const sideSign = s % 2 ? 1 : -1;
			const splay = atTip ? random.range(-0.25, 0.25) : sideSign * random.range(0.6, 1.25);
			const direction = add(scale(out, Math.cos(splay)), scale(side, Math.sin(splay)));
			const size = p.spraySize * random.range(0.6, 1.25) * (0.6 + 0.4 * shape) * (0.7 + 0.3 * along);
			spray(root, direction, size, id);
		}
		riding = -1;
		paint.ride(-1);
	}
	// The leader: a tuft at the very top.
	for (let i = 0; i < 5 && p.sprays > 0; i++) {
		const angle = (i / 5) * TAU + turn;
		spray(centre(0.99), [Math.cos(angle), 0, Math.sin(angle)], p.spraySize * 0.55, 0.9);
	}
	// Dead stubs on the bare trunk.
	for (let i = 0; i < p.stubs; i++) {
		const t = random.range(0.12, Math.max(0.13, p.crownStart - 0.02));
		const stub = limb(t, random() * TAU, random.range(0.6, 2.4), random.range(-0.1, 0.5), 0, trunkId + 0.12);
		limbs.push({ spine: stub.spine, live: false });
	}
	// Limbs asked for from outside: long, nearly level, reaching for a neighbour.
	for (const extra of extras) {
		grow(clamp(extra.height / H, 0.05, 0.95), extra.angle, extra.length, 0.06, 0.07, 0.45 + random() * 0.5, 0.8);
	}

	// --- needles: short strokes that follow each spray outwards --------------------------------
	const sample = createSurfaceSampler(foliage, random);
	for (let i = 0; i < p.needles; i++) {
		const hit = sample();
		if (!hit) break;
		const { tri, position } = hit;
		const c = centre(clamp(position[1] / H));
		const radial = normalize([position[0] - c[0], 0, position[2] - c[2]]);
		const around = scale(cross(UP, radial), random() < 0.5 ? -1 : 1);
		const tangent = normalize(add(add(scale(around, 0.6), scale(tri.tangent, random.range(0.4, 1.5))), [0, random.range(-0.6, 0.05), 0]));
		const length = p.needleSize * random.range(0.7, 1.3);
		const shade = random();
		const pigment: Pigment = {
			light: mix(tri.pigment.light, leafLight as RGB, shade * 0.3),
			dark: mix(tri.pigment.dark, leafDeep as RGB, shade * 0.5)
		};
		paint.ride(tri.limb, tri.along);
		paint.stroke(position, tangent, tri.normal, length, length * random.range(0.26, 0.42), pigment, 0.92, 0.35);
	}
	paint.ride(-1);

	const trunk: RedwoodSkeleton['trunk'] = [];
	for (let i = 0; i <= 48; i++) {
		const t = i / 48;
		const c = centre(t);
		const column = p.girth * (0.035 + 0.965 * Math.pow(1 - t, p.taper));
		trunk.push({ x: c[0], y: c[1], z: c[2], r: column + p.flare * Math.exp(-(t * H) / p.flareHeight) * 0.62 });
	}
	return { ...paint.build({ height: H, radius: widest }), skeleton: { height: H, trunk, limbs } };
}
