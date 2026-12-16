import * as THREE from "three";
import { createSculptedBrainGeometry } from "./brain-anatomy";
import { brainCerebellumPoint, brainCorticalPoint, brainStemPoint } from "./layout";
import { NoteNode, PerformanceMode, VaultGraph, ViewMode, VisualLensMode } from "./types";

// Only decorative layers sample the largest folders. All notes remain interactive.
const MAX_GLOW_FOLDERS = 96;
const MAX_RENDERED_EDGES = 14000;
const MAX_BG_EDGES_PER_NODE = 55;
const EDGE_SUBDIVISIONS = 3;
const PULSE_COUNT = 260;
const CASCADE_PULSE_COUNT = 80;
const MAX_L1_EDGES = 180;
const MAX_L2_EDGES = 80;
const MAX_ACTIVE_CURVES = MAX_L1_EDGES + MAX_L2_EDGES + 64;
const ACTIVE_CURVE_SEGS = 6;
const MAX_ROUTE_HOPS = 128;
const ROUTE_CURVE_SEGS = 10;
const CORE_POS: [number, number, number] = [-0.04, -0.05, 0.0];

const BG_STAR_VERT = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;

attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;

varying vec3 vColor;
varying float vAlpha;

void main() {
	float twinkle = 0.65 + 0.35 * sin(uTime * 1.4 + aPhase * 43.0);
	vColor = aColor;
	vAlpha = twinkle * 0.78;
	vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
	float dist = max(1.0, -mvPos.z);
	gl_PointSize = clamp((aSize * uPixelRatio * 26.0) / dist, 1.2, 7.5);
	gl_Position = projectionMatrix * mvPos;
}
`;

const BG_STAR_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
	vec2 uv = gl_PointCoord - vec2(0.5);
	float d = length(uv) * 2.0;
	if (d > 1.0) discard;
	float core = exp(-d * d * 7.0);
	float crossFlare = exp(-abs(uv.x) * 18.0) * exp(-abs(uv.y) * 4.5) * 0.35
		+ exp(-abs(uv.y) * 18.0) * exp(-abs(uv.x) * 4.5) * 0.35;
	float a = clamp(core + crossFlare, 0.0, 1.0) * vAlpha;
	gl_FragColor = vec4(vColor * (1.15 + core * 0.45), a);
}
`;

const STAR_VERT = /* glsl */ `
uniform float uMorph;
uniform float uTime;
uniform float uTimeProgress;
uniform float uPixelRatio;
uniform float uHasFilter;
uniform float uIsolatedFolder;
uniform float uHoveredFolder;
uniform float uNodeScale;

attribute vec3 aUniversePos;
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;
attribute float aBirth;
attribute float aHighlight;
attribute float aFolderId;

varying vec3 vColor;
varying float vAlpha;
varying float vBoost;
varying float vLayer; // 0 = normal, 1 = Layer 2 (magenta), 2 = Layer 1 (cyan), 3 = Layer 0 (white), 4 = Route (gold)
varying float vStarFlare;

void main() {
	float m = uMorph;
	vec3 pos = mix(position, aUniversePos, m);
	pos.y += sin(uTime * 0.75 + aPhase * 6.2831) * 0.0075;

	if (uIsolatedFolder > -0.5 && abs(aFolderId - uIsolatedFolder) > 0.5) {
		vAlpha = 0.0;
		vColor = aColor;
		vBoost = 0.0;
		vLayer = 0.0;
		vStarFlare = 0.0;
		gl_PointSize = 0.0;
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		return;
	}

	float age = uTimeProgress - aBirth;
	float born = step(0.0, age);
	float birthFlash = exp(-max(0.0, age) * 28.0) * born * step(uTimeProgress, 0.999);

	float alpha = 1.0;
	float sizeMult = 1.0;
	float boost = 0.0;
	float layer = 0.0;
	vec3 finalColor = aColor;

	// Boost vividness slightly so jewel dots pop against the dark cosmos
	float luma = dot(finalColor, vec3(0.299, 0.587, 0.114));
	finalColor = clamp(mix(vec3(luma), finalColor, 1.18) * 1.08, 0.0, 1.0);

	if (uHasFilter > 0.5) {
		if (aHighlight > 3.5) {
			alpha = 1.0;
			sizeMult = 2.85;
			boost = 1.45;
			layer = 4.0;
			finalColor = vec3(1.0, 0.85, 0.24);
		} else if (aHighlight > 2.8) {
			alpha = 1.0;
			sizeMult = 2.6;
			boost = 1.3;
			layer = 3.0;
			finalColor = vec3(1.0, 1.0, 1.0);
		} else if (aHighlight > 1.9) {
			alpha = 1.0;
			sizeMult = 1.95;
			boost = 0.75;
			layer = 2.0;
			finalColor = vec3(0.08, 0.97, 1.0);
		} else if (aHighlight > 1.35) {
			alpha = 0.96;
			sizeMult = 1.5;
			boost = 0.42;
			layer = 1.0;
			finalColor = vec3(1.0, 0.24, 0.86);
		} else if (aHighlight > 0.8) {
			alpha = 0.98;
			sizeMult = 1.72;
			boost = 0.65;
			layer = 1.0;
			finalColor = aColor;
		} else {
			alpha = 0.12;
			sizeMult = 0.68;
		}
	} else if (uHoveredFolder > -0.5) {
		// fMRI-style zone spotlight: highlight ONLY the hovered colored zone crisply without ring clutter!
		if (abs(aFolderId - uHoveredFolder) < 0.5) {
			alpha = 1.0;
			sizeMult = 1.22;
			boost = 0.34;
			layer = 0.0;
		} else {
			alpha = 0.11;
			sizeMult = 0.70;
		}
	} else if (aHighlight > 3.5) {
		sizeMult = 2.65;
		boost = 1.35;
		layer = 4.0;
		finalColor = vec3(1.0, 0.85, 0.24);
	} else if (aHighlight > 2.8) {
		sizeMult = 2.35;
		boost = 1.1;
		layer = 3.0;
		finalColor = vec3(1.0, 1.0, 1.0);
	} else if (aHighlight > 1.9) {
		sizeMult = 1.65;
		boost = 0.55;
		layer = 2.0;
		finalColor = vec3(0.08, 0.97, 1.0);
	}

	float twinkle = 0.90 + 0.10 * sin(uTime * 2.4 + aPhase * 31.4159);
	float isHub = smoothstep(8.2, 12.2, aSize);
	vColor = finalColor;
	vAlpha = born * alpha * twinkle;
	vBoost = clamp(boost + birthFlash * 1.35 + isHub * 0.28, 0.0, 1.6);
	vLayer = layer;
	vStarFlare = clamp(isHub * 0.85 + step(1.5, layer) * 0.9 + birthFlash, 0.0, 1.2);

	vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
	float dist = max(0.6, -mvPos.z);
	gl_PointSize = clamp((aSize * uNodeScale * sizeMult * (1.0 + birthFlash * 1.2) * uPixelRatio * 5.2) / dist, 2.8, 56.0);
	gl_Position = projectionMatrix * mvPos;
}
`;

const STAR_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vBoost;
varying float vLayer;
varying float vStarFlare;

void main() {
	if (vAlpha < 0.01) discard;
	vec2 uv = gl_PointCoord - vec2(0.5);
	float d = length(uv) * 2.0;
	if (d > 1.0) discard;

	// Crisp jewel disc + balanced core (avoids white washout in dense 3k+ clusters)
	float disc = 1.0 - smoothstep(0.36, 0.52, d);
	float centerSpot = 1.0 - smoothstep(0.0, 0.26, d);
	float halo = exp(-d * d * 6.4) * (0.24 + vBoost * 0.14);
	// Crisp 4-point celestial star diffraction glint on hubs & active neurons
	float spikeH = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 4.5);
	float spikeV = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 4.5);
	float starCross = (spikeH + spikeV) * vStarFlare * 0.55;
	// Precision outer ring on highlighted layer/route nodes
	float outerRing = step(0.5, vLayer) * smoothstep(0.68, 0.78, d) * (1.0 - smoothstep(0.86, 0.96, d));

	vec3 col = vColor * (disc * 1.15 + outerRing * 1.35 + halo * 1.05 + starCross * 0.85)
		+ vec3(1.0, 1.0, 1.0) * (centerSpot * (0.36 + vBoost * 0.42) + outerRing * 0.30 + starCross * 0.52);

	float shapeAlpha = clamp(disc * 0.92 + outerRing * 0.95 + halo + starCross * 0.7, 0.0, 1.0);
	gl_FragColor = vec4(col, shapeAlpha * vAlpha);
}
`;

const DUST_VERT = /* glsl */ `
uniform float uMorph;
uniform float uTime;
uniform float uTimeProgress;
uniform float uPixelRatio;
uniform float uIsolated;
uniform float uHoveredFolder;

attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;
attribute float aFolderId;

varying vec3 vColor;
varying float vAlpha;

void main() {
	float brainVis = (1.0 - smoothstep(0.0, 0.55, uMorph)) * (1.0 - uIsolated * 0.94);
	vec3 pos = position;
	pos.y += sin(uTime * 0.55 + aPhase * 6.2831) * 0.005;

	float zoneMult = 1.0;
	if (uHoveredFolder > -0.5) {
		zoneMult = abs(aFolderId - uHoveredFolder) < 0.5 ? 1.45 : 0.10;
	}

	float twinkle = 0.72 + 0.28 * sin(uTime * 1.9 + aPhase * 19.0);
	vColor = aColor;
	vAlpha = brainVis * twinkle * 0.68 * zoneMult * smoothstep(0.0, 0.35, uTimeProgress);

	vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
	float dist = max(0.8, -mvPos.z);
	gl_PointSize = clamp((aSize * uPixelRatio * 4.0) / dist, 1.5, 22.0);
	gl_Position = projectionMatrix * mvPos;
}
`;

const DUST_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
	if (vAlpha < 0.005) discard;
	float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
	if (d > 1.0) discard;
	float g = exp(-d * d * 5.8);
	gl_FragColor = vec4(vColor * 1.12 + vec3(0.28) * g, g * vAlpha);
}
`;

const EDGE_VERT = /* glsl */ `
uniform float uMorph;
uniform float uTime;
uniform float uTimeProgress;
uniform float uOpacity;
uniform float uIsolatedFolder;
uniform float uHoveredFolder;

attribute vec3 aUniversePos;
attribute vec3 aColor;
attribute float aBirth;
attribute float aFolderSrc;
attribute float aFolderDst;
attribute float aEdgeT;

varying vec3 vColor;
varying float vAlpha;

void main() {
	if (uIsolatedFolder > -0.5 && (abs(aFolderSrc - uIsolatedFolder) > 0.5 || abs(aFolderDst - uIsolatedFolder) > 0.5)) {
		vAlpha = 0.0;
		vColor = aColor;
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		return;
	}
	vec3 pos = mix(position, aUniversePos, uMorph);
	float born = step(aBirth, uTimeProgress);
	float morphDip = 1.0 - 0.50 * sin(uMorph * 3.14159265);
	float isoBoost = uIsolatedFolder > -0.5 ? 2.6 : 1.0;

	float zoneBoost = 1.0;
	if (uHoveredFolder > -0.5 && uIsolatedFolder < -0.5) {
		bool srcMatch = abs(aFolderSrc - uHoveredFolder) < 0.5;
		bool dstMatch = abs(aFolderDst - uHoveredFolder) < 0.5;
		if (srcMatch && dstMatch) {
			zoneBoost = 2.45;
		} else if (srcMatch || dstMatch) {
			zoneBoost = 0.75;
		} else {
			zoneBoost = 0.06;
		}
	}

	// GPU-accelerated traveling synaptic shimmer along axons (zero CPU cost)
	float flow = pow(0.5 + 0.5 * sin(aEdgeT * 6.2831 - uTime * 2.2 + aBirth * 41.0), 4.0);
	vColor = aColor * (0.95 + flow * 0.55) + vec3(0.08, 0.12, 0.18) * flow;
	vAlpha = born * min(0.52, uOpacity * isoBoost * zoneBoost * (0.85 + flow * 0.75)) * morphDip;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const EDGE_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
	if (vAlpha < 0.004) discard;
	gl_FragColor = vec4(vColor, vAlpha);
}
`;

const HOLO_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aRelief;
attribute float aFolderId;

varying vec3 vNormal;
varying vec3 vViewDir;
varying vec3 vWorldPos;
varying vec3 vColor;
varying float vRelief;
varying float vFolderId;

