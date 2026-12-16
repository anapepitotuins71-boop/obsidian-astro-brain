export type BrainLobeId =
	| "frontal"
	| "parietal"
	| "occipital"
	| "temporal"
	| "cerebellum"
	| "brainstem";

export interface BrainLobeMeta {
	id: BrainLobeId;
	label: string;
	role: string;
	/** Anatomical angular patch inside cerebrum (ignored for cerebellum/brainstem) */
	thetaMin: number;
	thetaMax: number;
	/** Distinct shade palette for separating multiple folders inside the same lobe */
	palette: string[];
}

export const BRAIN_LOBES: Record<BrainLobeId, BrainLobeMeta> = {
	frontal: {
		id: "frontal",
		label: "Lóbulo Frontal",
		role: "Planificación, esfuerzo, proyectos y decisiones",
		thetaMin: -0.42,
		thetaMax: 1.05,
		palette: ["#34f5c5", "#2dd4bf", "#22d3ee", "#4ade80", "#10b981", "#6ee7b7"],
	},
	parietal: {
		id: "parietal",
		label: "Lóbulo Parietal",
		role: "Integración, método, espacio y estructura",
		thetaMin: 1.08,
		thetaMax: 2.38,
		palette: ["#a855f7", "#c084fc", "#818cf8", "#e879f9", "#9333ea", "#d8b4fe"],
	},
	occipital: {
		id: "occipital",
		label: "Lóbulo Occipital",
		role: "Patrones visuales, diseño, pistas y percepción",
		thetaMin: 2.42,
		thetaMax: 3.68,
		palette: ["#60a5fa", "#3b82f6", "#38bdf8", "#6366f1", "#93c5fd", "#7dd3fc"],
	},
	temporal: {
		id: "temporal",
		label: "Lóbulo Temporal",
		role: "Memoria, lenguaje, datos, referencias y glosario",
		thetaMin: -1.85,
		thetaMax: -0.48,
		palette: ["#fb923c", "#f59e0b", "#fb7185", "#f472b6", "#f97316", "#fdba74"],
	},
	cerebellum: {
		id: "cerebellum",
		label: "Cerebelo",
		role: "Coordinación, herramientas, scripts y precisión",
		thetaMin: 0,
		thetaMax: Math.PI * 2,
		palette: ["#facc15", "#fcd34d", "#a3e635", "#eab308", "#bef264", "#fde047"],
	},
	brainstem: {
		id: "brainstem",
		label: "Tronco Cerebral",
		role: "Inicio, diario, núcleo vital y registros base",
		thetaMin: 0,
		thetaMax: Math.PI * 2,
		palette: ["#fda4af", "#f0abfc", "#fca5a5", "#f5d0fe", "#fed7aa"],
	},
};

export const LOBE_ORDER: BrainLobeId[] = [
	"frontal",
	"parietal",
	"occipital",
	"temporal",
	"cerebellum",
	"brainstem",
];

// Multilingual semantic lexicon (Spanish + English) matching neuro-anatomical functions
const LOBE_KEYWORDS: Record<BrainLobeId, string[]> = {
	frontal: [
		"proyect", "project", "plan", "meta", "goal", "esfuerz", "effort", "decisi",
		"task", "tarea", "todo", "flujo", "flow", "workflow", "roadmap", "hoja de ruta",
		"limit", "estrateg", "strategy", "objetiv", "idea", "borrador", "draft",
		"trabajo", "work", "startup", "negoci", "business", "accion", "action", "prioridad",
	],
	parietal: [
		"metod", "method", "region", "subdivis", "mapa", "map", "espaci", "space",
		"geograf", "pais", "countr", "prefectur", "distrit", "ciudad", "city",
		"revisi", "review", "audit", "area", "estructur", "structure", "arquitect",
		"system", "sistema", "calcul", "math", "logic", "ciencia", "science", "coord",
	],
	occipital: [
		"visual", "patron", "pattern", "imagen", "image", "foto", "photo", "diseñ",
		"design", "arte", "art", "color", "ui", "ux", "estilo", "style", "video",
		"grafic", "graph", "pista", "clue", "señal", "sign", "matricul", "plate",
		"placa", "vista", "view", "media", "dibuj", "draw", "camar", "escen",
	],
	temporal: [
		"glosari", "glossary", "dato", "data", "referenc", "ref", "memori", "memory",
		"libro", "book", "lectur", "read", "idiom", "lang", "prefij", "prefix",
		"diccionari", "wiki", "recurs", "resource", "conocimient", "knowledge",
		"histori", "history", "person", "people", "music", "audio", "podcast",
		"estudi", "study", "apunt", "nota", "note", "teori", "concept",
	],
	cerebellum: [
		"coordin", "cerebel", "herramient", "tool", "script", "funcion", "function",
		"code", "codigo", "program", "dev", "bug", "fix", "correg", "prueba", "test",
		"automat", "cli", "api", "plugin", "plataform", "platform", "infra", "deploy",
		"build", "motor", "habilidad", "skill", "rutina", "habit", "entren", "train",
		"archiv", "archive", "util", "ejecut", "run", "mecanic",
	],
	brainstem: [
		"inicio", "home", "index", "indic", "start", "diario", "daily", "journal",
		"bitacor", "log", "salud", "health", "sueñ", "sleep", "cuerpo", "body",
		"vital", "base", "root", "inbox", "bandeja", "config", "ajust", "setting",
		"bienvenid", "welcome", "core", "nucleo",
	],
};

