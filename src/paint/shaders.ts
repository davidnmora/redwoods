// All GLSL for the watercolor renderer. Each export is one stage of the picture; painter.ts runs
// them in order. The technique is after Wild's tree (https://tree.by.wild.builders/): a plain 3D
// render is treated as data, and the picture is rebuilt from it as pigment on paper.

const HEADER = /* glsl */ `precision highp float;
`;

const NOISE = /* glsl */ `
float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}
float fbm(vec2 p) {
	float amplitude = 0.5, sum = 0.0;
	for (int i = 0; i < 4; i++) {
		sum += amplitude * vnoise(p);
		p = p * 2.03 + 17.1;
		amplitude *= 0.5;
	}
	return sum / 0.9375;
}
`;

// 0 clear .. 1 lost in the white, for a point seen from an eye. Three kinds of fog, all slow:
//   haze     things fade with distance
//   ceiling  a thick layer sitting on the tree tops, thinning quickly below it
//   sheets   thin wisps hanging at a few depths, so they pass between nearer and further trees
// Its own chunk so the composite can fog the ground, which is never a mesh.
const FOG = /* glsl */ `
uniform float uTime;
uniform vec4 uFog;        // haze per unit, ceiling amount, ceiling height, how far below it thins out
uniform vec2 uMist;       // scale, drift
uniform vec3 uSheets;     // depth (z) of the nearest sheet, spacing between sheets, amount
float fogFrom(vec3 world, vec3 eye) {
	float haze = 1.0 - exp(-distance(world, eye) * uFog.x);
	float t = uTime * uMist.y;
	float under = smoothstep(uFog.z - uFog.w, uFog.z, world.y);          // 0 well below .. 1 at the ceiling
	float lumpy = fbm(vec2(world.x + world.z * 0.5, world.z * 0.3) * uMist.x * 0.7 + vec2(t * 0.02, 0.0));
	float ceiling = uFog.y * smoothstep(0.0, 1.0, pow(under, 1.5) * (0.8 + 0.6 * lumpy));
	float sheets = 0.0;
	for (int i = 0; i < 3; i++) {
		float fi = float(i);
		float sheetZ = uSheets.x - fi * uSheets.y;
		float behind = smoothstep(sheetZ + 3.0, sheetZ - 3.0, world.z);    // only what stands behind the sheet
		vec2 q = vec2(world.x * 0.55, world.y * 1.5) * uMist.x + vec2(t * (0.03 + 0.012 * fi) + fi * 19.0, fi * 7.3 - t * 0.006);
		sheets += behind * smoothstep(0.42, 0.78, fbm(q)) * (0.55 + 0.45 * fi);
	}
	// thin low down, thicker as it nears the ceiling
	sheets *= uSheets.z * (0.2 + 0.8 * smoothstep(uFog.z - uFog.w * 3.0, uFog.z, world.y));
	return clamp(1.0 - (1.0 - haze) * (1.0 - ceiling) * (1.0 - clamp(sheets, 0.0, 0.9)), 0.0, 1.0);
}
`;

// Shared by the wash and the strokes (and the shadow), so all agree on light, wind and fog.
const WORLD = /* glsl */ `${FOG}
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform vec3 uSun;
uniform vec2 uWind;       // strength, sway per height squared
uniform vec3 uBends[6];   // limbs that are bending just now: tree x, limb number + 1, how far the tip is down

// How light a point is, 0 dark .. 1 light. A tree is lit as a column first and facet by facet
// second, so one whole side of it reads as "the light side".
float toneAt(vec3 fromAxis, vec3 n) {
	vec2 radial = normalize(fromAxis.xz + vec2(1e-4));
	float side = dot(radial, normalize(uSun.xz + vec2(1e-4)));
	return smoothstep(0.08, 0.92, 0.5 + 0.5 * clamp(0.75 * side + 0.45 * dot(n, uSun), -1.0, 1.0));
}

// A limb with a squirrel on it bows: nothing at the trunk, most at the tip. limb = which limb a
// vertex rides on (number + 1, 0 = none) and how far out along it.
float bendOf(vec2 limb) {
	if (limb.x < 0.5) return 0.0;
	float down = 0.0;
	for (int i = 0; i < 6; i++) {
		vec3 b = uBends[i];
		if (abs(b.x - modelMatrix[3].x) < 0.02 && abs(b.y - limb.x) < 0.5) down += b.z;
	}
	return down * limb.y * limb.y;
}

// A tall thing is a stick in the ground: pushed by the wind it bends more the higher up you go.
vec3 sway(vec3 p) {
	float phase = modelMatrix[3].x * 0.13 + modelMatrix[3].z * 0.07;
	vec2 push = vec2(sin(uTime * 0.6 + phase), cos(uTime * 0.43 + phase * 1.7)) * 0.7
		+ vec2(sin(uTime * 1.7 + phase * 3.1), cos(uTime * 1.31 + phase)) * 0.3;
	p.xz += push * uWind.x * uWind.y * p.y * p.y;
	return p;
}

float fogAt(vec3 world) {
#ifdef CLEAR
	return 0.0; // the hero of the picture is never lost in the mist
#endif
	return fogFrom(world, cameraPosition);
}
`;

