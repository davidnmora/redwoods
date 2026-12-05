// The forest floor round a tree: no mesh, only loose strokes swirling out from the foot, so the
// ground is suggested and the paper is left to do the rest.

import { PaintBuilder, type PaintData, type Pigment } from '../paint/data';
import { rgb } from '../params/schema';
import { createRandom } from '../util/random';
import { mix, normalize, type Vec3 } from '../util/vec';

export function createGround(radius: number, seed = 1, duff = '#b89f8a', green = '#8fa58a'): PaintData {
	const random = createRandom(seed);
	const paint = new PaintBuilder(random);
	const warm = rgb(duff);
	const cool = rgb(green);
	for (let i = 0; i < 150; i++) {
		const f = Math.pow(random(), 1.25);
		const r = radius * (0.35 + f * 1.6);
		const a = random() * Math.PI * 2;
		const position: Vec3 = [Math.cos(a) * r, 0.02, Math.sin(a) * r];
		const spiral = random.range(-0.4, 0.4);
		const tangent = normalize([-Math.sin(a) + Math.cos(a) * spiral, 0, Math.cos(a) + Math.sin(a) * spiral]);
		const length = radius * (0.25 + 0.9 * Math.pow(random(), 1.5)) * (0.75 + 0.5 * f);
		const base = mix(warm, cool, random() < 0.3 ? random.range(0.5, 1) : random.range(0, 0.25));
		const pigment: Pigment = { light: mix(base, [1, 1, 1], 0.25), dark: base };
		paint.stroke(position, tangent, [0, 1, 0], length, length * random.range(0.14, 0.4), pigment, random.range(0.15, 0.5) * (1 - 0.6 * f), 1);
	}
	return paint.build({ height: 0, radius: radius * 2 });
}
