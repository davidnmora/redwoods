// How the squirrel moves: a small platformer on trunks, limbs and the ground.
//
// What it is after, from watching the real ones: quick and effortless, never laboured. A jump is
// one clean arc; the animal crouches for an instant, goes off like a spring, and holds itself
// stiff through the air. Everything here is a number in `motionParams`, to be tuned by feel.
//
// Pure and deterministic: step(state, input, world, params, dt) at a fixed dt.

import { defineParams, folder, num, type Values } from '../params/schema';
import { nearestTrunk, type Climbable } from './climb';

export const motionParams = defineParams('squirrel-motion', 'Squirrel movement', {
	...folder('Scurry', {
		run: num(12, 2, 30, { hint: 'Top speed along a limb or the ground' }),
		climb: num(11, 2, 30, { hint: 'Top speed up and down a trunk' }),
		accel: num(90, 10, 300, { hint: 'How fast it gets to top speed: high = darting' })
	}),
	...folder('Jump', {
		jumpSpeed: num(15.5, 4, 40, { hint: 'Launch speed' }),
		jumpAngle: num(48, 15, 80, { step: 1, hint: 'Launch angle above level, degrees' }),
		carry: num(0.45, 0, 1, { hint: 'How much running speed carries into a jump' }),
		gravity: num(32, 5, 90),
		crouch: num(0.06, 0, 0.3, { step: 0.005, hint: 'Seconds gathered before the spring' }),
		cut: num(0.5, 0.1, 1, { hint: 'Letting go of jump early keeps this much of the rise' }),
		airControl: num(14, 0, 60, { hint: 'Steering in the air' }),
		reach: num(0.7, 0, 2, { hint: 'How far below a limb the paws still catch it' })
	})
});
export type MotionParams = Values<typeof motionParams.schema>;

export interface Input {
	x: number; // -1, 0, 1
	y: number; // -1 down, 1 up
	jump: boolean; // held
}

export type Hold =
	| { kind: 'ground' }
	| { kind: 'trunk'; tree: number; side: -1 | 1 }
	| { kind: 'perch'; perch: number }
	| { kind: 'air' };

export interface SquirrelState {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	facing: -1 | 1;
	/** On a trunk: heading up (1) or down (-1). */
	heading: -1 | 1;
	hold: Hold;
	/** Seconds left of the crouch before a jump; < 0 when not crouching. */
	crouch: number;
	/** Seconds since the last launch and landing, for the animation. */
	sinceLaunch: number;
	sinceLand: number;
	/** Downward speed at the last landing. */
	impact: number;
	// bookkeeping
	jumpWas: boolean;
	canCut: boolean;
	ignorePerch: number;
	ignoreTrunk: number;
	ignoreTime: number;
	sideCooldown: number;
}

export function createSquirrelState(hold: Hold, x: number, y: number, z: number): SquirrelState {
	return {
		x,
		y,
		z,
		vx: 0,
		vy: 0,
		facing: 1,
		heading: 1,
		hold,
		crouch: -1,
		sinceLaunch: 99,
		sinceLand: 99,
		impact: 0,
		jumpWas: false,
		canCut: false,
		ignorePerch: -1,
		ignoreTrunk: -1,
		ignoreTime: 0,
		sideCooldown: 0
	};
}

const GROUND_Z = 9;
const approach = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
const sign = (v: number): -1 | 1 => (v < 0 ? -1 : 1);

