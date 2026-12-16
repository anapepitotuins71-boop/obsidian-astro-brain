import { BrainLobeId } from "./brain-classifier";

export type ViewMode = "brain" | "universe";

export type VisualLensMode = "lobes" | "heatmap" | "recency" | "orphans";

export type PerformanceMode = "auto" | "high" | "turbo";

export interface NoteNode {
	id: number;
	path: string;
	title: string;
	folder: string;
	folderIndex: number;
	lobe: BrainLobeId;
	tags: string[];
	degree: number;
	ctime: number;
	birthNorm: number; // 0..1 normalized creation time
	brainPos: [number, number, number];
	universePos: [number, number, number];
	color: [number, number, number];
}

export interface FolderInfo {
	name: string;
	index: number;
	lobe: BrainLobeId;
	count: number;
	colorHex: string;
	colorRgb: [number, number, number];
	brainCentroid: [number, number, number];
	universeCentroid: [number, number, number];
}

export interface GraphEdge {
	source: number;
	target: number;
}

export interface VaultGraph {
	nodes: NoteNode[];
	edges: GraphEdge[];
	folders: FolderInfo[];
	adjacency: Map<number, number[]>;
	sortedTimes: number[]; // timestamps sorted chronologically for smooth rank-based timeline
	minTime: number;
	maxTime: number;
}

