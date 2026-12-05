// Collaborators, as squirrels. Each person tagged on a piece of work (`with` in the content file)
// waits on the limb beside the nearest piece they helped make. Pass close and they follow you
// round that tree; go and look at another piece of theirs and they come and catch you up.
//
// They move by the same rules as you do (motion.ts), steered by the autopilot.

import type * as THREE from 'three';
import { findItem, itemsWith, type Forest } from '../content/forest';
import { createSquirrel, squirrelParams } from '../fauna/squirrel';
import type { Painter, Stage } from '../paint/painter';
import { resolve } from '../params/schema';
import { arrived, autopilot, type Goal } from './autopilot';
import { nearestTrunk, type Climbable } from './climb';
import type { Hangings } from './hangings';
import { createSquirrelState, step, type Input, type MotionParams, type SquirrelState } from './motion';
import { createPose, poseSquirrel, type PoseState } from './pose';

/** Coats, so they can be told apart from you (silver) and from each other. */
const COATS = [
	{ fur: '#9a6248', furShade: '#5e3a2c', tailFrost: '#e3c9b4' }, // rust
	{ fur: '#5f6068', furShade: '#34353c', tailFrost: '#c9cad2' }, // charcoal
	{ fur: '#a89270', furShade: '#6b5a42', tailFrost: '#efe4cf' }, // sand
	{ fur: '#7a6a5c', furShade: '#473c33', tailFrost: '#d8cbbf' }, // umber
	{ fur: '#8b8f7a', furShade: '#54584a', tailFrost: '#e2e5d6' } // lichen
];

const NOTICE = 3.2; // pass this close and they come along
const KEEP = 2.6; // how near they stay while following
const IDLE: Input = { x: 0, y: 0, jump: false };

type Mode = 'waiting' | 'following' | 'going';

interface Friend {
	id: string;
	name: string;
	items: string[];
	/** The piece they are currently keeping to. */
	at: string;
	mode: Mode;
	state: SquirrelState;
	pose: PoseState;
	body: ReturnType<Painter['createPainted']>;
	tail: ReturnType<Painter['createPainted']>;
	rump: [number, number, number];
	goal: Goal | null;
	best: number;
	stalled: number;
	apart: number;
	label: HTMLElement;
	shown: boolean;
}

export interface FriendsContext {
	host: HTMLElement;
	forest: Forest;
	world: Climbable;
	painter: Painter;
	stage: Stage;
	hangings: Hangings;
	camera: THREE.PerspectiveCamera;
	motion: MotionParams;
	/** Where you start, to pick each friend's nearest piece. */
	start: { x: number; y: number };
}

