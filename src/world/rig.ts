// The squirrel as a jointed figure, and how it holds itself.
//
// The model comes in parts (chest, haunch, head, four legs, four paws, five tail segments: see
// fauna/squirrel.ts). This turns the movement state into where each part is, every step:
//
//   running   a bound: the hind feet land together under the body as the spine arches, drive off
//             as it straightens, and the front paws reach ahead and land in their turn
//   climbing  belly to the bark, back to the viewer, legs spread, going up in shoves: one paw
//             reaches, then the other, the body is hauled up to them, the hind feet follow
//   in air    long and stiff along the arc, front paws forward, hind feet trailing
//   at rest   sat on all four feet, and never quite still: the tail flicks
//
// Each foot is its own thing. It has a place on the surface where it is planted; while it is
// down, the body travels over it; then it lifts, swings forward and is planted again. The leg is
// whatever joins the shoulder or hip to that foot, and the paw stays flat to the surface however
// the leg above it is angled. The four feet step at their own moments in the cycle.
//
// The tail is a chain. Each segment chases the one before it, a beat late, so anything that
// happens at the base (a turn, a landing, a flick) runs down it as a wave.
//
// Everything is worked out in the squirrel's own side-on plane (x ahead, y up) and then placed
// in the world, so facing left is the same pose turned round.

import * as THREE from 'three';
import type { SquirrelRig } from '../fauna/squirrel';
import type { Painted, Painter, Stage } from '../paint/painter';
import type { MotionParams, SquirrelState } from './motion';

const TAIL = 5;

/** The numbers that make a pose. Angles in radians; + swings a leg forward, + lifts the nose. */
interface Stance {
	chest: number; // about the waist: + nose up
	haunch: number; // about the waist: + rump down (so chest - and haunch + arch the back)
	head: number;
	drop: number; // body moved towards what it stands on, in body lengths
	surge: number; // body moved along its own length, in body lengths (the shove of a climb)
	lift: number; // off the ground, in body lengths (the top of a bound)
	roll: number; // turned about its own length, back towards the viewer (on a trunk, so the spread legs show)
	// --- the feet ---
	plant: number; // 1 = feet on the surface, stepping; 0 = legs held as below (in the air)
	stepping: number; // 0 = feet at rest where they stand, 1 = fully into the step cycle
	spread: number; // how far outside the shoulders and hips the feet are placed, in body lengths
	foreAhead: number; // where the front paws work, ahead of the shoulder, in body lengths
	hindAhead: number; // and the hind feet, ahead of the hip
	// legs when not planted
	fore: number;
	foreLen: number;
	hind: number;
	hindLen: number;
	splay: number;
	// --- the tail ---
	tail0: number; // the first tail segment, measured from straight up, + leaning back
	tailBend: number; // how far each later segment turns from the one before: + curls back
	tailCurl: number; // 1 = the resting S over the back, 0 = one even curve
}

const REST: Stance = {
	chest: 0.14,
	haunch: 0.1,
	head: -0.08,
	drop: 0.02,
	surge: 0,
	lift: 0,
	roll: 0,
	plant: 1,
	stepping: 0,
	spread: 0.01,
	foreAhead: 0.03,
	hindAhead: 0.1,
	fore: 0.12,
	foreLen: 1,
	hind: 0.4,
	hindLen: 0.9,
	splay: 0.05,
	tail0: 0.5,
	tailBend: 0,
	tailCurl: 1
};
/** The S of a tail at rest: each segment's turn from the one before. */
const CURL = [0, -0.44, -0.52, -0.35, 0.6];

/** How the feet step in a gait. Everything in fractions of one cycle. */
interface Gait {
	/** Cycle so far, 0..1. */
	u: number;
	/** How much of the cycle a foot spends planted. */
	down: number;
	/** When each foot is planted: front near, front far, hind near, hind far. */
	at: [number, number, number, number];
	/** Distance travelled in one cycle, in body lengths (so a planted foot does not slide). */
	cycle: number;
	/** How high a foot lifts as it swings, in body lengths. */
	high: number;
}
const BOUND = { down: 0.34, at: [0.5, 0.56, 0, 0.05], cycle: 1.24, high: 0.1 } as const;
const SHOVE = { down: 0.56, at: [0.5, 0.7, 0, 0.2], cycle: 0.98, high: 0.07 } as const;