export function step(s: SquirrelState, input: Input, world: Climbable, p: MotionParams, dt: number) {
	const pressed = input.jump && !s.jumpWas;
	s.jumpWas = input.jump;
	s.sinceLaunch += dt;
	s.sinceLand += dt;
	s.ignoreTime -= dt;
	s.sideCooldown -= dt;
	if (input.x !== 0 && s.hold.kind !== 'trunk') s.facing = sign(input.x);

	const launch = (vx: number, vy: number) => {
		s.vx = vx;
		s.vy = vy;
		if (Math.abs(vx) > 0.5) s.facing = sign(vx);
		s.ignoreTime = 0.18;
		s.ignorePerch = s.hold.kind === 'perch' ? s.hold.perch : -1;
		s.ignoreTrunk = s.hold.kind === 'trunk' ? s.hold.tree : -1;
		s.hold = { kind: 'air' };
		s.crouch = -1;
		s.sinceLaunch = 0;
		s.canCut = true;
	};
	const land = (hold: Hold) => {
		s.impact = Math.hypot(s.vx, s.vy);
		s.sinceLand = 0;
		s.hold = hold;
		s.crouch = -1;
	};
	const angle = (p.jumpAngle * Math.PI) / 180;

	// A jump is a crouch first, however brief: the spring has to be wound.
	if (s.hold.kind !== 'air') {
		if (pressed && s.crouch < 0) s.crouch = p.crouch;
		if (s.crouch >= 0) {
			s.crouch -= dt;
			if (s.crouch < 0) {
				if (s.hold.kind === 'trunk') {
					// kicked off the bark, out and up
					launch(s.hold.side * p.jumpSpeed * Math.cos(angle), p.jumpSpeed * Math.sin(angle) * 0.9);
				} else {
					launch(s.facing * p.jumpSpeed * Math.cos(angle) + s.vx * p.carry, p.jumpSpeed * Math.sin(angle));
				}
			}
		}
	}

	switch (s.hold.kind) {
		case 'ground': {
			s.vx = approach(s.vx, input.x * p.run, p.accel * dt);
			s.vy = 0;
			s.x += s.vx * dt;
			s.y = 0;
			s.z += (GROUND_Z - s.z) * Math.min(1, dt * 8);
			if (input.y > 0) {
				const i = nearestTrunk(world, s.x);
				const t = world.trunks[i];
				if (Math.abs(s.x - t.xAt(0)) < t.rAt(0) + 1.2) {
					s.hold = { kind: 'trunk', tree: i, side: sign(s.x - t.xAt(0)) };
					s.vx = 0;
				}
			}
			break;
		}
		case 'trunk': {
			const hold = s.hold;
			const t = world.trunks[hold.tree];
			s.vy = approach(s.vy, input.y * p.climb, p.accel * dt);
			s.vx = 0;
			s.y += s.vy * dt;
			if (Math.abs(s.vy) > 0.5) s.heading = sign(s.vy);
			const top = t.height * 0.965;
			if (s.y > top) {
				s.y = top;
				s.vy = 0;
			}
			if (s.y <= 0) {
				s.y = 0;
				if (input.y < 0) {
					s.hold = { kind: 'ground' };
					s.facing = hold.side;
					break;
				}
			}
			if (input.x !== 0 && s.sideCooldown <= 0) {
				if (input.x === hold.side) {
					// step out onto a limb, if one leaves the trunk about here
					let best = -1;
					let off = 1.3;
					world.perches.forEach((perch, i) => {
						if (perch.tree !== hold.tree || perch.dir !== hold.side) return;
						const d = Math.abs(perch.rootY - s.y);
						if (d < off) {
							off = d;
							best = i;
						}
					});
					if (best >= 0) {
						const perch = world.perches[best];
						s.hold = { kind: 'perch', perch: best };
						s.x = t.xAt(s.y) + hold.side * (t.rAt(s.y) + 0.1);
						s.x = Math.min(perch.maxX, Math.max(perch.minX, s.x));
						s.facing = hold.side;
						s.vy = 0;
						break;
					}
				} else {
					// whisk round to the other side of the trunk
					hold.side = sign(input.x);
					s.sideCooldown = 0.22;
				}
			}
			s.x = t.xAt(s.y) + hold.side * t.rAt(s.y);
			s.z += (t.zAt(s.y) + t.rAt(s.y) * 0.55 - s.z) * Math.min(1, dt * 14);
			s.facing = s.heading > 0 ? (-hold.side as -1 | 1) : hold.side;
			break;
		}
		case 'perch': {
			const perch = world.perches[s.hold.perch];
			const t = world.trunks[perch.tree];
			s.vx = approach(s.vx, input.x * p.run, p.accel * dt);
			s.vy = 0;
			s.x += s.vx * dt;
			const trunkEdge = t.xAt(s.y) + perch.dir * t.rAt(s.y);
			const pastRoot = perch.dir > 0 ? s.x <= trunkEdge : s.x >= trunkEdge;
			const nearRoot = Math.abs(s.x - trunkEdge) < 1.6;
			if ((pastRoot && input.x === -perch.dir) || (nearRoot && input.y !== 0)) {
				s.hold = { kind: 'trunk', tree: perch.tree, side: perch.dir };
				s.heading = input.y < 0 ? -1 : 1;
				s.sideCooldown = 0.25;
				s.vx = 0;
				break;
			}
			if (perch.dir > 0 ? s.x > perch.tipX : s.x < perch.tipX) {
				if (perch.bridge >= 0) {
					// this limb touches the next tree's: straight across, no jump
					const across = world.perches[perch.bridge];
					s.hold = { kind: 'perch', perch: perch.bridge };
					s.x = Math.min(across.maxX, Math.max(across.minX, s.x));
					s.y = across.yAt(s.x);
					break;
				}
				s.x = perch.tipX;
				s.vx = 0;
			}
			if (pastRoot) {
				s.x = trunkEdge;
				s.vx = 0;
			}
			if (input.y < 0 && !nearRoot) {
				// let go and drop
				launch(s.vx * 0.5, -1);
				s.sinceLaunch = 99;
				s.ignoreTime = 0.3;
				break;
			}
			s.y = perch.yAt(s.x);
			s.z += (perch.zAt(s.x) + 0.3 - s.z) * Math.min(1, dt * 14);
			break;
		}
		case 'air': {
			const px = s.x;
			const py = s.y;
			if (s.canCut && !input.jump && s.vy > 0) {
				s.vy *= p.cut;
				s.canCut = false;
			}
			s.vy -= p.gravity * dt;
			const limit = p.run * 1.6;
			if (input.x !== 0 && Math.abs(s.vx + input.x * p.airControl * dt) <= Math.max(limit, Math.abs(s.vx))) {
				s.vx += input.x * p.airControl * dt;
			}
			s.x += s.vx * dt;
			s.y += s.vy * dt;

			// a limb under the paws
			if (s.vy <= 0) {
				for (let i = 0; i < world.perches.length; i++) {
					if (s.ignoreTime > 0 && i === s.ignorePerch) continue;
					const perch = world.perches[i];
					if (s.x < perch.minX || s.x > perch.maxX) continue;
					const now = perch.yAt(s.x);
					const before = perch.yAt(Math.min(perch.maxX, Math.max(perch.minX, px)));
					if (py >= before - p.reach && s.y <= now) {
						s.y = now;
						land({ kind: 'perch', perch: i });
						s.vx *= 0.55;
						s.vy = 0;
						break;
					}
				}
				if (s.hold.kind !== 'air') break;
			}
			// a trunk in the way
			for (let i = 0; i < world.trunks.length; i++) {
				if (s.ignoreTime > 0 && i === s.ignoreTrunk) continue;
				const t = world.trunks[i];
				if (s.y > t.height * 0.965 || s.y < 0.3) continue;
				const d = s.x - t.xAt(s.y);
				const before = px - t.xAt(py);
				const r = t.rAt(s.y);
				if (Math.abs(d) < r && (Math.abs(before) >= r || i === s.ignoreTrunk)) {
					const side = sign(before);
					s.heading = s.vy < -6 ? -1 : 1;
					land({ kind: 'trunk', tree: i, side });
					s.x = t.xAt(s.y) + side * r;
					s.vy *= 0.25;
					s.vx = 0;
					break;
				}
			}
			if (s.hold.kind !== 'air') break;
			if (s.y <= 0) {
				s.y = 0;
				land({ kind: 'ground' });
				s.vy = 0;
			}
			break;
		}
	}
}
