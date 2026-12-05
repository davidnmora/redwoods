// Squirrel lab: the articulated squirrel rig, assembled in a pose, one shared camera, one shared look.
//
// The squirrel is about 1.5 units long, far smaller than the 60 unit trees the camera and fog are
// tuned for (camera near 0.5, minimum orbit distance 3). So the lab enlarges the geometry by
// `viewScale`, purely for viewing: it is a lab param here, not part of the model. `turn` swivels
// the animal about its vertical axis; the lab camera starts 30 degrees off the z axis, so 30
// shows the squirrel exactly side-on.
//
// `pose` is lab-only: it picks one of a few hand-set poses (stand, stretch, gather, climb) that
// `assemble` turns into placed copies of the rig's parts. Presets named after the poses
// (presets/squirrel/<pose>.json) set it, so `?presets=stand,stretch,gather,climb` shows all four.

import { createSquirrelRig, squirrelParams, type SquirrelParams, type SquirrelRig } from '../fauna/squirrel';
import type { PaintData } from '../paint/data';
import { defineParams, folder, num, select, type Values } from '../params/schema';
import type { Vec3 } from '../util/vec';
import { createPaintLab } from './paint-lab';

const POSES = ['stand', 'stretch', 'gather', 'climb', 'curl'] as const;
type PoseName = (typeof POSES)[number];

// Same module id as the model, so presets/squirrel/*.json apply; the extra keys are lab-only.
const labParams = defineParams('squirrel', 'Squirrel', {
	...squirrelParams.schema,
	...folder('Lab view', {
		pose: select<PoseName>('stand', POSES, { hint: 'How the rig is assembled' }),
		viewScale: num(12, 1, 40, { hint: 'Enlarges the drawing only, to suit the lab camera' }),
		turn: num(30, -180, 180, { step: 1, hint: 'Degrees about the vertical; 30 is side-on' })
	})
});
type LabValues = Values<typeof labParams.schema>;

// --- affine transforms: a 3x3 matrix (row major) and a translation ---------------------------------
type Mat = [number, number, number, number, number, number, number, number, number];
interface Xf {
	m: Mat;
	t: Vec3;
}
const IDENTITY: Xf = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
const deg = (a: number) => (a * Math.PI) / 180;

const mulMat = (a: Mat, b: Mat): Mat => {
	const out = new Array(9).fill(0) as Mat;
	for (let r = 0; r < 3; r++) {
		for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
	}
	return out;
};
const applyMat = (m: Mat, v: Vec3): Vec3 => [
	m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
	m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
	m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
];
/** parent then child: the child's frame expressed in the parent's parent. */
const compose = (a: Xf, b: Xf): Xf => {
	const moved = applyMat(a.m, b.t);
	return { m: mulMat(a.m, b.m), t: [moved[0] + a.t[0], moved[1] + a.t[1], moved[2] + a.t[2]] };
};
const translate = (t: Vec3): Xf => ({ m: IDENTITY.m, t });
const rotZ = (deg_: number): Xf => {
	const c = Math.cos(deg(deg_));
	const s = Math.sin(deg(deg_));
	return { m: [c, -s, 0, s, c, 0, 0, 0, 1], t: [0, 0, 0] };
};
const rotX = (deg_: number): Xf => {
	const c = Math.cos(deg(deg_));
	const s = Math.sin(deg(deg_));
	return { m: [1, 0, 0, 0, c, -s, 0, s, c], t: [0, 0, 0] };
};
const scaled = (sx: number, sy: number, sz: number): Xf => ({ m: [sx, 0, 0, 0, sy, 0, 0, 0, sz], t: [0, 0, 0] });
const chain = (...xs: Xf[]): Xf => xs.reduce(compose, IDENTITY);

