// Finding your way in the forest as a whole: the name of where you are, the way to the
// neighbouring groves, and the labels of the zoomed-out view. (Stub: the contract only.)

import type * as THREE from 'three';

export interface WayTree {
	id: string;
	title: string;
	/** Where it stands, and how tall it is. */
	x: number;
	z: number;
	height: number;
}

export interface WayGrove {
	id: string;
	title: string;
	/** Left to right. */
	trees: WayTree[];
}

export interface WayfindingContext {
	/** A full-window element over the canvas; it ignores the pointer except where you opt in. */
	host: HTMLElement;
	/** Left to right, as they stand. */
	groves: WayGrove[];
	camera: THREE.PerspectiveCamera;
	/** Send the squirrel to a spot (same as a tap). */
	goTo(x: number, y: number): void;
	/** Zoom out to the whole forest, or back in. */
	setOverview(on: boolean): void;
}

export interface WayfindingFrame {
	squirrelX: number;
	squirrelY: number;
	/** 0 close in .. 1 fully zoomed out (eased), and which way it is heading. */
	overview: number;
	overviewOn: boolean;
	/** False until the visitor's first input: the welcome text has the top of the page until then. */
	awake: boolean;
	/** CSS pixels of the view. */
	width: number;
	height: number;
}

export interface Wayfinding {
	/** Called once per frame, after the camera has been placed. */
	update(frame: WayfindingFrame): void;
}

export function createWayfinding(_ctx: WayfindingContext): Wayfinding {
	return { update: () => {} };
}
