// Paints one frame of a stage as watercolor. The passes, in order:
//
//   shadow     (with a floor, when ground is in view) every mesh flattened onto the ground along
//              the sun into a ground-space texture, then blurred twice
//   wash       every mesh into two textures at once: "pigment" (colour, mask) and "aux"
//              (thing id, fog, tone), sharing one depth texture
//   trail      (with a floor, when the pointer has moved over it) dabs into its trail texture
//   strokes    brush strokes, each hidden as a whole if its anchor is behind something
//   blur       soft copies of the pigment and of the strokes (the bleed of wet paint)
//   composite  paper x ground (shadow, trail) x pigment, then the pencil line
//
// Three.js is used as plumbing (scene graph, matrices, buffers, render targets); the shaders and
// the order of passes are ours. A view may be a rectangle of the canvas, so a lab can paint
// several variants side by side with one WebGL context.

import * as THREE from 'three';
import { rgb } from '../params/schema';
import type { PaintData } from './data';
import { SHADOW_SIZE, type Floor } from './floor';
import type { PaintLook } from './look';
import * as shaders from './shaders';

/** A rectangle of the canvas in CSS pixels, measured from the top left. */
export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** One painted thing in a stage: move it with `.position`, `.rotation` like any Object3D pair. */
export interface Painted {
	wash: THREE.Mesh;
	strokes: THREE.Mesh;
	/** Both halves, for anything that needs to pose the thing freely: apply the same transform to each. */
	parts: THREE.Mesh[];
	bounds: PaintData['bounds'];
	setPosition(x: number, y: number, z: number): void;
	setRotationY(radians: number): void;
	dispose(): void;
}

/** What gets painted together: all the washes, and all the strokes. */
export class Stage {
	readonly wash = new THREE.Scene();
	readonly strokes = new THREE.Scene();
	/** The ground the wash casts its shadows on and the pointer marks; none by default. */
	floor: Floor | null = null;
	add(p: Painted) {
		this.wash.add(p.wash);
		this.strokes.add(p.strokes);
	}
	remove(p: Painted) {
		this.wash.remove(p.wash);
		this.strokes.remove(p.strokes);
	}
}

interface Sized {
	width: number;
	height: number;
	dpr: number;
	paperKey: string;
	scene: THREE.WebGLRenderTarget;
	paper: THREE.WebGLRenderTarget;
	strokes: THREE.WebGLRenderTarget;
	pigmentPing: THREE.WebGLRenderTarget;
	pigmentBlur: THREE.WebGLRenderTarget;
	strokesPing: THREE.WebGLRenderTarget;
	strokesBlur: THREE.WebGLRenderTarget;
}

/** The shadow, at a fixed size whatever the canvas: raw, blurred, and blurred wide at a quarter size. */
interface Shadow {
	raw: THREE.WebGLRenderTarget;
	ping: THREE.WebGLRenderTarget;
	sharp: THREE.WebGLRenderTarget;
	softPing: THREE.WebGLRenderTarget;
	soft: THREE.WebGLRenderTarget;
}

/** Dabs drawn per draw call. */
const DAB_BATCH = 512;
/** How far the green is flicked round a mark, as a multiple of its radius. */
const HALO = 3;

const CORNERS = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);

export class Painter {
	readonly renderer: THREE.WebGLRenderer;
	readonly canvas: HTMLCanvasElement;
	private dpr = 1;
	private sized: Sized | null = null;