/** Cofactor matrix: transforms normals correctly under non-uniform scale (up to length and sign). */
const cofactor = (m: Mat): Mat => [
	m[4] * m[8] - m[5] * m[7],
	m[5] * m[6] - m[3] * m[8],
	m[3] * m[7] - m[4] * m[6],
	m[2] * m[7] - m[1] * m[8],
	m[0] * m[8] - m[2] * m[6],
	m[1] * m[6] - m[0] * m[7],
	m[1] * m[5] - m[2] * m[4],
	m[2] * m[3] - m[0] * m[5],
	m[0] * m[4] - m[1] * m[3]
];
const det = (m: Mat) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);

/** A copy of `data` moved by `xf` (rotation, scale, mirror, translation); positions, normals and stroke directions follow. */
function transformed(data: PaintData, xf: Xf): PaintData {
	const cof = cofactor(xf.m);
	const sign = det(xf.m) < 0 ? -1 : 1;
	const map = (a: Float32Array, how: 'point' | 'normal' | 'direction') => {
		const out = new Float32Array(a.length);
		for (let i = 0; i < a.length; i += 3) {
			const v: Vec3 = [a[i], a[i + 1], a[i + 2]];
			let r: Vec3;
			if (how === 'normal') {
				r = applyMat(cof, v);
				const l = Math.hypot(r[0], r[1], r[2]) || 1;
				r = [(r[0] / l) * sign, (r[1] / l) * sign, (r[2] / l) * sign];
			} else {
				r = applyMat(xf.m, v);
				if (how === 'point') r = [r[0] + xf.t[0], r[1] + xf.t[1], r[2] + xf.t[2]];
				else {
					const l = Math.hypot(r[0], r[1], r[2]) || 1;
					r = [r[0] / l, r[1] / l, r[2] / l];
				}
			}
			out[i] = r[0];
			out[i + 1] = r[1];
			out[i + 2] = r[2];
		}
		return out;
	};
	const k = Math.cbrt(Math.abs(det(xf.m)));
	const { mesh, strokes, bounds } = data;
	return {
		mesh: { ...mesh, position: map(mesh.position, 'point'), normal: map(mesh.normal, 'normal') },
		strokes: {
			...strokes,
			position: map(strokes.position, 'point'),
			tangent: map(strokes.tangent, 'direction'),
			normal: map(strokes.normal, 'normal'),
			size: strokes.size.map((v) => v * k)
		},
		bounds: { height: bounds.height * k, radius: bounds.radius * k }
	};
}

// --- poses -------------------------------------------------------------------------------------
// Angles are in degrees about z (positive turns +x towards +y: a nose-up pitch, a paw swinging
// forward, a tail leaning back from vertical), or about x for the sideways splay of the legs.
interface Pose {
	chest: number;
	haunch: number;
	nod: number;
	foreSwing: number;
	foreScale: number;
	hindSwing: number;
	hindScale: number;
	/** Sideways splay of both pairs of legs, about their own x axis. */
	splay: number;
	/** Each tail segment relative to the previous one, the first relative to the haunch; 0 = straight up. */
	tail: [number, number, number, number, number];
	/** Lifts the whole animal, in body lengths (so a leaping pose is not buried in the ground). */
	lift: number;
}

const POSE: Record<PoseName, Pose> = {
	stand: {
		chest: 0,
		haunch: 0,
		nod: 0,
		foreSwing: 0,
		foreScale: 1,
		hindSwing: 0,
		hindScale: 1,
		splay: 0,
		tail: [30, -25, -30, -20, 35],
		lift: 0
	},
	stretch: {
		chest: 8,
		haunch: 8,
		nod: 0,
		foreSwing: 80,
		foreScale: 1,
		hindSwing: -85,
		hindScale: 1.3,
		splay: 0,
		tail: [90, 0, 0, 0, 0],
		lift: 0.1
	},
	gather: {
		chest: -15,
		haunch: 15,
		nod: 10,
		foreSwing: -35,
		foreScale: 1,
		hindSwing: 50,
		hindScale: 0.75,
		splay: 0,
		tail: [50, 12, -10, 10, -8],
		lift: 0.1
	},
	climb: {
		chest: 0,
		haunch: 0,
		nod: 30,
		foreSwing: 60,
		foreScale: 1.3,
		hindSwing: -30,
		hindScale: 1,
		splay: 35,
		tail: [90, 0, 0, 0, 0],
		lift: 0
	},
	// a stress test: waist and neck bent to their limits, every tail joint at 50 degrees
	curl: {
		chest: -17,
		haunch: 18,
		nod: -40,
		foreSwing: 100,
		foreScale: 0.6,
		hindSwing: -100,
		hindScale: 1.5,
		splay: 0,
		tail: [20, 50, 50, 50, 50],
		lift: 0
	}
};