// --- full-screen triangle ----------------------------------------------------
export const fullscreenVS = /* glsl */ `${HEADER}
in vec3 position;
out vec2 vUV;
void main() {
	vUV = position.xy * 0.5 + 0.5;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// --- paper: cold-pressed grain, drawn once per size ------------------------------
// rgb = the lit sheet, a = grain height (pigment settles in the hollows).
export const paperFS = /* glsl */ `${HEADER}${NOISE}
uniform float uDpr;
uniform vec3 uPaper;
out vec4 outColor;
float height(vec2 p) {
	return 0.5 * vnoise(p * 0.46) + 0.3 * vnoise(p * 0.97 + 31.0) + 0.2 * fbm(p * 0.13 + 7.0);
}
void main() {
	vec2 p = gl_FragCoord.xy / uDpr;
	float h = height(p);
	float slope = (h - height(p + vec2(1.1, 0.0))) + (height(p + vec2(0.0, 1.1)) - h);
	float blotch = fbm(p * 0.0035 + 2.0) - 0.5;
	outColor = vec4(uPaper * (1.0 + slope * 0.12 + blotch * 0.03), h);
}
`;

// --- wash: the meshes, into two targets at once ------------------------------------
// target 0 (pigment): rgb = colour, a = 1 where anything is painted
// target 1 (aux): r = thing id, g = fog, b = 1 for things the mist must never hide, a = 1
export const washVS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 position;
in vec3 normal;
in vec3 light;
in vec3 dark;
in float id;
in vec2 limb;
out vec3 vWorld;
flat out vec3 vColor;
flat out vec2 vIdTone;
void main() {
	vec4 world = modelMatrix * vec4(sway(position), 1.0);
	world.y -= bendOf(limb);
	vec3 n = normalize(mat3(modelMatrix) * normal);
	float tone = toneAt(world.xyz - modelMatrix[3].xyz, n);
	vWorld = world.xyz;
	vColor = mix(dark, light, tone);
	vIdTone = vec2(id, tone);
	gl_Position = projectionMatrix * viewMatrix * world;
#ifdef CLEAR
	// ...nor behind a spray of needles: it is drawn as if a few steps nearer than it is.
	gl_Position.z -= 0.006 * gl_Position.w;
#endif
}
`;
export const washFS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 vWorld;
flat in vec3 vColor;
flat in vec2 vIdTone;
layout(location = 0) out vec4 outPigment;
layout(location = 1) out vec4 outAux;
void main() {
	outPigment = vec4(vColor, 1.0);
#ifdef CLEAR
	outAux = vec4(vIdTone.x, 0.0, 1.0, 1.0);
#else
	outAux = vec4(vIdTone.x, fogAt(vWorld), 0.0, 1.0);
#endif
}
`;

// Wipes the strokes off wherever a thing that stands clear is, so nothing is painted over it.
export const eraseFS = /* glsl */ `${HEADER}
out vec4 outColor;
void main() {
	outColor = vec4(0.0);
}
`;

// --- shadow: every wash mesh flattened onto the ground along the sun's rays --------------
// Drawn into a texture that covers a window of the ground (x, z), with MAX blending:
// r = shadow of the low parts (trunks), g = "feet" (only the lowest parts of things, for the faint
// wash round their foot), b = shadow of the high parts (crowns, limbs). High up, the sun's own
// width smears a shadow over metres, so b is only ever read from the wide blur.
// The sun is taken as higher than it is (uShadowLength shortens the reach along the ground):
// a true shadow of a 60-unit tree would run off the page.
export const shadowVS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 position;
in vec2 limb;
uniform vec4 uWindow;          // min x, min z, size x, size z of the ground it covers
uniform float uShadowLength;
out float vHeight;
void main() {
	vec4 world = modelMatrix * vec4(sway(position), 1.0);
	world.y -= bendOf(limb);
	vec3 sun = vec3(uSun.x * uShadowLength, uSun.y, uSun.z * uShadowLength);
	vec2 onGround = world.xz - sun.xz * (max(world.y, 0.0) / sun.y);
	vHeight = world.y;
	gl_Position = vec4((onGround - uWindow.xy) / uWindow.zw * 2.0 - 1.0, 0.0, 1.0);
}
`;
export const shadowFS = /* glsl */ `${HEADER}
in float vHeight;
out vec4 outColor;
void main() {
	float high = smoothstep(8.0, 24.0, vHeight);
	float feet = 1.0 - smoothstep(1.0, 6.0, vHeight);
	// (light leaks through a crown: its shadow is lighter than a trunk's)
	outColor = vec4(1.0 - high, feet, high * 0.65, 1.0);
}
`;

