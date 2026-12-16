import * as THREE from "three";

/**
 * High-precision procedural 3D human brain anatomy + ridged gyri/sulci folding.
 * Shared by both the sculpted 3D holographic cortical mesh AND the note-star layout
 * so every note sits seamlessly on the real 3D cortical surface.
 *
 * Coordinate system:
 *   +X = Anterior (Frontal pole, right side in profile view)
 *   -X = Posterior (Occipital pole, left side in profile view)
 *   +Y = Superior (Parietal crown)
 *   -Y = Inferior (Temporal base, Cerebellum, Brainstem)
 *   ±Z = Right / Left hemispheres separated by longitudinal fissure
 */

/** Smooth 3D domain-warped ridged folding that mimics serpentine cerebral gyri & sulci */
export function gyriRelief(x: number, y: number, z: number): number {
	// Domain warp to turn regular waves into organic winding serpentine brain folds
	const wx = x * 4.2 + Math.sin(y * 3.6 + z * 2.9) * 0.75 + Math.cos(z * 4.1 - x * 2.3) * 0.45;
	const wy = y * 4.2 + Math.cos(z * 3.8 + x * 3.1) * 0.75 + Math.sin(x * 3.9 + y * 2.4) * 0.45;
	const wz = z * 4.2 + Math.sin(x * 3.7 - y * 3.3) * 0.75 + Math.cos(y * 4.0 + z * 2.7) * 0.45;

	// Primary serpentine gyri ridges: 1 - |sin| creates sharp dark sulcal valleys & rounded gyral crests!
	const n1 = Math.sin(wx * 1.65 + Math.cos(wy * 1.5 + wz * 1.2));
	const n2 = Math.sin(wy * 1.75 + Math.sin(wz * 1.6 - wx * 1.3));
	const n3 = Math.cos(wz * 1.85 + Math.cos(wx * 1.4 + wy * 1.4));

	const ridge1 = 1.0 - Math.abs(n1);
	const ridge2 = 1.0 - Math.abs(n2);
	const ridge3 = 1.0 - Math.abs(n3);

	// Blend primary folds + finer secondary convolutions
	const primary = (ridge1 * 0.44 + ridge2 * 0.34 + ridge3 * 0.22);
	const fine = 1.0 - Math.abs(Math.sin(wx * 3.1 - wy * 2.7 + wz * 2.4));

	// Returns in range [-1, +1]: negative = deep sulcus valley, positive = raised gyrus crest
	return (primary * 0.78 + fine * 0.22) * 2.0 - 1.15;
}

export interface CorticalSample {
	pos: [number, number, number];
	relief: number; // -1 sulcus .. +1 gyrus crest
}

/**
 * Evaluates a point on the left (side = -1) or right (side = +1) cerebral hemisphere
 * given a unit vector (ux, uy, uz) where uz >= 0 is lateral (outward from midline).
 */
