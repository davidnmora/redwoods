// A western gray squirrel, first pass: silver-grey back, white belly, a big dark eye in a pale ring,
// rounded ears, and an enormous frosted tail. Low-poly on purpose: a handful of faceted tapered
// blobs ("tubes": rings of an ellipse swept along a spine), each triangle one flat facet of wash.
// `createSquirrel` is the one-piece model; `createSquirrelRig` (further down) cuts it into joints.
//
// Two pieces of paint data, because the tail is animated on its own:
//   body  nose along +x, up +y, symmetric about z = 0, feet on y = 0, origin under the middle.
//         A crouched, alert, four-footed running pose: back arched, head a little raised.
//   tail  its origin is the tail's base. At rest it rises and curls up and back in a soft S.
//         `rump` is where that base sits in body space.
//
// Everything below is modelled in units of one body length and multiplied by `size` on the way out.
// Pure function of (params, seed): no Three.js, no globals.

import { color, defineParams, folder, int, num, rgb, type Values } from '../params/schema';
import { PaintBuilder, type PaintData, type Pigment } from '../paint/data';
import { createRandom } from '../util/random';
import { add, clamp, cross, mix, normalize, scale, smoothstep, sub, type RGB, type Vec3 } from '../util/vec';

export const squirrelParams = defineParams('squirrel', 'Squirrel', {
	seed: int(3, 1, 999),
	...folder('Body', {
		size: num(1.5, 0.3, 6, { hint: 'Nose to rump, in world units' }),
		plumpness: num(1, 0.6, 1.5, { hint: 'Girth of the body and thighs' }),
		headSize: num(1, 0.7, 1.4),
		earSize: num(1, 0.5, 1.6)
	}),
	...folder('Tail', {
		tailLength: num(1, 0.5, 1.5, { hint: 'Times 1.1 body lengths' }),
		tailBushiness: num(1, 0.5, 1.6, { hint: 'Width of the plume' }),
		tailCurl: num(1.3, 0, 2, { hint: '0 = straight up, 2 = a tight S with the tip curled back' })
	}),
	...folder('Colours', {
		fur: color('#a1a5a9', { hint: 'Silver-grey back, where the light falls' }),
		furShade: color('#5f6775', { hint: 'The same fur in shade' }),
		belly: color('#f3eee2'),
		tailFrost: color('#ebe9df', { hint: 'Pale edge of the tail' }),
		eye: color('#241b1a')
	}),
	...folder('Strokes', {
		furStrokes: int(70, 0, 300, { hint: 'Short marks following the body' }),
		tailStrokes: int(300, 0, 1000, { hint: 'Long loose marks fanning out of the tail' }),
		strokeSize: num(1, 0.3, 3)
	})
});

export type SquirrelParams = Values<typeof squirrelParams.schema>;

export interface SquirrelData {
	/** Torso, head, ears, eye, four legs and paws. */
	body: PaintData;
	/** The tail alone, in its own local space (origin at its base). */
	tail: PaintData;
	/** Where the tail's origin attaches, in body space. */
	rump: Vec3;
}

/** Tail attachment, in body lengths. */
const RUMP: Vec3 = [-0.47, 0.31, 0];

interface Ring {
	/** 0..1 along the spine. */
	t: number;
	/** Radius along the first axis, cross(tangent, ref). */
	a: number;
	/** Radius along the second axis, cross(axis1, tangent). */
	b: number;
}

interface Facet {
	/** Outward normal of the facet, world frame. */
	normal: Vec3;
	/** 0..1 along the spine. */
	t: number;
	/** Angle round the spine (0 on axis 1, a quarter turn on axis 2). */
	phi: number;
}

interface Tube {
	/** A point on the skin (inset < 1 goes inside it), its outward normal and the spine direction. */
	at(t: number, phi: number, inset?: number): { position: Vec3; normal: Vec3; tangent: Vec3 };
}