export interface Figure {
	rig: SquirrelRig;
	chest: Painted;
	haunch: Painted;
	head: Painted;
	fore: [Painted, Painted];
	hind: [Painted, Painted];
	forePaw: [Painted, Painted];
	hindFoot: [Painted, Painted];
	tail: Painted[];
	// --- what carries over from one step to the next ---
	now: Stance;
	pitch: number;
	yaw: number;
	gait: number;
	climb: number;
	tailAngle: number[];
	tailSpeed: number[];
	twitchIn: number;
	twitchLeft: number;
	started: boolean;
}

export function createFigure(painter: Painter, stage: Stage, rig: SquirrelRig): Figure {
	const make = (data: Parameters<Painter['createPainted']>[0]) => {
		const part = painter.createPainted(data, { clear: true });
		for (const mesh of part.parts) mesh.matrixAutoUpdate = false;
		stage.add(part);
		return part;
	};
	return {
		rig,
		chest: make(rig.parts.chest),
		haunch: make(rig.parts.haunch),
		head: make(rig.parts.head),
		fore: [make(rig.parts.fore), make(rig.parts.fore)],
		hind: [make(rig.parts.hind), make(rig.parts.hind)],
		forePaw: [make(rig.parts.forePaw), make(rig.parts.forePaw)],
		hindFoot: [make(rig.parts.hindFoot), make(rig.parts.hindFoot)],
		tail: rig.parts.tail.slice(0, TAIL).map(make),
		now: { ...REST },
		pitch: 0,
		yaw: 0,
		gait: 0,
		climb: 0,
		tailAngle: CURL.map((_, i) => REST.tail0 + CURL.slice(1, i + 1).reduce((a, b) => a + b, 0)),
		tailSpeed: CURL.map(() => 0),
		twitchIn: 1.5 + Math.random() * 5,
		twitchLeft: 0,
		started: false
	};
}

const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const TAU = Math.PI * 2;
const frac = (v: number) => v - Math.floor(v);

