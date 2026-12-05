// Turns the squirrel's movement state into a pose for its two painted parts (body, tail).
//
// The things to get right, from the real animal: it bounds rather than walks; in the air it holds
// itself stiff and straight along the arc of the jump, tail streaming in line behind; and the
// tail is always a beat late, flicking up to catch its balance when it lands.

import * as THREE from 'three';
import type { Painted } from '../paint/painter';
import type { Vec3 } from '../util/vec';
import type { MotionParams, SquirrelState } from './motion';

export interface PoseState {
	pitch: number;
	stretch: number;
	stretchV: number;
	tail: number;
	tailV: number;
	gait: number;
	yaw: number;
	/** Seconds until the next idle flick of the tail, and flicks still to come in this one. */
	twitchIn: number;
	twitchLeft: number;
}

export const createPose = (): PoseState => ({
	pitch: 0,
	stretch: 1,
	stretchV: 0,
	tail: 0,
	tailV: 0,
	gait: 0,
	yaw: 0,
	twitchIn: 1.5 + Math.random() * 5,
	twitchLeft: 0
});

const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const rump = new THREE.Vector3();
const turn = (from: number, to: number, amount: number) => from + (to - from) * Math.min(1, amount);

export function poseSquirrel(
	pose: PoseState,
	s: SquirrelState,
	p: MotionParams,
	body: Painted,
	tail: Painted,
	rumpLocal: Vec3,
	slope: number,
	dt: number
) {
	const speed = Math.hypot(s.vx, s.vy);
	const pace = Math.min(1, speed / p.run);
	const air = s.hold.kind === 'air';
	const crouching = s.crouch >= 0;

	// --- which way the spine points ---
	let pitch = 0;
	let tailTarget = 0.15; // upright, curled over the back
	let stretchTarget = 1;
	let hop = 0;
	if (air) {
		// stiff along the arc: the nose follows the velocity
		pitch = Math.atan2(s.vy, Math.max(2, Math.abs(s.vx)));
		stretchTarget = 1.22;
		tailTarget = 1.5; // straight out behind, in line with the body
	} else if (s.hold.kind === 'trunk') {
		pitch = (s.heading * Math.PI) / 2;
		tailTarget = 1.25 - 0.4 * pace;
		pose.gait += speed * dt * 1.5;
		stretchTarget = 1 + 0.1 * Math.sin(pose.gait * 2) * pace;
	} else {
		pitch = slope * s.facing;
		pose.gait += speed * dt * 1.25;
		// a bounding gait: gather, spring, gather
		const bound = Math.sin(pose.gait * 2);
		hop = Math.max(0, bound) * 0.22 * pace;
		pitch += bound * 0.16 * pace;
		stretchTarget = 1 + 0.14 * bound * pace;
		tailTarget = 0.15 + 0.95 * pace;
	}
	if (crouching) {
		stretchTarget = 0.72;
		tailTarget = 0.5;
	}
	pose.pitch = turn(pose.pitch, pitch, dt * (air ? 18 : 24));

	// --- springs: the body's stretch, and the tail a beat behind ---
	const landed = s.sinceLand < dt * 1.5 && s.sinceLand >= 0;
	if (landed) {
		pose.stretchV -= Math.min(9, s.impact * 0.45);
		pose.tailV -= Math.min(22, s.impact * 1.1); // the tail whips up and over to catch the balance
	}
	// A squirrel at rest is never quite at rest: every few seconds, at no particular moment, the
	// tail flicks, usually twice. (It is how you can tell the live ones from the painted ones.)
	if (!air && !crouching && speed < 0.5 && !calm) {
		pose.twitchIn -= dt;
		if (pose.twitchIn <= 0) {
			if (pose.twitchLeft === 0) pose.twitchLeft = Math.random() < 0.7 ? 2 : Math.random() < 0.5 ? 1 : 3;
			pose.tailV -= 5.5 + Math.random() * 3;
			pose.twitchLeft--;
			pose.twitchIn = pose.twitchLeft > 0 ? 0.13 + Math.random() * 0.05 : 2.2 + Math.random() * 6;
		}
	} else {
		pose.twitchLeft = 0;
		pose.twitchIn = Math.max(pose.twitchIn, 0.8);
	}
	pose.stretchV += ((stretchTarget - pose.stretch) * 420 - pose.stretchV * 26) * dt;
	pose.stretch += pose.stretchV * dt;
	pose.tailV += ((tailTarget - pose.tail) * 150 - pose.tailV * 13) * dt;
	pose.tail += pose.tailV * dt;

	const yawTarget = s.facing > 0 ? 0 : Math.PI;
	pose.yaw = turn(pose.yaw, yawTarget, dt * 22);
	const long = Math.max(0.6, pose.stretch);
	const thin = 1 / Math.sqrt(long);

	for (const part of body.parts) {
		part.position.set(s.x, s.y + hop, s.z);
		part.rotation.set(0, pose.yaw, pose.pitch);
		part.scale.set(long, thin, thin);
		part.updateMatrix();
	}
	rump.set(rumpLocal[0], rumpLocal[1], rumpLocal[2]).applyMatrix4(body.wash.matrix);
	for (const part of tail.parts) {
		part.position.copy(rump);
		part.rotation.set(0, pose.yaw, pose.pitch + pose.tail);
		part.scale.set(1, 1, 1);
	}
}