/** Uniform Catmull-Rom through the control points, u in 0..1. */
function curve(points: Vec3[]) {
	const n = points.length - 1;
	const point = (u: number): Vec3 => {
		const f = clamp(u) * n;
		const i = Math.min(n - 1, Math.floor(f));
		const t = f - i;
		const p0 = points[Math.max(0, i - 1)];
		const p1 = points[i];
		const p2 = points[i + 1];
		const p3 = points[Math.min(n, i + 2)];
		const out: Vec3 = [0, 0, 0];
		for (let k = 0; k < 3; k++) {
			out[k] =
				0.5 *
				(2 * p1[k] +
					(p2[k] - p0[k]) * t +
					(2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t +
					(3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t);
		}
		return out;
	};
	const tangent = (u: number) => normalize(sub(point(Math.min(1, u + 0.01)), point(Math.max(0, u - 0.01))));
	return { point, tangent };
}

const lerpRing = (rings: Ring[], t: number) => {
	let i = 0;
	while (i < rings.length - 2 && rings[i + 1].t < t) i++;
	const r0 = rings[i];
	const r1 = rings[i + 1];
	const f = clamp((t - r0.t) / Math.max(1e-6, r1.t - r0.t));
	return { a: r0.a + (r1.a - r0.a) * f, b: r0.b + (r1.b - r0.b) * f };
};

interface TubeSpec {
	spine: Vec3[];
	ref: Vec3;
	rings: Ring[];
	sides: number;
	id: number;
	jitter?: number;
	pigment: (f: Facet) => Pigment;
}

/**
 * A tapered blob: rings of an ellipse swept along a Catmull-Rom spine, faceted into triangles.
 * Coordinates and radii are in body lengths (times `S` on the way out); `ref` fixes which way axis 1 points.
 */
function sweepTube(
	paint: PaintBuilder,
	random: () => number,
	S: number,
	tinted: (pg: Pigment) => Pigment,
	spec: TubeSpec
): Tube {
	const path = curve(spec.spine);
	const frame = (t: number) => {
		const tan = path.tangent(t);
		const a1 = normalize(cross(tan, spec.ref));
		return { tan, a1, a2: cross(a1, tan) };
	};
	const jitter = spec.jitter ?? 0.04;
	const grid: Vec3[][] = [];
	const frames: ReturnType<typeof frame>[] = [];
	for (const ring of spec.rings) {
		const c = scale(path.point(ring.t), S);
		const f = frame(ring.t);
		frames.push(f);
		const row: Vec3[] = [];
		for (let j = 0; j < spec.sides; j++) {
			const phi = (j / spec.sides) * Math.PI * 2;
			const k = 1 + (random() - 0.5) * 2 * jitter;
			row.push(
				add(c, add(scale(f.a1, Math.cos(phi) * ring.a * S * k), scale(f.a2, Math.sin(phi) * ring.b * S * k)))
			);
		}
		grid.push(row);
	}
	for (let i = 0; i < spec.rings.length - 1; i++) {
		const t = (spec.rings[i].t + spec.rings[i + 1].t) / 2;
		const f = frames[i];
		for (let j = 0; j < spec.sides; j++) {
			const k = (j + 1) % spec.sides;
			const phi = ((j + 0.5) / spec.sides) * Math.PI * 2;
			const outward = add(scale(f.a1, Math.cos(phi)), scale(f.a2, Math.sin(phi)));
			const pigment = tinted(spec.pigment({ normal: outward, t, phi }));
			const [v00, v01, v10, v11] = [grid[i][j], grid[i][k], grid[i + 1][j], grid[i + 1][k]];
			paint.triangle(v00, v01, v10, pigment, spec.id, outward);
			paint.triangle(v01, v11, v10, pigment, spec.id, outward);
		}
	}
	return {
		at(t, phi, inset = 1) {
			const c = scale(path.point(t), S);
			const f = frame(t);
			const r = lerpRing(spec.rings, t);
			const position = add(
				c,
				add(scale(f.a1, Math.cos(phi) * r.a * S * inset), scale(f.a2, Math.sin(phi) * r.b * S * inset))
			);
			const normal = normalize(
				add(scale(f.a1, Math.cos(phi) / Math.max(1e-4, r.a)), scale(f.a2, Math.sin(phi) / Math.max(1e-4, r.b)))
			);
			return { position, normal, tangent: f.tan };
		}
	};
}

export function createSquirrel(p: SquirrelParams): SquirrelData {
	const random = createRandom(p.seed);
	const S = p.size;
	const fur = rgb(p.fur);
	const furShade = rgb(p.furShade);
	const belly = rgb(p.belly);
	const frost = rgb(p.tailFrost);
	const eyeColour = rgb(p.eye);
	// Shade side of the white: cool and pale, never grey-black.
	const bellyShade = mix(belly, furShade, 0.3);
	const frostShade = mix(frost, furShade, 0.35);

	const wobble = (c: RGB, amount: number): RGB => {
		const k = 1 + (random() - 0.5) * 2 * amount;
		return [clamp(c[0] * k), clamp(c[1] * k), clamp(c[2] * k)];
	};
	const tinted = (pg: Pigment, amount = 0.04): Pigment => ({
		light: wobble(pg.light, amount),
		dark: wobble(pg.dark, amount)
	});

	const bodyPaint = new PaintBuilder(random);
	const tailPaint = new PaintBuilder(random);

	const tube = (paint: PaintBuilder, spec: TubeSpec): Tube => sweepTube(paint, random, S, tinted, spec);

	// --- colouring ---------------------------------------------------------------------------------
	const furPigment: Pigment = { light: fur, dark: furShade };
	const bellyPigment: Pigment = { light: belly, dark: bellyShade };
	const blend = (a: Pigment, b: Pigment, k: number): Pigment => ({
		light: mix(a.light, b.light, k),
		dark: mix(a.dark, b.dark, k)
	});
	/** Grey above, white below: the belly pigment on every facet that looks down. */
	const withBelly = (base: Pigment, ny: number, from = -0.12, to = -0.5): Pigment =>
		blend(base, bellyPigment, smoothstep(from, to, ny));

	const bodyId = 0.1;
	const headId = 0.25;
	const earIds = [0.4, 0.45];
	const frontLegIds = [0.55, 0.6];
	const hindLegIds = [0.68, 0.73];
	const hindFootIds = [0.78, 0.83];

	// --- torso -------------------------------------------------------------------------------------
	const plump = p.plumpness;
	const torso = tube(bodyPaint, {
		spine: [
			[-0.5, 0.25, 0],
			[-0.34, 0.4, 0],
			[-0.15, 0.42, 0],
			[0.06, 0.36, 0],
			[0.25, 0.3, 0]
		],
		ref: [0, 1, 0],
		sides: 8,
		id: bodyId,
		rings: (
			[
				[0, 0, 0],
				[0.08, 0.075, 0.085],
				[0.25, 0.16, 0.19],
				[0.5, 0.145, 0.16],
				[0.75, 0.13, 0.15],
				[0.93, 0.1, 0.105],
				[1, 0, 0]
			] as [number, number, number][]
		).map(([t, a, b]) => ({ t, a: a * plump, b: b * Math.pow(plump, 0.7) })),
		pigment: ({ normal }) => withBelly(furPigment, normal[1], -0.05, -0.45)
	});

	// --- head, with a pale chin and muzzle, ears and eye ---------------------------------------------
	const hs = p.headSize * 1.12;
	const head = tube(bodyPaint, {
		spine: [
			[0.2, 0.33, 0],
			[0.35, 0.41, 0],
			[0.5, 0.44, 0]
		],
		ref: [0, 1, 0],
		sides: 7,
		id: headId,
		rings: (
			[
				[0, 0, 0],
				[0.1, 0.07, 0.07],
				[0.3, 0.098, 0.1],
				[0.5, 0.095, 0.095],
				[0.72, 0.07, 0.07],
				[0.9, 0.042, 0.04],
				[0.97, 0.028, 0.026],
				[1, 0, 0]
			] as [number, number, number][]
		).map(([t, a, b]) => ({ t, a: a * hs, b: b * hs })),
		pigment: ({ normal, t }) => {
			let pg = withBelly(furPigment, normal[1], -0.25, -0.7);
			// the muzzle runs lighter, the very nose is a dark dot
			pg = blend(pg, bellyPigment, smoothstep(0.62, 0.95, t) * 0.4);
			return t > 0.95 ? blend(pg, { light: furShade, dark: mix(furShade, eyeColour, 0.5) }, 0.8) : pg;
		}
	});

	const es = p.earSize;
	for (const [i, s] of [1, -1].entries()) {
		tube(bodyPaint, {
			spine: [
				[0.29, 0.46, s * 0.06],
				[0.275, 0.53, s * 0.075],
				[0.26, 0.6, s * 0.085]
			],
			ref: [1, 0, 0],
			sides: 5,
			id: earIds[i],
			rings: (
				[
					[0, 0.014, 0.036],
					[0.3, 0.024, 0.054],
					[0.65, 0.024, 0.052],
					[0.9, 0.016, 0.038],
					[1, 0, 0]
				] as [number, number, number][]
			).map(([t, a, b]) => ({ t, a: a * es, b: b * es })),
			pigment: ({ normal }) => blend(furPigment, bellyPigment, smoothstep(0.1, 0.9, normal[0]) * 0.35)
		});
	}

	// the eye: a pale ring, and a big dark dome sitting in it, on both sides of the head
	const dome = (centre: Vec3, normal: Vec3, radius: number, height: number, sides: number, pg: Pigment, id: number) => {
		const ref: Vec3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
		const u = normalize(cross(normal, ref));
		const v = cross(normal, u);
		const apex = add(centre, scale(normal, height));
		for (let j = 0; j < sides; j++) {
			const a0 = (j / sides) * Math.PI * 2;
			const a1 = ((j + 1) / sides) * Math.PI * 2;
			const rim = (a: number) =>
				add(centre, add(scale(u, Math.cos(a) * radius), scale(v, Math.sin(a) * radius)));
			bodyPaint.triangle(rim(a0), rim(a1), apex, pg, id, normal);
		}
	};
	const eyePigment: Pigment = { light: mix(eyeColour, furShade, 0.25), dark: eyeColour };
	const ringPigment: Pigment = { light: mix(belly, fur, 0.1), dark: mix(bellyShade, furShade, 0.3) };
	const eyeSpots: { position: Vec3; normal: Vec3; tangent: Vec3 }[] = [];
	for (const phi of [0.4, Math.PI - 0.4]) {
		const spot = head.at(0.6, phi);
		const out = normalize(add(spot.normal, [0.18, 0, 0])); // looks a little forward
		dome(spot.position, out, 0.052 * hs * S, 0.004 * S, 8, ringPigment, 0.82);
		dome(add(spot.position, scale(out, 0.004 * S)), out, 0.036 * hs * S, 0.012 * hs * S, 7, eyePigment, 0.78);
		eyeSpots.push({ ...spot, normal: out });
	}

	// --- legs ----------------------------------------------------------------------------------------
	const legs: Tube[] = [];
	// the near legs reach forward and the far ones trail, so all four read in a side view
	const gait = (s: number) => (s > 0 ? 0.04 : -0.05);
	for (const [i, s] of [1, -1].entries()) {
		// front leg: shoulder, elbow, wrist, then a paw flat on the ground pointing forward
		legs.push(
			tube(bodyPaint, {
				spine: [
					[0.19 + gait(s), 0.27, s * 0.095],
					[0.2 + gait(s), 0.15, s * 0.1],
					[0.22 + gait(s), 0.07, s * 0.1],
					[0.3 + gait(s), 0.03, s * 0.1]
				],
				ref: [0, 0, 1],
				sides: 5,
				id: frontLegIds[i],
				rings: [
					{ t: 0, a: 0.07, b: 0.07 },
					{ t: 0.35, a: 0.05, b: 0.055 },
					{ t: 0.72, a: 0.036, b: 0.042 },
					{ t: 0.93, a: 0.03, b: 0.042 },
					{ t: 1, a: 0, b: 0 }
				],
				pigment: ({ normal, t }) =>
					blend(withBelly(furPigment, normal[1], 0.1, -0.5), bellyPigment, 0.25 + smoothstep(0.5, 0.9, t) * 0.4)
			})
		);
		// hind leg: a big thigh, and a long foot flat on the ground
		legs.push(
			tube(bodyPaint, {
				spine: [
					[-0.32, 0.36, s * 0.1],
					[-0.27 + gait(s), 0.22, s * 0.125],
					[-0.27 + gait(s), 0.09, s * 0.13]
				],
				ref: [0, 0, 1],
				sides: 6,
				id: hindLegIds[i],
				rings: (
					[
						[0, 0.11, 0.075],
						[0.5, 0.14, 0.09],
						[1, 0.07, 0.06]
					] as [number, number, number][]
				).map(([t, a, b]) => ({ t, a: a * Math.pow(plump, 0.6), b: b * plump })),
				pigment: ({ normal }) => blend(withBelly(furPigment, normal[1], -0.35, -0.8), bellyPigment, 0.12)
			})
		);
		legs.push(
			tube(bodyPaint, {
				spine: [
					[-0.4 + gait(s), 0.04, s * 0.125],
					[-0.26 + gait(s), 0.034, s * 0.13],
					[-0.1 + gait(s), 0.028, s * 0.13]
				],
				ref: [0, 0, 1],
				sides: 5,
				id: hindFootIds[i],
				rings: [
					{ t: 0, a: 0.03, b: 0.03 },
					{ t: 0.25, a: 0.04, b: 0.04 },
					{ t: 0.8, a: 0.03, b: 0.045 },
					{ t: 0.95, a: 0.018, b: 0.028 },
					{ t: 1, a: 0, b: 0 }
				],
				pigment: ({ normal, t }) => blend(withBelly(furPigment, normal[1], 0.1, -0.5), bellyPigment, 0.3 + t * 0.3)
			})
		);
	}

	// --- fur strokes: short marks from nose to rump, following the body -------------------------------
	const sizeK = p.strokeSize;
	const furTargets: { tube: Tube; weight: number; phiMin: number; phiMax: number }[] = [
		{ tube: torso, weight: 0.55, phiMin: -0.2, phiMax: Math.PI + 0.2 },
		{ tube: head, weight: 0.15, phiMin: -0.1, phiMax: Math.PI + 0.1 },
		{ tube: legs[1], weight: 0.15, phiMin: 0, phiMax: Math.PI },
		{ tube: legs[4], weight: 0.15, phiMin: 0, phiMax: Math.PI }
	];
	for (let i = 0; i < p.furStrokes; i++) {
		let pick = random();
		let target = furTargets[0];
		for (const tt of furTargets) {
			target = tt;
			if ((pick -= tt.weight) < 0) break;
		}
		const t = 0.04 + random() * 0.92;
		const phi = target.phiMin + random() * (target.phiMax - target.phiMin);
		// phi is measured round the spine; the belly is where the facet normal points down
		const spot = target.tube.at(t, phi);
		const down = clamp(-spot.normal[1], 0, 1);
		const base = withBelly(furPigment, spot.normal[1], -0.05, -0.45);
		const shade = random();
		const pigment: Pigment =
			shade < 0.5
				? { light: mix(base.light, belly, 0.25 + 0.3 * random()), dark: base.light }
				: { light: base.light, dark: mix(base.dark, eyeColour, 0.15) };
		const tangent = normalize(add(spot.tangent, [0, -0.25 * (1 - Math.abs(spot.normal[1])), 0]));
		const length = 0.1 * S * sizeK * (0.7 + 0.7 * random()) * (1 - 0.3 * down);
		bodyPaint.stroke(spot.position, tangent, spot.normal, length, length * 0.3, pigment, 0.55 + 0.4 * random(), 0.3);
	}
	// the eye dab
	for (const spot of eyeSpots) {
		bodyPaint.stroke(
			add(spot.position, scale(spot.normal, 0.014 * S)),
			[0, 1, 0],
			spot.normal,
			0.04 * hs * S,
			0.04 * hs * S,
			{ light: eyeColour, dark: mix(eyeColour, furShade, 0.1) },
			1,
			0.05
		);
	}

	// --- the tail ------------------------------------------------------------------------------------------
	const tailLen = 1.1 * p.tailLength;
	const bush = p.tailBushiness;
	// heading, measured from straight up towards the back (-x): leans back at the base, comes
	// forward over the middle, and the tip curls back again. tailCurl scales the S.
	const curl = p.tailCurl;
	const heading = (s: number) => 0.9 - 4.4 * curl * s + 4.4 * curl * s * s;
	const spine: Vec3[] = [[0, 0, 0]];
	const steps = 9;
	for (let i = 1; i <= steps; i++) {
		const s0 = (i - 0.5) / steps;
		const prev = spine[i - 1];
		const h = heading(s0);
		const ds = tailLen / steps;
		spine.push([prev[0] - Math.sin(h) * ds, prev[1] + Math.cos(h) * ds, 0]);
	}
	const tailTube = tube(tailPaint, {
		spine,
		ref: [0, 0, 1],
		sides: 8,
		id: 0.9,
		jitter: 0.06,
		rings: (
			[
				[0, 0.04, 0.035],
				[0.12, 0.08, 0.06],
				[0.3, 0.15, 0.1],
				[0.5, 0.205, 0.13],
				[0.7, 0.215, 0.135],
				[0.86, 0.17, 0.11],
				[0.96, 0.09, 0.06],
				[1, 0, 0]
			] as [number, number, number][]
		).map(([t, a, b]) => ({ t, a: a * bush, b: b * Math.pow(bush, 0.8) })),
		pigment: ({ t, phi }) => {
			// frost gathers on the rim (the ends of the wide axis) and towards the tip; a darker band sits before it
			const rim = Math.pow(Math.abs(Math.cos(phi)), 2);
			const tipFrost = smoothstep(0.78, 0.98, t);
			const k = clamp(rim * 1.1 + tipFrost * 0.7) * smoothstep(0.08, 0.3, t);
			const core = blend(furPigment, { light: mix(fur, furShade, 0.35), dark: mix(furShade, eyeColour, 0.2) }, smoothstep(0.55, 0.8, t) * (1 - tipFrost) * (1 - rim));
			return blend(core, { light: frost, dark: frostShade }, k);
		}
	});
	for (let i = 0; i < p.tailStrokes; i++) {
		const t = 0.1 + Math.pow(random(), 0.8) * 0.88;
		const phi = random() * Math.PI * 2;
		// radial fraction: strokes start in the pelt and reach out past the facets at the rim
		const radial = 0.25 + 0.85 * Math.sqrt(random());
		const spot = tailTube.at(t, phi, radial);
		const rimness = Math.pow(Math.abs(Math.cos(phi)), 1.5);
		const outermost = radial > 0.82 && rimness > 0.35;
		// fan: head along the spine but lean outwards, more so the further out the stroke sits
		const outwards = add(scale(spot.normal, 0.25 + 0.7 * radial), spot.tangent);
		const tangent = normalize(add(outwards, [0, 0, 0]));
		const length = 0.26 * S * sizeK * (0.6 + 0.8 * random());
		const width = length * (0.16 + 0.12 * random());
		const darkBand = smoothstep(0.55, 0.8, t) * (1 - smoothstep(0.82, 0.96, t));
		let pigment: Pigment;
		if (outermost) {
			pigment = { light: mix(frost, [1, 1, 1], 0.2), dark: frostShade };
		} else {
			const inner = mix(mix(fur, furShade, 0.5), fur, radial);
			pigment = {
				light: mix(inner, mix(fur, furShade, 0.4), darkBand * 0.7 * (1 - rimness)),
				dark: mix(furShade, eyeColour, 0.15 + 0.2 * darkBand)
			};
			if (random() < 0.18 + 0.4 * rimness) pigment = { light: mix(fur, frost, 0.6), dark: mix(furShade, frost, 0.35) };
		}
		tailPaint.stroke(spot.position, tangent, spot.normal, length, width, pigment, 0.5 + 0.45 * random(), 0.55);
	}

	let tailReach = 0;
	for (const v of spine) tailReach = Math.max(tailReach, Math.hypot(v[0], v[1]));
	return {
		body: bodyPaint.build({ height: 0.65 * S, radius: 0.62 * S }),
		tail: tailPaint.build({ height: (tailReach + 0.1) * S, radius: (tailReach + 0.1) * S }),
		rump: scale(RUMP, S)
	};
}

// =====================================================================================================
// The articulated squirrel: the same animal cut into parts that each live in their own local space,
// so an animator can bend the waist, nod the head, swing the legs and curl the tail.
//
//   body space   nose +x, up +y, symmetric about z = 0, origin on the ground under the middle.
//   chest        origin at the waist, the ribcage runs toward +x (and 0.10 behind the waist).
//   haunch       origin at the waist, the hindquarters run toward -x (and 0.10 in front of the waist).
//   head         origin at the neck joint, nose toward +x, a rounded neck stub reaching back.
//   fore, hind   origin at the joint, hanging along -y; paws and feet point +x. Symmetric about z = 0.
//   tail[i]      origin at the segment's base, running along +y; symmetric about x = 0 and z = 0.
// Parts overlap around every joint, with rounded ends, so bends open no gap.
// =====================================================================================================

export interface SquirrelRig {
	/** Each part in its OWN local space, origin at its joint. All already scaled by `size`. */
	parts: {
		/** Front half of the torso (ribcage), no head, no legs. */
		chest: PaintData;
		/** Rear half of the torso (the big round hindquarters), no legs, no tail. */
		haunch: PaintData;
		/** Head with muzzle, both ears, both eyes. */
		head: PaintData;
		/** ONE front leg, shoulder to wrist, without its paw (used twice, left and right). */
		fore: PaintData;
		/** ONE hind leg, hip to ankle, without its foot (used twice). */
		hind: PaintData;
		/** A front paw: origin at the wrist, toes toward +x, flat on y = -sole. Used twice. */
		forePaw: PaintData;
		/** A hind foot: origin at the ankle, toes toward +x. Used twice. */
		hindFoot: PaintData;
		/** Exactly 5 segments, base to tip. */
		tail: PaintData[];
	};
	/** Where the joints are, already scaled by `size`. */
	joints: {
		/** In BODY space: where chest and haunch meet (mid-spine). */
		waist: Vec3;
		/** In CHEST space: the head's origin. */
		neck: Vec3;
		/** In CHEST space: a front leg's origin, on the +z side (the other is mirrored in z). */
		shoulder: Vec3;
		/** In HAUNCH space: a hind leg's origin, on the +z side. */
		hip: Vec3;
		/** In HAUNCH space: the first tail segment's origin. */
		rump: Vec3;
	};
	/** Scaled by `size`. */
	/**
	 * `fore` and `hind`: joint to the ground, standing. `foreLeg` and `hindLeg`: joint to the wrist
	 * or ankle, where the paw or foot attaches. `sole`: how far that is above the ground.
	 */
	lengths: { fore: number; hind: number; foreLeg: number; hindLeg: number; sole: number; tailSegment: number };
	size: number;
}

const WAIST: Vec3 = [-0.05, 0.3, 0];
const NECK: Vec3 = [0.36, 0.1, 0];
const SHOULDER: Vec3 = [0.26, -0.02, 0.1];
const HIP: Vec3 = [-0.2, -0.03, 0.13];
const RIG_RUMP: Vec3 = [-0.4, 0.06, 0];
const FORE_LENGTH = 0.3;
const HIND_LENGTH = 0.27;
const TAIL_SEGMENT = 0.24;
const TAIL_SEGMENTS = 5;

/** Half-width of the plume (x axis, before bushiness) at 0..1 along the whole tail. */
const TAIL_PROFILE: [number, number][] = [
	[0, 0.055],
	[0.12, 0.085],
	[0.3, 0.13],
	[0.48, 0.15],
	[0.64, 0.145],
	[0.8, 0.125],
	[0.92, 0.08],
	[0.985, 0.035],
	[1, 0]
];
const tailWidth = (u: number): number => {
	const x = clamp(u);
	let i = 0;
	while (i < TAIL_PROFILE.length - 2 && TAIL_PROFILE[i + 1][0] < x) i++;
	const [u0, w0] = TAIL_PROFILE[i];
	const [u1, w1] = TAIL_PROFILE[i + 1];
	return w0 + (w1 - w0) * clamp((x - u0) / (u1 - u0));
};

type RingSpec = [number, number, number][];
const toRings = (rows: RingSpec, ka = 1, kb = 1): Ring[] => rows.map(([t, a, b]) => ({ t, a: a * ka, b: b * kb }));

export function createSquirrelRig(p: SquirrelParams): SquirrelRig {
	const random = createRandom(p.seed);
	const S = p.size;
	const fur = rgb(p.fur);
	const furShade = rgb(p.furShade);
	const belly = rgb(p.belly);
	const frost = rgb(p.tailFrost);
	const eyeColour = rgb(p.eye);
	const bellyShade = mix(belly, furShade, 0.3);
	const frostShade = mix(frost, furShade, 0.35);

	const tinted = (pg: Pigment, amount = 0.04): Pigment => {
		const wob = (c: RGB): RGB => {
			const k = 1 + (random() - 0.5) * 2 * amount;
			return [clamp(c[0] * k), clamp(c[1] * k), clamp(c[2] * k)];
		};
		return { light: wob(pg.light), dark: wob(pg.dark) };
	};
	const furPigment: Pigment = { light: fur, dark: furShade };
	const bellyPigment: Pigment = { light: belly, dark: bellyShade };
	const blend = (a: Pigment, b: Pigment, k: number): Pigment => ({
		light: mix(a.light, b.light, k),
		dark: mix(a.dark, b.dark, k)
	});
	const withBelly = (base: Pigment, ny: number, from = -0.12, to = -0.5): Pigment =>
		blend(base, bellyPigment, smoothstep(from, to, ny));

	const plump = p.plumpness;
	const ka = plump;
	const kb = Math.pow(plump, 0.7);
	const sizeK = p.strokeSize;
	const builder = () => new PaintBuilder(random);
	const tube = (paint: PaintBuilder, spec: TubeSpec): Tube => sweepTube(paint, random, S, tinted, spec);

	// the ids: chest and haunch share one so the pencil draws nothing across the waist
	const bodyId = 0.1;
	const headId = 0.25;
	const earIds = [0.4, 0.45];
	const foreId = 0.55;
	const hindId = 0.68;
	const tailId = 0.9;

	// fur strokes: short marks following a tube. `share` is this part's slice of `furStrokes`.
	const furStrokes = (paint: PaintBuilder, target: Tube, share: number, phiMin: number, phiMax: number, flip = 1) => {
		const count = Math.round(p.furStrokes * share);
		for (let i = 0; i < count; i++) {
			const t = 0.08 + random() * 0.84;
			const spot = target.at(t, phiMin + random() * (phiMax - phiMin));
			const down = clamp(-spot.normal[1], 0, 1);
			const base = withBelly(furPigment, spot.normal[1], -0.05, -0.45);
			const pigment: Pigment =
				random() < 0.5
					? { light: mix(base.light, belly, 0.25 + 0.3 * random()), dark: base.light }
					: { light: base.light, dark: mix(base.dark, eyeColour, 0.15) };
			const tangent = normalize(add(scale(spot.tangent, flip), [0, -0.25 * (1 - Math.abs(spot.normal[1])), 0]));
			const length = 0.1 * S * sizeK * (0.7 + 0.7 * random()) * (1 - 0.3 * down);
			paint.stroke(spot.position, tangent, spot.normal, length, length * 0.3, pigment, 0.55 + 0.4 * random(), 0.3);
		}
	};

	// --- chest: from a little behind the waist to the base of the neck, rounded at both ends -----------
	const chestPaint = builder();
	const chest = tube(chestPaint, {
		spine: [
			[-0.1, -0.01, 0],
			[0.05, 0, 0],
			[0.22, 0.015, 0],
			[0.4, 0.03, 0]
		],
		ref: [0, 1, 0],
		sides: 8,
		id: bodyId,
		rings: toRings(
			[
				[0, 0, 0],
				[0.07, 0.09, 0.11],
				[0.2, 0.145, 0.17],
				[0.42, 0.16, 0.185],
				[0.72, 0.15, 0.175],
				[0.9, 0.105, 0.115],
				[1, 0, 0]
			],
			ka,
			kb
		),
		pigment: ({ normal }) => withBelly(furPigment, normal[1], -0.05, -0.45)
	});
	furStrokes(chestPaint, chest, 0.34, -0.2, Math.PI + 0.2);

	// --- haunch: the big round hindquarters, running back from a little in front of the waist ---------------
	const haunchPaint = builder();
	const haunch = tube(haunchPaint, {
		spine: [
			[0.1, 0, 0],
			[-0.05, 0.01, 0],
			[-0.22, 0.03, 0],
			[-0.44, -0.01, 0]
		],
		ref: [0, 1, 0],
		sides: 8,
		id: bodyId,
		rings: toRings(
			[
				[0, 0, 0],
				[0.07, 0.09, 0.11],
				[0.2, 0.15, 0.17],
				[0.45, 0.18, 0.21],
				[0.75, 0.15, 0.17],
				[0.93, 0.085, 0.095],
				[1, 0, 0]
			],
			ka,
			kb
		),
		pigment: ({ normal }) => withBelly(furPigment, normal[1], -0.05, -0.45)
	});
	furStrokes(haunchPaint, haunch, 0.34, -0.2, Math.PI + 0.2, -1);

	// --- head: origin at the neck joint (body centre of the old head), stub reaching back into the chest ----
	const headPaint = builder();
	const hs = p.headSize * 1.12;
	const head = tube(headPaint, {
		spine: [
			[-0.11, -0.07, 0],
			[0.04, 0.01, 0],
			[0.19, 0.04, 0]
		],
		ref: [0, 1, 0],
		sides: 7,
		id: headId,
		rings: toRings(
			[
				[0, 0, 0],
				[0.1, 0.07, 0.07],
				[0.3, 0.098, 0.1],
				[0.5, 0.095, 0.095],
				[0.72, 0.07, 0.07],
				[0.9, 0.042, 0.04],
				[0.97, 0.028, 0.026],
				[1, 0, 0]
			],
			hs,
			hs
		),
		pigment: ({ normal, t }) => {
			let pg = withBelly(furPigment, normal[1], -0.25, -0.7);
			pg = blend(pg, bellyPigment, smoothstep(0.62, 0.95, t) * 0.4);
			return t > 0.95 ? blend(pg, { light: furShade, dark: mix(furShade, eyeColour, 0.5) }, 0.8) : pg;
		}
	});
	for (const [i, s] of [1, -1].entries()) {
		tube(headPaint, {
			spine: [
				[-0.02, 0.06, s * 0.06],
				[-0.035, 0.13, s * 0.075],
				[-0.05, 0.2, s * 0.085]
			],
			ref: [1, 0, 0],
			sides: 5,
			id: earIds[i],
			rings: toRings(
				[
					[0, 0.014, 0.036],
					[0.4, 0.024, 0.054],
					[0.85, 0.018, 0.042],
					[1, 0, 0]
				],
				p.earSize,
				p.earSize
			),
			pigment: ({ normal }) => blend(furPigment, bellyPigment, smoothstep(0.1, 0.9, normal[0]) * 0.35)
		});
	}
	const dome = (centre: Vec3, normal: Vec3, radius: number, height: number, sides: number, pg: Pigment, id: number) => {
		const ref: Vec3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
		const u = normalize(cross(normal, ref));
		const v = cross(normal, u);
		const apex = add(centre, scale(normal, height));
		const rim = (a: number) => add(centre, add(scale(u, Math.cos(a) * radius), scale(v, Math.sin(a) * radius)));
		for (let j = 0; j < sides; j++) {
			headPaint.triangle(rim((j / sides) * Math.PI * 2), rim(((j + 1) / sides) * Math.PI * 2), apex, pg, id, normal);
		}
	};
	const eyePigment: Pigment = { light: mix(eyeColour, furShade, 0.25), dark: eyeColour };
	const ringPigment: Pigment = { light: mix(belly, fur, 0.1), dark: mix(bellyShade, furShade, 0.3) };
	const eyeSpots: { position: Vec3; normal: Vec3 }[] = [];
	for (const phi of [0.4, Math.PI - 0.4]) {
		const spot = head.at(0.6, phi);
		const out = normalize(add(spot.normal, [0.18, 0, 0]));
		dome(spot.position, out, 0.052 * hs * S, 0.004 * S, 8, ringPigment, 0.82);
		dome(add(spot.position, scale(out, 0.004 * S)), out, 0.036 * hs * S, 0.012 * hs * S, 7, eyePigment, 0.78);
		eyeSpots.push({ position: spot.position, normal: out });
	}
	furStrokes(headPaint, head, 0.1, -0.1, Math.PI + 0.1);
	for (const spot of eyeSpots) {
		headPaint.stroke(
			add(spot.position, scale(spot.normal, 0.014 * S)),
			[0, 1, 0],
			spot.normal,
			0.04 * hs * S,
			0.04 * hs * S,
			{ light: eyeColour, dark: mix(eyeColour, furShade, 0.1) },
			1,
			0.05
		);
	}

	// --- fore leg: hangs along -y, a ball at the shoulder, a slim leg, a small paw pointing +x ------------
	const forePaint = builder();
	const legPigment = ({ normal, t }: Facet): Pigment =>
		blend(withBelly(furPigment, normal[1], 0.1, -0.5), bellyPigment, 0.25 + smoothstep(0.5, 0.9, t) * 0.4);
	const foreLeg = tube(forePaint, {
		spine: [
			[0, 0, 0],
			[0, -0.1, 0],
			[0, -0.2, 0],
			[0, -0.27, 0]
		],
		ref: [0, 0, 1],
		sides: 5,
		id: foreId,
		rings: [
			{ t: 0, a: 0, b: 0 },
			{ t: 0.05, a: 0.04, b: 0.04 },
			{ t: 0.14, a: 0.052, b: 0.052 },
			{ t: 0.4, a: 0.04, b: 0.042 },
			{ t: 0.8, a: 0.03, b: 0.034 },
			{ t: 1, a: 0.03, b: 0.034 }
		],
		pigment: legPigment
	});
	// the paw is its own part, so it can stay flat on a limb while the leg swings: origin at the wrist
	const forePawPaint = builder();
	tube(forePawPaint, {
		spine: [
			[-0.025, 0.002, 0],
			[0.04, -0.002, 0],
			[0.115, -0.002, 0]
		],
		ref: [0, 0, 1],
		sides: 5,
		id: foreId,
		rings: [
			{ t: 0, a: 0.02, b: 0.032 },
			{ t: 0.15, a: 0.03, b: 0.036 },
			{ t: 0.75, a: 0.026, b: 0.038 },
			{ t: 0.95, a: 0.016, b: 0.028 },
			{ t: 1, a: 0, b: 0 }
		],
		pigment: ({ normal }) => blend(withBelly(furPigment, normal[1], 0.1, -0.5), bellyPigment, 0.6)
	});
	furStrokes(forePaint, foreLeg, 0.06, 0, Math.PI);

	// --- hind leg: a big thigh tapering down, then a long foot pointing +x --------------------------------
	const hindPaint = builder();
	const thigh = tube(hindPaint, {
		spine: [
			[0, 0, 0],
			[0.01, -0.12, 0],
			[0, -0.23, 0]
		],
		ref: [0, 0, 1],
		sides: 6,
		id: hindId,
		rings: toRings(
			[
				[0, 0, 0],
				[0.1, 0.1, 0.075],
				[0.32, 0.14, 0.09],
				[0.62, 0.085, 0.062],
				[0.9, 0.04, 0.042],
				[1, 0.034, 0.036]
			],
			Math.pow(plump, 0.6),
			plump
		),
		pigment: ({ normal }) => blend(withBelly(furPigment, normal[1], -0.35, -0.8), bellyPigment, 0.12)
	});
	// the long hind foot, likewise its own part: origin at the ankle
	const hindFootPaint = builder();
	tube(hindFootPaint, {
		spine: [
			[-0.06, 0.002, 0],
			[0.03, 0, 0],
			[0.13, 0, 0]
		],
		ref: [0, 0, 1],
		sides: 5,
		id: hindId,
		rings: [
			{ t: 0, a: 0.014, b: 0.026 },
			{ t: 0.12, a: 0.03, b: 0.04 },
			{ t: 0.7, a: 0.024, b: 0.044 },
			{ t: 0.93, a: 0.016, b: 0.03 },
			{ t: 1, a: 0, b: 0 }
		],
		pigment: ({ normal }) => blend(withBelly(furPigment, normal[1], 0.1, -0.5), bellyPigment, 0.4)
	});
	furStrokes(hindPaint, thigh, 0.1, 0, Math.PI);

	// --- tail: five overlapping segments, each a slice of one plume ---------------------------------------
	const bush = p.tailBushiness;
	const L = TAIL_SEGMENT * p.tailLength;
	const total = Math.max(1, p.tailStrokes);
	const widths = Array.from({ length: TAIL_SEGMENTS }, (_, i) => tailWidth((i + 0.5) / TAIL_SEGMENTS));
	const widthSum = widths.reduce((a, b) => a + b, 0);
	const tail: PaintData[] = [];
	const tailPigment = ({ t, phi }: { t: number; phi: number }): Pigment => {
		const rim = Math.pow(Math.abs(Math.cos(phi)), 2);
		const tipFrost = smoothstep(0.78, 0.98, t);
		const k = clamp(rim * 1.1 + tipFrost * 0.7) * smoothstep(0.08, 0.3, t);
		const core = blend(
			furPigment,
			{ light: mix(fur, furShade, 0.35), dark: mix(furShade, eyeColour, 0.2) },
			smoothstep(0.55, 0.8, t) * (1 - tipFrost) * (1 - rim)
		);
		return blend(core, { light: frost, dark: frostShade }, k);
	};
	for (let i = 0; i < TAIL_SEGMENTS; i++) {
		const paint = builder();
		const last = i === TAIL_SEGMENTS - 1;
		const at = (yl: number) => clamp((i + yl) / TAIL_SEGMENTS);
		// rings in segment units (0 base .. 1 tip); the ends reach 0.25 past and close in a round cap
		const rows: [number, number][] = last
			? [[-0.3, 0], [-0.1, 0.92], [0.4, 1], [0.8, 1], [0.95, 1], [1, 1]]
			: i === 0
				? [[-0.25, 0.45], [-0.12, 0.9], [0.5, 1], [1.1, 0.92], [1.3, 0]]
				: [[-0.3, 0], [-0.1, 0.92], [0.5, 1], [1.1, 0.92], [1.3, 0]];
		const sideCount = 6;
		const span = 2 * L;
		const seg = tube(paint, {
			// five evenly spaced points keep the sweep linear over the rings, which sit in the middle half
			spine: [-0.5, -0.0, 0.5, 1.0, 1.5].map((u): Vec3 => [0, u * L, 0]),
			ref: [0, 0, 1],
			sides: sideCount,
			id: tailId,
			jitter: 0.06,
			rings: rows.map(([yl, k]) => {
				const w = tailWidth(at(yl)) * k * bush;
				return { t: (yl * L + 0.5 * L) / span, a: w, b: w * 0.6 * Math.pow(bush, -0.2) };
			}),
			pigment: ({ t, phi }) => tailPigment({ t: at(t * 2 - 0.5), phi })
		});
		const count = Math.round((total * widths[i]) / widthSum);
		for (let k = 0; k < count; k++) {
			const yl = random() * (last ? 0.98 : 1.1);
			const phi = random() * Math.PI * 2;
			const radial = 0.25 + 0.85 * Math.sqrt(random());
			const spot = seg.at((yl * L + 0.5 * L) / span, phi, radial);
			const u = at(yl);
			const rimness = Math.pow(Math.abs(Math.cos(phi)), 1.5);
			const outermost = radial > 0.82 && rimness > 0.35;
			const tangent = normalize(add(scale(spot.normal, 0.25 + 0.7 * radial), spot.tangent));
			const length = 0.26 * S * sizeK * (0.6 + 0.8 * random());
			const width = length * (0.16 + 0.12 * random());
			const darkBand = smoothstep(0.55, 0.8, u) * (1 - smoothstep(0.82, 0.96, u));
			let pigment: Pigment;
			if (outermost) {
				pigment = { light: mix(frost, [1, 1, 1], 0.2), dark: frostShade };
			} else {
				const inner = mix(mix(fur, furShade, 0.5), fur, radial);
				pigment = {
					light: mix(inner, mix(fur, furShade, 0.4), darkBand * 0.7 * (1 - rimness)),
					dark: mix(furShade, eyeColour, 0.15 + 0.2 * darkBand)
				};
				if (random() < 0.18 + 0.4 * rimness) pigment = { light: mix(fur, frost, 0.6), dark: mix(furShade, frost, 0.35) };
			}
			paint.stroke(spot.position, tangent, spot.normal, length, width, pigment, 0.5 + 0.45 * random(), 0.55);
		}
		tail.push(paint.build({ height: 1.3 * L * S, radius: 1.3 * L * S }));
	}

	return {
		parts: {
			chest: chestPaint.build({ height: 0.25 * S, radius: 0.5 * S }),
			haunch: haunchPaint.build({ height: 0.25 * S, radius: 0.5 * S }),
			head: headPaint.build({ height: 0.3 * S, radius: 0.3 * S }),
			fore: forePaint.build({ height: FORE_LENGTH * S, radius: FORE_LENGTH * S }),
			hind: hindPaint.build({ height: HIND_LENGTH * S, radius: HIND_LENGTH * S }),
			forePaw: forePawPaint.build({ height: 0.06 * S, radius: 0.12 * S }),
			hindFoot: hindFootPaint.build({ height: 0.06 * S, radius: 0.14 * S }),
			tail
		},
		joints: {
			waist: scale(WAIST, S),
			neck: scale(NECK, S),
			shoulder: scale(SHOULDER, S),
			hip: scale(HIP, S),
			rump: scale(RIG_RUMP, S)
		},
		lengths: { fore: FORE_LENGTH * S, hind: HIND_LENGTH * S, foreLeg: 0.27 * S, hindLeg: 0.246 * S, sole: 0.034 * S, tailSegment: L * S },
		size: S
	};
}