// --- trail: soft dabs pressed into a texture anchored to the ground ----------------------
// r = the mark itself, g = a wider halo round it (where the green is flicked). MAX blending, so
// passing over the same ground again does not darken it. A dab whose ground point is hidden
// behind something on screen (a trunk) is dropped: the pointer was on the tree, not the ground.
export const dabVS = /* glsl */ `${HEADER}
in vec3 position;          // the quad's corner, -1..1
in vec3 iDab;              // x, z, radius
uniform vec4 uWindow;      // min x, min z, size x, size z of the ground the texture covers
uniform mat4 uViewProj;
uniform vec2 uNearFar;
uniform sampler2D uDepth;
uniform float uHalo;       // halo radius / mark radius
out vec2 vUV;
float linearDepth(float d) {
	float z = d * 2.0 - 1.0;
	return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
}
void main() {
	vec4 clip = uViewProj * vec4(iDab.x, 0.0, iDab.y, 1.0);
	vec3 ndc = clip.xyz / clip.w;
	float onScreen = step(abs(ndc.x), 1.0) * step(abs(ndc.y), 1.0);
	float scene = linearDepth(texture(uDepth, ndc.xy * 0.5 + 0.5).r);
	float visible = 1.0 - onScreen * step(scene + 0.3, clip.w);
	vec2 centre = (iDab.xy - uWindow.xy) / uWindow.zw * 2.0 - 1.0;
	vec2 reach = iDab.z * uHalo / uWindow.zw * 2.0;
	vUV = position.xy;
	gl_Position = vec4(centre + position.xy * reach, 0.0, 1.0) * visible + vec4(2.0, 2.0, 2.0, 1.0) * (1.0 - visible);
}
`;
export const dabFS = /* glsl */ `${HEADER}
in vec2 vUV;
uniform float uHalo;
out vec4 outColor;
void main() {
	float d = length(vUV);
	float mark = 1.0 - smoothstep(0.5 / uHalo, 1.0 / uHalo, d);
	float halo = 1.0 - smoothstep(0.15, 1.0, d);
	outColor = vec4(mark, halo, 0.0, 1.0);
}
`;

// --- strokes: one quad per anchor point, aimed along its tangent on screen -----------
// An anchor hidden behind nearer things collapses to nothing, so strokes are never cut in half.
export const strokeVS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 position;        // the quad's corner, -1..1
in vec3 iPosition;
in vec3 iTangent;
in vec3 iNormal;
in vec2 iSize;
in vec2 iRandom;
in vec3 iLight;
in vec3 iDark;
in vec2 iStyle;          // alpha, looseness
in vec2 iLimb;
uniform vec2 uViewport;
uniform vec2 uNearFar;
uniform sampler2D uDepth;
out vec2 vUV;
out float vAspect;
out float vSeed;
out vec4 vColor;
out float vBend;
out float vLoose;

float linearDepth(float d) {
	float z = d * 2.0 - 1.0;
	return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
}