void main() {
	vColor = aColor;
	vRelief = aRelief;
	vFolderId = aFolderId;
	vec4 worldPos = modelMatrix * vec4(position, 1.0);
	vWorldPos = worldPos.xyz;
	vec4 mvPos = viewMatrix * worldPos;
	vNormal = normalize(normalMatrix * normal);
	vViewDir = normalize(-mvPos.xyz);
	gl_Position = projectionMatrix * mvPos;
}
`;

const HOLO_FRAG = /* glsl */ `
uniform float uMorph;
uniform float uTime;
uniform float uIsolated;
uniform float uHoveredFolder;
uniform vec3 uHoveredZoneCenter;
uniform vec3 uHoveredZoneColor;

varying vec3 vNormal;
varying vec3 vViewDir;
varying vec3 vWorldPos;
varying vec3 vColor;
varying float vRelief;
varying float vFolderId;

float pixelGyri(vec3 p) {
	vec3 q = p * 5.4;
	q += vec3(
		sin(p.y * 4.8 + p.z * 3.9) * 0.85,
		cos(p.z * 5.1 + p.x * 4.2) * 0.85,
		sin(p.x * 4.6 - p.y * 4.4) * 0.85
	);
	float r1 = 1.0 - abs(sin(q.x + cos(q.y * 1.15 + q.z * 0.9)));
	float r2 = 1.0 - abs(sin(q.y + sin(q.z * 1.20 - q.x * 0.95)));
	float r3 = 1.0 - abs(cos(q.z + cos(q.x * 1.10 + q.y * 1.05)));
	return (r1 * 0.42 + r2 * 0.34 + r3 * 0.24);
}

