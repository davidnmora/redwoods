// The things hanging in the trees: one per content item. (Stub: the contract only.)

import type * as THREE from 'three';
import type { Forest } from '../content/forest';
import type { Climbable } from './climb';
import type { SquirrelState } from './motion';

export interface HangingsContext {
	/** A full-window element over the canvas for anything drawn in the DOM. */
	host: HTMLElement;
	forest: Forest;
	world: Climbable;
	/** Index into `world.trunks` of the redwood that stands for a content tree. */
	trunkOf(treeId: string): number;
	camera: THREE.PerspectiveCamera;
	/** Send the squirrel to a spot (same as a tap). */
	goTo(x: number, y: number): void;
}

export interface HangingsFrame {
	squirrel: SquirrelState;
	time: number;
	dt: number;
	/** CSS pixels of the view. */
	width: number;
	height: number;
}

export interface HangingsResult {
	/** The item the squirrel has arrived at, if any: where it hangs, so the view can frame it. */
	focus: { id: string; x: number; y: number } | null;
	/** 0..1: how much the rest of the scene should quieten. */
	quiet: number;
}

export interface Hangings {
	/** Called once per frame, after the camera has been placed. */
	update(frame: HangingsFrame): HangingsResult;
}

export function createHangings(_ctx: HangingsContext): Hangings {
	return { update: () => ({ focus: null, quiet: 0 }) };
}
