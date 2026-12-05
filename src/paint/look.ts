// The look of the picture as a whole: paper, wash, pencil, light, fog. Shared by every painted
// thing in a view.

import { bool, color, defineParams, folder, num, type Values } from '../params/schema';

export const paintParams = defineParams('paint', 'Paint', {
	...folder('Paper', {
		paper: color('#f3f0ea'),
		grain: num(1, 0, 2, { hint: 'How much the tooth of the paper shows through the pigment' })
	}),
	...folder('Wash', {
		wash: num(1, 0, 1, { hint: 'Strength of the pigment overall' }),
		flat: num(0.3, 0, 1, { hint: '0 = every facet its own tone, 1 = one soft even wash' }),
		bleed: num(0.55, 0, 1, { hint: 'Blurred strokes soaking into the wash' }),
		strokes: num(0.85, 0, 1, { hint: 'Crisp brush strokes over the wash' }),
		stray: num(0.35, 0, 1, { hint: 'How far strokes may wander past the edge of a shape' }),
		pooling: num(0.16, 0, 0.6, { hint: 'Pigment gathering at the edge of a wash' }),
		wobble: num(1, 0, 3, { hint: 'Unsteadiness of the hand' })
	}),
	...folder('Pencil', {
		outline: num(0.9, 0, 1),
		innerLines: num(0.55, 0, 1, { hint: 'Lines where one thing passes in front of another' }),
		pencil: color('#55585e')
	}),
	...folder('Light', {
		sunAngle: num(40, 0, 360, { step: 1 }),
		sunHeight: num(0.55, 0.05, 1)
	}),
	...folder('Fog', {
		haze: num(0.0012, 0, 0.03, { step: 0.0005, hint: 'Things fade to bare paper with distance' }),
		mist: num(0.6, 0, 1, { label: 'ceiling', hint: 'A thick layer of fog sitting at the ceiling height' }),
		mistHeight: num(64, 0, 120, { label: 'ceiling height', hint: 'Usually just above the tree tops' }),
		mistDepth: num(12, 1, 60, { label: 'ceiling falloff', hint: 'How far below the ceiling it has thinned to nothing' }),
		sheets: num(0.3, 0, 1, { hint: 'Thin wisps hanging between nearer and further trees' }),
		sheetNear: num(14, -60, 60, { hint: 'Depth (z) of the nearest sheet' }),
		sheetSpacing: num(30, 2, 80, { hint: 'Depth between one sheet and the next' }),
		mistScale: num(0.035, 0.005, 0.2, { step: 0.001, hint: 'Smaller = larger billows' }),
		mistDrift: num(1, 0, 10, { hint: 'How fast all fog moves. 1 is slow.' }),
		veil: num(0, 0, 1, { hint: 'Mist in front of everything, thickest at the top of the view' }),
		veilFrom: num(0.6, 0, 1.2, { hint: 'How far up the view the veil begins' }),
		veilSoftness: num(0.3, 0.02, 0.8)
	}),
	...folder('Ground', {
		shadow: num(0.5, 0, 1, { hint: 'Strength of the shadows on the ground' }),
		shadowLength: num(0.22, 0, 1, {
			hint: 'How far shadows reach, as a share of the true length for this sun (1 = true; tall trees throw very long ones)'
		}),
		shadowColor: color('#8a8290', { hint: 'A cool grey-violet-brown: shade on a forest floor in fog' }),
		groundWash: num(0.2, 0, 1, { hint: 'A faint warm wash round the feet of things' }),
		trail: num(0.38, 0, 1, { hint: 'Strength of the marks the pointer leaves on the ground' }),
		trailRadius: num(0.39, 0.05, 2, { hint: 'Half the width of a mark, in world units (so nearer marks look wider)' }),
		trailGaps: num(0.6, 0, 1, { hint: 'Tiny skips where the paper shows through a mark, as if dry-brushed' }),
		dirt: color('#8f6040', { hint: 'The earth a mark turns up' }),
		grass: color('#5d8a3c', { hint: 'Moss and grass flicked about a mark' }),
		grassAmount: num(0.45, 0, 1, { hint: 'How much green there is round a mark' })
	}),
	...folder('Air', {
		wind: num(0.4, 0, 2),
		animate: bool(true)
	}),
	...folder('Quality', {
		resolution: num(2, 0.5, 2, { step: 0.25, hint: 'Cap on device pixel ratio' })
	})
});

export type PaintLook = Values<typeof paintParams.schema>;
