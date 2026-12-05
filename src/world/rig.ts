// The squirrel as a jointed figure, and how it holds itself.
//
// The model comes in parts (chest, haunch, head, four legs, five tail segments: see
// fauna/squirrel.ts). This turns the movement state into where each part is, every step:
//
//   running   a bound: the spine arches as the hind feet come up under the body, then straightens
//             as they drive off and the front feet reach ahead
//   climbing  belly to the bark, legs spread, going up in shoves: reach, pull, bunch, push
//   in air    long and stiff along the arc, front paws forward, hind feet trailing
//   at rest   sat back a little, and never quite still: the tail flicks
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
	fore: number;
	foreLen: number;
	hind: number;
	hindLen: number;
	splay: number; // legs spread sideways
	drop: number; // body moved towards what it stands on, in body lengths
	surge: number; // body moved along its own length, in body lengths (the shove of a climb)
	lift: number; // off the ground, in body lengths (the top of a bound)
	roll: number; // turned about its own length, back towards the viewer (on a trunk, so the spread legs show)
	tail0: number; // the first tail segment, measured from straight up, + leaning back
	tailBend: number; // how far each later segment turns from the one before: + curls back
	tailCurl: number; // 1 = the resting S over the back, 0 = one even curve
}

const REST: Stance = {
	chest: 0.14,
	haunch: 0.1,
	head: -0.08,
	fore: 0.12,
	foreLen: 1,
	hind: 0.4,
	hindLen: 0.86,
	splay: 0.05,
	drop: 0.02,
	surge: 0,
	lift: 0,
	roll: 0,
	tail0: 0.5,
	tailBend: 0,
	tailCurl: 1
};
/** The S of a tail at rest: each segment's turn from the one before. */
const CURL = [0, -0.44, -0.52, -0.35, 0.6];