void main() {
	mat4 viewProj = projectionMatrix * viewMatrix;
	vec3 n = normalize(mat3(modelMatrix) * iNormal);
	vec3 t = normalize(mat3(modelMatrix) * iTangent);
	vec3 anchor = (modelMatrix * vec4(sway(iPosition), 1.0)).xyz;
	anchor.y -= bendOf(iLimb);
	vec3 lifted = anchor + n * 0.03 * iSize.x;
	vec4 centre = viewProj * vec4(lifted, 1.0);
	vec3 ndc = centre.xyz / centre.w;

	float scene = linearDepth(texture(uDepth, ndc.xy * 0.5 + 0.5).r);
	float self = linearDepth(ndc.z * 0.5 + 0.5);
	float visible = step(self, scene + 0.15 + 0.004 * self) * step(-1.0, ndc.z) * step(ndc.z, 1.0);
#ifdef CLEAR
	visible = step(-1.0, ndc.z) * step(ndc.z, 1.0);
#endif

	float tone = toneAt(anchor - modelMatrix[3].xyz, n) + (iRandom.y - 0.5) * 0.3;
	vec3 color = mix(iDark, iLight, clamp(tone, 0.0, 1.0));
	float alpha = iStyle.x * mix(1.0, 0.7, smoothstep(0.45, 1.0, tone));
	alpha *= 1.0 - fogAt(anchor);

	vec2 pixel = uViewport * 0.5;
	float focal = projectionMatrix[1][1];
	vec4 ahead = viewProj * vec4(lifted + t * iSize.x * 0.5, 1.0);
	vec2 along = (ahead.xy / ahead.w - ndc.xy) * pixel;
	float perPixel = iSize.x * 0.5 * pixel.y * focal / centre.w;
	float halfLength = max(length(along), perPixel * 0.5);
	float halfWidth = iSize.y / iSize.x * perPixel;
	vec2 direction = length(along) > 1e-3 ? normalize(along) : vec2(1.0, 0.0);
	vec2 offset = direction * position.x * halfLength + vec2(-direction.y, direction.x) * position.y * halfWidth;

	vUV = position.xy;
	vAspect = halfLength / max(halfWidth, 1e-3);
	vSeed = iRandom.x;
	vLoose = iStyle.y;
	vBend = (fract(iRandom.x * 7.13) - 0.5) * mix(0.4, 1.5, iStyle.y);
	vColor = vec4(color, alpha);
	gl_Position = vec4(ndc.xy + offset / pixel, 0.0, 1.0) * visible + vec4(2.0, 2.0, 2.0, 1.0) * (1.0 - visible);
}
`;
export const strokeFS = /* glsl */ `${HEADER}${NOISE}
in vec2 vUV;
in float vAspect;
in float vSeed;
in vec4 vColor;
in float vBend;
in float vLoose;
out vec4 outColor;
void main() {
	float x = vUV.x;
	float shape = fract(vSeed * 13.7);
	// A stroke is seldom straight: it bows one way or the other.
	float y = vUV.y * 1.3 + vBend * (x * x - 0.35);
	// The brush lands full and lifts off thin, with an unsteady, lumpy edge.
	float halfWidth = 0.9 - mix(0.12, 0.6, shape) * smoothstep(-0.3, 1.0, x);
	halfWidth += (vnoise(vec2(x * 2.6 + vSeed * 37.0, vSeed * 11.0)) - 0.5) * 0.3;
	halfWidth += (vnoise(vec2(x * 1.1 + vSeed * 91.0, vSeed * 5.0)) - 0.5) * 0.5 * vLoose;
	float cap = max(abs(x) * vAspect - (vAspect - 1.0), 0.0);
	halfWidth *= sqrt(max(1.0 - cap * cap, 0.0));
	float d = abs(y) - halfWidth;
	float alpha = 1.0 - smoothstep(-fwidth(d) * 1.5, 0.0, d);
	// Paint runs out and floods back along the stroke.
	alpha *= 1.0 - vLoose * 0.5 * smoothstep(0.35, 0.75, vnoise(vec2(x * 1.6 + vSeed * 17.0, vSeed * 3.0)));
	// Dry bristles towards the tail.
	float bristle = vnoise(vec2(y * 7.0 + vSeed * 53.0, x * 1.2));
	alpha *= 1.0 - smoothstep(0.3, 1.0, x) * step(0.62, bristle) * 0.85;
	// Pigment gathers at the rim of a stroke as it dries.
	float rim = smoothstep(-0.35, 0.0, d);
	vec3 color = vColor.rgb * (1.0 - 0.09 * rim);
	alpha *= vColor.a;
	outColor = vec4(color * alpha, alpha);
}
`;

// --- blur: separable gaussian, 9 taps ----------------------------------------------
export const blurFS = /* glsl */ `${HEADER}
in vec2 vUV;
uniform sampler2D uSource;
uniform vec2 uStep;
out vec4 outColor;
void main() {
	vec4 sum = texture(uSource, vUV) * 0.2270270;
	sum += (texture(uSource, vUV + uStep * 1.3846154) + texture(uSource, vUV - uStep * 1.3846154)) * 0.3162162;
	sum += (texture(uSource, vUV + uStep * 3.2307692) + texture(uSource, vUV - uStep * 3.2307692)) * 0.0702703;
	outColor = sum;
}
`;

// --- the floor: the ground at y = 0, painted straight onto the sheet ------------------------
// There is no ground mesh: every pixel's ray is followed down to y = 0 and the ground there is
// looked up in two ground-space textures (shadow, trail). Anything painted stands above the
// ground, so it is always nearer along the ray: the ground only shows where nothing is painted.
// Everything here is a multiplier on the paper, 1 = untouched.
const FLOOR = /* glsl */ `
uniform float uFloorOn;
uniform mat4 uInvViewProj;
uniform vec3 uEye;
uniform float uPixelAngle;      // the angle one device pixel spans, for how much ground it covers
uniform vec4 uFloorBounds;      // min x, min z, max x, max z: the floor fades out before these
uniform sampler2D uShadow;      // r low shadow, g feet, b high shadow
uniform sampler2D uShadowSoft;  // the same, blurred wide (at a quarter the size)
uniform vec4 uShadowWindow;     // min x, min z, size x, size z
uniform float uShadowOn;
uniform sampler2D uTrail;       // r mark, g halo
uniform vec4 uTrailWindow;
uniform float uTrailOn;
uniform vec4 uFloorAmounts;     // shadow, ground wash, trail, grass
uniform float uTrailGaps;
uniform vec3 uShadowColor;
uniform vec3 uDirt;
uniform vec3 uGrass;