/** Places every part of the rig from its joints, in body space (nose +x, up +y, centred on the origin). */
function assemble(rig: SquirrelRig, pose: Pose): PaintData[] {
	const { parts, joints, lengths } = rig;
	const root = translate([0, pose.lift * rig.size, 0]);
	const waist = chain(root, translate(joints.waist));
	const chest = chain(waist, rotZ(pose.chest));
	const haunch = chain(waist, rotZ(pose.haunch));
	const out: PaintData[] = [transformed(parts.chest, chest), transformed(parts.haunch, haunch)];
	out.push(transformed(parts.head, chain(chest, translate(joints.neck), rotZ(pose.nod))));
	for (const side of [1, -1]) {
		const mirror = scaled(1, 1, side);
		const [sx, sy, sz] = joints.shoulder;
		const fore = chain(chest, translate([sx, sy, sz * side]), rotZ(pose.foreSwing), rotX(-pose.splay * side));
		out.push(transformed(parts.fore, chain(fore, scaled(1, pose.foreScale, 1), mirror)));
		// (in the lab the paws simply ride on the ends of the legs; in the world they plant: see world/rig.ts)
		out.push(transformed(parts.forePaw, chain(fore, translate([0, -lengths.foreLeg * pose.foreScale, 0]), mirror)));
		const [hx, hy, hz] = joints.hip;
		const hind = chain(haunch, translate([hx, hy, hz * side]), rotZ(pose.hindSwing), rotX(-pose.splay * side));
		out.push(transformed(parts.hind, chain(hind, scaled(1, pose.hindScale, 1), mirror)));
		out.push(transformed(parts.hindFoot, chain(hind, translate([0, -lengths.hindLeg * pose.hindScale, 0]), mirror)));
	}
	let frame = chain(haunch, translate(joints.rump));
	parts.tail.forEach((segment, i) => {
		frame = chain(frame, rotZ(pose.tail[i]));
		out.push(transformed(segment, frame));
		frame = chain(frame, translate([0, lengths.tailSegment, 0]));
	});
	return out;
}

/** The whole figure turned about y by `turn` radians and enlarged by `k`, for the lab camera. */
function viewed(data: PaintData, offset: Vec3, turn: number, k: number): PaintData {
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const xf: Xf = { m: [c * k, 0, s * k, 0, k, 0, -s * k, 0, c * k], t: [0, 0, 0] };
	return transformed(data, chain(xf, translate(offset)));
}

createPaintLab<LabValues>({
	title: 'Squirrel',
	blurb: 'The articulated rig, assembled in a pose, drawn enlarged. Drag to turn, scroll or pinch to zoom, right-drag or two fingers to move.',
	module: labParams,
	build: (values: LabValues) => {
		const rig = createSquirrelRig(values as SquirrelParams);
		const turn = (values.turn * Math.PI) / 180;
		const parts = assemble(rig, POSE[values.pose]);
		// centre the figure (tail included) on x, and on y at body height, so every pose sits mid-cell
		let lo = Infinity;
		let hi = -Infinity;
		for (const part of parts) {
			for (let i = 0; i < part.mesh.position.length; i += 3) {
				lo = Math.min(lo, part.mesh.position[i]);
				hi = Math.max(hi, part.mesh.position[i]);
			}
		}
		const centre: Vec3 = [-(lo + hi) / 2, 0, 0];
		return parts.map((part) => viewed(part, centre, turn, values.viewScale));
	},
	frame: (values: LabValues) => ({ height: 1.6 * values.size * values.viewScale, radius: 0.8 * values.size * values.viewScale })
});
