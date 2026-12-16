import { FolderInfo, GraphEdge, NoteNode, VaultGraph } from "./types";
import { hexToRgb } from "./palette";
import { evaluateBrainstem, evaluateCerebellum, evaluateHemisphere } from "./brain-anatomy";
import { BRAIN_LOBES, BrainLobeId, classifyFoldersToBrainLobes } from "./brain-classifier";

/** Deterministic fast PRNG (Mulberry32) so layout is stable across reloads */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function hashString(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

export function brainCorticalPoint(
	theta: number,
	phi: number,
	side: number,
	shellFrac: number,
): [number, number, number] {
	const ux = Math.cos(theta) * Math.cos(phi);
	const uy = Math.sin(theta) * Math.cos(phi);
	const uz = Math.sin(phi);
	return evaluateHemisphere(ux, uy, uz, side, shellFrac).pos;
}

export function brainCerebellumPoint(
	u: number,
	v: number,
	side: number,
	shellFrac: number,
): [number, number, number] {
	const theta = u * Math.PI * 2;
	const phi = v * Math.PI * 0.5;
	const ux = Math.cos(theta) * Math.cos(phi);
	const uy = Math.sin(theta) * Math.cos(phi);
	const uz = Math.sin(phi);
	return evaluateCerebellum(ux, uy, uz, side, shellFrac).pos;
}

export function brainStemPoint(
	u: number,
	v: number,
	rFrac: number,
): [number, number, number] {
	return evaluateBrainstem(u * Math.PI * 2, v, rFrac).pos;
}

export interface RawNoteInput {
	path: string;
	title: string;
	folder?: string;
	ctime: number;
	tags?: string[];
}

/**
 * Generates both Brain (dynamically organized by semantic brain lobes with sub-region separation)
 * and Universe (spiral galaxy) 3D coordinates for every note in any Obsidian vault.
 */
export function buildVaultGraph(
	rawNotes: RawNoteInput[],
	rawLinks: Array<[string, string]>,
): VaultGraph {
	const pathToId = new Map<string, number>();
	rawNotes.forEach((n, idx) => pathToId.set(n.path, idx));

	// Build edges and adjacency (numeric dedup keys avoid 35k+ string allocations)
	const nLen = rawNotes.length;
	const edges: GraphEdge[] = [];
	const edgeSet = new Set<number>();
	const adjacency = new Map<number, number[]>();
	const degree = new Int32Array(nLen);

	for (const [srcPath, dstPath] of rawLinks) {
		const s = pathToId.get(srcPath);
		const t = pathToId.get(dstPath);
		if (s === undefined || t === undefined || s === t) continue;
		const key = s < t ? s * nLen + t : t * nLen + s;
		if (edgeSet.has(key)) continue;
		edgeSet.add(key);
		edges.push({ source: s, target: t });
		degree[s]++;
		degree[t]++;
		let sList = adjacency.get(s);
		if (!sList) { sList = []; adjacency.set(s, sList); }
		sList.push(t);
		let tList = adjacency.get(t);
		if (!tList) { tList = []; adjacency.set(t, tList); }
		tList.push(s);
	}

	// Group by top-level folder
	const folderMap = new Map<string, number[]>();
	rawNotes.forEach((n, idx) => {
		const slash = n.path.indexOf("/");
		const folder = n.folder || (slash > 0 ? n.path.slice(0, slash) : "Root");
		let list = folderMap.get(folder);
		if (!list) { list = []; folderMap.set(folder, list); }
		list.push(idx);
	});

	// Sort folders by size descending
	const sortedFolderEntries = Array.from(folderMap.entries()).sort(
		(a, b) => b[1].length - a[1].length,
	);

	// Chronological rank-based birthNorm so timeline ALWAYS grows smoothly 0% -> 100%
	const chronoOrder = rawNotes
		.map((n, idx) => ({ idx, t: n.ctime || 0, path: n.path }))
		.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.path.localeCompare(b.path)));

	const birthNormById = new Float32Array(rawNotes.length);
	const sortedTimes: number[] = new Array(rawNotes.length);
	const denom = Math.max(1, rawNotes.length - 1);
	for (let r = 0; r < chronoOrder.length; r++) {
		birthNormById[chronoOrder[r].idx] = r / denom;
		sortedTimes[r] = chronoOrder[r].t || Date.now();
	}
	const minTime = sortedTimes.length > 0 ? sortedTimes[0] : Date.now();
	const maxTime = sortedTimes.length > 0 ? sortedTimes[sortedTimes.length - 1] : Date.now();

	// --- 1. Dynamic Semantic Neuro-Anatomical Classification ---
	const classificationInputs = sortedFolderEntries.map(([folderName, ids]) => {
		const sampleTitles: string[] = [];
		const sampleTags: string[] = [];
		const step = Math.max(1, Math.floor(ids.length / 25));
		for (let i = 0; i < ids.length && sampleTitles.length < 25; i += step) {
			const n = rawNotes[ids[i]];
			sampleTitles.push(n.title);
			if (n.tags) sampleTags.push(...n.tags.slice(0, 64));
		}
		return { folderName, noteCount: ids.length, sampleTitles, sampleTags };
	});

	const lobeAssignments = classifyFoldersToBrainLobes(classificationInputs);

	const folderCount = sortedFolderEntries.length;
	const folders: FolderInfo[] = [];

	// --- 2. Universe Spiral Galaxy Centers per Folder ---
	const galaxyCenters: Array<[number, number, number]> = [];
	const galaxyTilts: Array<[number, number, number]> = [];
	const galaxyRadii: number[] = [];

	const goldenAngle = Math.PI * (3 - Math.sqrt(5));
	for (let fi = 0; fi < folderCount; fi++) {
		const count = sortedFolderEntries[fi][1].length;
		const rng = mulberry32(hashString(sortedFolderEntries[fi][0]) ^ 0x9e3779b9);

		const rBase = folderCount <= 1 ? 0 : 0.62 + Math.sqrt((fi + 0.4) / folderCount) * 2.05;
		const angle = fi * goldenAngle + (rng() - 0.5) * 0.3;
		const gx = Math.cos(angle) * rBase * 1.35;
		const gy = Math.sin(angle) * rBase * 0.80 + (rng() - 0.5) * 0.32;
		const gz = (rng() - 0.5) * 1.25;
		galaxyCenters.push([gx, gy, gz]);

		galaxyTilts.push([
			(rng() - 0.5) * 0.95,
			(rng() - 0.5) * 0.95,
			(rng() - 0.5) * Math.PI,
		]);

		galaxyRadii.push(0.20 + Math.min(0.56, Math.log2(count + 2) * 0.055));
	}

	// --- 3. Compute positions for all notes ---
	const nodes: NoteNode[] = new Array(rawNotes.length);

	sortedFolderEntries.forEach(([folderName, noteIndices], fi) => {
		const assign = lobeAssignments.get(folderName) ?? {
			lobe: "parietal" as BrainLobeId,
			subCol: 0,
			subCols: 1,
			subRow: 0,
			subRows: 1,
			colorHex: "#a855f7",
		};
		const lobeMeta = BRAIN_LOBES[assign.lobe];
		const colorRgb = hexToRgb(assign.colorHex);

		const gCenter = galaxyCenters[fi];
		const gTilt = galaxyTilts[fi];
		const gRadius = galaxyRadii[fi];

		const sortedNotes = [...noteIndices].sort((a, b) => degree[b] - degree[a]);
		const nCount = sortedNotes.length;

		const cx = Math.cos(gTilt[0]), sx = Math.sin(gTilt[0]);
		const cy = Math.cos(gTilt[1]), sy = Math.sin(gTilt[1]);
		const cz = Math.cos(gTilt[2]), sz = Math.sin(gTilt[2]);

		let bSumX = 0, bSumY = 0, bSumZ = 0;
		const arms = nCount > 30 ? 3 : 2;

		// Sub-region bounds with deliberate gap margin (0.12) so multiple folders
		// in the same lobe are visibly separated into distinct cortical sub-islands!
		const colMargin = assign.subCols > 1 ? 0.11 : 0.0;
		const rowMargin = assign.subRows > 1 ? 0.11 : 0.0;
		const u0 = (assign.subCol + colMargin) / assign.subCols;
		const u1 = (assign.subCol + 1 - colMargin) / assign.subCols;
		const v0 = (assign.subRow + rowMargin) / assign.subRows;
		const v1 = (assign.subRow + 1 - rowMargin) / assign.subRows;

		// If a lobe has >= 2 folders, also bias alternating folders onto Left vs Right hemisphere
		// when subRows > 1 for crystal-clear 3D separation!
		sortedNotes.forEach((noteIdx, rank) => {
			const raw = rawNotes[noteIdx];
			const rng = mulberry32(hashString(raw.path));

			// --- Brain Position inside the folder's separated anatomical sub-cell ---
			let brainPos: [number, number, number];
			const side = rng() < 0.5 ? -1 : 1;

			if (assign.lobe === "cerebellum") {
				const cellU = u0 + rng() * (u1 - u0);
				const cellV = v0 + rng() * (v1 - v0);
				// Separate multiple cerebellum folders cleanly across left/right + anterior/posterior bands
				const cbSide = assign.subCols > 1 ? (assign.subCol % 2 === 0 ? -1 : 1) : side;
				const shellFrac = 0.68 + Math.pow(rng(), 0.6) * 0.32;
				brainPos = brainCerebellumPoint(cellU, 0.15 + cellV * 0.78, cbSide, shellFrac);
			} else if (assign.lobe === "brainstem") {
				// Separate brainstem folders cleanly into vertical bands (midbrain / pons / medulla)
				const bandV = v0 + rng() * (v1 - v0);
				const bandU = u0 + rng() * (u1 - u0);
				brainPos = brainStemPoint(bandU, bandV, 0.55 + Math.pow(rng(), 0.5) * 0.45);
			} else {
				// Cerebral cortex lobe (Frontal / Parietal / Occipital / Temporal):
				// u partitions theta (front-to-back arc), v partitions phi (medial-to-lateral band)!
				const isShell = rng() < 0.84;
				const shellFrac = isShell
					? 0.85 + Math.pow(rng(), 0.55) * 0.15
					: 0.45 + rng() * 0.40;

				const uLocal = u0 + rng() * (u1 - u0);
				const vLocal = v0 + rng() * (v1 - v0);

				const theta = lobeMeta.thetaMin + uLocal * (lobeMeta.thetaMax - lobeMeta.thetaMin);
				const phiMin = 0.10;
				const phiMax = Math.PI * 0.49;
				const phi = phiMin + vLocal * (phiMax - phiMin);

				brainPos = brainCorticalPoint(theta, phi, side, shellFrac);
			}

			bSumX += brainPos[0];
			bSumY += brainPos[1];
			bSumZ += brainPos[2];

			// --- Universe Spiral Galaxy Position ---
			const frac = nCount <= 1 ? 0 : rank / (nCount - 1);
			const rNorm = Math.pow(frac, 0.62) * (0.85 + rng() * 0.3);
			const armIdx = rank % arms;
			const armBaseAngle = (armIdx / arms) * Math.PI * 2;
			const spiralTwist = rNorm * 3.8;
			const scatterAngle = (rng() - 0.5) * (0.42 + rNorm * 0.65);
			const angle = armBaseAngle + spiralTwist + scatterAngle;

			const lx = Math.cos(angle) * rNorm * gRadius;
			const ly = Math.sin(angle) * rNorm * gRadius;
			const thickness = (0.14 * (1 - rNorm * 0.65) + 0.03) * gRadius;
			const lz = (rng() + rng() - 1.0) * thickness;

			const x1 = lx * cz - ly * sz;
			const y1 = lx * sz + ly * cz;
			const z1 = lz;

			const y2 = y1 * cx - z1 * sx;
			const z2 = y1 * sx + z1 * cx;
			const x2 = x1;

			const ux = x2 * cy + z2 * sy + gCenter[0];
			const uy = y2 + gCenter[1];
			const uz = -x2 * sy + z2 * cy + gCenter[2];

			const jitter = (rng() - 0.5) * 0.10;
			const starRgb: [number, number, number] = [
				Math.max(0.05, Math.min(1, colorRgb[0] + jitter)),
				Math.max(0.05, Math.min(1, colorRgb[1] + jitter)),
				Math.max(0.05, Math.min(1, colorRgb[2] + jitter)),
			];

			nodes[noteIdx] = {
				id: noteIdx,
				path: raw.path,
				title: raw.title,
				folder: folderName,
				folderIndex: fi,
				lobe: assign.lobe,
				tags: raw.tags ?? [],
				degree: degree[noteIdx],
				ctime: raw.ctime,
				birthNorm: birthNormById[noteIdx],
				brainPos,
				universePos: [ux, uy, uz],
				color: starRgb,
			};
		});

		folders.push({
			name: folderName,
			index: fi,
			lobe: assign.lobe,
			count: nCount,
			colorHex: assign.colorHex,
			colorRgb,
			brainCentroid: [bSumX / nCount, bSumY / nCount, bSumZ / nCount],
			universeCentroid: gCenter,
		});
	});

	return {
		nodes,
		edges,
		folders,
		adjacency,
		sortedTimes,
		minTime,
		maxTime,
	};
}