vec2 windowUV(vec2 p, vec4 w) { return (p - w.xy) / w.zw; }
float insideUV(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }

// Bits of green flicked about: at most one per cell, its place, size, length and turn from the
// cell's hash, so they are fixed to the ground. Mostly specks, now and then a short dab.
float specks(vec2 p, float amount) {
	vec2 cell = floor(p);
	float best = 0.0;
	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec2 c = cell + vec2(float(i), float(j));
			if (hash21(c) > amount) continue;
			vec2 at = c + 0.5 + (vec2(hash21(c + 7.1), hash21(c + 3.3)) - 0.5) * 0.9;
			float angle = hash21(c + 1.7) * 6.2832;
			vec2 axis = vec2(cos(angle), sin(angle));
			vec2 d = p - at;
			float stretch = mix(0.09, 0.5, pow(hash21(c + 9.2), 3.0));
			float wide = mix(0.06, 0.16, hash21(c + 5.5));
			float u = dot(d, axis) / stretch;
			float v = dot(d, vec2(-axis.y, axis.x)) / wide;
			float r = u * u + v * v + (vnoise(p * 9.0 + c) - 0.5) * 0.7;
			best = max(best, (1.0 - smoothstep(0.45, 1.0, r)) * mix(0.55, 1.0, hash21(c + 2.9)));
		}
	}
	return best;
}