function normalizeText(s: string): string {
	return s
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "");
}

function hashStr(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

export interface FolderClassificationInput {
	folderName: string;
	noteCount: number;
	sampleTitles: string[];
	sampleTags: string[];
}

export interface FolderLobeAssignment {
	lobe: BrainLobeId;
	/** Sub-cell coordinates inside the lobe (0..1) so many folders in the same lobe stay cleanly separated */
	subCol: number;
	subCols: number;
	subRow: number;
	subRows: number;
	colorHex: string;
}

/**
 * Dynamically classifies every vault folder into the most semantically appropriate
 * anatomical brain lobe based on folder name, note titles, and tags.
 * Automatically balances overload and subdivides lobes into cleanly separated sub-regions
 * whenever multiple folders share the same lobe.
 */
export function classifyFoldersToBrainLobes(
	inputs: FolderClassificationInput[],
): Map<string, FolderLobeAssignment> {
	const scoreTable = inputs.map((inp) => {
		const fNorm = normalizeText(inp.folderName);
		const titlesNorm = normalizeText(inp.sampleTitles.join(" "));
		const tagsNorm = normalizeText(inp.sampleTags.join(" "));

		const scores: Record<BrainLobeId, number> = {
			frontal: 0,
			parietal: 0,
			occipital: 0,
			temporal: 0,
			cerebellum: 0,
			brainstem: 0,
		};

		for (const lobe of LOBE_ORDER) {
			for (const kw of LOBE_KEYWORDS[lobe]) {
				if (fNorm.includes(kw)) scores[lobe] += 8.0;
				if (tagsNorm.includes(kw)) scores[lobe] += 3.0;
				if (titlesNorm.includes(kw)) scores[lobe] += 1.2;
			}
		}

		// Rank lobes by score (deterministic hash tie-breaker for unmatched custom folders)
		const h = hashStr(inp.folderName);
		const ranked = [...LOBE_ORDER].sort((a, b) => {
			const diff = scores[b] - scores[a];
			if (Math.abs(diff) > 0.01) return diff;
			return ((h + LOBE_ORDER.indexOf(a) * 31) % 97) - ((h + LOBE_ORDER.indexOf(b) * 31) % 97);
		});

		return { inp, scores, ranked };
	});

	// Soft capacity limits so no single lobe gets hopelessly overcrowded,
	// while still honoring strong semantic matches first!
	const buckets: Record<BrainLobeId, FolderClassificationInput[]> = {
		frontal: [],
		parietal: [],
		occipital: [],
		temporal: [],
		cerebellum: [],
		brainstem: [],
	};

	const maxPerLobe: Record<BrainLobeId, number> = {
		frontal: Math.max(4, Math.ceil(inputs.length * 0.28)),
		parietal: Math.max(4, Math.ceil(inputs.length * 0.28)),
		occipital: Math.max(4, Math.ceil(inputs.length * 0.24)),
		temporal: Math.max(4, Math.ceil(inputs.length * 0.24)),
		cerebellum: Math.max(3, Math.ceil(inputs.length * 0.20)),
		brainstem: Math.max(2, Math.ceil(inputs.length * 0.14)),
	};

	// Sort by confidence descending so clear matches claim their exact anatomical lobe first
	const byConfidence = [...scoreTable].sort(
		(a, b) => b.scores[b.ranked[0]] - a.scores[a.ranked[0]],
	);

	const assignedLobe = new Map<string, BrainLobeId>();
	for (const item of byConfidence) {
		let chosen = item.ranked[0];
		// If the primary lobe is full AND not an overwhelming match (or brainstem has giant folder), check next best
		const isHugeForBrainstem = chosen === "brainstem" && item.inp.noteCount > 400;
		if (buckets[chosen].length >= maxPerLobe[chosen] || isHugeForBrainstem) {
			const fallback = item.ranked.find(
				(l) => l !== "brainstem" && buckets[l].length < maxPerLobe[l],
			);
			if (fallback) chosen = fallback;
		}
		buckets[chosen].push(item.inp);
		assignedLobe.set(item.inp.folderName, chosen);
	}

	// Subdivide each lobe into a 2D grid of separated sub-regions (cols x rows)
	// so when many folders land in the same lobe, each folder gets its own distinct territory & shade!
	const result = new Map<string, FolderLobeAssignment>();
	for (const lobe of LOBE_ORDER) {
		const list = buckets[lobe];
		const k = list.length;
		if (k === 0) continue;

		// Choose balanced 2D sub-grid dimensions (e.g., 1->1x1, 2->2x1, 3->3x1, 4->2x2, 5-6->3x2, 7-9->3x3)
		const subCols = k <= 3 ? k : Math.ceil(Math.sqrt(k * 1.35));
		const subRows = Math.ceil(k / subCols);
		const palette = BRAIN_LOBES[lobe].palette;

		list.forEach((folder, idx) => {
			const subCol = idx % subCols;
			const subRow = Math.floor(idx / subCols);
			result.set(folder.folderName, {
				lobe,
				subCol,
				subCols,
				subRow,
				subRows,
				colorHex: palette[idx % palette.length],
			});
		});
	}

	return result;
}