export function evaluateHemisphere(
	ux: number,
	uy: number,
	uz: number,
	side: number,
	shellFrac = 1.0,
): CorticalSample {
	const lat = Math.max(0, uz); // 0 on medial wall, 1 on lateral surface

	// Base anatomical proportions of one hemisphere
	let x = ux * 1.46;
	let y = uy * 0.96;
	let z = lat * 0.88;

	// Flatten medial wall cleanly along the longitudinal fissure
	const medialFlat = Math.pow(lat, 0.78);
	z = medialFlat * 0.90;

	// 1. Frontal lobe: full rounded forehead, gentle natural orbital curve (never pointy)
	if (x > 0) {
		const f = Math.min(1, x / 1.46);
		z *= 1.0 - 0.16 * f * f;
		y += 0.05 * Math.sin(f * Math.PI) * (uy > 0 ? 1.0 : 0.25);
		if (y < -0.22) {
			y = -0.22 + (y + 0.22) * (1.0 - 0.42 * f * f);
		}
	}

	// 2. Occipital lobe: rounded posterior pole tucked over cerebellum
	if (x < -0.25) {
		const b = Math.min(1, (-x - 0.25) / 1.21);
		z *= 1.0 - 0.22 * b * b;
		if (y < -0.02) {
			y = -0.02 + (y + 0.02) * (1.0 - 0.62 * Math.min(1, b * 1.1));
		}
	}

	// 3. Parietal crown: smooth anatomical arch
	if (y > 0.15) {
		const dome = Math.exp(-Math.pow((x + 0.10) / 0.92, 2));
		y += 0.08 * dome * Math.min(1, y);
	}

	// 4. Temporal lobe: smooth, natural rounded lateral-inferior curve
	const tX = Math.exp(-Math.pow((x - 0.08) / 0.64, 2));
	const tY = Math.exp(-Math.pow((y + 0.28) / 0.42, 2));
	const tLat = Math.pow(lat, 0.65);
	const temporal = tX * tY * tLat;
	y -= 0.17 * temporal;
	z += 0.12 * temporal;
	x += 0.05 * temporal;

	// 5. Sylvian fissure (lateral sulcus): clean diagonal crease above temporal lobe
	const sylvianLineY = -0.04 + 0.20 * (x - 0.05);
	const sylvian =
		Math.exp(-Math.pow((y - sylvianLineY) / 0.085, 2)) *
		Math.exp(-Math.pow((x - 0.06) / 0.56, 2)) *
		Math.pow(lat, 0.75);

	// 6. Central sulcus (Rolando): gentle diagonal groove
	const centralLineX = 0.14 - 0.24 * y;
	const centralSulcus =
		Math.exp(-Math.pow((x - centralLineX) / 0.07, 2)) *
		Math.max(0, y) *
		Math.pow(lat, 0.5);

	// 7. Gentle smooth vertex displacement (high-res serpentine gyri rendered per-pixel in GLSL!)
	const rawRelief = gyriRelief(x, y, z * side);
	const foldMask = 0.35 + 0.65 * Math.pow(lat, 0.5);
	const relief = Math.max(-1, Math.min(1, rawRelief * foldMask - sylvian * 1.15 - centralSulcus * 0.45));

	const disp = relief * 0.032 * shellFrac;
	const scale = shellFrac + disp;

	const fx = x * scale;
	const fy = (y + 0.14) * scale;
	const fz = (z * scale + 0.032) * side;

	return { pos: [fx, fy, fz], relief };
}

/** Evaluates a point on the left/right Cerebellum lobe with horizontal folia striations */
export function evaluateCerebellum(
	ux: number,
	uy: number,
	uz: number,
	side: number,
	shellFrac = 1.0,
): CorticalSample {
	const lat = Math.max(0, uz);
	// Fine horizontal folia grooves characteristic of the cerebellum
	const folia = 1.0 - Math.abs(Math.sin(uy * 26.0 + ux * 2.5)) * 2.0; // -1..+1
	const r = shellFrac * (1.0 + folia * 0.028);

	const x = -0.78 + ux * 0.45 * r;
	const y = -0.49 + uy * 0.27 * r;
	const z = (0.03 + Math.pow(lat, 0.82) * 0.58 * r) * side;
	return { pos: [x, y, z], relief: folia * 0.85 };
}

/** Evaluates a point on the Brainstem (midbrain + rounded pons + tapering medulla) */
export function evaluateBrainstem(
	angle: number,
	v: number, // 0 = top midbrain -> 1 = bottom medulla
	rFrac = 1.0,
): CorticalSample {
	const y = -0.26 - v * 0.88;
	const ponsBulge = Math.exp(-Math.pow((v - 0.30) / 0.19, 2)) * 0.105;
	const radius = (0.18 - v * 0.068 + ponsBulge) * rFrac;
	const ca = Math.cos(angle);
	const sa = Math.sin(angle);
	// Pons bulges anteriorly (+X)
	const antPons = ponsBulge * Math.max(0, ca) * 0.75;
	const x = -0.24 - v * 0.13 + ca * radius + antPons;
	const z = sa * radius * 0.90;
	const relief = Math.sin(v * 18.0) * 0.25 + ponsBulge * 2.5;
	return { pos: [x, y, z], relief };
}

