// The forest floor: the ground at y = 0 that shadows fall on and the pointer leaves marks in.
//
// It is not a mesh. The painter follows each pixel's ray down to y = 0 in the composite and
// looks the ground up in two textures laid over it:
//   shadow  a window of ground that follows the camera (what is in view, clipped to the floor),
//           redrawn every frame the ground is in view; the window moves in whole texels, so the
//           shadow holds still while the view travels
//   trail   the whole floor at a fixed texel, anchored to the world, written only when a mark
//           is made: marks stay for good, close in or zoomed out
//
// This file is the arithmetic (which ground is in view, where the pointer meets it, how a drag
// becomes dabs); the painter owns the GPU side. A stage gets a floor by setting `stage.floor`.

import * as THREE from 'three';

/** The extent of the floor in world units. Shadows and marks fade out before its edge. */
export interface FloorBounds {
	minX: number;
	maxX: number;
	minZ: number;
	maxZ: number;
}

/** A rectangle of ground: min x, min z, size x, size z. */
export type GroundWindow = [number, number, number, number];

export const SHADOW_SIZE = 512;
const TRAIL_TEXEL = 0.08; // world units per texel of the trail at best
const TRAIL_MAX = 2048;
const MAX_PENDING = 4096;
/** How far apart dabs are along a drag, as a share of the mark's radius. */
const SPACING = 0.3;

export class Floor {
	readonly bounds: FloorBounds;
	/** Where the trail texture lies on the ground, and its size in texels. */
	readonly trailWindow: GroundWindow;
	readonly trailSize: [number, number];
	/** Dabs waiting for the next frame: x, z, radius each. */
	pending: number[] = [];
	/** Anything ever drawn? (The texture is only made then.) */
	marked = false;

	private last: [number, number] | null = null;
	private travelled = 0;
	private phase = Math.random() * 100;
	private sizes: [number, number] = [0, 0];
	private frustum = new THREE.Frustum();
	private matrix = new THREE.Matrix4();
	private ray = new THREE.Ray();
	private point = new THREE.Vector3();

	constructor(bounds: FloorBounds) {
		this.bounds = { ...bounds };
		const w = bounds.maxX - bounds.minX;
		const d = bounds.maxZ - bounds.minZ;
		const texel = Math.max(TRAIL_TEXEL, w / TRAIL_MAX, d / TRAIL_MAX);
		this.trailSize = [Math.ceil(w / texel), Math.ceil(d / texel)];
		this.trailWindow = [bounds.minX, bounds.minZ, this.trailSize[0] * texel, this.trailSize[1] * texel];
	}

	/**
	 * The window of ground the shadow texture should cover for this camera: the floor clipped to
	 * what the camera sees, or null when no ground is in view at all. Sizes step in 20% jumps
	 * (with some slack before shrinking) and the corner moves in whole texels, so the shadow
	 * neither shimmers as the view travels nor breathes as it climbs.
	 */
	shadowWindow(camera: THREE.PerspectiveCamera): GroundWindow | null {
		this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
		this.frustum.setFromProjectionMatrix(this.matrix);
		const b = this.bounds;
		let poly: THREE.Vector3[] = [
			new THREE.Vector3(b.minX, 0, b.minZ),
			new THREE.Vector3(b.maxX, 0, b.minZ),
			new THREE.Vector3(b.maxX, 0, b.maxZ),
			new THREE.Vector3(b.minX, 0, b.maxZ)
		];
		for (const plane of this.frustum.planes) {
			poly = clip(poly, plane);
			if (!poly.length) return null;
		}
		let minX = Infinity;
		let maxX = -Infinity;
		let minZ = Infinity;
		let maxZ = -Infinity;
		for (const p of poly) {
			minX = Math.min(minX, p.x);
			maxX = Math.max(maxX, p.x);
			minZ = Math.min(minZ, p.z);
			maxZ = Math.max(maxZ, p.z);
		}
		// A strip too thin to matter (the ground just peeping in at the bottom edge).
		if (maxX - minX < 0.5 || maxZ - minZ < 0.5) return null;
		const window: number[] = [];
		[
			[minX, maxX],
			[minZ, maxZ]
		].forEach(([lo, hi], axis) => {
			// two texels of slack, for the snap below
			const need = (hi - lo) * (1 + 4 / SHADOW_SIZE);
			let size = this.sizes[axis];
			if (!(size >= need && size < need * 1.6)) {
				size = 8 * Math.pow(1.2, Math.ceil(Math.log(Math.max(need, 8) / 8) / Math.log(1.2)));
				this.sizes[axis] = size;
			}
			const texel = size / SHADOW_SIZE;
			// centred on what is needed, then snapped to the texel grid
			const start = Math.floor((lo - (size - (hi - lo)) / 2) / texel) * texel;
			window.push(start);
		});
		return [window[0], window[1], this.sizes[0], this.sizes[1]];
	}

