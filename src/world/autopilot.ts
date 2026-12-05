// When the view is dragged or a spot is tapped, the squirrel goes there by itself. This turns a
// goal into the same inputs a keyboard would give, so there is only one way of moving.
//
// First pass: greedy, no real pathfinding. It heads for the right trunk, the right height, then
// out along a limb and jumps when it runs out of limb. Good enough to follow a drag; it gives up
// if it stops making progress.

import { nearestTrunk, type Climbable } from './climb';
import type { Input, SquirrelState } from './motion';

export interface Goal {
	x: number;
	y: number;
}

const sign = (v: number) => (v < 0 ? -1 : 1);

export function arrived(s: SquirrelState, goal: Goal) {
	return Math.abs(goal.x - s.x) < 2 && Math.abs(goal.y - s.y) < 2.5;
}

export function autopilot(s: SquirrelState, goal: Goal, world: Climbable): Input {
	const input: Input = { x: 0, y: 0, jump: false };
	const dx = goal.x - s.x;
	const dy = goal.y - s.y;
	const toward = sign(dx);
	const goalTree = nearestTrunk(world, goal.x);

	switch (s.hold.kind) {
		case 'ground': {
			const t = world.trunks[goalTree];
			const gap = t.xAt(0) - s.x;
			if (Math.abs(gap) > t.rAt(0) + 0.8) input.x = sign(gap);
			else if (goal.y > 2) input.y = 1;
			break;
		}
		case 'trunk': {
			const hold = s.hold;
			const sameTree = hold.tree === goalTree || Math.abs(dx) < 3;
			if (sameTree && Math.abs(dy) > 1.2) {
				input.y = sign(dy);
			} else if (hold.side !== toward) {
				input.x = toward;
			} else {
				// find the limb on this side nearest the height we want, and get level with it
				let best = -1;
				let off = Infinity;
				world.perches.forEach((perch, i) => {
					if (perch.tree !== hold.tree || perch.dir !== toward) return;
					const d = Math.abs(perch.rootY - goal.y);
					if (d < off) {
						off = d;
						best = i;
					}
				});
				if (best < 0) {
					input.jump = true;
				} else {
					const level = world.perches[best].rootY - s.y;
					if (Math.abs(level) > 0.9) input.y = sign(level);
					else input.x = toward;
				}
			}
			break;
		}
		case 'perch': {
			const perch = world.perches[s.hold.perch];
			// Change height at the trunk, not in the air: go back to it if this tree has another
			// limb on the side we are heading that is a good deal nearer the height we want.
			// (Judged by the limbs, not by how far off the goal is, or it dithers at the threshold.)
			let nearest = Infinity;
			for (const other of world.perches) {
				if (other.tree === perch.tree && other.dir === toward) nearest = Math.min(nearest, Math.abs(other.rootY - goal.y));
			}
			const farVertically = nearest + 2.5 < Math.abs(perch.rootY - goal.y);
			if (farVertically) {
				input.x = -perch.dir; // back to the trunk to change height
			} else {
				input.x = toward;
				// (a limb that touches the next tree's is walked across, not jumped from)
				if (toward === perch.dir && perch.bridge < 0 && Math.abs(perch.tipX - s.x) < 1.4 && Math.abs(dx) > 2.5) input.jump = true;
			}
			break;
		}
		case 'air': {
			input.x = toward;
			input.jump = dy > -2; // hold for the full arc unless the goal is below
			break;
		}
	}
	return input;
}
