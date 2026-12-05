// Squirrel lab: variants of the squirrel side by side, one shared camera, one shared look.
//
// The squirrel is about 1.5 units long, far smaller than the 60 unit trees the camera and fog are
// tuned for (camera near 0.5, minimum orbit distance 3). So the lab enlarges the geometry by
// `viewScale`, purely for viewing: it is a lab param here, not part of the model. `turn` swivels
// the animal about its vertical axis; the lab camera starts 30 degrees off the z axis, so 30
// shows the squirrel exactly side-on.

import { createSquirrel, squirrelParams, type SquirrelParams } from '../fauna/squirrel';
import type { PaintData } from '../paint/data';
import { defineParams, folder, num, type Values } from '../params/schema';
import { add, type Vec3 } from '../util/vec';
import { createPaintLab } from './paint-lab';

// Same module id as the model, so presets/squirrel/*.json apply; the extra keys are lab-only.
const labParams = defineParams('squirrel', 'Squirrel', {
	...squirrelParams.schema,
	...folder('Lab view', {
		viewScale: num(12, 1, 40, { hint: 'Enlarges the drawing only, to suit the lab camera' }),
		turn: num(30, -180, 180, { step: 1, hint: 'Degrees about the vertical; 30 is side-on' })
	})
});
type LabValues = Values<typeof labParams.schema>;

/** A copy of `data` moved by `offset`, turned about y by `turn` radians and enlarged by `k`. */
function placed(data: PaintData, offset: Vec3, turn: number, k: number): PaintData {
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const rotate = (a: Float32Array, move: boolean) => {
		const out = new Float32Array(a.length);
		for (let i = 0; i < a.length; i += 3) {
			const x = a[i] + (move ? offset[0] : 0);
			const y = a[i + 1] + (move ? offset[1] : 0);
			const z = a[i + 2] + (move ? offset[2] : 0);
			const f = move ? k : 1;
			out[i] = (x * c + z * s) * f;
			out[i + 1] = y * f;
			out[i + 2] = (-x * s + z * c) * f;
		}
		return out;
	};
	const { mesh, strokes, bounds } = data;
	return {
		mesh: { ...mesh, position: rotate(mesh.position, true), normal: rotate(mesh.normal, false) },
		strokes: {
			...strokes,
			position: rotate(strokes.position, true),
			tangent: rotate(strokes.tangent, false),
			normal: rotate(strokes.normal, false),
			size: strokes.size.map((v) => v * k)
		},
		bounds: { height: bounds.height * k, radius: bounds.radius * k }
	};
}

createPaintLab<LabValues>({
	title: 'Squirrel',
	blurb: 'Body and tail, drawn enlarged. Drag to turn, scroll or pinch to zoom, right-drag or two fingers to move.',
	module: labParams,
	build: (values: LabValues) => {
		const squirrel = createSquirrel(values as SquirrelParams);
		// shift the figure so its middle (tail included) sits over the camera target
		const centre: Vec3 = [0.1 * values.size, 0, 0];
		const turn = (values.turn * Math.PI) / 180;
		return [
			placed(squirrel.body, centre, turn, values.viewScale),
			placed(squirrel.tail, add(squirrel.rump, centre), turn, values.viewScale)
		];
	},
	frame: (values: LabValues) => ({ height: 1.45 * values.size * values.viewScale, radius: 0.8 * values.size * values.viewScale })
});
