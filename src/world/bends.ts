// Limbs give under a squirrel. Stepping onto one, running along it, landing on it and above all
// springing off it set it bowing, and it settles again within a second or two: well damped, so
// the picture does not swim.
//
// Each limb in play is a weight on a spring: `sag` is how far its tip is down. A squirrel standing
// `along` of the way out holds it down by its weight times along squared (a limb is stiff near the
// trunk); a landing pushes it down sharply; a spring-off kicks it down and lets it fly back.
// The painter bows the limb itself, with everything growing on it, from the same number.

import type { Painter } from '../paint/painter';
import type { Climbable } from './climb';
import type { SquirrelState } from './motion';

interface Bend {
	perch: number;
	sag: number;
	speed: number;
	load: number;
}

const WEIGHT = 0.5; // how far a squirrel sitting right at the tip holds it down, world units
const STIFF = 70;
const DAMPING = 0.5; // 1 would be dead; 0 would ring for ever

export function createBends(world: Climbable, painter: Painter) {
	const bends = new Map<number, Bend>();
	const was = new Map<SquirrelState, { perch: number; along: number }>();
	const get = (perch: number) => {
		let b = bends.get(perch);
		if (!b) bends.set(perch, (b = { perch, sag: 0, speed: 0, load: 0 }));
		return b;
	};
	const alongOf = (perch: number, x: number) => {
		const p = world.perches[perch];
		return Math.min(1, Math.max(0, (x - p.rootX) / (p.tipX - p.rootX)));
	};

	/** One fixed step. `squirrels`: everyone who might be on a limb. */
	function step(squirrels: SquirrelState[], dt: number) {
		for (const b of bends.values()) b.load = 0;
		for (const s of squirrels) {
			const before = was.get(s);
			if (s.hold.kind === 'perch') {
				const perch = s.hold.perch;
				const along = alongOf(perch, s.x);
				const b = get(perch);
				b.load += WEIGHT * along * along;
				if (!before || before.perch !== perch) {
					// arrived: dropped on from the air, or stepped across from the trunk or another limb
					const hit = s.sinceLand < dt * 1.5 ? Math.min(14, s.impact) * 0.16 : 0.5;
					b.speed += hit * along * (0.4 + along);
				}
				b.speed += Math.abs(s.vx) * 0.012 * along; // feet drumming along it
				was.set(s, { perch, along });
			} else {
				if (before) {
					// left it. Springing off shoves it down; it comes back up and rings.
					const b = get(before.perch);
					b.speed += (s.hold.kind === 'air' ? 3.2 : 0.6) * before.along * (0.4 + before.along);
				}
				was.delete(s);
			}
		}
		for (const b of bends.values()) {
			b.speed += ((b.load - b.sag) * STIFF - b.speed * 2 * Math.sqrt(STIFF) * DAMPING) * dt;
			b.sag += b.speed * dt;
			if (b.load === 0 && Math.abs(b.sag) < 0.002 && Math.abs(b.speed) < 0.01) bends.delete(b.perch);
		}
	}

	/** Tell the painter which limbs are bowed (the six most bowed, if there are more). */
	function show() {
		const list = [...bends.values()].sort((a, b) => Math.abs(b.sag) - Math.abs(a.sag)).slice(0, 6);
		painter.setBends(list.map((b) => ({ treeX: world.perches[b.perch].treeX, limb: world.perches[b.perch].limb, sag: b.sag })));
	}

	/** How far down the limb is at this point along it, just now. */
	function sagAt(perch: number, x: number) {
		const b = bends.get(perch);
		if (!b) return 0;
		const along = alongOf(perch, x);
		return b.sag * along * along;
	}

	return { step, show, sagAt };
}

export type Bends = ReturnType<typeof createBends>;