/** Where the stance is heading, from what the squirrel is doing. */
function aim(
	fig: Figure,
	s: SquirrelState,
	p: MotionParams,
	slope: number,
	dt: number
): { stance: Stance; pitch: number; quick: number; gait: Gait } {
	const speed = Math.hypot(s.vx, s.vy);
	const size = fig.rig.size;
	const stance: Stance = { ...REST };
	let pitch = 0;
	let quick = 22;
	let gait: Gait = { ...BOUND, at: [...BOUND.at], u: frac(fig.gait / TAU) };

	if (s.crouch >= 0) {
		// gathered to spring: the feet stay where they are and the body sinks onto them
		pitch = s.hold.kind === 'trunk' ? (s.heading * Math.PI) / 2 : slope * s.facing;
		Object.assign(stance, { chest: -0.3, haunch: 0.36, head: 0.2, drop: 0.09 });
		if (s.hold.kind === 'trunk') Object.assign(stance, { roll: 0.95, spread: 0.17, foreAhead: 0.12, hindAhead: -0.06 });
		stance.tail0 = pitch + 1.0;
		stance.tailCurl = 0.3;
		quick = 60;
	} else if (s.hold.kind === 'air') {
		// long and stiff along the arc
		pitch = Math.atan2(s.vy, Math.max(2, Math.abs(s.vx)));
		const falling = Math.min(1, Math.max(0, (-s.vy - 3) / 9)); // coming down: reach for the landing
		Object.assign(stance, {
			chest: 0.1,
			haunch: -0.1,
			head: -0.06 - 0.2 * falling,
			plant: 0,
			fore: mix(1.4, 0.95, falling),
			foreLen: 1.22,
			hind: mix(-1.4, -0.7, falling),
			hindLen: mix(1.3, 1.05, falling),
			splay: 0.2,
			drop: 0
		});
		stance.tail0 = pitch + Math.PI / 2 - 0.1; // in line behind, a touch high: it steers
		stance.tailBend = -0.05;
		stance.tailCurl = 0;
		quick = 34;
	} else if (s.hold.kind === 'trunk') {
		// belly to the bark, legs spread; going up (or down) in shoves
		pitch = (s.heading * Math.PI) / 2;
		const pace = Math.min(1, Math.abs(s.vy) / p.climb);
		fig.climb += (Math.abs(s.vy) * dt * TAU) / (SHOVE.cycle * size);
		const u = frac(fig.climb / TAU);
		gait = { ...SHOVE, at: [...SHOVE.at], u };
		const reach = -Math.cos(TAU * u); // 1 = front paws thrown ahead, -1 = bunched up behind them
		Object.assign(stance, {
			chest: mix(0.08, 0.2 * reach, pace),
			haunch: mix(0.02, -0.24 * reach, pace),
			head: mix(0.42, 0.3, pace),
			drop: 0.11,
			roll: 0.95,
			stepping: Math.min(1, pace * 2.5),
			spread: 0.17,
			foreAhead: 0.14,
			hindAhead: -0.07,
			// the body goes in pulses: it hangs back while the paws reach, then is hauled up to them
			surge: -0.1 * Math.cos(TAU * (u - 0.27)) * pace
		});
		stance.tail0 = pitch + Math.PI / 2 + 0.12 * reach * pace; // trailing along the trunk behind
		stance.tailBend = 0.04;
		stance.tailCurl = 0;
		quick = 30;
	} else {
		// on a limb or the ground: sat at rest, or bounding
		pitch = slope * s.facing;
		const pace = Math.min(1, Math.abs(s.vx) / p.run);
		fig.gait += (Math.abs(s.vx) * dt * TAU) / (BOUND.cycle * size);
		const u = frac(fig.gait / TAU);
		gait.u = u;
		const gather = Math.cos(TAU * u); // 1 = bunched, hind feet landing up under the chin; -1 = at full stretch
		const k = Math.min(1, pace * 2.2); // into the bound quickly: a squirrel does not amble
		const bound: Partial<Stance> = {
			chest: -0.3 * gather + 0.05,
			haunch: 0.34 * gather,
			head: 0.22 * gather - 0.05,
			drop: 0,
			lift: 0.045 * (1 - Math.cos(2 * TAU * (u - 0.195))), // clear of the limb twice a cycle
			foreAhead: 0.1,
			hindAhead: 0.12,
			spread: 0.02,
			tailBend: 0.07 + 0.05 * Math.sin(TAU * u - 0.2),
			tailCurl: 0
		};
		for (const key of Object.keys(bound) as (keyof Stance)[]) stance[key] = mix(REST[key], bound[key]!, k);
		stance.stepping = k;
		stance.tail0 = mix(pitch + REST.tail0, pitch + 1.2 + 0.14 * Math.sin(TAU * u + 0.7), k);
		pitch += 0.1 * Math.sin(TAU * u + 2.2) * k;
	}

	// At rest it is never quite at rest: every few seconds the tail flicks, usually twice.
	const idle = s.hold.kind !== 'air' && s.crouch < 0 && speed < 0.5;
	if (idle && !calm) {
		fig.twitchIn -= dt;
		if (fig.twitchIn <= 0) {
			if (fig.twitchLeft === 0) fig.twitchLeft = Math.random() < 0.7 ? 2 : Math.random() < 0.5 ? 1 : 3;
			fig.tailSpeed[0] -= 9 + Math.random() * 5;
			fig.twitchLeft--;
			fig.twitchIn = fig.twitchLeft > 0 ? 0.14 + Math.random() * 0.06 : 2.2 + Math.random() * 6;
		}
	} else {
		fig.twitchLeft = 0;
		fig.twitchIn = Math.max(fig.twitchIn, 0.8);
	}
	return { stance, pitch, quick, gait };
}

const frame = new THREE.Matrix4();
const surface = new THREE.Matrix4();
const body = new THREE.Matrix4();
const chest = new THREE.Matrix4();
const haunch = new THREE.Matrix4();
const inverse = new THREE.Matrix4();
const m = new THREE.Matrix4();
const t = new THREE.Matrix4();
const point = new THREE.Vector3();
const free = new THREE.Vector3();
const planted = new THREE.Vector3();
const put = (part: Painted, matrix: THREE.Matrix4) => {
	for (const mesh of part.parts) {
		mesh.matrix.copy(matrix);
		mesh.matrixWorldNeedsUpdate = true;
	}
};