	/** Where the ray through a point of the view (-1..1 each way) meets the floor, if it does. */
	hit(camera: THREE.Camera, ndcX: number, ndcY: number): [number, number] | null {
		camera.updateMatrixWorld();
		this.ray.origin.setFromMatrixPosition(camera.matrixWorld);
		this.point.set(ndcX, ndcY, 0.5).unproject(camera);
		this.ray.direction.copy(this.point).sub(this.ray.origin).normalize();
		const dir = this.ray.direction;
		if (dir.y > -1e-4) return null;
		const t = -this.ray.origin.y / dir.y;
		const x = this.ray.origin.x + dir.x * t;
		const z = this.ray.origin.z + dir.z * t;
		const b = this.bounds;
		if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return null;
		return [x, z];
	}

	/**
	 * Drag the mark on to where the pointer now is (a point of the view, -1..1 each way): dabs
	 * spaced along the way from where it was, so a fast move still leaves an unbroken mark. Like a
	 * stick dragged through duff, it bites deeper and shallower, skips now and then, and throws
	 * a crumb or two to the side.
	 */
	drawTo(camera: THREE.Camera, ndcX: number, ndcY: number, radius: number) {
		const point = this.hit(camera, ndcX, ndcY);
		const last = this.last;
		this.last = point;
		if (!point || !last || radius <= 0) return;
		const dx = point[0] - last[0];
		const dz = point[1] - last[1];
		const length = Math.hypot(dx, dz);
		// A jump this far is not a drag (the view moved under a still pointer, or it came back in).
		if (length < 1e-4 || length > 40 * radius + 12) return;
		const across = [-dz / length, dx / length];
		const step = radius * SPACING;
		const count = Math.max(1, Math.ceil(length / step));
		for (let i = 1; i <= count && this.pending.length < MAX_PENDING; i++) {
			this.travelled += length / count;
			const s = this.travelled / radius + this.phase;
			// now and then the stick lifts: a short gap
			if (Math.sin(s * 0.21) + 0.6 * Math.sin(s * 0.53 + 1.3) > 1.45) continue;
			const bite = radius * (0.8 + 0.25 * Math.sin(s * 0.37) + 0.15 * Math.sin(s * 1.9 + 2.0));
			const wander = (Math.random() - 0.5) * radius * 0.35;
			const x = last[0] + (dx * i) / count + across[0] * wander;
			const z = last[1] + (dz * i) / count + across[1] * wander;
			this.pending.push(x, z, bite);
			if (Math.random() < 0.02) {
				const side = (Math.random() < 0.5 ? -1 : 1) * radius * (1.4 + 1.6 * Math.random());
				this.pending.push(x + across[0] * side, z + across[1] * side, radius * (0.2 + 0.25 * Math.random()));
			}
		}
	}

	/** The pointer left the ground (or the canvas): the next move starts a new mark. */
	lift() {
		this.last = null;
	}
}

/** Sutherland-Hodgman: the part of a convex polygon on the inner side of a plane. */
function clip(poly: THREE.Vector3[], plane: THREE.Plane): THREE.Vector3[] {
	const out: THREE.Vector3[] = [];
	for (let i = 0; i < poly.length; i++) {
		const a = poly[i];
		const b = poly[(i + 1) % poly.length];
		const da = plane.distanceToPoint(a);
		const db = plane.distanceToPoint(b);
		if (da >= 0) out.push(a);
		if (da >= 0 !== db >= 0) out.push(a.clone().lerp(b, da / (da - db)));
	}
	return out;
}
