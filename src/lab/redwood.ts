// Redwood lab: variants of the tree side by side, one shared camera, one shared look.

import { createGround } from '../flora/ground';
import { createRedwood, redwoodParams, type RedwoodParams } from '../flora/redwood';
import { createPaintLab } from './paint-lab';

createPaintLab<RedwoodParams>({
	title: 'Redwood',
	blurb: 'Trunk, bark, crown. Drag to turn, scroll or pinch to zoom, right-drag or two fingers to move.',
	module: redwoodParams,
	build: (values) => [createRedwood(values), createGround(values.girth + values.flare, values.seed)],
	frame: (values) => ({ height: values.height, radius: values.branchLength + values.spraySize }),
	floor: 60
});