/**
 * Builds a single merged high-resolution sculpted 3D BufferGeometry for the entire brain:
 * Left Hemisphere + Right Hemisphere + Left/Right Cerebellum + Brainstem.
 * Carries custom attributes `aRelief` (gyrus/sulcus height) and `aRegionColor` (per-vertex lobe RGB).
 */
export function createSculptedBrainGeometry(
	colorForPoint: (pt: [number, number, number]) => [number, number, number],
): THREE.BufferGeometry {
	const positions: number[] = [];
	const colors: number[] = [];
	const reliefs: number[] = [];
	const indices: number[] = [];
	let vertexOffset = 0;

	// Helper to append a parametric grid (u in [0..uSegs], v in [0..vSegs])
	function addSurface(
		uSegs: number,
		vSegs: number,
		evalFn: (u: number, v: number) => CorticalSample,
		colorOverride?: [number, number, number],
		flipWinding = false,
	) {
		for (let iv = 0; iv <= vSegs; iv++) {
			const v = iv / vSegs;
			for (let iu = 0; iu <= uSegs; iu++) {
				const u = iu / uSegs;
				const s = evalFn(u, v);
				positions.push(s.pos[0], s.pos[1], s.pos[2]);
				const rgb = colorOverride ?? colorForPoint(s.pos);
				colors.push(rgb[0], rgb[1], rgb[2]);
				reliefs.push(s.relief);
			}
		}
		const stride = uSegs + 1;
		for (let iv = 0; iv < vSegs; iv++) {
			for (let iu = 0; iu < uSegs; iu++) {
				const a = vertexOffset + iv * stride + iu;
				const b = a + 1;
				const c = a + stride;
				const d = c + 1;
				if (flipWinding) {
					indices.push(a, b, c, b, d, c);
				} else {
					indices.push(a, c, b, b, c, d);
				}
			}
		}
		vertexOffset += (uSegs + 1) * (vSegs + 1);
	}

	// 1. Left & Right Cerebral Hemispheres (high-resolution 84x52 each for crisp gyri!)
	// For side = +1, (b - a) x (c - a) points outward so we need (a, b, c) => flipWinding = true.
	for (const side of [-1, 1]) {
		addSurface(
			84,
			52,
			(u, v) => {
				// Half-sphere: u = azimuth in x-y [0..2PI], v = polar from medial (0) to lateral (1)
				const theta = u * Math.PI * 2;
				const phi = v * Math.PI * 0.5;
				const ux = Math.cos(theta) * Math.cos(phi);
				const uy = Math.sin(theta) * Math.cos(phi);
				const uz = Math.sin(phi);
				return evaluateHemisphere(ux, uy, uz, side, 1.0);
			},
			undefined,
			side > 0,
		);
	}

	// 2. Left & Right Cerebellum Lobes (44x28 each with horizontal folia)
	for (const side of [-1, 1]) {
		addSurface(
			44,
			28,
			(u, v) => {
				const theta = u * Math.PI * 2;
				const phi = v * Math.PI * 0.5;
				const ux = Math.cos(theta) * Math.cos(phi);
				const uy = Math.sin(theta) * Math.cos(phi);
				const uz = Math.sin(phi);
				return evaluateCerebellum(ux, uy, uz, side, 1.0);
			},
			[0.98, 0.82, 0.28],
			side > 0,
		);
	}

	// 3. Brainstem (32x24 sculpted Pons + Medulla)
	addSurface(
		32,
		24,
		(u, v) => evaluateBrainstem(u * Math.PI * 2, v, 1.0),
		[0.86, 0.64, 0.44],
		true,
	);

	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
	geo.setAttribute("aColor", new THREE.Float32BufferAttribute(colors, 3));
	geo.setAttribute("aRelief", new THREE.Float32BufferAttribute(reliefs, 1));
	geo.setIndex(indices);
	geo.computeVertexNormals();
	return geo;
}