export interface Figure {
	rig: SquirrelRig;
	chest: Painted;
	haunch: Painted;
	head: Painted;
	fore: [Painted, Painted];
	hind: [Painted, Painted];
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

/** Where the stance is heading, from what the squirrel is doing. */
function aim(fig: Figure, s: SquirrelState, p: MotionParams, slope: number, dt: number): { stance: Stance; pitch: number; quick: number } {
	const speed = Math.hypot(s.vx, s.vy);
	const stance: Stance = { ...REST };
	let pitch = 0;
	let quick = 22;

	if (s.crouch >= 0) {
		// gathered to spring
		pitch = s.hold.kind === 'trunk' ? (s.heading * Math.PI) / 2 : slope * s.facing;
		Object.assign(stance, { chest: -0.3, haunch: 0.36, head: 0.2, fore: 0.05, foreLen: 0.8, hind: 0.85, hindLen: 0.68, drop: 0.07 });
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
		fig.climb += Math.abs(s.vy) * dt * 2.6;
		const reach = Math.sin(fig.climb); // 1 = front paws thrown ahead, -1 = bunched up behind them
		const still: Partial<Stance> = { chest: 0.08, haunch: 0.02, head: 0.42, fore: 0.62, foreLen: 1.1, hind: -0.3, hindLen: 1, splay: 0.8, drop: 0.1, roll: 0.95 };
		const going: Partial<Stance> = {
			chest: 0.2 * reach,
			haunch: -0.24 * reach,
			head: 0.3,
			fore: 0.75 + 0.55 * reach,
			foreLen: 1.12 + 0.3 * reach,
			hind: -0.15 - 0.55 * reach,
			hindLen: 1 + 0.28 * reach,
			splay: 0.7,
			drop: 0.11,
			roll: 0.95,
			// the body goes in pulses: it hangs back while the paws reach, then is hauled up to them
			surge: -0.11 * Math.cos(fig.climb)
		};
		for (const key of Object.keys(still) as (keyof Stance)[]) stance[key] = mix(still[key]!, going[key] ?? still[key]!, pace);
		stance.surge = (going.surge ?? 0) * pace;
		stance.tail0 = pitch + Math.PI / 2 + 0.12 * reach * pace; // trailing along the trunk behind
		stance.tailBend = 0.04;
		stance.tailCurl = 0;
		quick = 30;
	} else {
		// on a limb or the ground: sat at rest, or bounding
		pitch = slope * s.facing;
		const pace = Math.min(1, Math.abs(s.vx) / p.run);
		fig.gait += Math.abs(s.vx) * dt * 2.7;
		const gather = Math.sin(fig.gait); // 1 = bunched, hind feet up under the chin; -1 = at full stretch
		const bound: Stance = {
			chest: -0.3 * gather + 0.05,
			haunch: 0.34 * gather,
			head: 0.22 * gather - 0.05,
			fore: 0.25 - 0.85 * gather,
			foreLen: 1 - 0.16 * gather,
			hind: -0.15 + 1.05 * gather,
			hindLen: 1 - 0.27 * gather,
			splay: 0.1,
			drop: 0,
			surge: 0,
			lift: 0.13 * Math.max(0, -gather),
			roll: 0,
			tail0: pitch + 1.2 + 0.14 * Math.sin(fig.gait - 0.9),
			tailBend: 0.07 + 0.05 * Math.sin(fig.gait - 1.6),
			tailCurl: 0
		};
		const k = Math.min(1, pace * 2.2); // into the bound quickly: a squirrel does not amble
		for (const key of Object.keys(bound) as (keyof Stance)[]) stance[key] = mix(REST[key], bound[key], k);
		stance.tail0 = mix(pitch + REST.tail0, bound.tail0, k);
		pitch += 0.1 * Math.sin(fig.gait + 0.6) * k;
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
	return { stance, pitch, quick };
}

const frame = new THREE.Matrix4();
const body = new THREE.Matrix4();
const chest = new THREE.Matrix4();
const haunch = new THREE.Matrix4();
const m = new THREE.Matrix4();
const t = new THREE.Matrix4();
const point = new THREE.Vector3();
const put = (part: Painted, matrix: THREE.Matrix4) => {
	for (const mesh of part.parts) {
		mesh.matrix.copy(matrix);
		mesh.matrixWorldNeedsUpdate = true;
	}
};

/** One step of the figure: ease towards the stance the movement calls for, and place every part. */
export function poseFigure(fig: Figure, s: SquirrelState, p: MotionParams, slope: number, dt: number) {
	const { rig } = fig;
	const size = rig.size;
	const { stance, pitch, quick } = aim(fig, s, p, slope, dt);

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
		now.drop += 0.06 * jolt;
		fig.tailSpeed[0] -= 16 * jolt; // the tail whips up and over to catch the balance
	}

	// --- the frame the squirrel is drawn in: where it is, turned to face its way ---
	frame.makeRotationY(fig.yaw).setPosition(s.x, s.y, s.z);
	// --- the body: tipped to its pitch, pressed towards (or lifted off) what it is on ---
	// (rolled on a trunk: the back comes round towards the viewer and the body sits on the near
	// face of the bark, not out on its edge)
	const towards = Math.cos(fig.yaw); // +1 or -1: which way "towards the viewer" is in this frame
	body.makeRotationZ(fig.pitch);
	t.makeTranslation(now.surge * size, (now.lift - now.drop - 0.22 * Math.sin(now.roll)) * size, 0);
	body.multiply(t);
	body.multiply(t.makeRotationX(towards * now.roll));
	body.premultiply(frame);
	body.elements[14] += 0.3 * Math.sin(now.roll) * size;

	const j = rig.joints;
	chest.copy(body).multiply(t.makeTranslation(j.waist[0], j.waist[1], 0)).multiply(m.makeRotationZ(now.chest));
	haunch.copy(body).multiply(t.makeTranslation(j.waist[0], j.waist[1], 0)).multiply(m.makeRotationZ(now.haunch));
	put(fig.chest, chest);
	put(fig.haunch, haunch);
	m.copy(chest).multiply(t.makeTranslation(j.neck[0], j.neck[1], 0)).multiply(t.makeRotationZ(now.head));
	put(fig.head, m);

	for (const side of [0, 1] as const) {
		const z = side === 0 ? 1 : -1;
		// the far legs run half a beat behind the near ones, as in a real bound
		const lag = side === 0 ? 0 : 0.12;
		m.copy(chest)
			.multiply(t.makeTranslation(j.shoulder[0], j.shoulder[1], j.shoulder[2] * z))
			.multiply(t.makeRotationX(-z * now.splay))
			.multiply(t.makeRotationZ(now.fore - lag))
			.multiply(t.makeScale(1, now.foreLen, 1));
		put(fig.fore[side], m);
		m.copy(haunch)
			.multiply(t.makeTranslation(j.hip[0], j.hip[1], j.hip[2] * z))
			.multiply(t.makeRotationX(-z * now.splay))
			.multiply(t.makeRotationZ(now.hind - lag))
			.multiply(t.makeScale(1, now.hindLen, 1));
		put(fig.hind[side], m);
	}

	// --- the tail: each segment chases the one before ---
	// The chain lives in the facing frame, so when the body tips or turns the tail is left a
	// little behind and then follows.
	point.set(j.rump[0], j.rump[1], 0).applyMatrix4(m.copy(frame).invert().multiply(haunch));
	let x = point.x;
	let y = point.y;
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
		m.copy(frame).multiply(t.makeTranslation(x, y, 0)).multiply(t.makeRotationZ(angle));
		put(fig.tail[i], m);
		x -= Math.sin(angle) * length;
		y += Math.cos(angle) * length;
	}
	fig.started = true;
}
