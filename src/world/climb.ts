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
	/** Which of its tree's limbs it is (the number the tree's own bending knows it by), and where the tree stands. */
	limb: number;
	treeX: number;
	/**
	 * The limb of a neighbouring tree that this one's tip touches, if any (else -1). Most limbs
	 * stop short of their neighbours and have to be jumped from; a few reach all the way, and
	 * those can simply be walked across.
	 */
	bridge: number;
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
		tree.skeleton.limbs.forEach((limb, limbIndex) => {
			if (!limb.live) return;
			const points = limb.spine.map((p) => world({ x: p[0], y: p[1], z: p[2] }));
			const root = points[0];
			const tip = points[points.length - 1];
			if (Math.abs(tip.x - root.x) < minReach) return;
			const dir = tip.x > root.x ? 1 : -1;
			const sorted = dir > 0 ? points : [...points].reverse();
			perches.push({
				tree: index,
				limb: limbIndex,
				treeX: tree.x,
				bridge: -1,
				dir,
				rootX: root.x,
				tipX: tip.x,
				rootY: root.y,
				minX: Math.min(root.x, tip.x),
				maxX: Math.max(root.x, tip.x),
				yAt: sampler(sorted, (p) => p.x, (p) => p.y),
				zAt: sampler(sorted, (p) => p.x, (p) => p.z)
			});
		});
	});

	// Bridges: a limb reaching right whose tip really does meet the tip of one reaching left from
	// another tree (close in height and in depth, not just overlapping on screen). Each limb
	// bridges to at most one other: the best fit.
	const fits: { a: number; b: number; off: number }[] = [];
	perches.forEach((a, ai) => {
		if (a.dir < 0) return;
		perches.forEach((b, bi) => {
			if (b.dir > 0 || b.tree === a.tree || b.rootX <= a.rootX) return;
			const overlap = a.tipX - b.tipX; // how far the two tips pass each other
			if (overlap < -0.6 || overlap > 3.5) return;
			const meet = Math.min(a.maxX, Math.max(b.minX, (a.tipX + b.tipX) / 2));
			const dy = Math.abs(a.yAt(meet) - b.yAt(meet));
			const dz = Math.abs(a.zAt(meet) - b.zAt(meet));
			if (dy < 0.6 && dz < 1.3) fits.push({ a: ai, b: bi, off: dy + dz * 0.4 });
		});
	});
	fits.sort((p, q) => p.off - q.off);
	for (const fit of fits) {
		if (perches[fit.a].bridge >= 0 || perches[fit.b].bridge >= 0) continue;
		perches[fit.a].bridge = fit.b;
		perches[fit.b].bridge = fit.a;
	}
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