/** One step of the figure: ease towards the stance the movement calls for, and place every part. */
export function poseFigure(fig: Figure, s: SquirrelState, p: MotionParams, slope: number, dt: number, sag = 0) {
	const { rig } = fig;
	const size = rig.size;
	const { stance, pitch, quick, gait } = aim(fig, s, p, slope, dt);

	// ease the stance; a landing is a jolt through all of it
	const now = fig.now;
	const k = fig.started ? Math.min(1, dt * quick) : 1;
	for (const key of Object.keys(now) as (keyof Stance)[]) {
		if (key === 'tail0' || key === 'tailBend' || key === 'tailCurl') now[key] = stance[key];
		else now[key] += (stance[key] - now[key]) * k;
	}
	fig.pitch += (pitch - fig.pitch) * (fig.started ? Math.min(1, dt * (s.hold.kind === 'air' ? 18 : 26)) : 1);
	const yawTo = s.facing > 0 ? 0 : Math.PI;
	fig.yaw += (yawTo - fig.yaw) * (fig.started ? Math.min(1, dt * 24) : 1);
	const landed = s.sinceLand >= 0 && s.sinceLand < dt * 1.5;
	if (landed) {
		const jolt = Math.min(1, s.impact / 16);
		now.chest -= 0.25 * jolt;
		now.haunch += 0.3 * jolt;
		now.drop += 0.07 * jolt; // the feet are down already: the body sinks onto them
		fig.tailSpeed[0] -= 16 * jolt; // the tail whips up and over to catch the balance
	}

	// --- the frame the squirrel is drawn in: where it is, turned to face its way ---
	// (`sag`: how far the limb under it is bowed just now)
	frame.makeRotationY(fig.yaw).setPosition(s.x, s.y - sag, s.z);
	// --- the surface it is on, as the feet know it: x along it, y out of it. On a trunk this is
	// rolled, so the back comes round towards the viewer and the animal sits on the near face of
	// the bark, not out on its edge. ---
	const towards = Math.cos(fig.yaw); // +1 or -1: which way "towards the viewer" is in this frame
	surface.copy(frame).multiply(t.makeRotationZ(fig.pitch));
	surface.multiply(t.makeTranslation(0, -0.22 * Math.sin(now.roll) * size, 0));
	surface.multiply(t.makeRotationX(towards * now.roll));
	surface.elements[14] += 0.3 * Math.sin(now.roll) * size;
	// --- the body: pressed towards the surface, lifted off it, or shoved along it ---
	body.copy(surface).multiply(t.makeTranslation(now.surge * size, (now.lift - now.drop) * size, 0));

	const j = rig.joints;
	chest.copy(body).multiply(t.makeTranslation(j.waist[0], j.waist[1], 0)).multiply(m.makeRotationZ(now.chest));
	haunch.copy(body).multiply(t.makeTranslation(j.waist[0], j.waist[1], 0)).multiply(m.makeRotationZ(now.haunch));
	put(fig.chest, chest);
	put(fig.haunch, haunch);
	m.copy(chest).multiply(t.makeTranslation(j.neck[0], j.neck[1], 0)).multiply(t.makeRotationZ(now.head));
	put(fig.head, m);

	// --- the legs: each foot has its own place and its own moment ---
	const L = rig.lengths;
	for (let leg = 0; leg < 4; leg++) {
		const front = leg < 2;
		const z = leg % 2 === 0 ? 1 : -1;
		const parent = front ? chest : haunch;
		const joint = front ? j.shoulder : j.hip;
		const reach = front ? L.foreLeg : L.hindLeg;

		// where the foot would be if the leg were simply held out (in the air)
		const swing = front ? now.fore : now.hind;
		const long = (front ? now.foreLen : now.hindLen) * reach;
		const out = z * now.splay;
		free.set(joint[0] + Math.sin(swing) * long, joint[1] - Math.cos(swing) * Math.cos(out) * long, joint[2] * z + Math.cos(swing) * Math.sin(out) * long);
		free.applyMatrix4(parent);

		// where it is on the surface: standing under its joint, or somewhere in its step
		const under = j.waist[0] + joint[0] + (front ? now.foreAhead : now.hindAhead) * size;
		const v = frac(gait.u - gait.at[leg]);
		const stride = gait.down * gait.cycle * size;
		let along: number;
		let up = 0;
		if (v < gait.down) {
			along = stride * (0.5 - v / gait.down); // planted: the body passes over it
		} else {
			const q = (v - gait.down) / (1 - gait.down);
			along = stride * (-0.5 + q * q * (3 - 2 * q)); // lifted, and carried forward to the next place
			up = Math.sin(Math.PI * q) * gait.high * size;
		}
		along *= now.stepping;
		up *= now.stepping;
		planted.set(under + along, L.sole + up, (joint[2] + now.spread * size) * z).applyMatrix4(surface);

		// the foot is somewhere between the two; the leg is whatever joins it to the body
		point.lerpVectors(free, planted, now.plant);
		inverse.copy(parent).invert();
		free.copy(point).applyMatrix4(inverse);
		let dx = free.x - joint[0];
		let dy = free.y - joint[1];
		let dz = free.z - joint[2] * z;
		let length = Math.hypot(dx, dy, dz);
		// a leg only stretches and folds so far; past that the foot comes with it
		const fit = Math.min(1.55, Math.max(0.5, length / reach)) / Math.max(1e-6, length / reach);
		dx *= fit;
		dy *= fit;
		dz *= fit;
		length *= fit;
		const side = Math.atan2(-dz, -dy);
		const fore = Math.atan2(dx, Math.hypot(dy, dz));
		m.copy(parent)
			.multiply(t.makeTranslation(joint[0], joint[1], joint[2] * z))
			.multiply(t.makeRotationX(side))
			.multiply(t.makeRotationZ(fore))
			.multiply(t.makeScale(1, length / reach, 1));
		put(front ? fig.fore[leg % 2] : fig.hind[leg % 2], m);

		// the paw: flat to the surface while it is down; in the air it follows the line of the leg
		// (front paws stay pointing ahead, hind feet trail)
		point.set(joint[0] + dx, joint[1] + dy, joint[2] * z + dz).applyMatrix4(parent);
		const loose = front ? Math.min(0, fore) * 0.5 : Math.min(0, fore) * 2;
		const tilt = (1 - now.plant) * loose - now.plant * (up / Math.max(1e-6, gait.high * size)) * (front ? 0.5 : 0.8);
		m.copy(surface).setPosition(point).multiply(t.makeRotationZ(tilt));
		put(front ? fig.forePaw[leg % 2] : fig.hindFoot[leg % 2], m);
	}

	// --- the tail: each segment chases the one before ---
	// The chain lives in the facing frame, so when the body tips or turns the tail is left a
	// little behind and then follows.
	point.set(j.rump[0], j.rump[1], 0).applyMatrix4(m.copy(frame).invert().multiply(haunch));
	let x = point.x;
	let y = point.y;
	const depth = point.z;
	const length = rig.lengths.tailSegment;
	for (let i = 0; i < fig.tail.length; i++) {
		const stiff = 260 - i * 38;
		const target = i === 0 ? now.tail0 : fig.tailAngle[i - 1] + now.tailBend + CURL[i] * now.tailCurl;
		if (fig.started) {
			fig.tailSpeed[i] += ((target - fig.tailAngle[i]) * stiff - fig.tailSpeed[i] * 2 * Math.sqrt(stiff) * 0.42) * dt;
			fig.tailAngle[i] += fig.tailSpeed[i] * dt;
		} else {
			fig.tailAngle[i] = target;
			fig.tailSpeed[i] = 0;
		}
		const angle = fig.tailAngle[i];
		m.copy(frame).multiply(t.makeTranslation(x, y, depth)).multiply(t.makeRotationZ(angle));
		put(fig.tail[i], m);
		x -= Math.sin(angle) * length;
		y += Math.cos(angle) * length;
	}
	fig.started = true;
}