void main() {
	float brainVis = 1.0 - smoothstep(0.0, 0.42, uMorph);
	if (brainVis < 0.005) discard;

	vec3 N = normalize(vNormal);
	vec3 V = normalize(vViewDir);
	float ndotv = clamp(dot(N, V), 0.0, 1.0);

	// 1. Electric iridescent holographic Fresnel rim
	float fresnel = pow(1.0 - ndotv, 2.05);
	float rimSharp = pow(1.0 - ndotv, 4.4);

	// 2. Sculpted serpentine gyri & sulci relief
	float gPx = pixelGyri(vWorldPos);
	float combinedRelief = mix(vRelief * 0.5 + 0.5, gPx, 0.72);
	float crest = smoothstep(0.42, 0.86, combinedRelief);
	float sulcus = 1.0 - smoothstep(0.16, 0.46, combinedRelief);
	float foldEdge = smoothstep(0.56, 0.76, combinedRelief) * (1.0 - smoothstep(0.78, 0.95, combinedRelief));

	// 3. Studio dual-key + rim specular lighting (now with proper outward normals!)
	vec3 keyDir = normalize(vec3(0.55, 0.78, 0.48));
	vec3 fillDir = normalize(vec3(-0.65, -0.22, 0.55));
	float keyDiff = max(0.0, dot(N, keyDir));
	float fillDiff = max(0.0, dot(N, fillDir));
	vec3 H = normalize(keyDir + V);
	float spec = pow(max(0.0, dot(N, H)), 30.0) * (0.40 + 0.60 * crest);

	// 4. Dual bio-electric cortical waves gliding across gyri ridges
	float waveA = 0.5 + 0.5 * sin(vWorldPos.x * 4.2 + vWorldPos.y * 2.6 - uTime * 1.65);
	float waveB = 0.5 + 0.5 * sin(vWorldPos.z * 4.8 - vWorldPos.x * 2.2 + uTime * 1.15);
	float neuralVein = (foldEdge * 0.75 + crest * 0.22) * (0.55 + 0.65 * max(waveA, waveB * 0.85));

	// Iridescent cyan-violet rim tint blended with lobe hue
	vec3 irid = mix(vec3(0.18, 0.88, 1.0), vec3(0.84, 0.36, 1.0), 0.5 + 0.5 * sin(vWorldPos.x * 2.2 + uTime * 0.5));
	vec3 deepBase = vec3(0.016, 0.020, 0.056) + vColor * (0.20 * keyDiff + 0.11 * fillDiff) * (0.26 + 0.74 * crest);
	vec3 rimColor = mix(vColor, irid, 0.28 * fresnel) * (fresnel * 1.38 + neuralVein)
		+ vec3(0.95, 0.98, 1.0) * (rimSharp * 0.75 + spec * 0.58);
	vec3 finalCol = (deepBase + rimColor) * (1.0 - sulcus * 0.68);

	float alpha = (0.09 + fresnel * 0.66 + crest * 0.15 + foldEdge * 0.31 + spec * 0.28) * brainVis * (1.0 - uIsolated * 0.84);

	// Smooth fMRI-like spotlight on the hovered colored zone of the brain shell
	if (uHoveredFolder > -0.5 && uIsolated < 0.5) {
		float distToZone = length(vWorldPos - uHoveredZoneCenter);
		float radialMask = 1.0 - smoothstep(0.28, 0.92, distToZone);
		float idMatch = 1.0 - smoothstep(0.25, 0.75, abs(vFolderId - uHoveredFolder));
		float zoneHighlight = max(idMatch, radialMask * 0.85);
		finalCol = mix(finalCol * 0.24, finalCol * 1.35 + uHoveredZoneColor * (0.28 + fresnel * 0.55 + foldEdge * 0.35), zoneHighlight);
		alpha *= mix(0.26, 1.28, zoneHighlight);
	}

	gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.94));
}
`;

export interface RendererCallbacks {
	onHover: (node: NoteNode | null, screenX: number, screenY: number) => void;
	onClick: (node: NoteNode, event: MouseEvent) => void;
	onZoneHover?: (folderIndex: number | null, screenX: number, screenY: number) => void;
	onZoneClick?: (folderIndex: number) => void;
	onModeChange?: (mode: ViewMode) => void;
	onFpsUpdate?: (fps: number) => void;
}

interface CascadeSegment {
	ax: number; ay: number; az: number;
	mx: number; my: number; mz: number;
	bx: number; by: number; bz: number;
	r: number; g: number; b: number;
}

function thermalPlasma(t: number): [number, number, number] {
	const x = Math.max(0, Math.min(1, t));
	if (x < 0.25) {
		const u = x / 0.25;
		return [0.09 + u * 0.29, 0.07 + u * 0.05, 0.34 + u * 0.32];
	}
	if (x < 0.55) {
		const u = (x - 0.25) / 0.30;
		return [0.38 + u * 0.50, 0.12 + u * 0.10, 0.66 - u * 0.10];
	}
	if (x < 0.82) {
		const u = (x - 0.55) / 0.27;
		return [0.88 + u * 0.11, 0.22 + u * 0.48, 0.56 - u * 0.44];
	}
	const u = (x - 0.82) / 0.18;
	return [0.99 + u * 0.01, 0.70 + u * 0.28, 0.12 + u * 0.68];
}

function recencyPalette(t: number): [number, number, number] {
	const x = Math.max(0, Math.min(1, t));
	if (x < 0.45) {
		const u = x / 0.45;
		return [0.10 + u * 0.06, 0.16 + u * 0.34, 0.46 + u * 0.32];
	}
	if (x < 0.80) {
		const u = (x - 0.45) / 0.35;
		return [0.16 - u * 0.04, 0.50 + u * 0.38, 0.78 - u * 0.08];
	}
	const u = (x - 0.80) / 0.20;
	return [0.12 + u * 0.76, 0.88 + u * 0.12, 0.70 + u * 0.30];
}

export class AstroBrainRenderer {
	private container: HTMLElement;
	private graph: VaultGraph;
	private callbacks: RendererCallbacks;

	private renderer: THREE.WebGLRenderer;
	private scene: THREE.Scene;
	private camera: THREE.PerspectiveCamera;
	private animFrameId = 0;
	private clock = new THREE.Clock();
	private disposed = false;

	private glowTexture: THREE.CanvasTexture;

	// Fast O(1) lookup + flat typed arrays for ultra-fast picking (zero GC)
	private pathToId = new Map<string, number>();
	private nodeBrainX!: Float32Array;
	private nodeBrainY!: Float32Array;
	private nodeBrainZ!: Float32Array;
	private nodeUnivX!: Float32Array;
	private nodeUnivY!: Float32Array;
	private nodeUnivZ!: Float32Array;
	private nodeBirth!: Float32Array;
	private nodeFolder!: Int32Array;
	private maxLogDegree = 1;

	// Scene objects
	private starPoints!: THREE.Points;
	private starMaterial!: THREE.ShaderMaterial;
	private colorAttr!: THREE.BufferAttribute;
	private highlightAttr!: THREE.BufferAttribute;

	private dustPoints!: THREE.Points;
	private dustMaterial!: THREE.ShaderMaterial;

	private brainShellMesh!: THREE.Mesh;
	private brainShellMat!: THREE.ShaderMaterial;
	private coreGlowSprite!: THREE.Sprite;
	private universeHaloRing!: THREE.LineLoop;

	private edgeLines!: THREE.LineSegments;
	private edgeMaterial!: THREE.ShaderMaterial;
	private baseEdgeOpacity = 0.075;
	private edgeOpacityMult = 1.0;

	private activeEdgeLines!: THREE.LineSegments;
	private activeEdgeGeo!: THREE.BufferGeometry;
	private activeEdgePosArr!: Float32Array;
	private activeEdgeColArr!: Float32Array;

	private routeEdgeLines!: THREE.LineSegments;
	private routeEdgeGeo!: THREE.BufferGeometry;
	private routeEdgePosArr!: Float32Array;
	private routeEdgeColArr!: Float32Array;
	private routeNodeIds: number[] | null = null;
	private routeNodeSet: Set<number> | null = null;

	private pulsePoints!: THREE.Points;
	private pulsePositions!: Float32Array;
	private pulseColors!: Float32Array;
	private pulseData: Array<{ edgeIdx: number; t: number; speed: number }> = [];

	private cascadePulsePoints!: THREE.Points;
	private cascadePulsePos!: Float32Array;
	private cascadePulseCol!: Float32Array;
	private cascadeSegments: CascadeSegment[] = [];
	private cascadeProgress!: Float32Array;

	private nebulaSprites: Array<{
		sprite: THREE.Sprite;
		brainPos: THREE.Vector3;
		universePos: THREE.Vector3;
		baseScale: number;
	}> = [];
	private bgStars!: THREE.Points;
	private bgStarsMat!: THREE.ShaderMaterial;

	// State
	private mode: ViewMode = "brain";
	private visualLens: VisualLensMode = "lobes";
	private perfMode: PerformanceMode = "auto";
	private morphValue = 0;
	private morphVelocity = 0;
	private morphTarget = 0;
	private timeProgress = 1.0;
	private showLinks = true;
	private showBrainShell = true;
	private showPulses = true;
	private showNebulae = true;
	private showCosmos = true;
	private autoRotate = true;
	private rotationSpeed = 1.0;
	private pulseSpeed = 1.0;
	private cameraSpeed = 1.0;
	private waveTime = 0;
	private bgStarAngle = 0;
	private hoveredId: number | null = null;
	private hoveredFolderIndex: number | null = null;
	private externalHoverFolder: number | null = null;
	private zoneExploreEnabled = true;
	private activeNoteId: number | null = null;
	private filteredFolderIndex: number | null = null;
	private searchMatchSet: Set<number> | null = null;

	// Spherical orbit camera
	private target = new THREE.Vector3(0, 0, 0);
	private desiredTarget = new THREE.Vector3(0, 0, 0);
	private spherical = new THREE.Spherical(4.25, Math.PI * 0.48, 0.16);
	private desiredSpherical = new THREE.Spherical(4.25, Math.PI * 0.48, 0.16);

	// Pointer & throttled per-frame picking state
	private isDragging = false;
	private isPanning = false;
	private dragMoved = false;
	private dragStart = { x: 0, y: 0 };
	private pointerOverCanvas = false;
	private nextPickTime = 0;
	private lastPointer = { x: 0, y: 0 };
	private pendingPick = false;
	private pickScreenX = 0;
	private pickScreenY = 0;
	private canvasWidth = 1;
	private canvasHeight = 1;
	private cachedRect: DOMRect | null = null;

	// Reusable math scratch (zero per-frame allocations)
	private tmpOffset = new THREE.Vector3();
	private tmpRight = new THREE.Vector3();
	private tmpUp = new THREE.Vector3();
	private tmpViewProj = new THREE.Matrix4();

	// Live FPS tracking
	private fpsFrames = 0;
	private fpsLastTs = performance.now();
	private currentFps = 60;

	private resizeObserver: ResizeObserver;
	private visibilityHandler: () => void;

	constructor(container: HTMLElement, graph: VaultGraph, callbacks: RendererCallbacks) {
		this.container = container;
		this.graph = graph;
		this.callbacks = callbacks;

		this.buildFastLookupArrays();

		this.scene = new THREE.Scene();
		this.scene.background = new THREE.Color(0x03040b);

		this.canvasWidth = Math.max(1, container.clientWidth);
		this.canvasHeight = Math.max(1, container.clientHeight);
		this.camera = new THREE.PerspectiveCamera(46, this.canvasWidth / this.canvasHeight, 0.05, 100);
		this.updateCameraTransform();

		this.renderer = new THREE.WebGLRenderer({
			antialias: graph.nodes.length < 9000,
			alpha: false,
			powerPreference: "high-performance",
			preserveDrawingBuffer: false,
		});
		this.renderer.setPixelRatio(this.computeTargetPixelRatio());
		this.renderer.setSize(this.canvasWidth, this.canvasHeight);
		this.renderer.domElement.className = "astro-brain-canvas";
		container.appendChild(this.renderer.domElement);

		this.glowTexture = this.createGlowTexture();

		this.buildBackgroundStars();
		this.buildNebulaGlows();
		this.buildThalamicCoreAndUniverseHalo();
		this.buildSculptedBrainShell();
		this.buildCorticalDust();
		this.buildNoteStars();
		this.buildPathways();
		this.buildActivePathways();
		this.buildRoutePathways();
		this.buildSynapticPulses();
		this.buildCascadePulses();

		this.bindEvents();

		this.resizeObserver = new ResizeObserver(() => this.handleResize());
		this.resizeObserver.observe(container);

		this.visibilityHandler = () => {
			if (!document.hidden) {
				this.clock.getDelta();
			}
		};
		document.addEventListener("visibilitychange", this.visibilityHandler);

		this.animate();
	}

	private computeTargetPixelRatio(): number {
		const raw = window.devicePixelRatio || 1;
		if (this.perfMode === "turbo") return 1.0;
		if (this.perfMode === "high") return Math.min(raw, 2.0);
		return this.graph.nodes.length >= 8000 ? Math.min(raw, 1.35) : Math.min(raw, 2.0);
	}

	private buildFastLookupArrays(): void {
		const nodes = this.graph.nodes;
		const count = nodes.length;
		this.nodeBrainX = new Float32Array(count);
		this.nodeBrainY = new Float32Array(count);
		this.nodeBrainZ = new Float32Array(count);
		this.nodeUnivX = new Float32Array(count);
		this.nodeUnivY = new Float32Array(count);
		this.nodeUnivZ = new Float32Array(count);
		this.nodeBirth = new Float32Array(count);
		this.nodeFolder = new Int32Array(count);

		let maxDeg = 1;
		for (let i = 0; i < count; i++) {
			const n = nodes[i];
			this.pathToId.set(n.path, i);
			this.nodeBrainX[i] = n.brainPos[0];
			this.nodeBrainY[i] = n.brainPos[1];
			this.nodeBrainZ[i] = n.brainPos[2];
			this.nodeUnivX[i] = n.universePos[0];
			this.nodeUnivY[i] = n.universePos[1];
			this.nodeUnivZ[i] = n.universePos[2];
			this.nodeBirth[i] = n.birthNorm;
			this.nodeFolder[i] = n.folderIndex;
			if (n.degree > maxDeg) maxDeg = n.degree;
		}
		this.maxLogDegree = Math.max(1, Math.log1p(maxDeg));
	}

	private createGlowTexture(): THREE.CanvasTexture {
		const size = 128;
		const canvas = document.createElement("canvas");
		canvas.width = size;
		canvas.height = size;
		const ctx = canvas.getContext("2d")!;
		const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
		grad.addColorStop(0.0, "rgba(255,255,255,1.0)");
		grad.addColorStop(0.18, "rgba(255,255,255,0.62)");
		grad.addColorStop(0.48, "rgba(255,255,255,0.18)");
		grad.addColorStop(1.0, "rgba(255,255,255,0.0)");
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, size, size);
		const tex = new THREE.CanvasTexture(canvas);
		tex.needsUpdate = true;
		return tex;
	}

	private buildBackgroundStars(): void {
		const count = 1100;
		const positions = new Float32Array(count * 3);
		const colors = new Float32Array(count * 3);
		const sizes = new Float32Array(count);
		const phases = new Float32Array(count);

		const hues: Array<[number, number, number]> = [
			[0.72, 0.86, 1.0],
			[0.98, 0.96, 1.0],
			[0.64, 0.94, 1.0],
			[0.86, 0.72, 1.0],
			[1.0, 0.88, 0.68],
		];

		for (let i = 0; i < count; i++) {
			const r = 13 + Math.random() * 26;
			const theta = Math.random() * Math.PI * 2;
			const phi = Math.acos(2 * Math.random() - 1);
			positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
			positions[i * 3 + 1] = r * Math.cos(phi);
			positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

			const h = hues[i % hues.length];
			const bright = 0.55 + Math.random() * 0.45;
			colors[i * 3] = h[0] * bright;
			colors[i * 3 + 1] = h[1] * bright;
			colors[i * 3 + 2] = h[2] * bright;

			sizes[i] = Math.random() < 0.12 ? 3.2 + Math.random() * 2.4 : 1.0 + Math.random() * 1.6;
			phases[i] = Math.random();
		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
		geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
		geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
		geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

		this.bgStarsMat = new THREE.ShaderMaterial({
			vertexShader: BG_STAR_VERT,
			fragmentShader: BG_STAR_FRAG,
			uniforms: {
				uTime: { value: 0 },
				uPixelRatio: { value: this.renderer.getPixelRatio() },
			},
			transparent: true,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		this.bgStars = new THREE.Points(geo, this.bgStarsMat);
		this.scene.add(this.bgStars);
	}

	private buildNebulaGlows(): void {
		for (const folder of this.graph.folders.slice(0, MAX_GLOW_FOLDERS)) {
			const mat = new THREE.SpriteMaterial({
				map: this.glowTexture,
				color: new THREE.Color(folder.colorRgb[0], folder.colorRgb[1], folder.colorRgb[2]),
				transparent: true,
				opacity: 0.24,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const sprite = new THREE.Sprite(mat);
			const baseScale = 0.88 + Math.min(1.25, Math.pow(folder.count, 0.28) * 0.26);
			sprite.scale.set(baseScale, baseScale, 1);
			const brainPos = new THREE.Vector3(...folder.brainCentroid);
			const universePos = new THREE.Vector3(...folder.universeCentroid);
			sprite.position.copy(brainPos);
			this.scene.add(sprite);
			this.nebulaSprites.push({ sprite, brainPos, universePos, baseScale });
		}
	}

	private buildThalamicCoreAndUniverseHalo(): void {
		// Pulsing inner thalamic energy core inside the brain
		const coreMat = new THREE.SpriteMaterial({
			map: this.glowTexture,
			color: new THREE.Color(0x7c5cff),
			transparent: true,
			opacity: 0.34,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		this.coreGlowSprite = new THREE.Sprite(coreMat);
		this.coreGlowSprite.position.set(CORE_POS[0], CORE_POS[1], CORE_POS[2]);
		this.coreGlowSprite.scale.set(1.55, 1.25, 1);
		this.scene.add(this.coreGlowSprite);

		// Subtle observatory halo ring visible in Universe mode
		const ringSegs = 128;
		const ringPos = new Float32Array(ringSegs * 3);
		const ringR = 3.65;
		for (let i = 0; i < ringSegs; i++) {
			const a = (i / ringSegs) * Math.PI * 2;
			ringPos[i * 3] = Math.cos(a) * ringR;
			ringPos[i * 3 + 1] = 0;
			ringPos[i * 3 + 2] = Math.sin(a) * ringR;
		}
		const ringGeo = new THREE.BufferGeometry();
		ringGeo.setAttribute("position", new THREE.BufferAttribute(ringPos, 3));
		const ringMat = new THREE.LineBasicMaterial({
			color: 0x6366f1,
			transparent: true,
			opacity: 0.0,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		this.universeHaloRing = new THREE.LineLoop(ringGeo, ringMat);
		this.universeHaloRing.rotation.x = 0.22;
		this.universeHaloRing.visible = false;
		this.scene.add(this.universeHaloRing);
	}

	private buildSculptedBrainShell(): void {
		const folders = this.graph.folders.slice(0, MAX_GLOW_FOLDERS);
		const colorForPoint = (pt: [number, number, number]): [number, number, number] => {
			if (folders.length === 0) return [0.45, 0.68, 1.0];
			let r = 0, g = 0, b = 0, wSum = 0;
			for (let i = 0; i < folders.length; i++) {
				const c = folders[i].brainCentroid;
				const dx = pt[0] - c[0];
				const dy = pt[1] - c[1];
				const dz = pt[2] - c[2];
				const d2 = dx * dx + dy * dy + dz * dz + 0.04;
				const w = 1.0 / (d2 * d2);
				r += folders[i].colorRgb[0] * w;
				g += folders[i].colorRgb[1] * w;
				b += folders[i].colorRgb[2] * w;
				wSum += w;
			}
			return [r / wSum, g / wSum, b / wSum];
		};

		const geo = createSculptedBrainGeometry(colorForPoint);
		// Tag each vertex of the brain shell with its nearest folder index so hovering a zone
		// lights up ONLY that colored patch of the 3D brain shell!
		const posAttr = geo.attributes.position as THREE.BufferAttribute;
		const shellFolderIds = new Float32Array(posAttr.count);
		for (let i = 0; i < posAttr.count; i++) {
			shellFolderIds[i] = this.nearestFolderIndex(
				[posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)],
				folders,
			);
		}
		geo.setAttribute("aFolderId", new THREE.BufferAttribute(shellFolderIds, 1));

		this.brainShellMat = new THREE.ShaderMaterial({
			vertexShader: HOLO_VERT,
			fragmentShader: HOLO_FRAG,
			uniforms: {
				uMorph: { value: 0 },
				uTime: { value: 0 },
				uIsolated: { value: 0 },
				uHoveredFolder: { value: -1.0 },
				uHoveredZoneCenter: { value: new THREE.Vector3(0, 0, 0) },
				uHoveredZoneColor: { value: new THREE.Vector3(0.6, 0.7, 1.0) },
			},
			transparent: true,
			depthWrite: false,
			side: THREE.FrontSide,
		});

		this.brainShellMesh = new THREE.Mesh(geo, this.brainShellMat);
		this.brainShellMesh.renderOrder = 1;
		this.scene.add(this.brainShellMesh);
	}

	private buildCorticalDust(): void {
		const n = this.graph.nodes.length;
		const dustCount = n > 8000 ? 2400 : n > 4000 ? 3400 : 4200;
		const positions = new Float32Array(dustCount * 3);
		const colors = new Float32Array(dustCount * 3);
		const sizes = new Float32Array(dustCount);
		const phases = new Float32Array(dustCount);
		const folderIds = new Float32Array(dustCount);

		const folders = this.graph.folders.slice(0, MAX_GLOW_FOLDERS);
		for (let i = 0; i < dustCount; i++) {
			const u1 = Math.random();
			const u2 = Math.random();
			const u3 = Math.random();
			const side = u3 < 0.5 ? -1 : 1;

			let pt: [number, number, number];
			let rgb: [number, number, number] | undefined;

			if (i < dustCount * 0.78) {
				const theta = u1 * Math.PI * 2 - Math.PI;
				const phi = Math.asin(Math.min(0.999, Math.pow(u2, 0.72)));
				const shell = 0.91 + Math.random() * 0.10;
				pt = brainCorticalPoint(theta, phi, side, shell);
			} else if (i < dustCount * 0.93) {
				pt = brainCerebellumPoint(u1, u2, side, 0.85 + Math.random() * 0.15);
				rgb = [0.98, 0.84, 0.28];
			} else {
				pt = brainStemPoint(u1, u2, 0.7 + Math.random() * 0.3);
				rgb = [0.88, 0.66, 0.45];
			}

			folderIds[i] = this.nearestFolderIndex(pt, folders);
			rgb ??= folders[folderIds[i]]?.colorRgb ?? [0.5, 0.7, 1.0];
			positions[i * 3] = pt[0];
			positions[i * 3 + 1] = pt[1];
			positions[i * 3 + 2] = pt[2];
			colors[i * 3] = rgb[0];
			colors[i * 3 + 1] = rgb[1];
			colors[i * 3 + 2] = rgb[2];
			sizes[i] = 3.4 + Math.random() * 4.4;
			phases[i] = Math.random();
		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
		geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
		geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
		geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
		geo.setAttribute("aFolderId", new THREE.BufferAttribute(folderIds, 1));

		this.dustMaterial = new THREE.ShaderMaterial({
			vertexShader: DUST_VERT,
			fragmentShader: DUST_FRAG,
			uniforms: {
				uMorph: { value: 0 },
				uTime: { value: 0 },
				uTimeProgress: { value: 1.0 },
				uPixelRatio: { value: this.renderer.getPixelRatio() },
				uIsolated: { value: 0 },
				uHoveredFolder: { value: -1.0 },
			},
			transparent: true,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});

		this.dustPoints = new THREE.Points(geo, this.dustMaterial);
		this.scene.add(this.dustPoints);
	}

	private nearestFolderIndex(
		pt: [number, number, number],
		folders: VaultGraph["folders"],
	): number {
		if (folders.length === 0) return -1;
		let bestDist = Infinity;
		let bestIdx = 0;
		for (let i = 0; i < folders.length; i++) {
			const c = folders[i].brainCentroid;
			const dx = pt[0] - c[0];
			const dy = pt[1] - c[1];
			const dz = pt[2] - c[2];
			const d = dx * dx + dy * dy + dz * dz;
			if (d < bestDist) {
				bestDist = d;
				bestIdx = i;
			}
		}
		return bestIdx;
	}

	private buildNoteStars(): void {
		const nodes = this.graph.nodes;
		const count = nodes.length;

		const positions = new Float32Array(count * 3);
		const universePos = new Float32Array(count * 3);
		const colors = new Float32Array(count * 3);
		const sizes = new Float32Array(count);
		const phases = new Float32Array(count);
		const births = new Float32Array(count);
		const highlights = new Float32Array(count);
		const folderIds = new Float32Array(count);

		const densityScale = count > 8000 ? 0.80 : count > 3000 ? 0.90 : count > 1000 ? 1.04 : 1.24;

		for (let i = 0; i < count; i++) {
			const n = nodes[i];
			const i3 = i * 3;
			positions[i3] = n.brainPos[0];
			positions[i3 + 1] = n.brainPos[1];
			positions[i3 + 2] = n.brainPos[2];

			universePos[i3] = n.universePos[0];
			universePos[i3 + 1] = n.universePos[1];
			universePos[i3 + 2] = n.universePos[2];

			colors[i3] = n.color[0];
			colors[i3 + 1] = n.color[1];
			colors[i3 + 2] = n.color[2];

			const degBoost = Math.min(8.2, Math.sqrt(n.degree) * 1.55);
			sizes[i] = (5.8 + degBoost + (i % 7) * 0.35) * densityScale;
			phases[i] = ((i * 2654435761) >>> 0) / 4294967296;
			births[i] = n.birthNorm;
			highlights[i] = 0;
			folderIds[i] = n.folderIndex;
		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
		geo.setAttribute("aUniversePos", new THREE.BufferAttribute(universePos, 3));
		this.colorAttr = new THREE.BufferAttribute(colors, 3);
		geo.setAttribute("aColor", this.colorAttr);
		geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
		geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
		geo.setAttribute("aBirth", new THREE.BufferAttribute(births, 1));
		geo.setAttribute("aFolderId", new THREE.BufferAttribute(folderIds, 1));
		this.highlightAttr = new THREE.BufferAttribute(highlights, 1);
		geo.setAttribute("aHighlight", this.highlightAttr);

		this.starMaterial = new THREE.ShaderMaterial({
			vertexShader: STAR_VERT,
			fragmentShader: STAR_FRAG,
			uniforms: {
				uMorph: { value: 0 },
				uTime: { value: 0 },
				uTimeProgress: { value: 1.0 },
				uPixelRatio: { value: this.renderer.getPixelRatio() },
				uHasFilter: { value: 0 },
				uIsolatedFolder: { value: -1.0 },
				uHoveredFolder: { value: -1.0 },
				uNodeScale: { value: 1.0 },
			},
			transparent: true,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});

		this.starPoints = new THREE.Points(geo, this.starMaterial);
		this.starPoints.frustumCulled = false;
		this.scene.add(this.starPoints);
	}

	private buildPathways(): void {
		const nodes = this.graph.nodes;
		const allEdges = this.graph.edges;
		// Cap background edges per node so mega-hubs (e.g. 3,000-link index notes) never
		// stack into a blown-out solid white additive triangle, while every region keeps crisp filaments!
		const usedCount = new Int32Array(nodes.length);
		const filtered: typeof allEdges = [];
		for (let i = 0; i < allEdges.length; i++) {
			const e = allEdges[i];
			if (usedCount[e.source] >= MAX_BG_EDGES_PER_NODE || usedCount[e.target] >= MAX_BG_EDGES_PER_NODE) {
				continue;
			}
			usedCount[e.source]++;
			usedCount[e.target]++;
			filtered.push(e);
		}
		let edges = filtered;
		if (edges.length > MAX_RENDERED_EDGES) {
			const sampled = new Array(MAX_RENDERED_EDGES);
			const step = edges.length / MAX_RENDERED_EDGES;
			for (let i = 0; i < MAX_RENDERED_EDGES; i++) {
				sampled[i] = edges[Math.floor(i * step)];
			}
			edges = sampled;
		}

		const segsPerEdge = EDGE_SUBDIVISIONS;
		const vertCount = edges.length * segsPerEdge * 2;
		const positions = new Float32Array(vertCount * 3);
		const universePos = new Float32Array(vertCount * 3);
		const colors = new Float32Array(vertCount * 3);
		const births = new Float32Array(vertCount);
		const folderSrc = new Float32Array(vertCount);
		const folderDst = new Float32Array(vertCount);
		const edgeTs = new Float32Array(vertCount);

		let ptr = 0;
		for (let ei = 0; ei < edges.length; ei++) {
			const e = edges[ei];
			const a = nodes[e.source];
			const b = nodes[e.target];
			const birth = Math.max(a.birthNorm, b.birthNorm);

			const bmX = (a.brainPos[0] + b.brainPos[0]) * 0.38 + CORE_POS[0] * 0.24;
			const bmY = (a.brainPos[1] + b.brainPos[1]) * 0.38 + CORE_POS[1] * 0.24;
			const bmZ = (a.brainPos[2] + b.brainPos[2]) * 0.38 + CORE_POS[2] * 0.24;

			const dx = b.universePos[0] - a.universePos[0];
			const dy = b.universePos[1] - a.universePos[1];
			const dz = b.universePos[2] - a.universePos[2];
			const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
			const lift = Math.min(0.45, dist * 0.16);
			const umX = (a.universePos[0] + b.universePos[0]) * 0.5;
			const umY = (a.universePos[1] + b.universePos[1]) * 0.5 + lift;
			const umZ = (a.universePos[2] + b.universePos[2]) * 0.5 + lift * 0.4;

			for (let s = 0; s < segsPerEdge; s++) {
				for (let k = 0; k < 2; k++) {
					const t = (s + k) / segsPerEdge;
					const omt = 1 - t;
					const w0 = omt * omt;
					const w1 = 2 * omt * t;
					const w2 = t * t;
					const p3 = ptr * 3;

					positions[p3] = w0 * a.brainPos[0] + w1 * bmX + w2 * b.brainPos[0];
					positions[p3 + 1] = w0 * a.brainPos[1] + w1 * bmY + w2 * b.brainPos[1];
					positions[p3 + 2] = w0 * a.brainPos[2] + w1 * bmZ + w2 * b.brainPos[2];

					universePos[p3] = w0 * a.universePos[0] + w1 * umX + w2 * b.universePos[0];
					universePos[p3 + 1] = w0 * a.universePos[1] + w1 * umY + w2 * b.universePos[1];
					universePos[p3 + 2] = w0 * a.universePos[2] + w1 * umZ + w2 * b.universePos[2];

					colors[p3] = a.color[0] * omt + b.color[0] * t;
					colors[p3 + 1] = a.color[1] * omt + b.color[1] * t;
					colors[p3 + 2] = a.color[2] * omt + b.color[2] * t;

					births[ptr] = birth;
					folderSrc[ptr] = a.folderIndex;
					folderDst[ptr] = b.folderIndex;
					edgeTs[ptr] = t;
					ptr++;
				}
			}
		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
		geo.setAttribute("aUniversePos", new THREE.BufferAttribute(universePos, 3));
		geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
		geo.setAttribute("aBirth", new THREE.BufferAttribute(births, 1));
		geo.setAttribute("aFolderSrc", new THREE.BufferAttribute(folderSrc, 1));
		geo.setAttribute("aFolderDst", new THREE.BufferAttribute(folderDst, 1));
		geo.setAttribute("aEdgeT", new THREE.BufferAttribute(edgeTs, 1));

		this.baseEdgeOpacity = edges.length > 6000 ? 0.055 : edges.length > 2000 ? 0.075 : 0.12;
		this.edgeMaterial = new THREE.ShaderMaterial({
			vertexShader: EDGE_VERT,
			fragmentShader: EDGE_FRAG,
			uniforms: {
				uMorph: { value: 0 },
				uTime: { value: 0 },
				uTimeProgress: { value: 1.0 },
				uOpacity: { value: this.baseEdgeOpacity * this.edgeOpacityMult },
				uIsolatedFolder: { value: -1.0 },
				uHoveredFolder: { value: -1.0 },
			},
			transparent: true,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});

		this.edgeLines = new THREE.LineSegments(geo, this.edgeMaterial);
		this.edgeLines.frustumCulled = false;
		this.scene.add(this.edgeLines);
	}

	private buildActivePathways(): void {
		const maxVerts = MAX_ACTIVE_CURVES * ACTIVE_CURVE_SEGS * 2;
		this.activeEdgePosArr = new Float32Array(maxVerts * 3);
		this.activeEdgeColArr = new Float32Array(maxVerts * 3);

		this.activeEdgeGeo = new THREE.BufferGeometry();
		const posAttr = new THREE.BufferAttribute(this.activeEdgePosArr, 3);
		posAttr.setUsage(THREE.DynamicDrawUsage);
		const colAttr = new THREE.BufferAttribute(this.activeEdgeColArr, 3);
		colAttr.setUsage(THREE.DynamicDrawUsage);

		this.activeEdgeGeo.setAttribute("position", posAttr);
		this.activeEdgeGeo.setAttribute("color", colAttr);
		this.activeEdgeGeo.setDrawRange(0, 0);

		const mat = new THREE.LineBasicMaterial({
			vertexColors: true,
			transparent: true,
			opacity: 0.94,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		this.activeEdgeLines = new THREE.LineSegments(this.activeEdgeGeo, mat);
		this.activeEdgeLines.frustumCulled = false;
		this.scene.add(this.activeEdgeLines);
	}

	private buildRoutePathways(): void {
		const maxVerts = MAX_ROUTE_HOPS * ROUTE_CURVE_SEGS * 2;
		this.routeEdgePosArr = new Float32Array(maxVerts * 3);
		this.routeEdgeColArr = new Float32Array(maxVerts * 3);

		this.routeEdgeGeo = new THREE.BufferGeometry();
		const posAttr = new THREE.BufferAttribute(this.routeEdgePosArr, 3);
		posAttr.setUsage(THREE.DynamicDrawUsage);
		const colAttr = new THREE.BufferAttribute(this.routeEdgeColArr, 3);
		colAttr.setUsage(THREE.DynamicDrawUsage);

		this.routeEdgeGeo.setAttribute("position", posAttr);
		this.routeEdgeGeo.setAttribute("color", colAttr);
		this.routeEdgeGeo.setDrawRange(0, 0);

		const mat = new THREE.LineBasicMaterial({
			vertexColors: true,
			transparent: true,
			opacity: 1.0,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		this.routeEdgeLines = new THREE.LineSegments(this.routeEdgeGeo, mat);
		this.routeEdgeLines.frustumCulled = false;
		this.routeEdgeLines.renderOrder = 3;
		this.scene.add(this.routeEdgeLines);
	}

	private buildSynapticPulses(): void {
		const edges = this.graph.edges;
		const count = Math.min(PULSE_COUNT, edges.length);
		this.pulsePositions = new Float32Array(Math.max(1, count) * 3);
		this.pulseColors = new Float32Array(Math.max(1, count) * 3);
		this.pulseData = [];

		for (let i = 0; i < count; i++) {
			this.pulseData.push({
				edgeIdx: Math.floor(Math.random() * edges.length),
				t: Math.random(),
				speed: 0.28 + Math.random() * 0.52,
			});
		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(this.pulsePositions, 3));
		geo.setAttribute("color", new THREE.BufferAttribute(this.pulseColors, 3));

		const mat = new THREE.PointsMaterial({
			size: 0.088,
			map: this.glowTexture,
			vertexColors: true,
			transparent: true,
			opacity: 0.96,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});

		this.pulsePoints = new THREE.Points(geo, mat);
		this.pulsePoints.visible = count > 0;
		this.pulsePoints.frustumCulled = false;
		this.scene.add(this.pulsePoints);
	}

	private buildCascadePulses(): void {
		this.cascadePulsePos = new Float32Array(CASCADE_PULSE_COUNT * 3);
		this.cascadePulseCol = new Float32Array(CASCADE_PULSE_COUNT * 3);
		this.cascadeProgress = new Float32Array(CASCADE_PULSE_COUNT);
		for (let i = 0; i < CASCADE_PULSE_COUNT; i++) {
			this.cascadeProgress[i] = Math.random();
		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(this.cascadePulsePos, 3));
		geo.setAttribute("color", new THREE.BufferAttribute(this.cascadePulseCol, 3));

		const mat = new THREE.PointsMaterial({
			size: 0.125,
			map: this.glowTexture,
			vertexColors: true,
			transparent: true,
			opacity: 1.0,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});

		this.cascadePulsePoints = new THREE.Points(geo, mat);
		this.cascadePulsePoints.visible = false;
		this.cascadePulsePoints.renderOrder = 4;
		this.cascadePulsePoints.frustumCulled = false;
		this.scene.add(this.cascadePulsePoints);
	}

	private updateRoutePathways(): void {
		const route = this.routeNodeIds;
		if (!route || route.length < 2) {
			this.routeEdgeGeo.setDrawRange(0, 0);
			return;
		}

		const m = this.morphValue;
		const hops = Math.min(route.length - 1, MAX_ROUTE_HOPS);
		const posArr = this.routeEdgePosArr;
		const colArr = this.routeEdgeColArr;
		let ptr = 0;

		for (let h = 0; h < hops; h++) {
			const idA = route[h];
			const idB = route[h + 1];
			const ax = this.nodeBrainX[idA] + (this.nodeUnivX[idA] - this.nodeBrainX[idA]) * m;
			const ay = this.nodeBrainY[idA] + (this.nodeUnivY[idA] - this.nodeBrainY[idA]) * m;
			const az = this.nodeBrainZ[idA] + (this.nodeUnivZ[idA] - this.nodeBrainZ[idA]) * m;

			const bx = this.nodeBrainX[idB] + (this.nodeUnivX[idB] - this.nodeBrainX[idB]) * m;
			const by = this.nodeBrainY[idB] + (this.nodeUnivY[idB] - this.nodeBrainY[idB]) * m;
			const bz = this.nodeBrainZ[idB] + (this.nodeUnivZ[idB] - this.nodeBrainZ[idB]) * m;

			const mx = (ax + bx) * 0.42 + CORE_POS[0] * 0.16 * (1 - m);
			const my = (ay + by) * 0.42 + CORE_POS[1] * 0.16 * (1 - m) + 0.18 * m;
			const mz = (az + bz) * 0.42 + CORE_POS[2] * 0.16 * (1 - m);

			const frac0 = h / hops;
			const frac1 = (h + 1) / hops;
			const r0 = 1.0 - frac0 * 0.72;
			const g0 = 0.85 + frac0 * 0.12;
			const b0 = 0.18 + frac0 * 0.82;
			const r1 = 1.0 - frac1 * 0.72;
			const g1 = 0.85 + frac1 * 0.12;
			const b1 = 0.18 + frac1 * 0.82;

			this.cascadeSegments.push({
				ax, ay, az, mx, my, mz, bx, by, bz,
				r: (r0 + r1) * 0.5, g: (g0 + g1) * 0.5, b: (b0 + b1) * 0.5,
			});

			for (let s = 0; s < ROUTE_CURVE_SEGS; s++) {
				for (let k = 0; k < 2; k++) {
					const t = (s + k) / ROUTE_CURVE_SEGS;
					const omt = 1 - t;
					const w0 = omt * omt;
					const w1 = 2 * omt * t;
					const w2 = t * t;
					const p3 = ptr * 3;
					posArr[p3] = w0 * ax + w1 * mx + w2 * bx;
					posArr[p3 + 1] = w0 * ay + w1 * my + w2 * by;
					posArr[p3 + 2] = w0 * az + w1 * mz + w2 * bz;

					colArr[p3] = r0 * omt + r1 * t;
					colArr[p3 + 1] = g0 * omt + g1 * t;
					colArr[p3 + 2] = b0 * omt + b1 * t;
					ptr++;
				}
			}
		}

		this.routeEdgeGeo.setDrawRange(0, ptr);
		(this.routeEdgeGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
		(this.routeEdgeGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
	}

	private updateActivePathways(): void {
		this.cascadeSegments.length = 0;
		this.updateRoutePathways();

		const focusId = this.hoveredId ?? this.activeNoteId;
		if (focusId === null) {
			this.activeEdgeGeo.setDrawRange(0, 0);
			this.cascadePulsePoints.visible = this.cascadeSegments.length > 0;
			return;
		}

		const m = this.morphValue;
		const ax = this.nodeBrainX[focusId] + (this.nodeUnivX[focusId] - this.nodeBrainX[focusId]) * m;
		const ay = this.nodeBrainY[focusId] + (this.nodeUnivY[focusId] - this.nodeBrainY[focusId]) * m;
		const az = this.nodeBrainZ[focusId] + (this.nodeUnivZ[focusId] - this.nodeBrainZ[focusId]) * m;

		const rawLayer1 = this.graph.adjacency.get(focusId) ?? [];
		const layer1Count = Math.min(rawLayer1.length, MAX_L1_EDGES);
		const layer1Step = rawLayer1.length > MAX_L1_EDGES ? rawLayer1.length / MAX_L1_EDGES : 1;

		const sampledL1: number[] = [];
		const layer1Set = new Set<number>();
		for (let i = 0; i < layer1Count; i++) {
			const nid = rawLayer1[Math.floor(i * layer1Step)];
			sampledL1.push(nid);
			layer1Set.add(nid);
		}

		const layer2Edges: Array<[number, number]> = [];
		for (let i = 0; i < sampledL1.length && layer2Edges.length < MAX_L2_EDGES; i++) {
			const n1 = sampledL1[i];
			const adj2 = this.graph.adjacency.get(n1);
			if (!adj2) continue;
			let perNode = 0;
			for (let j = 0; j < adj2.length && perNode < 4 && layer2Edges.length < MAX_L2_EDGES; j++) {
				const n2 = adj2[j];
				if (n2 !== focusId && !layer1Set.has(n2)) {
					layer2Edges.push([n1, n2]);
					perNode++;
				}
			}
		}

		const totalCurves = sampledL1.length + layer2Edges.length;
		if (totalCurves === 0) {
			this.activeEdgeGeo.setDrawRange(0, 0);
			this.cascadePulsePoints.visible = this.cascadeSegments.length > 0;
			return;
		}

		const posArr = this.activeEdgePosArr;
		const colArr = this.activeEdgeColArr;
		let ptr = 0;
		const maxVerts = MAX_ACTIVE_CURVES * ACTIVE_CURVE_SEGS * 2;

		const pushCurve = (
			x0: number, y0: number, z0: number,
			mx: number, my: number, mz: number,
			x1: number, y1: number, z1: number,
			r0: number, g0: number, b0: number,
			r1: number, g1: number, b1: number,
			addPulse: boolean,
		) => {
			if (ptr + ACTIVE_CURVE_SEGS * 2 > maxVerts) return;
			if (addPulse && this.cascadeSegments.length < 96) {
				this.cascadeSegments.push({
					ax: x0, ay: y0, az: z0,
					mx, my, mz,
					bx: x1, by: y1, bz: z1,
					r: (r0 + r1) * 0.5, g: (g0 + g1) * 0.5, b: (b0 + b1) * 0.5,
				});
			}
			for (let s = 0; s < ACTIVE_CURVE_SEGS; s++) {
				for (let k = 0; k < 2; k++) {
					const t = (s + k) / ACTIVE_CURVE_SEGS;
					const omt = 1 - t;
					const w0 = omt * omt;
					const w1 = 2 * omt * t;
					const w2 = t * t;
					const p3 = ptr * 3;
					posArr[p3] = w0 * x0 + w1 * mx + w2 * x1;
					posArr[p3 + 1] = w0 * y0 + w1 * my + w2 * y1;
					posArr[p3 + 2] = w0 * z0 + w1 * mz + w2 * z1;

					colArr[p3] = r0 * omt + r1 * t;
					colArr[p3 + 1] = g0 * omt + g1 * t;
					colArr[p3 + 2] = b0 * omt + b1 * t;
					ptr++;
				}
			}
		};

		for (let i = 0; i < sampledL1.length; i++) {
			const nid = sampledL1[i];
			const bx = this.nodeBrainX[nid] + (this.nodeUnivX[nid] - this.nodeBrainX[nid]) * m;
			const by = this.nodeBrainY[nid] + (this.nodeUnivY[nid] - this.nodeBrainY[nid]) * m;
			const bz = this.nodeBrainZ[nid] + (this.nodeUnivZ[nid] - this.nodeBrainZ[nid]) * m;
			const mx = (ax + bx) * 0.38 + CORE_POS[0] * 0.24 * (1 - m);
			const my = (ay + by) * 0.38 + CORE_POS[1] * 0.24 * (1 - m) + 0.14 * m;
			const mz = (az + bz) * 0.38 + CORE_POS[2] * 0.24 * (1 - m);

			pushCurve(ax, ay, az, mx, my, mz, bx, by, bz, 0.98, 1.0, 1.0, 0.06, 0.94, 1.0, true);
		}

		for (let i = 0; i < layer2Edges.length; i++) {
			const [id1, id2] = layer2Edges[i];
			const x1 = this.nodeBrainX[id1] + (this.nodeUnivX[id1] - this.nodeBrainX[id1]) * m;
			const y1 = this.nodeBrainY[id1] + (this.nodeUnivY[id1] - this.nodeBrainY[id1]) * m;
			const z1 = this.nodeBrainZ[id1] + (this.nodeUnivZ[id1] - this.nodeBrainZ[id1]) * m;
			const x2 = this.nodeBrainX[id2] + (this.nodeUnivX[id2] - this.nodeBrainX[id2]) * m;
			const y2 = this.nodeBrainY[id2] + (this.nodeUnivY[id2] - this.nodeBrainY[id2]) * m;
			const z2 = this.nodeBrainZ[id2] + (this.nodeUnivZ[id2] - this.nodeBrainZ[id2]) * m;
			const mx = (x1 + x2) * 0.44;
			const my = (y1 + y2) * 0.44 + 0.08 * m;
			const mz = (z1 + z2) * 0.44;

			pushCurve(x1, y1, z1, mx, my, mz, x2, y2, z2, 0.88, 0.26, 0.98, 1.0, 0.22, 0.80, false);
		}

		this.activeEdgeGeo.setDrawRange(0, ptr);
		(this.activeEdgeGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
		(this.activeEdgeGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
		this.cascadePulsePoints.visible = this.cascadeSegments.length > 0;
	}

	private refreshNodeColors(): void {
		const arr = this.colorAttr.array as Float32Array;
		const nodes = this.graph.nodes;
		const lens = this.visualLens;

		for (let i = 0; i < nodes.length; i++) {
			const n = nodes[i];
			const i3 = i * 3;
			if (lens === "lobes") {
				arr[i3] = n.color[0];
				arr[i3 + 1] = n.color[1];
				arr[i3 + 2] = n.color[2];
			} else if (lens === "heatmap") {
				const t = Math.log1p(n.degree) / this.maxLogDegree;
				const [r, g, b] = thermalPlasma(t);
				arr[i3] = r;
				arr[i3 + 1] = g;
				arr[i3 + 2] = b;
			} else if (lens === "recency") {
				const [r, g, b] = recencyPalette(n.birthNorm);
				arr[i3] = r;
				arr[i3 + 1] = g;
				arr[i3 + 2] = b;
			} else {
				if (n.degree <= 1) {
					arr[i3] = 1.0;
					arr[i3 + 1] = n.degree === 0 ? 0.28 : 0.56;
					arr[i3 + 2] = n.degree === 0 ? 0.36 : 0.24;
				} else {
					arr[i3] = 0.22;
					arr[i3 + 1] = 0.30;
					arr[i3 + 2] = 0.52;
				}
			}
		}
		this.colorAttr.needsUpdate = true;
	}

	private refreshHighlights(): void {
		const arr = this.highlightAttr.array as Float32Array;
		const nodes = this.graph.nodes;
		const focusId = this.hoveredId ?? this.activeNoteId;
		const hasRoute = this.routeNodeSet !== null && this.routeNodeSet.size > 0;
		const hasSearch = this.searchMatchSet !== null && this.searchMatchSet.size > 0;
		const isOrphanLens = this.visualLens === "orphans";
		const hasFilter = hasSearch || focusId !== null || hasRoute || isOrphanLens;

		this.starMaterial.uniforms.uHasFilter.value = hasFilter ? 1.0 : 0.0;

		const layer1Set = new Set<number>();
		const layer2Set = new Set<number>();
		if (focusId !== null) {
			const adj1 = this.graph.adjacency.get(focusId);
			if (adj1) {
				const maxL2Seeds = Math.min(adj1.length, 160);
				for (let idx = 0; idx < adj1.length; idx++) {
					layer1Set.add(adj1[idx]);
				}
				for (let idx = 0; idx < maxL2Seeds && layer2Set.size < 450; idx++) {
					const id1 = adj1[idx];
					const adj2 = this.graph.adjacency.get(id1);
					if (!adj2) continue;
					const lim = Math.min(5, adj2.length);
					for (let j = 0; j < lim; j++) {
						const id2 = adj2[j];
						if (id2 !== focusId && !layer1Set.has(id2)) {
							layer2Set.add(id2);
						}
					}
				}
			}
		}

		for (let i = 0; i < nodes.length; i++) {
			if (hasRoute && this.routeNodeSet!.has(i)) {
				arr[i] = 3.8;
			} else if (i === focusId) {
				arr[i] = 3.2;
			} else if (layer1Set.has(i)) {
				arr[i] = 2.2;
			} else if (layer2Set.has(i)) {
				arr[i] = 1.5;
			} else if (hasSearch) {
				arr[i] = this.searchMatchSet!.has(i) ? 2.2 : 0.0;
			} else if (isOrphanLens) {
				arr[i] = nodes[i].degree <= 1 ? 1.0 : 0.0;
			} else {
				arr[i] = 0.0;
			}
		}
		this.highlightAttr.needsUpdate = true;
		this.updateActivePathways();
	}

	// --- Public API ---

	public setMode(mode: ViewMode): void {
		if (this.mode === mode) return;
		this.mode = mode;
		this.morphTarget = mode === "universe" ? 1.0 : 0.0;
		this.centerView();
		this.callbacks.onModeChange?.(mode);
	}

	public toggleMode(): ViewMode {
		const next: ViewMode = this.mode === "brain" ? "universe" : "brain";
		this.setMode(next);
		return next;
	}

	public getMode(): ViewMode {
		return this.mode;
	}

	public setAutoRotate(enabled: boolean): void {
		this.autoRotate = enabled;
	}

	public setRotationSpeed(speed: number): void {
		this.rotationSpeed = Math.max(0.0, Math.min(5.0, speed));
	}

	public setPulseSpeed(speed: number): void {
		this.pulseSpeed = Math.max(0.0, Math.min(5.0, speed));
	}

	public setCameraSpeed(speed: number): void {
		this.cameraSpeed = Math.max(0.2, Math.min(4.0, speed));
	}

	public setShowLinks(enabled: boolean): void {
		this.showLinks = enabled;
		this.edgeLines.visible = enabled;
		this.syncPulseAndDustVisibility();
	}

	public setShowBrainShell(enabled: boolean): void {
		this.showBrainShell = enabled;
		this.brainShellMesh.visible = enabled && this.morphValue < 0.44;
	}

	public setShowPulses(enabled: boolean): void {
		this.showPulses = enabled;
		this.syncPulseAndDustVisibility();
	}

	public setShowNebulae(enabled: boolean): void {
		this.showNebulae = enabled;
		if (!enabled) {
			this.coreGlowSprite.visible = false;
			this.universeHaloRing.visible = false;
			for (let i = 0; i < this.nebulaSprites.length; i++) {
				this.nebulaSprites[i].sprite.visible = false;
			}
		}
	}

	public setShowCosmos(enabled: boolean): void {
		this.showCosmos = enabled;
		this.bgStars.visible = enabled;
		this.syncPulseAndDustVisibility();
	}

	private syncPulseAndDustVisibility(): void {
		const isTurbo = this.perfMode === "turbo";
		this.dustPoints.visible = this.showCosmos && !isTurbo;
		this.pulsePoints.visible = this.showLinks && this.showPulses && !isTurbo && this.pulseData.length > 0;
	}

	public setNodeScale(scale: number): void {
		this.starMaterial.uniforms.uNodeScale.value = Math.max(0.4, Math.min(2.4, scale));
	}

	public setLinkOpacityMultiplier(mult: number): void {
		this.edgeOpacityMult = Math.max(0.1, Math.min(3.5, mult));
		this.edgeMaterial.uniforms.uOpacity.value = this.baseEdgeOpacity * this.edgeOpacityMult;
	}

	public setVisualLens(lens: VisualLensMode): void {
		if (this.visualLens === lens) return;
		this.visualLens = lens;
		this.refreshNodeColors();
		this.refreshHighlights();
	}

	public getVisualLens(): VisualLensMode {
		return this.visualLens;
	}

	public setPerformanceMode(mode: PerformanceMode): void {
		this.perfMode = mode;
		const pr = this.computeTargetPixelRatio();
		this.renderer.setPixelRatio(pr);
		this.renderer.setSize(this.canvasWidth, this.canvasHeight, false);
		this.starMaterial.uniforms.uPixelRatio.value = pr;
		this.dustMaterial.uniforms.uPixelRatio.value = pr;
		this.bgStarsMat.uniforms.uPixelRatio.value = pr;

		this.syncPulseAndDustVisibility();
	}

	public getPerformanceMode(): PerformanceMode {
		return this.perfMode;
	}

	public getCurrentFps(): number {
		return this.currentFps;
	}

	public setTimeProgress(progress: number): void {
		this.timeProgress = Math.max(0, Math.min(1, progress));
		this.starMaterial.uniforms.uTimeProgress.value = this.timeProgress;
		this.edgeMaterial.uniforms.uTimeProgress.value = this.timeProgress;
		this.dustMaterial.uniforms.uTimeProgress.value = this.timeProgress;
	}

	public setActiveNotePath(path: string | null): void {
		this.activeNoteId = path ? (this.pathToId.get(path) ?? null) : null;
		this.refreshHighlights();
	}

	public getActiveNoteId(): number | null {
		return this.activeNoteId;
	}

	public setZoneExploreEnabled(enabled: boolean): void {
		this.zoneExploreEnabled = enabled;
		if (!enabled) {
			this.hoveredFolderIndex = null;
			this.syncHoveredFolderUniforms();
			this.callbacks.onZoneHover?.(null, 0, 0);
		}
	}

	/** Allows the left sidebar to highlight a colored zone in 3D on hover */
	public setHoveredFolder(folderIndex: number | null): void {
		this.externalHoverFolder = folderIndex;
		this.syncHoveredFolderUniforms();
	}

	private getEffectiveHoveredFolder(): number | null {
		if (this.filteredFolderIndex !== null) return null;
		return this.externalHoverFolder ?? this.hoveredFolderIndex;
	}

	private syncHoveredFolderUniforms(): void {
		const active = this.getEffectiveHoveredFolder();
		const val = active !== null ? active : -1.0;
		this.starMaterial.uniforms.uHoveredFolder.value = val;
		this.edgeMaterial.uniforms.uHoveredFolder.value = val;
		this.dustMaterial.uniforms.uHoveredFolder.value = val;
		this.brainShellMat.uniforms.uHoveredFolder.value = val;
		if (active !== null && this.graph.folders[active]) {
			const f = this.graph.folders[active];
			(this.brainShellMat.uniforms.uHoveredZoneCenter.value as THREE.Vector3).set(
				f.brainCentroid[0],
				f.brainCentroid[1],
				f.brainCentroid[2],
			);
			(this.brainShellMat.uniforms.uHoveredZoneColor.value as THREE.Vector3).set(
				f.colorRgb[0],
				f.colorRgb[1],
				f.colorRgb[2],
			);
		}
	}

	public setFolderFilter(folderIndex: number | null): void {
		this.filteredFolderIndex = folderIndex;
		this.hoveredFolderIndex = null;
		this.externalHoverFolder = null;
		const isoVal = folderIndex !== null ? folderIndex : -1.0;
		const isoFlag = folderIndex !== null ? 1.0 : 0.0;
		this.starMaterial.uniforms.uIsolatedFolder.value = isoVal;
		this.edgeMaterial.uniforms.uIsolatedFolder.value = isoVal;
		this.dustMaterial.uniforms.uIsolated.value = isoFlag;
		this.brainShellMat.uniforms.uIsolated.value = isoFlag;
		this.syncHoveredFolderUniforms();
		this.callbacks.onZoneHover?.(null, 0, 0);

		if (folderIndex !== null && this.activeNoteId !== null) {
			if (this.graph.nodes[this.activeNoteId]?.folderIndex !== folderIndex) {
				this.activeNoteId = null;
			}
		}

		this.centerView();
		this.refreshHighlights();
	}

	private centerView(): void {
		const folder = this.filteredFolderIndex === null ? null : this.graph.folders[this.filteredFolderIndex];
		if (folder) {
			this.desiredTarget.fromArray(this.mode === "brain" ? folder.brainCentroid : folder.universeCentroid);
			this.desiredSpherical.radius = this.mode === "brain" ? 1.95 : 1.85;
		} else {
			this.desiredTarget.set(0, 0, 0);
			this.desiredSpherical.radius = this.mode === "brain" ? 4.25 : 6.2;
		}
	}

	public setSearchMatches(ids: number[] | null): void {
		this.searchMatchSet = ids && ids.length > 0 ? new Set(ids) : null;
		this.refreshHighlights();
	}

	public findShortestPath(startId: number, endId: number): number[] | null {
		if (startId === endId) return [startId];
		const n = this.graph.nodes.length;
		if (startId < 0 || startId >= n || endId < 0 || endId >= n) return null;

		const parent = new Int32Array(n);
		parent.fill(-1);
		parent[startId] = startId;

		const queue = new Int32Array(n);
		let head = 0;
		let tail = 0;
		queue[tail++] = startId;

		while (head < tail) {
			const cur = queue[head++];
			const adj = this.graph.adjacency.get(cur);
			if (!adj) continue;
			for (let i = 0; i < adj.length; i++) {
				const nxt = adj[i];
				if (parent[nxt] !== -1) continue;
				parent[nxt] = cur;
				if (nxt === endId) {
					const path: number[] = [];
					let p = endId;
					while (p !== startId) {
						path.push(p);
						p = parent[p];
					}
					path.push(startId);
					path.reverse();
					return path;
				}
				queue[tail++] = nxt;
			}
		}
		return null;
	}

	public setPathHighlight(pathIds: number[] | null): void {
		if (!pathIds || pathIds.length === 0) {
			this.routeNodeIds = null;
			this.routeNodeSet = null;
			this.refreshHighlights();
			return;
		}
		this.routeNodeIds = pathIds;
		this.routeNodeSet = new Set(pathIds);
		this.frameNodes(pathIds);
		this.refreshHighlights();
	}

	public hasActiveRoute(): boolean {
		return this.routeNodeIds !== null && this.routeNodeIds.length > 0;
	}

	public frameNodes(nodeIds: number[]): void {
		if (nodeIds.length === 0) return;
		const m = this.morphValue;
		let sx = 0, sy = 0, sz = 0;
		for (let i = 0; i < nodeIds.length; i++) {
			const id = nodeIds[i];
			sx += this.nodeBrainX[id] + (this.nodeUnivX[id] - this.nodeBrainX[id]) * m;
			sy += this.nodeBrainY[id] + (this.nodeUnivY[id] - this.nodeBrainY[id]) * m;
			sz += this.nodeBrainZ[id] + (this.nodeUnivZ[id] - this.nodeBrainZ[id]) * m;
		}
		const cx = sx / nodeIds.length;
		const cy = sy / nodeIds.length;
		const cz = sz / nodeIds.length;

		let maxDist = 0.4;
		for (let i = 0; i < nodeIds.length; i++) {
			const id = nodeIds[i];
			const px = this.nodeBrainX[id] + (this.nodeUnivX[id] - this.nodeBrainX[id]) * m - cx;
			const py = this.nodeBrainY[id] + (this.nodeUnivY[id] - this.nodeBrainY[id]) * m - cy;
			const pz = this.nodeBrainZ[id] + (this.nodeUnivZ[id] - this.nodeBrainZ[id]) * m - cz;
			const d = Math.sqrt(px * px + py * py + pz * pz);
			if (d > maxDist) maxDist = d;
		}
		this.desiredTarget.set(cx, cy, cz);
		this.desiredSpherical.radius = Math.max(1.85, Math.min(6.5, maxDist * 2.5 + 1.3));
	}

	public flyToNode(nodeId: number, radius = 2.15): void {
		const n = this.graph.nodes[nodeId];
		if (!n) return;
		const pos = this.mode === "brain" ? n.brainPos : n.universePos;
		this.desiredTarget.set(pos[0], pos[1], pos[2]);
		this.desiredSpherical.radius = radius;
		this.activeNoteId = nodeId;
		this.refreshHighlights();
	}

	public selectNodeForPreview(nodeId: number): void {
		this.activeNoteId = nodeId;
		this.refreshHighlights();
	}

	public resetCamera(): void {
		this.centerView();
		this.desiredSpherical.phi = Math.PI * 0.48;
		// Take the shortest arc even after many complete auto-rotations.
		const delta = 0.16 - this.spherical.theta;
		this.desiredSpherical.theta = this.spherical.theta + Math.atan2(Math.sin(delta), Math.cos(delta));
	}

	// --- Pointer & Throttled Per-Frame Picking ---

	private clearHover(): void {
		this.pendingPick = false;
		this.renderer.domElement.style.cursor = "";
		if (this.hoveredId !== null) {
			this.hoveredId = null;
			this.refreshHighlights();
			this.callbacks.onHover(null, 0, 0);
		}
		if (this.hoveredFolderIndex !== null) {
			this.hoveredFolderIndex = null;
			this.syncHoveredFolderUniforms();
			this.callbacks.onZoneHover?.(null, 0, 0);
		}
	}

	private bindEvents(): void {
		const el = this.renderer.domElement;

		el.addEventListener("pointerenter", () => {
			this.cachedRect = el.getBoundingClientRect();
		});

		el.addEventListener("pointerleave", () => {
			this.pointerOverCanvas = false;
			this.clearHover();
		});

		el.addEventListener("lostpointercapture", (e) => {
			if (!e.isPrimary) return;
			this.isDragging = false;
			this.isPanning = false;
		});

		el.addEventListener("pointerdown", (e: PointerEvent) => {
			if (!e.isPrimary) return;
			this.cachedRect = el.getBoundingClientRect();
			this.isDragging = true;
			this.isPanning = e.button === 2 || e.shiftKey;
			this.dragMoved = false;
			this.pointerOverCanvas = false;
			this.clearHover();
			this.dragStart = this.lastPointer = { x: e.clientX, y: e.clientY };
			el.setPointerCapture(e.pointerId);
		});

		el.addEventListener("pointermove", (e: PointerEvent) => {
			if (!e.isPrimary) return;
			if (this.isDragging) {
				const dx = e.clientX - this.lastPointer.x;
				const dy = e.clientY - this.lastPointer.y;
				if (Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y) > 4) this.dragMoved = true;
				this.lastPointer = { x: e.clientX, y: e.clientY };

				if (this.isPanning) {
					const panScale = this.desiredSpherical.radius * 0.0014;
					this.tmpRight.setFromMatrixColumn(this.camera.matrix, 0);
					this.tmpUp.setFromMatrixColumn(this.camera.matrix, 1);
					this.desiredTarget.addScaledVector(this.tmpRight, -dx * panScale);
					this.desiredTarget.addScaledVector(this.tmpUp, dy * panScale);
				} else {
					this.desiredSpherical.theta -= dx * 0.0065;
					this.desiredSpherical.phi = Math.max(
						0.12,
						Math.min(Math.PI - 0.12, this.desiredSpherical.phi - dy * 0.0065),
					);
				}
				return;
			}

			this.pointerOverCanvas = e.pointerType !== "touch";
			const rect = this.cachedRect ?? (this.cachedRect = el.getBoundingClientRect());
			this.pickScreenX = e.clientX - rect.left;
			this.pickScreenY = e.clientY - rect.top;
			this.pendingPick = true;
		});

		el.addEventListener("pointerup", (e: PointerEvent) => {
			if (!e.isPrimary) return;
			if (this.isDragging && !this.dragMoved && e.button === 0) {
				const rect = el.getBoundingClientRect();
				this.cachedRect = rect;
				const sx = e.clientX - rect.left;
				const sy = e.clientY - rect.top;

				// In overview mode with Zone Explore active: clicking a colored zone opens its folder notes!
				if (this.zoneExploreEnabled && this.filteredFolderIndex === null && !this.hasActiveRoute() && !(this.searchMatchSet && this.searchMatchSet.size > 0)) {
					const zoneIdx = this.pickZoneAt(sx, sy, rect.width, rect.height);
					if (zoneIdx !== null) {
						this.callbacks.onZoneClick?.(zoneIdx);
					}
				} else {
					const picked = this.pickNodeAt(sx, sy, rect.width, rect.height);
					if (picked !== null) {
						this.activeNoteId = picked;
						this.refreshHighlights();
						this.callbacks.onClick(this.graph.nodes[picked], e);
					}
				}
			}
			this.isDragging = false;
			this.isPanning = false;
			try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
		});

		el.addEventListener("wheel", (e: WheelEvent) => {
			e.preventDefault();
			this.clearHover();
			const rect = el.getBoundingClientRect();
			this.pickScreenX = e.clientX - rect.left;
			this.pickScreenY = e.clientY - rect.top;
			this.pointerOverCanvas = true;
			this.nextPickTime = performance.now() + 160;
			const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1;
			const factor = Math.exp(e.deltaY * unit * 0.0012);
			this.desiredSpherical.radius = Math.max(1.1, Math.min(18.0, this.desiredSpherical.radius * factor));
		}, { passive: false });

		el.addEventListener("dblclick", () => {
			this.resetCamera();
		});

		el.addEventListener("contextmenu", (e) => e.preventDefault());
	}

	private pickNodeAt(x: number, y: number, w: number, h: number): number | null {
		const count = this.graph.nodes.length;
		if (count === 0 || w <= 0 || h <= 0) return null;

		this.camera.updateMatrixWorld();
		this.tmpViewProj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
		const e = this.tmpViewProj.elements;
		const e0 = e[0], e1 = e[1], e2 = e[2], e3 = e[3];
		const e4 = e[4], e5 = e[5], e6 = e[6], e7 = e[7];
		const e8 = e[8], e9 = e[9], e10 = e[10], e11 = e[11];
		const e12 = e[12], e13 = e[13], e14 = e[14], e15 = e[15];

		const bx = this.nodeBrainX;
		const by = this.nodeBrainY;
		const bz = this.nodeBrainZ;
		const ux = this.nodeUnivX;
		const uy = this.nodeUnivY;
		const uz = this.nodeUnivZ;
		const birth = this.nodeBirth;
		const folder = this.nodeFolder;

		const m = this.morphValue;
		const tp = this.timeProgress;
		const iso = this.filteredFolderIndex;
		const halfW = w * 0.5;
		const halfH = h * 0.5;
		const thresholdSq = 13 * 13;

		let bestId = -1;
		let bestScore = Infinity;

		for (let i = 0; i < count; i++) {
			if (birth[i] > tp) continue;
			if (iso !== null && folder[i] !== iso) continue;

			const px = bx[i] + (ux[i] - bx[i]) * m;
			const py = by[i] + (uy[i] - by[i]) * m;
			const pz = bz[i] + (uz[i] - bz[i]) * m;

			const cw = e3 * px + e7 * py + e11 * pz + e15;
			if (cw <= 0.0001) continue;
			const invW = 1.0 / cw;
			const ndcZ = (e2 * px + e6 * py + e10 * pz + e14) * invW;
			if (ndcZ < -1 || ndcZ > 1) continue;

			const ndcX = (e0 * px + e4 * py + e8 * pz + e12) * invW;
			const sx = (ndcX + 1.0) * halfW;
			const dx = sx - x;
			if (dx > 13 || dx < -13) continue;

			const ndcY = (e1 * px + e5 * py + e9 * pz + e13) * invW;
			const sy = (1.0 - ndcY) * halfH;
			const dy = sy - y;
			const dSq = dx * dx + dy * dy;

			if (dSq < thresholdSq) {
				const score = dSq + ndcZ * 25;
				if (score < bestScore) {
					bestScore = score;
					bestId = i;
				}
			}
		}
		return bestId >= 0 ? bestId : null;
	}

	/** Picks the front-facing colored folder zone under cursor (prioritizes front surface depth) */
	private pickZoneAt(x: number, y: number, w: number, h: number): number | null {
		const count = this.graph.nodes.length;
		if (count === 0 || w <= 0 || h <= 0) return null;

		this.camera.updateMatrixWorld();
		this.tmpViewProj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
		const e = this.tmpViewProj.elements;
		const e0 = e[0], e1 = e[1], e2 = e[2], e3 = e[3];
		const e4 = e[4], e5 = e[5], e6 = e[6], e7 = e[7];
		const e8 = e[8], e9 = e[9], e10 = e[10], e11 = e[11];
		const e12 = e[12], e13 = e[13], e14 = e[14], e15 = e[15];

		const bx = this.nodeBrainX;
		const by = this.nodeBrainY;
		const bz = this.nodeBrainZ;
		const ux = this.nodeUnivX;
		const uy = this.nodeUnivY;
		const uz = this.nodeUnivZ;
		const birth = this.nodeBirth;
		const folder = this.nodeFolder;

		const m = this.morphValue;
		const tp = this.timeProgress;
		const halfW = w * 0.5;
		const halfH = h * 0.5;
		const radius = 34;
		const radiusSq = radius * radius;

		let bestFolder = -1;
		let bestScore = Infinity;

		for (let i = 0; i < count; i++) {
			if (birth[i] > tp) continue;

			const px = bx[i] + (ux[i] - bx[i]) * m;
			const py = by[i] + (uy[i] - by[i]) * m;
			const pz = bz[i] + (uz[i] - bz[i]) * m;

			const cw = e3 * px + e7 * py + e11 * pz + e15;
			if (cw <= 0.0001) continue;
			const invW = 1.0 / cw;
			const ndcZ = (e2 * px + e6 * py + e10 * pz + e14) * invW;
			if (ndcZ < -1 || ndcZ > 1) continue;

			const ndcX = (e0 * px + e4 * py + e8 * pz + e12) * invW;
			const sx = (ndcX + 1.0) * halfW;
			const dx = sx - x;
			if (dx > radius || dx < -radius) continue;

			const ndcY = (e1 * px + e5 * py + e9 * pz + e13) * invW;
			const sy = (1.0 - ndcY) * halfH;
			const dy = sy - y;
			const dSq = dx * dx + dy * dy;

			if (dSq < radiusSq) {
				// Strongly prefer front-facing surface points over back-hemisphere points
				const score = ndcZ * 260 + dSq * 0.09;
				if (score < bestScore) {
					bestScore = score;
					bestFolder = folder[i];
				}
			}
		}

		// Fallback: check folder centroids for small/sparse folders
		if (bestFolder < 0 && tp === 1) {
			const folders = this.graph.folders;
			const cRadSq = 56 * 56;
			for (let fi = 0; fi < folders.length; fi++) {
				const f = folders[fi];
				const px = f.brainCentroid[0] + (f.universeCentroid[0] - f.brainCentroid[0]) * m;
				const py = f.brainCentroid[1] + (f.universeCentroid[1] - f.brainCentroid[1]) * m;
				const pz = f.brainCentroid[2] + (f.universeCentroid[2] - f.brainCentroid[2]) * m;
				const cw = e3 * px + e7 * py + e11 * pz + e15;
				if (cw <= 0.0001) continue;
				const invW = 1.0 / cw;
				const ndcZ = (e2 * px + e6 * py + e10 * pz + e14) * invW;
				if (ndcZ < -1 || ndcZ > 1) continue;
				const sx = ((e0 * px + e4 * py + e8 * pz + e12) * invW + 1.0) * halfW;
				const sy = (1.0 - (e1 * px + e5 * py + e9 * pz + e13) * invW) * halfH;
				const dSq = (sx - x) * (sx - x) + (sy - y) * (sy - y);
				if (dSq < cRadSq) {
					const score = ndcZ * 260 + dSq * 0.09;
					if (score < bestScore) {
						bestScore = score;
						bestFolder = fi;
					}
				}
			}
		}

		return bestFolder >= 0 ? bestFolder : null;
	}

	private updateCameraTransform(): void {
		this.tmpOffset.setFromSpherical(this.spherical);
		this.camera.position.copy(this.target).add(this.tmpOffset);
		this.camera.lookAt(this.target);
	}

	private updatePulses(dt: number): void {
		const m = this.morphValue;
		const pSpeed = this.pulseSpeed;

		if (this.pulsePoints.visible && this.pulseData.length > 0 && pSpeed > 0) {
			const edges = this.graph.edges;
			const nodes = this.graph.nodes;
			const bxArr = this.nodeBrainX, byArr = this.nodeBrainY, bzArr = this.nodeBrainZ;
			const uxArr = this.nodeUnivX, uyArr = this.nodeUnivY, uzArr = this.nodeUnivZ;
			const birthArr = this.nodeBirth, folderArr = this.nodeFolder;
			const pos = this.pulsePositions;
			const col = this.pulseColors;
			const tp = this.timeProgress;
			const iso = this.filteredFolderIndex;
			const oneMinusM = 1 - m;

			for (let i = 0; i < this.pulseData.length; i++) {
				const p = this.pulseData[i];
				p.t += dt * p.speed * pSpeed;
				if (p.t >= 1) {
					p.t %= 1.0;
					p.edgeIdx = Math.floor(Math.random() * edges.length);
				}
				const e = edges[p.edgeIdx];
				const si = e.source;
				const ti = e.target;
				const i3 = i * 3;
				if (
					birthArr[si] > tp || birthArr[ti] > tp ||
					(iso !== null && (folderArr[si] !== iso || folderArr[ti] !== iso))
				) {
					pos[i3] = 9999;
					continue;
				}

				const ax = bxArr[si] + (uxArr[si] - bxArr[si]) * m;
				const ay = byArr[si] + (uyArr[si] - byArr[si]) * m;
				const az = bzArr[si] + (uzArr[si] - bzArr[si]) * m;
				const bx = bxArr[ti] + (uxArr[ti] - bxArr[ti]) * m;
				const by = byArr[ti] + (uyArr[ti] - byArr[ti]) * m;
				const bz = bzArr[ti] + (uzArr[ti] - bzArr[ti]) * m;

				const mx = (ax + bx) * 0.38 + CORE_POS[0] * 0.24 * oneMinusM;
				const my = (ay + by) * 0.38 + CORE_POS[1] * 0.24 * oneMinusM + 0.14 * m;
				const mz = (az + bz) * 0.38 + CORE_POS[2] * 0.24 * oneMinusM;

				const t = p.t;
				const omt = 1 - t;
				const w0 = omt * omt;
				const w1 = 2 * omt * t;
				const w2 = t * t;
				pos[i3] = w0 * ax + w1 * mx + w2 * bx;
				pos[i3 + 1] = w0 * ay + w1 * my + w2 * by;
				pos[i3 + 2] = w0 * az + w1 * mz + w2 * bz;

				const ca = nodes[si].color;
				const cb = nodes[ti].color;
				col[i3] = Math.min(1, ca[0] * omt + cb[0] * t + 0.50);
				col[i3 + 1] = Math.min(1, ca[1] * omt + cb[1] * t + 0.50);
				col[i3 + 2] = Math.min(1, ca[2] * omt + cb[2] * t + 0.50);
			}
			(this.pulsePoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
			(this.pulsePoints.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
		}

		if (this.cascadePulsePoints.visible && this.cascadeSegments.length > 0 && pSpeed > 0) {
			const segs = this.cascadeSegments;
			const segLen = segs.length;
			const pos = this.cascadePulsePos;
			const col = this.cascadePulseCol;
			for (let i = 0; i < CASCADE_PULSE_COUNT; i++) {
				this.cascadeProgress[i] = (this.cascadeProgress[i] + dt * (0.58 + (i % 5) * 0.12) * pSpeed) % 1.0;
				const seg = segs[i % segLen];
				const t = this.cascadeProgress[i];
				const omt = 1 - t;
				const w0 = omt * omt;
				const w1 = 2 * omt * t;
				const w2 = t * t;
				const i3 = i * 3;
				pos[i3] = w0 * seg.ax + w1 * seg.mx + w2 * seg.bx;
				pos[i3 + 1] = w0 * seg.ay + w1 * seg.my + w2 * seg.by;
				pos[i3 + 2] = w0 * seg.az + w1 * seg.mz + w2 * seg.bz;

				col[i3] = Math.min(1, seg.r + 0.55);
				col[i3 + 1] = Math.min(1, seg.g + 0.55);
				col[i3 + 2] = Math.min(1, seg.b + 0.50);
			}
			(this.cascadePulsePoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
			(this.cascadePulsePoints.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
		}
	}

	private animate = (): void => {
		if (this.disposed) return;
		this.animFrameId = requestAnimationFrame(this.animate);

		if (document.hidden || this.canvasWidth < 2 || this.canvasHeight < 2) {
			return;
		}

		const dt = Math.min(0.05, this.clock.getDelta());
		this.waveTime += dt * Math.max(0.12, this.pulseSpeed);

		const prevMorph = this.morphValue;
		// Exact critically damped step preserves velocity when the user reverses mid-flight.
		const omega = 8 * this.cameraSpeed;
		const offset = prevMorph - this.morphTarget;
		const impulse = this.morphVelocity + omega * offset;
		const decay = Math.exp(-omega * dt);
		this.morphValue = this.morphTarget + (offset + impulse * dt) * decay;
		this.morphVelocity = (this.morphVelocity - omega * impulse * dt) * decay;
		if (Math.abs(this.morphTarget - this.morphValue) < 0.0005) {
			this.morphValue = this.morphTarget;
			this.morphVelocity = 0;
		}

		// Update shader uniforms
		this.starMaterial.uniforms.uMorph.value = this.morphValue;
		this.starMaterial.uniforms.uTime.value = this.waveTime;
		this.dustMaterial.uniforms.uMorph.value = this.morphValue;
		this.dustMaterial.uniforms.uTime.value = this.waveTime;
		this.edgeMaterial.uniforms.uMorph.value = this.morphValue;
		this.edgeMaterial.uniforms.uTime.value = this.waveTime;
		this.brainShellMat.uniforms.uMorph.value = this.morphValue;
		this.brainShellMat.uniforms.uTime.value = this.waveTime;
		this.bgStarsMat.uniforms.uTime.value = this.waveTime;
		this.brainShellMesh.visible = this.showBrainShell && this.morphValue < 0.44;

		// Thalamic inner core heartbeat in Brain mode
		const brainFactor = Math.max(0, 1.0 - this.morphValue * 2.1) * (this.filteredFolderIndex === null ? 1.0 : 0.25);
		this.coreGlowSprite.visible = this.showNebulae && brainFactor > 0.02;
		if (this.coreGlowSprite.visible) {
			const beat = 1.0 + Math.sin(this.waveTime * 2.1) * 0.09;
			this.coreGlowSprite.scale.set(1.55 * beat, 1.22 * beat, 1);
			(this.coreGlowSprite.material as THREE.SpriteMaterial).opacity =
				0.30 * brainFactor * (0.2 + 0.8 * this.timeProgress);
		}

		// Observatory equatorial halo ring in Universe mode
		const univFactor = Math.max(0, (this.morphValue - 0.45) / 0.55);
		this.universeHaloRing.visible = this.showNebulae && univFactor > 0.02 && this.filteredFolderIndex === null;
		if (this.universeHaloRing.visible) {
			(this.universeHaloRing.material as THREE.LineBasicMaterial).opacity = 0.36 * univFactor;
			this.universeHaloRing.rotation.z = this.bgStarAngle * 0.6;
		}

		// Volumetric nebula glows per folder (spotlight hovered zone!)
		const hovZone = this.getEffectiveHoveredFolder();
		for (let i = 0; i < this.nebulaSprites.length; i++) {
			const ns = this.nebulaSprites[i];
			const isSelected = this.showNebulae && (this.filteredFolderIndex === null || this.filteredFolderIndex === i);
			ns.sprite.visible = isSelected;
			if (!isSelected) continue;
			ns.sprite.position.lerpVectors(ns.brainPos, ns.universePos, this.morphValue);
			const pulse = 1.0 + Math.sin(this.waveTime * 0.9 + i * 1.3) * 0.07;
			const zoneScaleBoost = hovZone === null ? 1.0 : hovZone === i ? 1.24 : 0.85;
			const s = ns.baseScale * pulse * zoneScaleBoost * (0.95 + 0.38 * this.morphValue);
			ns.sprite.scale.set(s, s, 1);
			const zoneOpacityMult = hovZone === null ? 1.0 : hovZone === i ? 1.95 : 0.14;
			(ns.sprite.material as THREE.SpriteMaterial).opacity =
				Math.min(0.45, (0.14 + 0.22 * this.morphValue) * zoneOpacityMult) * (0.15 + 0.85 * this.timeProgress);
		}

		if (
			prevMorph !== this.morphValue &&
			(this.hoveredId !== null || this.activeNoteId !== null || (this.routeNodeIds && this.routeNodeIds.length > 1))
		) {
			this.updateActivePathways();
		}

		if (this.autoRotate && !this.isDragging && this.rotationSpeed > 0) {
			this.desiredSpherical.theta += dt * 0.09 * this.rotationSpeed;
			this.bgStarAngle += dt * 0.008 * this.rotationSpeed;
		}

		const damp = 1.0 - Math.exp(-7.2 * this.cameraSpeed * dt);
		this.spherical.radius += (this.desiredSpherical.radius - this.spherical.radius) * damp;
		this.spherical.phi += (this.desiredSpherical.phi - this.spherical.phi) * damp;
		this.spherical.theta += (this.desiredSpherical.theta - this.spherical.theta) * damp;
		this.target.lerp(this.desiredTarget, damp);
		this.updateCameraTransform();

		// Recheck a stationary cursor during auto-rotation, bounded for large vaults.
		const pickTime = performance.now();
		if (!this.isDragging && (this.pendingPick || (this.pointerOverCanvas && pickTime >= this.nextPickTime))) {
			this.nextPickTime = pickTime + 100;
			const moved = this.pendingPick;
			this.pendingPick = false;
			const inZoneMode =
				this.zoneExploreEnabled &&
				this.filteredFolderIndex === null &&
				!this.hasActiveRoute() &&
				!(this.searchMatchSet && this.searchMatchSet.size > 0);

			if (inZoneMode) {
				if (this.hoveredId !== null) {
					this.hoveredId = null;
					this.refreshHighlights();
					this.callbacks.onHover(null, 0, 0);
				}
				const zIdx = this.pickZoneAt(this.pickScreenX, this.pickScreenY, this.canvasWidth, this.canvasHeight);
				if (moved || zIdx !== this.hoveredFolderIndex) this.callbacks.onZoneHover?.(zIdx, this.pickScreenX, this.pickScreenY);
				if (zIdx !== this.hoveredFolderIndex) {
					this.hoveredFolderIndex = zIdx;
					this.renderer.domElement.style.cursor = zIdx !== null ? "pointer" : "grab";
					this.syncHoveredFolderUniforms();
				}
			} else {
				if (this.hoveredFolderIndex !== null) {
					this.hoveredFolderIndex = null;
					this.syncHoveredFolderUniforms();
					this.callbacks.onZoneHover?.(null, 0, 0);
				}
				const picked = this.pickNodeAt(this.pickScreenX, this.pickScreenY, this.canvasWidth, this.canvasHeight);
				const changed = picked !== this.hoveredId;
				if (changed) {
					this.hoveredId = picked;
					this.renderer.domElement.style.cursor = picked !== null ? "pointer" : "grab";
					this.refreshHighlights();
				}
				if (moved || changed) this.callbacks.onHover(
					picked !== null ? this.graph.nodes[picked] : null,
					this.pickScreenX,
					this.pickScreenY,
				);
			}
		}

		this.bgStars.rotation.y = this.bgStarAngle;
		this.updatePulses(dt);

		this.renderer.render(this.scene, this.camera);

		this.fpsFrames++;
		const now = performance.now();
		const elapsedMs = now - this.fpsLastTs;
		if (elapsedMs >= 500) {
			this.currentFps = Math.round((this.fpsFrames * 1000) / elapsedMs);
			this.fpsFrames = 0;
			this.fpsLastTs = now;
			this.callbacks.onFpsUpdate?.(this.currentFps);
		}
	};

	private handleResize(): void {
		if (this.disposed) return;
		this.canvasWidth = Math.max(1, this.container.clientWidth);
		this.canvasHeight = Math.max(1, this.container.clientHeight);
		this.cachedRect = this.renderer.domElement.getBoundingClientRect();
		this.camera.aspect = this.canvasWidth / this.canvasHeight;
		// Preserve horizontal framing in portrait panes without changing the user’s orbit.
		this.camera.zoom = Math.min(1, this.camera.aspect / 1.48);
		this.camera.updateProjectionMatrix();
		const pr = this.computeTargetPixelRatio();
		this.renderer.setPixelRatio(pr);
		this.renderer.setSize(this.canvasWidth, this.canvasHeight);
		this.starMaterial.uniforms.uPixelRatio.value = pr;
		this.dustMaterial.uniforms.uPixelRatio.value = pr;
		this.bgStarsMat.uniforms.uPixelRatio.value = pr;
	}

	public dispose(): void {
		this.disposed = true;
		cancelAnimationFrame(this.animFrameId);
		this.resizeObserver.disconnect();
		document.removeEventListener("visibilitychange", this.visibilityHandler);
		this.scene.traverse((obj) => {
			if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line || obj instanceof THREE.Sprite) {
				if ("geometry" in obj && obj.geometry) obj.geometry.dispose();
				if ("material" in obj && obj.material) {
					const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
					for (const m of mats) m.dispose();
				}
			}
		});
		this.glowTexture.dispose();
		this.renderer.dispose();
		this.renderer.domElement.remove();
	}
}
