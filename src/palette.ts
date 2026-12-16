// Curated cosmic nebula palette inspired by Astrocortex's glowing brain & galaxies.
// Ordered so neighboring regions create rich luminous gradients across lobes.
export const COSMIC_PALETTE: string[] = [
	"#34f5c5", // emerald mint (frontal right)
	"#2dd4bf", // bright teal
	"#38bdf8", // electric cyan
	"#60a5fa", // sky blue
	"#818cf8", // periwinkle indigo
	"#a855f7", // vivid violet (parietal top)
	"#c084fc", // soft lavender
	"#e879f9", // radiant orchid
	"#f472b6", // nebula pink
	"#fb7185", // coral rose
	"#fb923c", // warm tangerine (temporal)
	"#f59e0b", // glowing amber
	"#facc15", // solar gold (cerebellum)
	"#a3e635", // aurora lime
	"#22d3ee", // arctic cyan
	"#6366f1", // deep indigo (occipital)
	"#ec4899", // hot magenta
	"#fcd34d", // pale gold
	"#4ade80", // emerald glow
	"#3b82f6", // cobalt star
	"#d946ef", // cosmic fuchsia
	"#f97316", // solar flare orange
	"#93c5fd", // starlight blue
	"#6ee7b7", // seafoam glow
];

export function hexToRgb(hex: string): [number, number, number] {
	const clean = hex.replace("#", "");
	const num = parseInt(clean, 16);
	return [
		((num >> 16) & 255) / 255,
		((num >> 8) & 255) / 255,
		(num & 255) / 255,
	];
}

export function getPaletteColor(index: number): { hex: string; rgb: [number, number, number] } {
	const hex = COSMIC_PALETTE[index % COSMIC_PALETTE.length];
	return { hex, rgb: hexToRgb(hex) };
}