vec3 floorTint(vec2 uv, float mask, float grain, float mottle, float veil) {
	vec3 tint = vec3(1.0);
	float open = 1.0 - mask;
	if (open < 0.002) return tint;
	vec4 far = uInvViewProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
	vec3 dir = far.xyz / far.w - uEye;
	if (dir.y > -1e-5) return tint;           // at or above the horizon
	float t = -uEye.y / dir.y;
	if (t > 1.0) return tint;                  // beyond the far plane
	vec3 g = uEye + dir * t;
	vec2 p = g.xz;
	vec4 b = uFloorBounds;
	float edge = min(min(p.x - b.x, b.z - p.x), min(p.y - b.y, b.w - p.y));
	float keep = smoothstep(0.0, 10.0, edge) * open * (1.0 - veil);
	if (keep < 0.002) return tint;
	keep *= 1.0 - fogFrom(g, uEye);
	// How much ground one pixel covers (more where the view grazes it): detail finer than that
	// fades out instead of sparkling.
	float away = length(dir) * t;
	float graze = max(-dir.y / length(dir), 0.02);
	float footprint = away * uPixelAngle / sqrt(graze);

	// The shadow: one soft pool, slightly darker at its edge, ragged where noise fixed to the
	// ground eats into it.
	if (uShadowOn > 0.5) {
		// Seen at a graze, a metre of ground is a pixel or two high and any edge looks cut: the
		// shadow is also softened along the line of sight, by a few pixels' worth of ground.
		vec2 deep = normalize(dir.xz + vec2(1e-5)) * min(away * uPixelAngle / graze, 2.0) * 2.5;
		vec4 sharp = vec4(0.0);
		vec4 soft = vec4(0.0);
		for (int k = -2; k <= 2; k++) {
			vec2 su = windowUV(p + deep * float(k), uShadowWindow);
			float inside = insideUV(su);
			float w = k == 0 ? 0.28 : abs(k) == 1 ? 0.22 : 0.14;
			sharp += texture(uShadow, su) * inside * w;
			soft += texture(uShadowSoft, su) * inside * w;
		}
		float ragged = (fbm(p * 0.55 + 3.0) - 0.5) * 0.26;
		// (the feet, blurred wide, pool a little shade right round the foot of each thing too)
		float low = max(mix(sharp.r, soft.r, 0.45), soft.g * 0.75);
		float pool = smoothstep(0.14, 0.5, max(low, soft.b) + ragged);
		float rim = smoothstep(0.14, 0.5, low + ragged) * smoothstep(0.8, 0.3, soft.r);
		vec3 shade = uShadowColor * (1.0 - 0.15 * rim - 0.12 * mottle);
		float amount = pool * uFloorAmounts.x * (0.55 + 0.45 * grain) * mix(0.6, 1.0, max(soft.r, soft.b));
		tint *= mix(vec3(1.0), shade, clamp(amount * keep, 0.0, 1.0));
		// A faint warm wash round the feet of things.
		float feet = smoothstep(0.0, 0.7, soft.g + (fbm(p * 0.4 + 9.0) - 0.5) * 0.3 * soft.g);
		vec3 duff = mix(vec3(1.0), uDirt, 0.5);
		tint *= mix(vec3(1.0), duff, clamp(feet * uFloorAmounts.y * (0.6 + 0.4 * grain) * keep, 0.0, 1.0));
	}

	// Marks dragged through the duff: an uneven earth wash with no outline of any kind, and a
	// little green flicked in and beside it.
	if (uTrailOn > 0.5) {
		vec2 tu = windowUV(p, uTrailWindow);
		vec2 trail = texture(uTrail, tu).rg * insideUV(tu);
		if (trail.g > 0.003) {
			float detail = 1.0 - smoothstep(0.05, 0.25, footprint);
			float wet = smoothstep(0.0, 0.15, trail.r);
			// It swells and thins slowly along its length, and its edge is eaten into.
			float ragged = trail.r + (fbm(p * 0.8 + 5.0) - 0.5) * 0.6 * wet;
			ragged += (fbm(p * 2.6) - 0.5) * 0.7 * wet + (vnoise(p * 10.0) - 0.5) * 0.3 * wet * detail;
			// Thin in places, pooled in others.
			float load = 0.2 + 1.1 * fbm(p * 1.1 + 13.0);
			float mark = smoothstep(0.3, 0.5, ragged) * load;
			// Dry-brushed: many tiny skips where the paper shows through, from noise fixed to the
			// ground at a scale well under the mark's width. Where a pixel covers more ground than
			// a skip, they are taken as their average, so they never crawl.
			float skips = 0.6 * vnoise(p * 11.0 + 21.0) + 0.4 * vnoise(p * 27.0 + 4.0);
			float threshold = 0.74 - 0.3 * uTrailGaps;
			float cut = smoothstep(threshold, threshold + 0.07, skips) * step(0.001, uTrailGaps);
			cut = mix(0.3 * uTrailGaps, cut, 1.0 - smoothstep(0.02, 0.06, footprint));
			mark *= 1.0 - 0.9 * cut;
			float earth = fbm(p * 0.6 + 31.0);
			vec3 dirt = mix(uDirt, uDirt * vec3(0.78, 0.7, 0.64), smoothstep(0.3, 0.75, earth));
			dirt *= 1.0 - 0.2 * smoothstep(0.8, 1.2, mark);
			float strength = uFloorAmounts.z * (0.6 + 0.4 * grain) * keep;
			tint *= mix(vec3(1.0), dirt, clamp(mark * strength, 0.0, 1.0));
			float near = smoothstep(0.03, 0.5, trail.g);
			float green = specks(p * 2.6, uFloorAmounts.w * 0.6) * near * mix(0.35, 1.0, detail);
			vec3 grass = uGrass * mix(vec3(1.0), vec3(0.8, 0.96, 0.72), hash21(floor(p * 2.6) + 4.0));
			tint *= mix(vec3(1.0), grass, clamp(green * min(1.0, strength * 1.8), 0.0, 1.0));
		}
	}
	return tint;
}
`;

// --- composite: everything onto the sheet -----------------------------------------
export const compositeFS = /* glsl */ `${HEADER}${NOISE}${FOG}${FLOOR}
in vec2 vUV;
uniform sampler2D uPaperTex;
uniform sampler2D uPigment;       // rgb colour (premultiplied by a), a mask
uniform sampler2D uPigmentBlur;
uniform sampler2D uAux;           // r id, g fog, b clear-of-mist, a mask
uniform sampler2D uStrokes;
uniform sampler2D uStrokesBlur;
uniform vec2 uResolution;         // device pixels of this view
uniform vec2 uOrigin;             // this view's corner on the canvas, device pixels
uniform float uDpr;
uniform float uGrain;
uniform float uWash;
uniform float uFlat;
uniform float uBleed;
uniform float uStrokeAmount;
uniform float uStray;
uniform float uPooling;
uniform float uWobble;
uniform float uOutline;
uniform float uInnerLines;
uniform vec3 uPencil;
uniform vec4 uVeil;               // amount, screen height it starts at, softness, time
out vec4 outColor;