export function createFriends(ctx: FriendsContext) {
	const { world, hangings } = ctx;
	const friends: Friend[] = [];

	/** The place on a piece's limb where a friend sits: just outward of the string. */
	const seat = (itemId: string, personId: string) => {
		const spot = hangings.spot(itemId);
		if (!spot) return null;
		const perch = world.perches[spot.perch];
		// Several people on one piece sit in a row out along the limb, not on top of each other
		// (and not where you stand, which is on the trunk side of the string).
		const place = Math.max(0, findItem(itemId)?.item.with?.indexOf(personId) ?? 0);
		const offset = 1.3 + place * 1.5;
		const x = Math.max(perch.minX + 0.2, Math.min(perch.maxX - 0.2, spot.x + perch.dir * offset));
		return { x, y: perch.yAt(x), z: perch.zAt(x) + 0.3, perch: spot.perch, dir: perch.dir };
	};
	const settle = (f: Friend, itemId: string) => {
		const s = seat(itemId, f.id);
		if (!s) return;
		f.at = itemId;
		f.state.hold = { kind: 'perch', perch: s.perch };
		f.state.x = s.x;
		f.state.y = s.y;
		f.state.z = s.z;
		f.state.vx = f.state.vy = 0;
		f.state.facing = -s.dir as -1 | 1; // looking back along the limb, at the piece
		f.mode = 'waiting';
		f.goal = null;
	};
	const send = (f: Friend, goal: Goal, mode: Mode) => {
		if (!f.goal || mode !== f.mode) {
			f.best = Infinity;
			f.stalled = 0;
		}
		f.goal = goal;
		f.mode = mode;
	};

	(ctx.forest.people ?? []).forEach((person, index) => {
		const items = itemsWith(person.id)
			.map((found) => found.item.id)
			.filter((id) => seat(id, person.id));
		if (items.length === 0) return;
		// nearest piece to where you start
		let first = items[0];
		let nearest = Infinity;
		for (const id of items) {
			const s = seat(id, person.id)!;
			const d = Math.hypot(s.x - ctx.start.x, s.y - ctx.start.y);
			if (d < nearest) {
				nearest = d;
				first = id;
			}
		}
		const model = createSquirrel(resolve(squirrelParams, { ...COATS[index % COATS.length], size: 1.6, seed: 3 + index }));
		const body = ctx.painter.createPainted(model.body, { clear: true });
		const tail = ctx.painter.createPainted(model.tail, { clear: true });
		ctx.stage.add(body);
		ctx.stage.add(tail);
		// the name, a link to their own site where there is one
		const label = document.createElement(person.url ? 'a' : 'div');
		label.className = 'friend-name';
		label.textContent = person.name;
		if (label instanceof HTMLAnchorElement && person.url) {
			label.href = person.url;
			label.target = '_blank';
			label.rel = 'noopener';
		}
		ctx.host.appendChild(label);
		const friend: Friend = {
			id: person.id,
			name: person.name,
			items,
			at: first,
			mode: 'waiting',
			state: createSquirrelState({ kind: 'ground' }, 0, 0, 0),
			pose: createPose(),
			body,
			tail,
			rump: model.rump,
			goal: null,
			best: Infinity,
			stalled: 0,
			apart: 0,
			label,
			shown: false
		};
		settle(friend, first);
		friends.push(friend);
	});

	/**
	 * One fixed step of everyone. `focusId` is the piece you are looking at, if any. With
	 * `noticing` off nobody starts to follow you (the opening, when the squirrel is not yet yours).
	 */
	function step_(you: SquirrelState, focusId: string | null, dt: number, noticing = true) {
		const yourTree = nearestTrunk(world, you.x);
		for (const f of friends) {
			const s = f.state;
			const gap = Math.hypot(you.x - s.x, you.y - s.y);

			// you have gone to another piece of theirs: come and catch up. (Being at it counts, as
			// well as having it in focus: where cards crowd, a neighbour may hold the focus.)
			for (const id of f.items) {
				if (id === f.at) continue;
				const there = seat(id, f.id);
				if (!there) continue;
				const close = you.hold.kind !== 'air' && Math.hypot(you.x - there.x, you.y - there.y) < 5;
				if (id === focusId || close) {
					f.at = id;
					send(f, { x: there.x, y: there.y }, 'going');
					break;
				}
			}
			if (noticing && f.mode === 'waiting' && gap < NOTICE && you.hold.kind !== 'air') f.mode = 'following';
			if (f.mode === 'following') {
				// only through this tree: if you leave it, they go back to their piece
				f.apart = nearestTrunk(world, s.x) === yourTree || gap < 9 ? 0 : f.apart + dt;
				if (f.apart > 1.2) {
					const home = seat(f.at, f.id)!;
					send(f, { x: home.x, y: home.y }, 'going');
				} else if (gap > KEEP) {
					send(f, { x: you.x - you.facing * 1.6, y: you.y }, 'following');
				} else {
					f.goal = null;
				}
			}

			let input = IDLE;
			if (f.goal) {
				input = autopilot(s, f.goal, world);
				const left = Math.hypot(f.goal.x - s.x, f.goal.y - s.y);
				if (left < f.best - 0.5) {
					f.best = left;
					f.stalled = 0;
				} else f.stalled += dt;
				const there = arrived(s, f.goal) && s.hold.kind !== 'air';
				if (f.mode === 'going' && (there || f.stalled > 4)) {
					// (if the way was too hard for the autopilot, they are simply there)
					settle(f, f.at);
					input = IDLE;
				} else if (f.mode === 'following' && f.stalled > 4) {
					f.goal = null;
					f.stalled = 0;
					f.best = Infinity;
				}
			}
			step(s, input, world, ctx.motion, dt);
			let slope = 0;
			if (s.hold.kind === 'perch') {
				const perch = world.perches[s.hold.perch];
				slope = Math.atan2(perch.yAt(s.x + 0.4) - perch.yAt(s.x - 0.4), 0.8);
			}
			poseSquirrel(f.pose, s, ctx.motion, f.body, f.tail, f.rump, slope, dt);
		}
	}

	// names, floating just above each friend
	let point: THREE.Vector3 | null = null;
	function draw(width: number, height: number) {
		for (const f of friends) {
			point = (point ?? ctx.camera.position.clone()).set(f.state.x, f.state.y + 2.6, f.state.z);
			point.project(ctx.camera);
			const x = (point.x * 0.5 + 0.5) * width;
			const y = (-point.y * 0.5 + 0.5) * height;
			const on = point.z < 1 && x > -80 && x < width + 80 && y > -40 && y < height + 40;
			if (on !== f.shown) {
				f.shown = on;
				f.label.classList.toggle('live', on);
			}
			if (on) f.label.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%)`;
		}
	}

	return { step: step_, draw, count: friends.length, states: () => friends.map((f) => ({ name: f.name, at: f.at, mode: f.mode, state: f.state, pose: f.pose })) };
}
