// What a squirrel can hold on to, worked out from the trees' skeletons.
//
// The world is side-on: movement happens in x (along the view) and y (up), and depth (z) only
// follows whatever is being held. So a limb is climbable if it runs mostly sideways, and anything
// that overlaps on screen can be reached, whatever its depth. That is the "gently 3D" bargain.

import type { RedwoodSkeleton } from '../flora/redwood';

export interface Trunk {
	height: number;
	xAt(y: number): number;
	zAt(y: number): number;
	rAt(y: number): number;
}

export interface Perch {
	tree: number;
	/** -1 reaches left of its trunk, +1 right. */
	dir: -1 | 1;
	rootX: number;
	tipX: number;
	rootY: number;
	minX: number;
	maxX: number;
	yAt(x: number): number;
	zAt(x: number): number;
}

export interface Climbable {
	trunks: Trunk[];
	perches: Perch[];
}

export interface PlacedTree {
	skeleton: RedwoodSkeleton;
	x: number;
	z: number;
	/** Rotation about y, as Three.js applies it. */
	rotation: number;
}

/** Piecewise-linear lookup over points sorted by `key`. */
function sampler<T>(points: T[], key: (p: T) => number, value: (p: T) => number) {
	return (k: number) => {
		if (k <= key(points[0])) return value(points[0]);
		for (let i = 1; i < points.length; i++) {
			if (k <= key(points[i])) {
				const a = points[i - 1];
				const b = points[i];
				const f = (k - key(a)) / Math.max(1e-6, key(b) - key(a));
				return value(a) + (value(b) - value(a)) * f;
			}
		}
		return value(points[points.length - 1]);
	};
}

export function buildClimbable(trees: PlacedTree[], minReach = 2.5): Climbable {
	const trunks: Trunk[] = [];
	const perches: Perch[] = [];
	trees.forEach((tree, index) => {
		const cos = Math.cos(tree.rotation);
		const sin = Math.sin(tree.rotation);
		const world = (p: { x: number; y: number; z: number }) => ({
			x: p.x * cos + p.z * sin + tree.x,
			y: p.y,
			z: -p.x * sin + p.z * cos + tree.z
		});
		const spine = tree.skeleton.trunk.map((p) => ({ ...world(p), r: p.r }));
		const trunk: Trunk = {
			height: tree.skeleton.height,
			xAt: sampler(spine, (p) => p.y, (p) => p.x),
			zAt: sampler(spine, (p) => p.y, (p) => p.z),
			rAt: sampler(spine, (p) => p.y, (p) => p.r)
		};
		trunks.push(trunk);
		for (const limb of tree.skeleton.limbs) {
			if (!limb.live) continue;
			const points = limb.spine.map((p) => world({ x: p[0], y: p[1], z: p[2] }));
			const root = points[0];
			const tip = points[points.length - 1];
			if (Math.abs(tip.x - root.x) < minReach) continue;
			const dir = tip.x > root.x ? 1 : -1;
			const sorted = dir > 0 ? points : [...points].reverse();
			perches.push({
				tree: index,
				dir,
				rootX: root.x,
				tipX: tip.x,
				rootY: root.y,
				minX: Math.min(root.x, tip.x),
				maxX: Math.max(root.x, tip.x),
				yAt: sampler(sorted, (p) => p.x, (p) => p.y),
				zAt: sampler(sorted, (p) => p.x, (p) => p.z)
			});
		}
	});
	return { trunks, perches };
}

export function nearestTrunk(world: Climbable, x: number): number {
	let best = 0;
	let distance = Infinity;
	world.trunks.forEach((t, i) => {
		const d = Math.abs(t.xAt(0) - x);
		if (d < distance) {
			distance = d;
			best = i;
		}
	});
	return best;
}