void main() {
	vec2 css = (gl_FragCoord.xy - uOrigin) / uDpr;
	vec2 px = uDpr / uResolution;        // one css pixel, in uv

	vec4 sheet = texture(uPaperTex, vUV);
	float grain = mix(0.5, sheet.a, uGrain);
	vec3 color = sheet.rgb;

	// A hand is never steady: every lookup into the picture is nudged by slow noise.
	vec2 wobble = vec2(fbm(css * 0.011 + 3.1), fbm(css * 0.011 + 9.7)) - 0.5;
	wobble = wobble * 9.0 + (vec2(fbm(css * 0.07 + 1.3), fbm(css * 0.07 + 5.9)) - 0.5) * 2.4;
	wobble *= uWobble;
	vec2 uv = vUV + wobble * px;

	vec4 data = texture(uPigment, uv);
	vec4 soft = texture(uPigmentBlur, uv);
	vec4 aux = texture(uAux, uv);
	vec4 strokes = texture(uStrokes, uv);
	vec4 bleed = texture(uStrokesBlur, uv);
	vec3 bleedColor = bleed.rgb / max(bleed.a, 1e-3);
	vec3 strokeColor = strokes.rgb / max(strokes.a, 1e-3);
	// Where no mesh lies under a stroke, the stroke is all the pigment there is.
	vec3 under = mix(bleedColor, strokeColor, step(0.02, strokes.a));
	vec3 base = mix(under, data.rgb / max(data.a, 1e-3), clamp(data.a * 4.0, 0.0, 1.0));
	vec3 softColor = mix(under, soft.rgb / max(soft.a, 1e-3), clamp(soft.a * 4.0, 0.0, 1.0));

	// The wash
	float mask = smoothstep(0.3, 0.66, mix(data.a, soft.a, 0.42));
	vec3 wet = mix(base, bleedColor, uBleed * bleed.a);
	wet *= 1.0 - 0.22 * (fbm(css * 0.045 + 11.0) - 0.5);
	vec3 flatWash = mix(softColor, bleedColor, 0.4 * bleed.a);
	vec3 pigment = mix(wet, flatWash, uFlat);

	// Crisp strokes over the wash, allowed to stray a little past its edge
	float over = strokes.a * uStrokeAmount;
	pigment = mix(pigment, strokeColor, over * 0.88);
	float density = max(mask, over * mix(smoothstep(0.25, 0.5, soft.a), 1.0, uStray));

	// Paint pools at the edge of a wash and in the hollows of the paper.
	float pooled = smoothstep(0.98, 0.55, soft.a) * mask;
	pigment *= 1.0 - uPooling * pooled;
	float mottle = fbm(css * 0.022 + 40.0) - 0.5;
	pigment *= 1.0 - 0.10 * mottle * (0.5 + 0.5 * uFlat);
	density *= 0.86 + 0.24 * grain + 0.1 * mottle;
	// Fog is bare paper: the further into it a thing stands, the less pigment it gets.
	density *= 1.0 - aux.g * aux.a;
	// The veil: mist between us and the picture, thickest towards the top of the sheet, in slow
	// billows that drift across.
	vec2 vp = vec2(vUV.x * uResolution.x / uResolution.y, vUV.y);
	float billow = fbm(vp * 2.2 + vec2(uVeil.w * 0.02, -uVeil.w * 0.004));
	float wisps = fbm(vp * vec2(5.0, 9.0) + vec2(-uVeil.w * 0.03, 3.0));
	float rise = smoothstep(uVeil.y - uVeil.z, uVeil.y + uVeil.z, vUV.y + (billow - 0.5) * 0.5);
	float veil = clamp(uVeil.x * (rise * (0.75 + 0.5 * billow) + 0.35 * smoothstep(0.45, 0.8, wisps) * billow), 0.0, 1.0);
	veil *= 1.0 - aux.b * aux.a;
	density *= 1.0 - veil;
	// The ground: under everything, so only where nothing is painted (and never in the mask the
	// pencil follows, so it has no outline and no horizon).
	if (uFloorOn > 0.5) color *= mix(vec3(1.0), floorTint(uv, mask, grain, mottle, veil), uWash);
	// (whatever stands clear keeps its full strength when the rest of the picture is quietened)
	color *= mix(vec3(1.0), pigment, clamp(density, 0.0, 1.0) * mix(uWash, 1.0, aux.b * aux.a));

	// The pencil. Drawn slightly off-register from the paint, pressing harder in places.
	vec2 drift = vec2(fbm(css * 0.008 + 21.0), fbm(css * 0.008 + 27.0)) - 0.5;
	vec2 lineUV = vUV + (drift * 11.0 * uWobble + vec2(1.5, -1.0)) * px;
	// The outline runs where a softened silhouette crosses one half: distance to it, in css pixels.
	float level = texture(uPigmentBlur, lineUV).a;
	vec2 slope = vec2(
		texture(uPigmentBlur, lineUV + vec2(px.x * 1.5, 0.0)).a - texture(uPigmentBlur, lineUV - vec2(px.x * 1.5, 0.0)).a,
		texture(uPigmentBlur, lineUV + vec2(0.0, px.y * 1.5)).a - texture(uPigmentBlur, lineUV - vec2(0.0, px.y * 1.5)).a
	) / 3.0;
	float steepness = length(slope);
	float distanceToLine = abs(level - 0.5) / max(steepness, 1e-4);
	float line = (1.0 - smoothstep(0.3, 1.5, distanceToLine)) * smoothstep(0.012, 0.035, steepness);
	// Inner lines: where one painted thing passes in front of another.
	vec4 here = texture(uAux, lineUV);
	vec2 e = px * 0.9;
	vec4 east = texture(uAux, lineUV + vec2(e.x, 0.0));
	vec4 west = texture(uAux, lineUV - vec2(e.x, 0.0));
	vec4 north = texture(uAux, lineUV + vec2(0.0, e.y));
	vec4 south = texture(uAux, lineUV - vec2(0.0, e.y));
	float change = max(max(abs(east.r - west.r), abs(north.r - south.r)), 0.0);
	float inside = min(min(east.a, west.a), min(north.a, south.a));
	float inner = smoothstep(0.03, 0.09, change) * inside * uInnerLines;
	float pressure = 0.15 + 1.1 * fbm(css * 0.017 + 50.0);
	line = max(line, inner * (0.5 + 0.5 * fbm(css * 0.05 + 70.0)));
	line *= clamp(pressure, 0.0, 1.0) * (0.45 + 0.75 * grain) * (1.0 - 0.85 * here.g * here.a) * (1.0 - veil);
	color = mix(color, uPencil, clamp(line, 0.0, 1.0) * uOutline * 0.85 * (1.0 - 0.3 * mask));

	outColor = vec4(color, 1.0);
}
`;
