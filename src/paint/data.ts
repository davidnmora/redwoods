// What a generator hands to the painter: flat-shaded triangles that become the wash, and brush
// strokes anchored to the surface. Plain typed arrays, no Three.js, so a generator is a pure
// function and its output can be inspected, cached or built off the main thread.

import { add, cross, dot, length, normalize, scale, sub, type RGB, type Vec3 } from '../util/vec';

export interface PaintData {
	mesh: {
		count: number;
		position: Float32Array;
		normal: Float32Array;
		/** Pigment where the light falls. */
		light: Float32Array;
		/** Pigment in shade: more of it, not black. */
		dark: Float32Array;
		/** 0..1, the same across one "thing": the pencil draws a line where it changes. */
		id: Float32Array;
	};
	strokes: {
		count: number;
		position: Float32Array;
		/** Direction the brush travels, in the object's space. */
		tangent: Float32Array;
		normal: Float32Array;
		/** length, width in world units */
		size: Float32Array;
		random: Float32Array;
		light: Float32Array;
		dark: Float32Array;
		/** alpha, looseness (0 tidy .. 1 unruly) */
		style: Float32Array;
	};
	bounds: { height: number; radius: number };
}

export interface Pigment {
	light: RGB;
	dark: RGB;
}

interface Tri {
	a: Vec3;
	b: Vec3;
	c: Vec3;
	normal: Vec3;
	area: number;
}

export class PaintBuilder {
	private position: number[] = [];
	private normal: number[] = [];
	private light: number[] = [];
	private dark: number[] = [];
	private id: number[] = [];
	private s = {
		position: [] as number[],
		tangent: [] as number[],
		normal: [] as number[],
		size: [] as number[],
		random: [] as number[],
		light: [] as number[],
		dark: [] as number[],
		style: [] as number[]
	};

	constructor(private random: () => number) {}

	/**
	 * One flat triangle of wash. `outward` is any vector pointing away from the inside of the
	 * thing: the face normal is flipped to agree with it, so winding does not matter.
	 */
	triangle(a: Vec3, b: Vec3, c: Vec3, pigment: Pigment, id: number, outward: Vec3): Tri | null {
		let n = cross(sub(b, a), sub(c, a));
		const area = length(n) / 2;
		if (area < 1e-7) return null;
		n = normalize(n);
		if (dot(n, outward) < 0) n = scale(n, -1);
		for (const p of [a, b, c]) {
			this.position.push(p[0], p[1], p[2]);
			this.normal.push(n[0], n[1], n[2]);
			this.light.push(...pigment.light);
			this.dark.push(...pigment.dark);
			this.id.push(id);
		}
		return { a, b, c, normal: n, area };
	}

	stroke(
		position: Vec3,
		tangent: Vec3,
		normal: Vec3,
		lengthWorld: number,
		widthWorld: number,
		pigment: Pigment,
		alpha = 0.9,
		loose = 0.3
	) {
		const s = this.s;
		s.position.push(...position);
		s.tangent.push(...normalize(tangent));
		s.normal.push(...normal);
		s.size.push(lengthWorld, widthWorld);
		s.random.push(this.random(), this.random());
		s.light.push(...pigment.light);
		s.dark.push(...pigment.dark);
		s.style.push(alpha, loose);
	}

	build(bounds: PaintData['bounds']): PaintData {
		const f = (a: number[]) => new Float32Array(a);
		const s = this.s;
		return {
			mesh: {
				count: this.position.length / 3,
				position: f(this.position),
				normal: f(this.normal),
				light: f(this.light),
				dark: f(this.dark),
				id: f(this.id)
			},
			strokes: {
				count: s.position.length / 3,
				position: f(s.position),
				tangent: f(s.tangent),
				normal: f(s.normal),
				size: f(s.size),
				random: f(s.random),
				light: f(s.light),
				dark: f(s.dark),
				style: f(s.style)
			},
			bounds
		};
	}
}

/** Picks points on a set of triangles, evenly by area. */
export function createSurfaceSampler<T extends { a: Vec3; b: Vec3; c: Vec3; area: number }>(
	triangles: T[],
	random: () => number
) {
	const cumulative: number[] = [];
	let total = 0;
	for (const t of triangles) cumulative.push((total += t.area));
	return (): { position: Vec3; tri: T } | null => {
		if (!triangles.length) return null;
		const pick = random() * total;
		let lo = 0;
		let hi = cumulative.length - 1;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (cumulative[mid] < pick) lo = mid + 1;
			else hi = mid;
		}
		const tri = triangles[lo];
		let r1 = random();
		let r2 = random();
		if (r1 + r2 > 1) {
			r1 = 1 - r1;
			r2 = 1 - r2;
		}
		const position = add(tri.a, add(scale(sub(tri.b, tri.a), r1), scale(sub(tri.c, tri.a), r2)));
		return { position, tri };
	};
}