	private shared = {
		uSun: { value: new THREE.Vector3(0.5, 0.6, 0.5) },
		uTime: { value: 0 },
		uWind: { value: new THREE.Vector2(0, 0.00014) },
		uFog: { value: new THREE.Vector4(0, 0, 0, 1) },
		uMist: { value: new THREE.Vector2(0.03, 0.5) },
		uSheets: { value: new THREE.Vector3(14, 30, 0) },
		uBends: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 0, 0)) }
	};
	private washMaterial: THREE.RawShaderMaterial;
	private strokeMaterial: THREE.RawShaderMaterial;
	/** The same two, for things that stand clear of fog and mist. */
	private washClear: THREE.RawShaderMaterial;
	private strokeClear: THREE.RawShaderMaterial;
	private eraser: THREE.RawShaderMaterial;
	private paperMaterial: THREE.RawShaderMaterial;
	private blurMaterial: THREE.RawShaderMaterial;
	private compositeMaterial: THREE.RawShaderMaterial;
	private shadowMaterial: THREE.RawShaderMaterial;
	private dabMaterial: THREE.RawShaderMaterial;
	private dabs: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
	private shadow: Shadow | null = null;
	private trails = new Map<Floor, THREE.WebGLRenderTarget>();
	private quad: THREE.Mesh;
	private flatCamera = new THREE.Camera();

	constructor(canvas?: HTMLCanvasElement) {
		this.renderer = new THREE.WebGLRenderer({
			canvas,
			antialias: false,
			alpha: false,
			powerPreference: 'high-performance'
		});
		this.canvas = this.renderer.domElement;
		this.renderer.autoClear = false;
		this.renderer.setPixelRatio(1); // sizes below are always in device pixels

		const raw = (
			vertexShader: string,
			fragmentShader: string,
			uniforms: Record<string, THREE.IUniform>,
			extra: THREE.ShaderMaterialParameters = {}
		) =>
			new THREE.RawShaderMaterial({
				glslVersion: THREE.GLSL3,
				vertexShader,
				fragmentShader,
				uniforms,
				depthTest: false,
				depthWrite: false,
				...extra
			});

		this.washMaterial = raw(shaders.washVS, shaders.washFS, { ...this.shared }, {
			depthTest: true,
			depthWrite: true,
			side: THREE.DoubleSide
		});
		this.strokeMaterial = raw(
			shaders.strokeVS,
			shaders.strokeFS,
			{
				...this.shared,
				uViewport: { value: new THREE.Vector2(1, 1) },
				uNearFar: { value: new THREE.Vector2(0.1, 100) },
				uDepth: { value: null }
			},
			{
				transparent: true,
				side: THREE.DoubleSide,
				blending: THREE.CustomBlending,
				blendEquation: THREE.AddEquation,
				blendSrc: THREE.OneFactor,
				blendDst: THREE.OneMinusSrcAlphaFactor,
				blendSrcAlpha: THREE.OneFactor,
				blendDstAlpha: THREE.OneMinusSrcAlphaFactor
			}
		);
		// Clones would copy the uniforms; these must share them, so they are built by hand.
		this.washClear = raw(shaders.washVS, shaders.washFS, this.washMaterial.uniforms, {
			depthTest: true,
			depthWrite: true,
			side: THREE.DoubleSide,
			defines: { CLEAR: 1 }
		});
		this.strokeClear = raw(shaders.strokeVS, shaders.strokeFS, this.strokeMaterial.uniforms, {
			transparent: true,
			side: THREE.DoubleSide,
			blending: THREE.CustomBlending,
			blendEquation: THREE.AddEquation,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.OneMinusSrcAlphaFactor,
			blendSrcAlpha: THREE.OneFactor,
			blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
			defines: { CLEAR: 1 }
		});
		this.eraser = raw(shaders.washVS, shaders.eraseFS, this.washMaterial.uniforms, {
			side: THREE.DoubleSide,
			defines: { CLEAR: 1 }
		});
		this.paperMaterial = raw(shaders.fullscreenVS, shaders.paperFS, {
			uDpr: { value: 1 },
			uPaper: { value: new THREE.Vector3(1, 1, 1) }
		});
		this.blurMaterial = raw(shaders.fullscreenVS, shaders.blurFS, {
			uSource: { value: null },
			uStep: { value: new THREE.Vector2() }
		});
		this.compositeMaterial = raw(shaders.fullscreenVS, shaders.compositeFS, {
			uTime: this.shared.uTime,
			uFog: this.shared.uFog,
			uMist: this.shared.uMist,
			uSheets: this.shared.uSheets,
			uFloorOn: { value: 0 },
			uInvViewProj: { value: new THREE.Matrix4() },
			uEye: { value: new THREE.Vector3() },
			uPixelAngle: { value: 0.001 },
			uFloorBounds: { value: new THREE.Vector4() },
			uShadow: { value: null },
			uShadowSoft: { value: null },
			uShadowWindow: { value: new THREE.Vector4(0, 0, 1, 1) },
			uShadowOn: { value: 0 },
			uTrail: { value: null },
			uTrailWindow: { value: new THREE.Vector4(0, 0, 1, 1) },
			uTrailOn: { value: 0 },
			uFloorAmounts: { value: new THREE.Vector4() },
			uTrailGaps: { value: 0 },
			uShadowColor: { value: new THREE.Vector3() },
			uDirt: { value: new THREE.Vector3() },
			uGrass: { value: new THREE.Vector3() },
			uPaperTex: { value: null },
			uPigment: { value: null },
			uPigmentBlur: { value: null },
			uAux: { value: null },
			uStrokes: { value: null },
			uStrokesBlur: { value: null },
			uResolution: { value: new THREE.Vector2(1, 1) },
			uOrigin: { value: new THREE.Vector2(0, 0) },
			uDpr: { value: 1 },
			uGrain: { value: 1 },
			uWash: { value: 1 },
			uFlat: { value: 0 },
			uBleed: { value: 0.5 },
			uStrokeAmount: { value: 1 },
			uStray: { value: 0.3 },
			uPooling: { value: 0.16 },
			uWobble: { value: 1 },
			uOutline: { value: 1 },
			uInnerLines: { value: 0.5 },
			uPencil: { value: new THREE.Vector3(0.33, 0.345, 0.37) },
			uVeil: { value: new THREE.Vector4(0, 0.6, 0.3, 0) }
		});

		this.shadowMaterial = raw(
			shaders.shadowVS,
			shaders.shadowFS,
			{ ...this.shared, uWindow: { value: new THREE.Vector4(0, 0, 1, 1) }, uShadowLength: { value: 0.3 } },
			{
				side: THREE.DoubleSide,
				transparent: true,
				blending: THREE.CustomBlending,
				blendEquation: THREE.MaxEquation,
				blendSrc: THREE.OneFactor,
				blendDst: THREE.OneFactor
			}
		);
		this.dabMaterial = raw(
			shaders.dabVS,
			shaders.dabFS,
			{
				uWindow: { value: new THREE.Vector4(0, 0, 1, 1) },
				uViewProj: { value: new THREE.Matrix4() },
				uNearFar: { value: new THREE.Vector2(0.1, 100) },
				uDepth: { value: null },
				uHalo: { value: HALO }
			},
			{
				transparent: true,
				blending: THREE.CustomBlending,
				blendEquation: THREE.MaxEquation,
				blendSrc: THREE.OneFactor,
				blendDst: THREE.OneFactor
			}
		);
		const dabQuads = new THREE.InstancedBufferGeometry();
		dabQuads.setAttribute('position', new THREE.BufferAttribute(CORNERS, 3));
		dabQuads.setIndex([0, 1, 2, 2, 1, 3]);
		const dabAttribute = new THREE.InstancedBufferAttribute(new Float32Array(DAB_BATCH * 3), 3);
		dabAttribute.setUsage(THREE.DynamicDrawUsage);
		dabQuads.setAttribute('iDab', dabAttribute);
		dabQuads.instanceCount = 0;
		this.dabs = new THREE.Mesh(dabQuads, this.dabMaterial);
		this.dabs.frustumCulled = false;

		const triangle = new THREE.BufferGeometry();
		triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
		this.quad = new THREE.Mesh(triangle, this.paperMaterial);
		this.quad.frustumCulled = false;
	}

	/** Turn a generator's output into something a stage can hold. `clear` keeps it out of the fog. */
	createPainted(data: PaintData, opts: { clear?: boolean } = {}): Painted {
		const mesh = new THREE.BufferGeometry();
		mesh.setAttribute('position', new THREE.BufferAttribute(data.mesh.position, 3));
		mesh.setAttribute('normal', new THREE.BufferAttribute(data.mesh.normal, 3));
		mesh.setAttribute('light', new THREE.BufferAttribute(data.mesh.light, 3));
		mesh.setAttribute('dark', new THREE.BufferAttribute(data.mesh.dark, 3));
		mesh.setAttribute('id', new THREE.BufferAttribute(data.mesh.id, 1));
		mesh.setAttribute('limb', new THREE.BufferAttribute(data.mesh.limb ?? new Float32Array(data.mesh.count * 2), 2));
		const wash = new THREE.Mesh(mesh, opts.clear ? this.washClear : this.washMaterial);
		wash.frustumCulled = false; // the wind moves things in the shader

		const s = data.strokes;
		const quads = new THREE.InstancedBufferGeometry();
		quads.setAttribute('position', new THREE.BufferAttribute(CORNERS, 3));
		quads.setIndex([0, 1, 2, 2, 1, 3]);
		const instanced = (name: string, array: Float32Array, size: number) =>
			quads.setAttribute(name, new THREE.InstancedBufferAttribute(array, size));
		instanced('iPosition', s.position, 3);
		instanced('iTangent', s.tangent, 3);
		instanced('iNormal', s.normal, 3);
		instanced('iSize', s.size, 2);
		instanced('iRandom', s.random, 2);
		instanced('iLight', s.light, 3);
		instanced('iDark', s.dark, 3);
		instanced('iStyle', s.style, 2);
		instanced('iLimb', s.limb ?? new Float32Array(s.count * 2), 2);
		quads.instanceCount = s.count;
		const strokes = new THREE.Mesh(quads, opts.clear ? this.strokeClear : this.strokeMaterial);
		strokes.frustumCulled = false;
		strokes.visible = s.count > 0;
		if (opts.clear) {
			// Layer 1 is "clear of everything": painted after, and over, all other strokes.
			wash.layers.enable(1);
			strokes.layers.set(1);
		}
		wash.visible = data.mesh.count > 0;

		return {
			wash,
			strokes,
			parts: [wash, strokes],
			bounds: data.bounds,
			setPosition(x, y, z) {
				wash.position.set(x, y, z);
				strokes.position.set(x, y, z);
			},
			setRotationY(radians) {
				wash.rotation.y = radians;
				strokes.rotation.y = radians;
			},
			dispose() {
				mesh.dispose();
				quads.dispose();
			}
		};
	}

	/**
	 * Which limbs are bowing just now (at most six: the rest are taken as straight). `treeX` is
	 * the x the tree was placed at, `limb` its limb's number, `sag` how far the tip is down.
	 */
	setBends(bends: { treeX: number; limb: number; sag: number }[]) {
		this.shared.uBends.value.forEach((v, i) => {
			const b = bends[i];
			if (b) v.set(b.treeX, b.limb + 1, b.sag);
			else v.set(0, 0, 0);
		});
	}

	/** Match the canvas to its CSS size. Call before a frame; cheap when nothing changed. */
	fit(look: PaintLook) {
		const dpr = Math.min(window.devicePixelRatio || 1, look.resolution);
		const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
		const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
		this.dpr = dpr;
		if (this.canvas.width !== width || this.canvas.height !== height) this.renderer.setSize(width, height, false);
	}

	/** Wipe the whole canvas to the paper colour (the gaps between views). */
	clear(look: PaintLook) {
		const renderer = this.renderer;
		renderer.setRenderTarget(null);
		renderer.setScissorTest(false);
		renderer.setViewport(0, 0, this.canvas.width, this.canvas.height);
		const [r, g, b] = rgb(look.paper);
		renderer.setClearColor(new THREE.Color(r, g, b), 1);
		renderer.clear(true, true, false);
	}

	/**
	 * Paint a stage, seen by a camera, into a rectangle of the canvas (all of it by default).
	 * The camera's aspect is set to the rectangle's.
	 */
	render(stage: Stage, camera: THREE.PerspectiveCamera, look: PaintLook, time: number, rect?: Rect) {
		const renderer = this.renderer;
		const dpr = this.dpr;
		const view = rect ?? { x: 0, y: 0, width: this.canvas.clientWidth, height: this.canvas.clientHeight };
		const width = Math.max(1, Math.round(view.width * dpr));
		const height = Math.max(1, Math.round(view.height * dpr));
		const sized = this.targets(width, height, dpr, look);

		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();

		// what every pass agrees on
		const angle = (look.sunAngle * Math.PI) / 180;
		const flat = Math.sqrt(1 - look.sunHeight * look.sunHeight);
		this.shared.uSun.value.set(Math.cos(angle) * flat, look.sunHeight, Math.sin(angle) * flat);
		this.shared.uTime.value = time;
		this.shared.uWind.value.x = look.wind;
		this.shared.uFog.value.set(look.haze, look.mist, look.mistHeight, look.mistDepth);
		this.shared.uMist.value.set(look.mistScale, look.mistDrift);
		this.shared.uSheets.value.set(look.sheetNear, look.sheetSpacing, look.sheets);

		renderer.setScissorTest(false);
		renderer.setClearColor(0x000000, 0);

		// shadow
		const floor = stage.floor;
		const shadowWindow = floor && (look.shadow > 0 || look.groundWash > 0) ? floor.shadowWindow(camera) : null;
		if (shadowWindow) this.castShadow(stage, camera, look, shadowWindow);

		// wash
		renderer.setRenderTarget(sized.scene);
		renderer.clear(true, true, false);
		camera.layers.enableAll();
		renderer.render(stage.wash, camera);

		// trail
		if (floor?.pending.length) this.pressDabs(floor, camera, sized);

		// strokes
		const stroke = this.strokeMaterial.uniforms;
		stroke.uViewport.value.set(width, height);
		stroke.uNearFar.value.set(camera.near, camera.far);
		stroke.uDepth.value = sized.scene.depthTexture;
		renderer.setRenderTarget(sized.strokes);
		renderer.clear(true, false, false);
		camera.layers.set(0);
		renderer.render(stage.strokes, camera);
		// then whatever stands clear: wipe the strokes from under it, and lay its own on top
		camera.layers.set(1);
		stage.wash.overrideMaterial = this.eraser;
		renderer.render(stage.wash, camera);
		stage.wash.overrideMaterial = null;
		renderer.render(stage.strokes, camera);
		camera.layers.enableAll();

		// blur
		this.blur(sized.scene.textures[0], sized.pigmentPing, sized.pigmentBlur, 1.1 * dpr);
		this.blur(sized.strokes.texture, sized.strokesPing, sized.strokesBlur, 1.1 * dpr);

		// composite
		const c = this.compositeMaterial.uniforms;
		c.uPaperTex.value = sized.paper.texture;
		c.uPigment.value = sized.scene.textures[0];
		c.uPigmentBlur.value = sized.pigmentBlur.texture;
		c.uAux.value = sized.scene.textures[1];
		c.uStrokes.value = sized.strokes.texture;
		c.uStrokesBlur.value = sized.strokesBlur.texture;
		c.uResolution.value.set(width, height);
		c.uDpr.value = dpr;
		c.uGrain.value = look.grain;
		c.uWash.value = look.wash;
		c.uFlat.value = look.flat;
		c.uBleed.value = look.bleed;
		c.uStrokeAmount.value = look.strokes;
		c.uStray.value = look.stray;
		c.uPooling.value = look.pooling;
		c.uWobble.value = look.wobble;
		c.uOutline.value = look.outline;
		c.uInnerLines.value = look.innerLines;
		c.uPencil.value.set(...rgb(look.pencil));
		c.uVeil.value.set(look.veil, look.veilFrom, look.veilSoftness, time * look.mistDrift);
		this.floorUniforms(floor, shadowWindow, camera, look, height);

		const left = Math.round(view.x * dpr);
		const bottom = this.canvas.height - Math.round(view.y * dpr) - height;
		c.uOrigin.value.set(left, bottom);
		renderer.setRenderTarget(null);
		renderer.setViewport(left, bottom, width, height);
		renderer.setScissor(left, bottom, width, height);
		renderer.setScissorTest(true);
		this.pass(this.compositeMaterial);
		renderer.setScissorTest(false);
	}

	dispose() {
		this.disposeTargets();
		for (const m of [
			this.washMaterial,
			this.strokeMaterial,
			this.washClear,
			this.strokeClear,
			this.eraser,
			this.paperMaterial,
			this.blurMaterial,
			this.compositeMaterial,
			this.shadowMaterial,
			this.dabMaterial
		]) {
			m.dispose();
		}
		const s = this.shadow;
		if (s) for (const t of [s.raw, s.ping, s.sharp, s.softPing, s.soft]) t.dispose();
		for (const t of this.trails.values()) t.dispose();
		this.dabs.geometry.dispose();
		this.quad.geometry.dispose();
		this.renderer.dispose();
	}

	/** Every wash mesh flattened onto the ground along the sun, into the shadow window; then blurred. */
	private castShadow(stage: Stage, camera: THREE.PerspectiveCamera, look: PaintLook, window: number[]) {
		const renderer = this.renderer;
		if (!this.shadow) {
			const options: THREE.RenderTargetOptions = {
				minFilter: THREE.LinearFilter,
				magFilter: THREE.LinearFilter,
				generateMipmaps: false,
				depthBuffer: false
			};
			const target = (size: number) => new THREE.WebGLRenderTarget(size, size, options);
			const quarter = SHADOW_SIZE >> 2;
			this.shadow = {
				raw: target(SHADOW_SIZE),
				ping: target(SHADOW_SIZE),
				sharp: target(SHADOW_SIZE),
				softPing: target(quarter),
				soft: target(quarter)
			};
		}
		const s = this.shadow;
		const u = this.shadowMaterial.uniforms;
		u.uWindow.value.set(window[0], window[1], window[2], window[3]);
		u.uShadowLength.value = look.shadowLength;
		renderer.setRenderTarget(s.raw);
		renderer.clear(true, false, false);
		camera.layers.enableAll();
		stage.wash.overrideMaterial = this.shadowMaterial;
		renderer.render(stage.wash, camera);
		stage.wash.overrideMaterial = null;
		this.blur(s.raw.texture, s.ping, s.sharp, 1);
		this.blur(s.sharp.texture, s.softPing, s.soft, 1.6);
	}

	/** The dabs the floor has gathered since the last frame, pressed into its trail texture. */
	private pressDabs(floor: Floor, camera: THREE.PerspectiveCamera, sized: Sized) {
		const renderer = this.renderer;
		let trail = this.trails.get(floor);
		if (!trail) {
			trail = new THREE.WebGLRenderTarget(floor.trailSize[0], floor.trailSize[1], {
				format: THREE.RGFormat,
				type: THREE.UnsignedByteType,
				minFilter: THREE.LinearFilter,
				magFilter: THREE.LinearFilter,
				generateMipmaps: false,
				depthBuffer: false
			});
			this.trails.set(floor, trail);
			renderer.setRenderTarget(trail);
			renderer.clear(true, false, false);
		}
		const u = this.dabMaterial.uniforms;
		const w = floor.trailWindow;
		u.uWindow.value.set(w[0], w[1], w[2], w[3]);
		u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
		u.uNearFar.value.set(camera.near, camera.far);
		u.uDepth.value = sized.scene.depthTexture;
		renderer.setRenderTarget(trail);
		const attribute = this.dabs.geometry.getAttribute('iDab') as THREE.InstancedBufferAttribute;
		const all = floor.pending;
		for (let start = 0; start < all.length; start += DAB_BATCH * 3) {
			const batch = all.slice(start, start + DAB_BATCH * 3);
			(attribute.array as Float32Array).set(batch);
			attribute.clearUpdateRanges();
			attribute.addUpdateRange(0, batch.length);
			attribute.needsUpdate = true;
			this.dabs.geometry.instanceCount = batch.length / 3;
			renderer.render(this.dabs, this.flatCamera);
		}
		floor.pending.length = 0;
		floor.marked = true;
	}

	/** Tell the composite where the ground is and what lies on it (or that there is none). */
	private floorUniforms(
		floor: Floor | null,
		shadowWindow: number[] | null,
		camera: THREE.PerspectiveCamera,
		look: PaintLook,
		height: number
	) {
		const c = this.compositeMaterial.uniforms;
		const trail = floor ? this.trails.get(floor) : undefined;
		const on = !!floor && (!!shadowWindow || !!trail);
		c.uFloorOn.value = on ? 1 : 0;
		if (!floor || !on) return;
		c.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
		c.uEye.value.setFromMatrixPosition(camera.matrixWorld);
		c.uPixelAngle.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
		const b = floor.bounds;
		c.uFloorBounds.value.set(b.minX, b.minZ, b.maxX, b.maxZ);
		c.uShadowOn.value = shadowWindow ? 1 : 0;
		if (shadowWindow && this.shadow) {
			c.uShadow.value = this.shadow.sharp.texture;
			c.uShadowSoft.value = this.shadow.soft.texture;
			c.uShadowWindow.value.set(shadowWindow[0], shadowWindow[1], shadowWindow[2], shadowWindow[3]);
		}
		c.uTrailOn.value = trail ? 1 : 0;
		if (trail) {
			c.uTrail.value = trail.texture;
			const w = floor.trailWindow;
			c.uTrailWindow.value.set(w[0], w[1], w[2], w[3]);
		}
		c.uFloorAmounts.value.set(look.shadow, look.groundWash, look.trail, look.grassAmount);
		c.uTrailGaps.value = look.trailGaps;
		c.uShadowColor.value.set(...rgb(look.shadowColor));
		c.uDirt.value.set(...rgb(look.dirt));
		c.uGrass.value.set(...rgb(look.grass));
	}

	private pass(material: THREE.RawShaderMaterial) {
		this.quad.material = material;
		this.renderer.render(this.quad, this.flatCamera);
	}

	/** Gaussian blur of `source` into `out`, by way of `ping`. `spread` is in texels of the output. */
	private blur(source: THREE.Texture, ping: THREE.WebGLRenderTarget, out: THREE.WebGLRenderTarget, spread: number) {
		const u = this.blurMaterial.uniforms;
		u.uSource.value = source;
		u.uStep.value.set(spread / ping.width, 0);
		this.renderer.setRenderTarget(ping);
		this.pass(this.blurMaterial);
		u.uSource.value = ping.texture;
		u.uStep.value.set(0, spread / out.height);
		this.renderer.setRenderTarget(out);
		this.pass(this.blurMaterial);
	}

	private targets(width: number, height: number, dpr: number, look: PaintLook): Sized {
		let sized = this.sized;
		if (!sized || sized.width !== width || sized.height !== height) {
			this.disposeTargets();
			const options: THREE.RenderTargetOptions = {
				minFilter: THREE.LinearFilter,
				magFilter: THREE.LinearFilter,
				generateMipmaps: false,
				depthBuffer: false
			};
			const target = (w: number, h: number) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), options);
			const depthTexture = new THREE.DepthTexture(width, height);
			depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
			sized = this.sized = {
				width,
				height,
				dpr,
				paperKey: '',
				scene: new THREE.WebGLRenderTarget(width, height, { ...options, count: 2, depthBuffer: true, depthTexture }),
				paper: target(width, height),
				strokes: target(width, height),
				pigmentPing: target(width >> 1, height >> 1),
				pigmentBlur: target(width >> 1, height >> 1),
				strokesPing: target(width >> 2, height >> 2),
				strokesBlur: target(width >> 2, height >> 2)
			};
		}
		// The sheet only changes with its size or colour, so it is drawn once and kept.
		const paperKey = `${look.paper}/${dpr}`;
		if (sized.paperKey !== paperKey) {
			sized.paperKey = paperKey;
			sized.dpr = dpr;
			this.paperMaterial.uniforms.uDpr.value = dpr;
			this.paperMaterial.uniforms.uPaper.value.set(...rgb(look.paper));
			this.renderer.setRenderTarget(sized.paper);
			this.pass(this.paperMaterial);
		}
		return sized;
	}

	private disposeTargets() {
		const s = this.sized;
		if (!s) return;
		s.scene.depthTexture?.dispose();
		for (const t of [s.scene, s.paper, s.strokes, s.pigmentPing, s.pigmentBlur, s.strokesPing, s.strokesBlur]) {
			t.dispose();
		}
		this.sized = null;
	}
}
