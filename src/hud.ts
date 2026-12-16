import { BRAIN_LOBES, BrainLobeId, LOBE_ORDER } from "./brain-classifier";
import { AstroBrainRenderer } from "./renderer";
import { NoteNode, PerformanceMode, VaultGraph, ViewMode, VisualLensMode } from "./types";

export interface HudOptions {
	container: HTMLElement;
	graph: VaultGraph;
	renderer: AstroBrainRenderer;
	onOpenNote: (node: NoteNode, newTab: boolean) => void;
}

const TIMELINE_SPEEDS = [0.2, 0.5, 1, 2, 4, 8];
const PREFS_STORAGE_KEY = "astro-brain-user-prefs-v1";

type ActivePopover = "path" | "settings" | null;

interface SearchIndexEntry {
	id: number;
	titleLower: string;
	pathLower: string;
	tagsLower: string;
}

interface UserPrefs {
	zoneExplore: boolean;
	showBrainShell: boolean;
	showLinks: boolean;
	showPulses: boolean;
	showNebulae: boolean;
	showCosmos: boolean;
	autoRotate: boolean;
	liquidGlass: boolean;
	showBottomInfo: boolean;
	visualLens: VisualLensMode;
	perfMode: PerformanceMode;
	nodeScale: number;
	linkOpacity: number;
	rotationSpeed: number;
	pulseSpeed: number;
	timelineSpeed: number;
	cameraSpeed: number;
}

const DEFAULT_PREFS: UserPrefs = {
	zoneExplore: true,
	showBrainShell: true,
	showLinks: true,
	showPulses: true,
	showNebulae: true,
	showCosmos: true,
	autoRotate: true,
	liquidGlass: true,
	showBottomInfo: true,
	visualLens: "lobes",
	perfMode: "auto",
	nodeScale: 1.0,
	linkOpacity: 1.0,
	rotationSpeed: 1.0,
	pulseSpeed: 1.0,
	timelineSpeed: 1.0,
	cameraSpeed: 1.0,
};

export class AstroBrainHUD {
	private root: HTMLElement;
	private graph: VaultGraph;
	private renderer: AstroBrainRenderer;
	private onOpenNote: (node: NoteNode, newTab: boolean) => void;

	private prefs: UserPrefs;
	private searchIndex: SearchIndexEntry[] = [];
	private orphanIds: number[] = [];

	private brainBtn!: HTMLButtonElement;
	private universeBtn!: HTMLButtonElement;

	// Advanced Search Panel
	private searchTriggerBtn!: HTMLButtonElement;
	private searchModal!: HTMLElement;
	private searchInput!: HTMLInputElement;
	private searchLobeSelect!: HTMLSelectElement;
	private searchFolderSelect!: HTMLSelectElement;
	private searchMinLinksSelect!: HTMLSelectElement;
	private searchSortSelect!: HTMLSelectElement;
	private searchCountEl!: HTMLElement;
	private searchResults!: HTMLElement;
	private searchOpen = false;
	private searchDebounceTimer: number | null = null;

	// Streamlined Top-Right Toolbar & Popovers
	private activePopover: ActivePopover = null;
	private pathBtn!: HTMLButtonElement;
	private timelineBtn!: HTMLButtonElement;
	private legendBtn!: HTMLButtonElement;
	private settingsBtn!: HTMLButtonElement;

	// Tool: Ruta Neuronal (Shortest-Path Finder)
	private pathPopover!: HTMLElement;
	private pathStartInput!: HTMLInputElement;
	private pathEndInput!: HTMLInputElement;
	private pathResultEl!: HTMLElement;
	private pathStartId: number | null = null;
	private pathEndId: number | null = null;

	// Unified Settings & Customization Popover
	private settingsPopover!: HTMLElement;
	private toggleInputs = new Map<keyof UserPrefs, HTMLInputElement>();
	private lensBtns = new Map<VisualLensMode, HTMLButtonElement>();
	private perfBtns = new Map<PerformanceMode, HTMLButtonElement>();
	private sliderRefs = new Map<keyof UserPrefs, { input: HTMLInputElement; valEl: HTMLElement; fmt: (v: number) => string }>();
	private orphanQuickRow!: HTMLElement;

	private legendEl!: HTMLElement;
	private folderRowMap = new Map<number, HTMLButtonElement>();
	private highlightedSidebarFolder: number | null = null;
	private layersPillEl!: HTMLElement;
	private statsEl!: HTMLElement;
	private statsFpsEl!: HTMLElement;

	private timelineEl!: HTMLElement;
	private playBtn!: HTMLButtonElement;
	private dateLabel!: HTMLElement;
	private slider!: HTMLInputElement;
	private timelineSpeedBtn!: HTMLButtonElement;
	private timelineProgress = 1.0;

	private tooltipEl!: HTMLElement;
	private tooltipTitle!: HTMLElement;
	private tooltipDot!: HTMLElement;
	private tooltipFolder!: HTMLElement;
	private tooltipLinks!: HTMLElement;
	private tooltipHint!: HTMLElement;

	private selectedFolder: number | null = null;
	private legendVisible = true;
	private compact = false;
	private paneObserver: ResizeObserver;
	private timelineVisible = false;
	private playing = false;
	private playRaf = 0;
	private playLastTs = 0;

	private keyHandler: (e: KeyboardEvent) => void;
	private outsideClickHandler: (e: MouseEvent) => void;

	constructor(opts: HudOptions) {
		this.root = opts.container;
		this.graph = opts.graph;
		this.renderer = opts.renderer;
		this.onOpenNote = opts.onOpenNote;

		this.prefs = this.loadPrefs();
		this.buildPrecomputedIndexes();

		this.buildTopLeft();
		this.buildTopRight();
		this.buildAdvancedSearchPanel();
		this.buildPathFinderPopover();
		this.buildSettingsPopover();
		this.buildLegend();
		this.buildTimeline();
		this.buildLayersLegend();
		this.buildStats();
		this.buildTooltip();

		const syncPane = () => {
			const width = this.root.clientWidth;
			if (!width) return;
			const compact = width < 720;
			if (compact !== this.compact) {
				this.compact = compact;
				this.setLegendVisible(!compact);
			}
		};
		syncPane();
		this.paneObserver = new ResizeObserver(syncPane);
		this.paneObserver.observe(this.root);

		// Apply loaded user preferences immediately to renderer & HUD
		this.applyAllPrefs();

		this.keyHandler = (e: KeyboardEvent) => this.handleKeyDown(e);
		window.addEventListener("keydown", this.keyHandler);

		this.outsideClickHandler = (e: MouseEvent) => {
			if (!this.activePopover) return;
			const target = e.target as Node | null;
			if (!target) return;
			const inside = target instanceof Element && target.closest(".ab-top-right, .ab-tool-popover");
			if (!inside) {
				this.setActivePopover(null);
			}
		};
		this.root.addEventListener("pointerdown", this.outsideClickHandler);
	}

	private loadPrefs(): UserPrefs {
		try {
			const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
			if (!raw) return { ...DEFAULT_PREFS };
			return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
		} catch {
			return { ...DEFAULT_PREFS };
		}
	}

	private savePrefs(): void {
		try {
			window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(this.prefs));
		} catch {
			/* ignore storage quota/privacy restrictions */
		}
	}

	private applyAllPrefs(): void {
		const p = this.prefs;
		this.renderer.setZoneExploreEnabled(p.zoneExplore);
		this.renderer.setShowBrainShell(p.showBrainShell);
		this.renderer.setShowLinks(p.showLinks);
		this.renderer.setShowPulses(p.showPulses);
		this.renderer.setShowNebulae(p.showNebulae);
		this.renderer.setShowCosmos(p.showCosmos);
		this.renderer.setAutoRotate(p.autoRotate);
		this.renderer.setVisualLens(p.visualLens);
		this.renderer.setPerformanceMode(p.perfMode);
		this.renderer.setNodeScale(p.nodeScale);
		this.renderer.setLinkOpacityMultiplier(p.linkOpacity);
		this.renderer.setRotationSpeed(p.rotationSpeed);
		this.renderer.setPulseSpeed(p.pulseSpeed);
		this.renderer.setCameraSpeed(p.cameraSpeed);

		this.root.classList.toggle("ab-liquid-glass", p.liquidGlass);
		this.layersPillEl.classList.toggle("is-hidden-soft", !p.showBottomInfo);
		this.statsEl.classList.toggle("is-hidden-soft", !p.showBottomInfo);
		if (this.timelineSpeedBtn) {
			this.timelineSpeedBtn.textContent = this.formatSpeedLabel(p.timelineSpeed);
		}
		this.syncSettingsControlsUI();
	}

	private syncSettingsControlsUI(): void {
		const p = this.prefs;
		const boolKeys: Array<keyof UserPrefs> = [
			"zoneExplore",
			"showBrainShell",
			"showLinks",
			"showPulses",
			"showNebulae",
			"showCosmos",
			"autoRotate",
			"liquidGlass",
			"showBottomInfo",
		];
		for (const k of boolKeys) {
			const input = this.toggleInputs.get(k);
			if (input) input.checked = Boolean(p[k]);
		}
		for (const [id, btn] of this.lensBtns) {
			btn.classList.toggle("is-active", id === p.visualLens);
		}
		for (const [id, btn] of this.perfBtns) {
			btn.classList.toggle("is-active", id === p.perfMode);
		}
		this.orphanQuickRow.classList.toggle("is-hidden", p.visualLens !== "orphans");

		for (const [key, ref] of this.sliderRefs) {
			const val = Number(p[key]);
			ref.input.value = String(val);
			ref.valEl.textContent = ref.fmt(val);
		}
	}

	private buildPrecomputedIndexes(): void {
		const nodes = this.graph.nodes;
		this.searchIndex = new Array(nodes.length);
		const orphans: number[] = [];

		for (let i = 0; i < nodes.length; i++) {
			const n = nodes[i];
			this.searchIndex[i] = {
				id: i,
				titleLower: n.title.toLowerCase(),
				pathLower: n.path.toLowerCase(),
				tagsLower: n.tags.length > 0 ? n.tags.join(" ").toLowerCase() : "",
			};
			if (n.degree <= 1) orphans.push(i);
		}
		this.orphanIds = orphans;
	}

	private el<K extends keyof HTMLElementTagNameMap>(
		tag: K,
		cls?: string,
		parent?: HTMLElement,
		text?: string,
	): HTMLElementTagNameMap[K] {
		const node = document.createElement(tag);
		if (cls) node.className = cls;
		if (text !== undefined) node.textContent = text;
		if (parent) parent.appendChild(node);
		return node;
	}

	public setActivePopover(next: ActivePopover): void {
		if (next && this.searchOpen) this.toggleSearch(false);
		if (next && this.compact) this.setLegendVisible(false);
		this.activePopover = this.activePopover === next ? null : next;
		this.pathPopover.classList.toggle("is-hidden", this.activePopover !== "path");
		this.pathBtn.classList.toggle("is-active", this.activePopover === "path");

		this.settingsPopover.classList.toggle("is-hidden", this.activePopover !== "settings");
		this.settingsBtn.classList.toggle("is-active", this.activePopover === "settings");
	}

	private formatSpeedLabel(v: number): string {
		return `${v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)}×`;
	}

	private buildTopLeft(): void {
		const bar = this.el("div", "ab-top-left", this.root);

		const pill = this.el("div", "ab-mode-pill ab-glass", bar);
		this.brainBtn = this.el("button", "ab-mode-btn is-active", pill, "Brain");
		this.universeBtn = this.el("button", "ab-mode-btn", pill, "Universe");

		this.brainBtn.addEventListener("click", () => this.renderer.setMode("brain"));
		this.universeBtn.addEventListener("click", () => this.renderer.setMode("universe"));

		this.searchTriggerBtn = this.el("button", "ab-search-trigger ab-glass", bar);
		this.searchTriggerBtn.setAttribute("aria-label", "Buscar notas");
		this.searchTriggerBtn.innerHTML = `<span class="ab-search-trigger-ico">⌕</span><span>Buscar notas...</span><span class="ab-kbd-mini">/</span>`;
		this.searchTriggerBtn.addEventListener("click", () => this.toggleSearch(true));
	}

	private buildTopRight(): void {
		const bar = this.el("div", "ab-top-right ab-glass", this.root);

		this.pathBtn = this.el("button", "ab-icon-btn", bar, "⟿");
		this.pathBtn.title = "Ruta Neuronal: camino más corto entre 2 notas (P)";
		this.pathBtn.addEventListener("click", () => this.setActivePopover("path"));

		this.timelineBtn = this.el("button", "ab-icon-btn", bar, "◷");
		this.timelineBtn.title = "Línea de tiempo (T)";
		this.timelineBtn.addEventListener("click", () => this.toggleTimeline());

		const fitBtn = this.el("button", "ab-icon-btn", bar, "◎");
		fitBtn.title = "Centrar cámara (F)";
		fitBtn.addEventListener("click", () => this.renderer.resetCamera());

		this.legendBtn = this.el("button", "ab-icon-btn is-active", bar, "☰");
		this.legendBtn.title = "Mostrar/ocultar panel de regiones";
		this.legendBtn.addEventListener("click", () => {
			if (this.compact && !this.legendVisible) {
				this.setActivePopover(null);
				this.toggleSearch(false);
			}
			this.setLegendVisible(!this.legendVisible);
		});

		this.el("span", "ab-toolbar-sep", bar);

		this.settingsBtn = this.el("button", "ab-icon-btn", bar, "⚙");
		this.settingsBtn.title = "Configuración y personalización (C)";
		this.settingsBtn.addEventListener("click", () => this.setActivePopover("settings"));
		bar.querySelectorAll("button").forEach((btn) => btn.setAttribute("aria-label", btn.title));
	}

	// =========================================================================
	// ADVANCED SEARCH PANEL
	// =========================================================================

	private buildAdvancedSearchPanel(): void {
		this.searchModal = this.el("div", "ab-search-panel ab-glass is-hidden", this.root);

		const topRow = this.el("div", "ab-sp-top", this.searchModal);
		this.el("span", "ab-sp-ico", topRow, "⌕");
		this.searchInput = this.el("input", "ab-sp-input", topRow);
		this.searchInput.type = "text";
		this.searchInput.placeholder = "Título, ruta o #etiqueta...";
		const closeBtn = this.el("button", "ab-sp-close", topRow, "✕");
		closeBtn.title = "Cerrar (Esc)";
		closeBtn.addEventListener("click", () => this.toggleSearch(false));

		const filters = this.el("div", "ab-sp-filters", this.searchModal);

		this.searchLobeSelect = this.el("select", "ab-sp-select", filters);
		this.el("option", "", this.searchLobeSelect, "Todos los lóbulos").value = "";
		for (const lobeId of LOBE_ORDER) {
			const opt = this.el("option", "", this.searchLobeSelect, BRAIN_LOBES[lobeId].label);
			opt.value = lobeId;
		}

		this.searchFolderSelect = this.el("select", "ab-sp-select", filters);
		this.el("option", "", this.searchFolderSelect, "Todas las carpetas").value = "";
		for (const f of this.graph.folders) {
			const opt = this.el("option", "", this.searchFolderSelect, `${f.name} (${f.count})`);
			opt.value = String(f.index);
		}

		this.searchMinLinksSelect = this.el("select", "ab-sp-select", filters);
		const linkOpts: Array<[string, string]> = [
			["0", "Enlaces: Todos"],
			["1", "1+ enlaces"],
			["5", "5+ enlaces"],
			["15", "15+ enlaces"],
			["50", "50+ enlaces"],
		];
		for (const [val, lbl] of linkOpts) {
			const opt = this.el("option", "", this.searchMinLinksSelect, lbl);
			opt.value = val;
		}

		this.searchSortSelect = this.el("select", "ab-sp-select", filters);
		const sortOpts: Array<[string, string]> = [
			["relevance", "Orden: Relevancia"],
			["links", "Más enlaces"],
			["recent", "Más recientes"],
			["az", "A – Z"],
		];
		for (const [val, lbl] of sortOpts) {
			const opt = this.el("option", "", this.searchSortSelect, lbl);
			opt.value = val;
		}

		const metaRow = this.el("div", "ab-sp-meta", this.searchModal);
		this.searchCountEl = this.el("span", "", metaRow, "Escribe o filtra para buscar");
		const clearBtn = this.el("button", "ab-sp-clear", metaRow, "Limpiar filtros");
		clearBtn.addEventListener("click", () => {
			this.searchInput.value = "";
			this.searchLobeSelect.value = "";
			this.searchFolderSelect.value = "";
			this.searchMinLinksSelect.value = "0";
			this.searchSortSelect.value = "relevance";
			this.runAdvancedSearch();
		});

		this.searchResults = this.el("div", "ab-sp-results", this.searchModal);

		this.searchInput.addEventListener("input", () => {
			if (this.searchDebounceTimer !== null) window.clearTimeout(this.searchDebounceTimer);
			this.searchDebounceTimer = window.setTimeout(() => {
				this.searchDebounceTimer = null;
				this.runAdvancedSearch();
			}, 85);
		});
		const onSelectChange = () => this.runAdvancedSearch();
		this.searchLobeSelect.addEventListener("change", onSelectChange);
		this.searchFolderSelect.addEventListener("change", onSelectChange);
		this.searchMinLinksSelect.addEventListener("change", onSelectChange);
		this.searchSortSelect.addEventListener("change", onSelectChange);

		this.searchInput.addEventListener("keydown", (e) => {
			if (e.key === "Escape") {
				e.preventDefault();
				this.toggleSearch(false);
			} else if (e.key === "Enter") {
				const first = this.searchResults.querySelector<HTMLElement>(".ab-sp-row");
				if (first) first.click();
			}
		});
	}

	public toggleSearch(force?: boolean): void {
		this.searchOpen = force ?? !this.searchOpen;
		this.searchModal.classList.toggle("is-hidden", !this.searchOpen);
		this.searchTriggerBtn.classList.toggle("is-active", this.searchOpen);
		if (this.searchOpen) {
			this.setActivePopover(null);
			if (this.compact) this.setLegendVisible(false);
			this.runAdvancedSearch();
			this.searchInput.focus();
		} else {
			if (this.searchDebounceTimer !== null) window.clearTimeout(this.searchDebounceTimer);
			this.renderer.setSearchMatches(null);
		}
	}

	private runAdvancedSearch(): void {
		const rawQ = this.searchInput.value.trim().toLowerCase();
		const lobeFilter = this.searchLobeSelect.value as BrainLobeId | "";
		const folderFilter = this.searchFolderSelect.value !== "" ? Number(this.searchFolderSelect.value) : null;
		const minLinks = Number(this.searchMinLinksSelect.value) || 0;
		const sortBy = this.searchSortSelect.value;

		const isTagQuery = rawQ.startsWith("#");
		const qClean = isTagQuery ? rawQ.slice(1) : rawQ;
		const hasAnyFilter = Boolean(rawQ || lobeFilter || folderFilter !== null || minLinks > 0);

		const nodes = this.graph.nodes;
		const idx = this.searchIndex;
		const matches: NoteNode[] = [];
		for (let i = 0; i < nodes.length; i++) {
			const n = nodes[i];
			if (lobeFilter && n.lobe !== lobeFilter) continue;
			if (folderFilter !== null && n.folderIndex !== folderFilter) continue;
			if (n.degree < minLinks) continue;

			if (rawQ) {
				const entry = idx[i];
				if (isTagQuery) {
					if (!entry.tagsLower.includes(qClean)) continue;
				} else if (
					!entry.titleLower.includes(rawQ) &&
					!entry.pathLower.includes(rawQ) &&
					!entry.tagsLower.includes(rawQ)
				) {
					continue;
				}
			}
			matches.push(n);
		}

		if (sortBy === "links") {
			matches.sort((a, b) => b.degree - a.degree);
		} else if (sortBy === "recent") {
			matches.sort((a, b) => b.ctime - a.ctime);
		} else if (sortBy === "az") {
			matches.sort((a, b) => a.title.localeCompare(b.title));
		} else {
			matches.sort((a, b) => {
				if (rawQ) {
					const aStarts = idx[a.id].titleLower.startsWith(rawQ) ? 1 : 0;
					const bStarts = idx[b.id].titleLower.startsWith(rawQ) ? 1 : 0;
					if (aStarts !== bStarts) return bStarts - aStarts;
				}
				return b.degree - a.degree;
			});
		}

		this.renderer.setSearchMatches(hasAnyFilter ? matches.map((m) => m.id) : null);
		this.searchCountEl.textContent = `${matches.length.toLocaleString()} notas encontradas`;

		this.searchResults.innerHTML = "";
		for (const n of matches.slice(0, 60)) {
			const row = this.el("div", "ab-sp-row", this.searchResults);
			const left = this.el("div", "ab-sp-row-left", row);
			const dot = this.el("span", "ab-dot", left);
			const col = this.graph.folders[n.folderIndex]?.colorHex ?? "#a855f7";
			dot.style.backgroundColor = col;
			dot.style.color = col;

			const textCol = this.el("div", "ab-sp-row-text", left);
			this.el("div", "ab-sp-row-title", textCol, n.title);
			const sub = `${n.folder} · ${BRAIN_LOBES[n.lobe].label}${n.tags.length ? " · " + n.tags.slice(0, 2).join(" ") : ""}`;
			this.el("div", "ab-sp-row-sub", textCol, sub);

			const right = this.el("div", "ab-sp-row-right", row);
			this.el("span", "ab-sp-links", right, `${n.degree}`);
			const openBtn = this.el("button", "ab-sp-open-btn", right, "↗");
			openBtn.title = "Abrir nota en Obsidian";
			openBtn.addEventListener("click", (e) => {
				e.stopPropagation();
				this.onOpenNote(n, e.ctrlKey || e.metaKey);
			});

			row.addEventListener("click", () => {
				if (this.selectedFolder !== null && this.selectedFolder !== n.folderIndex) {
					this.selectFolder(null);
				}
				this.renderer.flyToNode(n.id);
			});
			row.addEventListener("dblclick", () => this.onOpenNote(n, false));
		}
	}

	// =========================================================================
	// RUTA NEURONAL (Shortest-Path Finder)
	// =========================================================================

	private buildPathFinderPopover(): void {
		this.pathPopover = this.el("div", "ab-tool-popover ab-glass ab-path-popover is-hidden", this.root);

		const head = this.el("div", "ab-pop-head", this.pathPopover);
		this.el("div", "ab-speed-title", head, "Ruta Neuronal");
		const clearBtn = this.el("button", "ab-mini-link", head, "Limpiar");

		const buildNodePicker = (
			label: string,
			placeholder: string,
			onSelect: (node: NoteNode) => void,
		) => {
			const wrap = this.el("div", "ab-pf-field", this.pathPopover);
			this.el("label", "ab-pf-label", wrap, label);
			const input = this.el("input", "ab-pf-input", wrap);
			input.type = "text";
			input.placeholder = placeholder;
			const drop = this.el("div", "ab-pf-drop is-hidden", wrap);

			const refreshDrop = () => {
				const q = input.value.trim().toLowerCase();
				drop.innerHTML = "";
				if (!q) {
					drop.classList.add("is-hidden");
					return;
				}
				const found: NoteNode[] = [];
				for (let i = 0; i < this.searchIndex.length; i++) {
					if (this.searchIndex[i].titleLower.includes(q)) {
						found.push(this.graph.nodes[i]);
						if (found.length >= 24) break;
					}
				}
				found.sort((a, b) => {
					const as = this.searchIndex[a.id].titleLower.startsWith(q) ? 1 : 0;
					const bs = this.searchIndex[b.id].titleLower.startsWith(q) ? 1 : 0;
					if (as !== bs) return bs - as;
					return b.degree - a.degree;
				});
				if (found.length === 0) {
					drop.classList.add("is-hidden");
					return;
				}
				for (const n of found.slice(0, 8)) {
					const item = this.el("button", "ab-pf-opt", drop);
					item.type = "button";
					this.el("span", "ab-pf-opt-title", item, n.title);
					this.el("span", "ab-pf-opt-sub", item, n.folder);
					item.addEventListener("mousedown", (e) => {
						e.preventDefault();
						input.value = n.title;
						drop.classList.add("is-hidden");
						onSelect(n);
					});
				}
				drop.classList.remove("is-hidden");
			};

			input.addEventListener("input", refreshDrop);
			input.addEventListener("keydown", (e) => {
				if (e.key === "Enter") {
					const first = drop.querySelector<HTMLButtonElement>(".ab-pf-opt");
					if (first) {
						e.preventDefault();
						first.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
					}
				}
			});
			input.addEventListener("blur", () => {
				window.setTimeout(() => drop.classList.add("is-hidden"), 120);
			});
			return input;
		};

		this.pathStartInput = buildNodePicker("Origen (A)", "Buscar nota inicial...", (n) => {
			this.pathStartId = n.id;
			this.computeAndRenderPath();
		});

		this.pathEndInput = buildNodePicker("Destino (B)", "Buscar nota destino...", (n) => {
			this.pathEndId = n.id;
			this.computeAndRenderPath();
		});

		const actions = this.el("div", "ab-pf-actions", this.pathPopover);
		const useActiveBtn = this.el("button", "ab-chip-btn", actions, "A = Activa");
		const swapBtn = this.el("button", "ab-chip-btn", actions, "⇅ Invertir");
		const sampleBtn = this.el("button", "ab-chip-btn is-accent", actions, "Ejemplo");

		useActiveBtn.addEventListener("click", () => {
			const activeId = this.renderer.getActiveNoteId();
			if (activeId !== null) {
				const n = this.graph.nodes[activeId];
				this.pathStartId = activeId;
				this.pathStartInput.value = n.title;
				this.computeAndRenderPath();
			} else {
				this.pathResultEl.innerHTML = `<div class="ab-pf-empty">Haz clic en una nota del grafo primero.</div>`;
			}
		});

		swapBtn.addEventListener("click", () => {
			const tmpId = this.pathStartId;
			this.pathStartId = this.pathEndId;
			this.pathEndId = tmpId;
			const tmpVal = this.pathStartInput.value;
			this.pathStartInput.value = this.pathEndInput.value;
			this.pathEndInput.value = tmpVal;
			this.computeAndRenderPath();
		});

		sampleBtn.addEventListener("click", () => this.pickRandomConnectedPair());

		clearBtn.addEventListener("click", () => {
			this.pathStartId = null;
			this.pathEndId = null;
			this.pathStartInput.value = "";
			this.pathEndInput.value = "";
			this.renderer.setPathHighlight(null);
			this.pathResultEl.innerHTML = `<div class="ab-pf-empty">Elige dos notas para trazar el camino más corto en 3D.</div>`;
		});

		this.pathResultEl = this.el("div", "ab-pf-result", this.pathPopover);
		this.pathResultEl.innerHTML = `<div class="ab-pf-empty">Elige dos notas para trazar el camino más corto en 3D.</div>`;
	}

	private pickRandomConnectedPair(): void {
		const connected = this.graph.nodes.filter((n) => n.degree >= 1);
		if (connected.length < 2) return;

		for (let tries = 0; tries < 25; tries++) {
			const a = connected[Math.floor(Math.random() * connected.length)];
			const b = connected[Math.floor(Math.random() * connected.length)];
			if (a.id === b.id || (this.graph.folders.length > 1 && a.folderIndex === b.folderIndex)) continue;
			const path = this.renderer.findShortestPath(a.id, b.id);
			if (path && path.length >= 3 && path.length <= 7) {
				this.pathStartId = a.id;
				this.pathEndId = b.id;
				this.pathStartInput.value = a.title;
				this.pathEndInput.value = b.title;
				this.renderPathResult(path);
				return;
			}
		}
		const a = connected[0];
		const b = this.graph.nodes[this.graph.adjacency.get(a.id)![0]];
		this.pathStartId = a.id;
		this.pathEndId = b.id;
		this.pathStartInput.value = a.title;
		this.pathEndInput.value = b.title;
		this.computeAndRenderPath();
	}

	private computeAndRenderPath(): void {
		if (this.pathStartId === null || this.pathEndId === null) {
			this.renderer.setPathHighlight(null);
			return;
		}
		const path = this.renderer.findShortestPath(this.pathStartId, this.pathEndId);
		this.renderPathResult(path);
	}

	private renderPathResult(path: number[] | null): void {
		this.pathResultEl.innerHTML = "";
		if (!path) {
			this.renderer.setPathHighlight(null);
			this.el("div", "ab-pf-empty", this.pathResultEl, "No existe ruta de enlaces entre estas dos notas.");
			return;
		}
		if (this.selectedFolder !== null) this.selectFolder(null);
		this.renderer.setPathHighlight(path);

		const hops = path.length - 1;
		this.el(
			"div",
			"ab-pf-summary",
			this.pathResultEl,
			hops === 0
				? "Misma nota (0 saltos)"
				: `Ruta: ${hops} ${hops === 1 ? "salto" : "saltos"} (${path.length} notas)`,
		);

		const list = this.el("div", "ab-pf-steps", this.pathResultEl);
		path.forEach((id, idx) => {
			const n = this.graph.nodes[id];
			const row = this.el("div", "ab-pf-step", list);
			this.el("span", "ab-pf-badge", row, String(idx));
			const info = this.el("div", "ab-pf-step-info", row);
			this.el("div", "ab-pf-step-title", info, n.title);
			this.el("div", "ab-pf-step-sub", info, `${n.folder} · ${n.degree} enlaces`);
			const openBtn = this.el("button", "ab-sp-open-btn", row, "↗");
			openBtn.title = "Abrir en Obsidian";
			openBtn.addEventListener("click", (e) => {
				e.stopPropagation();
				this.onOpenNote(n, e.ctrlKey || e.metaKey);
			});
			row.addEventListener("click", () => this.renderer.flyToNode(n.id, 1.85));
		});
	}

	// =========================================================================
	// UNIFIED SETTINGS & PERSONALIZATION PANEL (Liquid Glass)
	// =========================================================================

	private buildSettingsPopover(): void {
		this.settingsPopover = this.el("div", "ab-tool-popover ab-glass ab-settings-popover is-hidden", this.root);

		const head = this.el("div", "ab-pop-head", this.settingsPopover);
		this.el("div", "ab-speed-title", head, "Configuración y vista");
		const resetAllBtn = this.el("button", "ab-mini-link", head, "Restaurar");
		resetAllBtn.addEventListener("click", () => {
			this.prefs = { ...DEFAULT_PREFS };
			this.savePrefs();
			this.applyAllPrefs();
		});

		const body = this.el("div", "ab-settings-scroll", this.settingsPopover);

		// --- Section 1: Quick Visibility Toggles ---
		this.el("div", "ab-sec-label", body, "Elementos visibles");
		const toggleList = this.el("div", "ab-toggle-list", body);

		const addToggle = (
			key: keyof UserPrefs,
			label: string,
			desc: string,
			onChange: (val: boolean) => void,
		) => {
			const row = this.el("label", "ab-toggle-row", toggleList);
			const text = this.el("div", "ab-toggle-text", row);
			this.el("div", "ab-toggle-name", text, label);
			this.el("div", "ab-toggle-desc", text, desc);

			const sw = this.el("span", "ab-switch", row);
			const input = this.el("input", "ab-switch-input", sw);
			input.type = "checkbox";
			input.checked = Boolean(this.prefs[key]);
			this.el("span", "ab-switch-track", sw);

			input.addEventListener("change", () => {
				const v = input.checked;
				(this.prefs[key] as boolean) = v;
				this.savePrefs();
				onChange(v);
			});
			this.toggleInputs.set(key, input);
		};

		addToggle("zoneExplore", "Explorar por zonas", "Remarcar zona al pasar y ver notas al clic", (v) => {
			this.renderer.setZoneExploreEnabled(v);
		});
		addToggle("showBrainShell", "Carcasa cerebral 3D", "Silueta holográfica y pliegues", (v) => {
			this.renderer.setShowBrainShell(v);
		});
		addToggle("showLinks", "Enlaces / Axones", "Líneas de conexión entre notas", (v) => {
			this.renderer.setShowLinks(v);
		});
		addToggle("showPulses", "Pulsos sinápticos", "Chispas viajando por los enlaces", (v) => {
			this.renderer.setShowPulses(v);
		});
		addToggle("showNebulae", "Nebulosas y núcleo", "Resplandor de carpetas y halo", (v) => {
			this.renderer.setShowNebulae(v);
		});
		addToggle("showCosmos", "Estrellas y polvo cortical", "Fondo estelar y partículas finas", (v) => {
			this.renderer.setShowCosmos(v);
		});
		addToggle("autoRotate", "Auto-rotación", "Giro suave continuo (R)", (v) => {
			if (v && this.prefs.rotationSpeed === 0) {
				this.prefs.rotationSpeed = 1.0;
				this.renderer.setRotationSpeed(1.0);
				this.syncSettingsControlsUI();
			}
			this.renderer.setAutoRotate(v);
		});
		addToggle("liquidGlass", "Efecto Liquid Glass", "Cristal translúcido con reflejos", (v) => {
			this.root.classList.toggle("ab-liquid-glass", v);
		});
		addToggle("showBottomInfo", "Leyenda inferior y FPS", "Capas, contador de notas y FPS", (v) => {
			this.layersPillEl.classList.toggle("is-hidden-soft", !v);
			this.statsEl.classList.toggle("is-hidden-soft", !v);
		});

		// --- Section 2: Color Lens ---
		this.el("div", "ab-sec-label", body, "Coloración / Lente");
		const lensRow = this.el("div", "ab-lens-pills", body);
		const lensDefs: Array<[VisualLensMode, string]> = [
			["lobes", "Lóbulos"],
			["heatmap", "Calor Hubs"],
			["recency", "Antigüedad"],
			["orphans", `Huérfanas (${this.orphanIds.length})`],
		];
		for (const [id, label] of lensDefs) {
			const btn = this.el("button", "ab-chip-btn", lensRow, label);
			btn.addEventListener("click", () => {
				this.prefs.visualLens = id;
				this.savePrefs();
				this.renderer.setVisualLens(id);
				this.syncSettingsControlsUI();
			});
			this.lensBtns.set(id, btn);
		}

		this.orphanQuickRow = this.el("div", "ab-orphan-box is-hidden", body);
		const oHead = this.el("div", "ab-orphan-head", this.orphanQuickRow);
		this.el("span", "", oHead, `${this.orphanIds.length.toLocaleString()} notas con ≤1 enlace`);
		if (this.orphanIds.length > 0) {
			const jumpBtn = this.el("button", "ab-mini-link", oHead, "Ir a una →");
			jumpBtn.addEventListener("click", () => {
				const id = this.orphanIds[Math.floor(Math.random() * this.orphanIds.length)];
				if (this.selectedFolder !== null) this.selectFolder(null);
				this.renderer.flyToNode(id, 1.9);
			});
		}

		// --- Section 3: Fine Tuning & Speeds ---
		this.el("div", "ab-sec-label", body, "Ajustes de estilo y velocidad");

		const addSlider = (
			key: keyof UserPrefs,
			label: string,
			min: number,
			max: number,
			step: number,
			fmt: (v: number) => string,
			onChange: (v: number) => void,
		) => {
			const group = this.el("div", "ab-speed-group", body);
			const h = this.el("div", "ab-speed-head", group);
			this.el("span", "", h, label);
			const init = Number(this.prefs[key]);
			const valEl = this.el("span", "ab-speed-val", h, fmt(init));
			const input = this.el("input", "ab-speed-slider", group);
			input.type = "range";
			input.min = String(min);
			input.max = String(max);
			input.step = String(step);
			input.value = String(init);
			input.addEventListener("input", () => {
				const v = Number(input.value);
				(this.prefs[key] as number) = v;
				valEl.textContent = fmt(v);
				this.savePrefs();
				onChange(v);
			});
			this.sliderRefs.set(key, { input, valEl, fmt });
		};

		addSlider("nodeScale", "Tamaño de nodos", 0.5, 2.0, 0.1, (v) => `${Math.round(v * 100)}%`, (v) => {
			this.renderer.setNodeScale(v);
		});
		addSlider("linkOpacity", "Brillo de enlaces", 0.2, 3.0, 0.1, (v) => `${Math.round(v * 100)}%`, (v) => {
			this.renderer.setLinkOpacityMultiplier(v);
		});
		addSlider("rotationSpeed", "Velocidad rotación", 0, 4, 0.2, (v) => `${v.toFixed(1)}×`, (v) => {
			this.renderer.setRotationSpeed(v);
			const shouldRotate = v > 0;
			if (this.prefs.autoRotate !== shouldRotate) {
				this.prefs.autoRotate = shouldRotate;
				this.renderer.setAutoRotate(shouldRotate);
				this.savePrefs();
				this.syncSettingsControlsUI();
			}
		});
		addSlider("pulseSpeed", "Velocidad pulsos", 0, 4, 0.2, (v) => `${v.toFixed(1)}×`, (v) => {
			this.renderer.setPulseSpeed(v);
		});
		addSlider("timelineSpeed", "Velocidad timeline", 0.2, 10, 0.2, (v) => `${v.toFixed(1)}×`, (v) => {
			if (this.timelineSpeedBtn) this.timelineSpeedBtn.textContent = this.formatSpeedLabel(v);
		});
		addSlider("cameraSpeed", "Velocidad cámara", 0.4, 3.0, 0.2, (v) => `${v.toFixed(1)}×`, (v) => {
			this.renderer.setCameraSpeed(v);
		});

		// --- Section 4: GPU Performance ---
		this.el("div", "ab-sec-label", body, "Rendimiento GPU");
		const perfRow = this.el("div", "ab-perf-row", body);
		const perfModes: Array<[PerformanceMode, string]> = [
			["auto", "Auto"],
			["high", "Alta"],
			["turbo", "Turbo"],
		];
		for (const [pm, lbl] of perfModes) {
			const btn = this.el("button", "ab-chip-btn", perfRow, lbl);
			btn.addEventListener("click", () => {
				this.prefs.perfMode = pm;
				this.savePrefs();
				this.renderer.setPerformanceMode(pm);
				this.syncSettingsControlsUI();
			});
			this.perfBtns.set(pm, btn);
		}
	}

	// =========================================================================
	// LEGEND, TIMELINE, STATS & TOOLTIP
	// =========================================================================

	private setLegendVisible(visible: boolean): void {
		this.legendVisible = visible;
		this.legendEl.classList.toggle("is-hidden", !visible);
		this.legendBtn.classList.toggle("is-active", visible);
		this.legendBtn.setAttribute("aria-expanded", String(visible));
		this.root.classList.toggle("ab-legend-hidden", !visible);
		if (!visible) this.renderer.setHoveredFolder(null);
	}

	private buildLegend(): void {
		this.legendEl = this.el("div", "ab-legend ab-glass", this.root);
		this.renderLegendAllFolders();
	}

	private renderLegendAllFolders(): void {
		this.legendEl.innerHTML = "";
		this.folderRowMap.clear();
		this.highlightedSidebarFolder = null;
		const header = this.el("div", "ab-legend-header", this.legendEl);
		this.el("span", "", header, `Regiones por lóbulo (${this.graph.folders.length})`);

		for (const lobeId of LOBE_ORDER) {
			const inLobe = this.graph.folders.filter((f) => f.lobe === lobeId);
			if (inLobe.length === 0) continue;

			const meta = BRAIN_LOBES[lobeId];
			const groupHead = this.el("div", "ab-lobe-group-head", this.legendEl);
			this.el("div", "ab-lobe-group-title", groupHead, meta.label);
			this.el("div", "ab-lobe-group-role", groupHead, meta.role);

			for (const f of inLobe) {
				const row = this.el("button", "ab-folder-row", this.legendEl);
				const left = this.el("div", "ab-folder-left", row);
				const dot = this.el("span", "ab-dot", left);
				dot.style.backgroundColor = f.colorHex;
				dot.style.color = f.colorHex;
				this.el("span", "ab-folder-name", left, f.name);
				this.el("span", "ab-folder-count", row, f.count.toLocaleString());

				row.addEventListener("mouseenter", () => {
					this.renderer.setHoveredFolder(f.index);
				});
				row.addEventListener("mouseleave", () => {
					this.renderer.setHoveredFolder(null);
				});
				row.addEventListener("click", () => this.selectFolder(f.index));
				this.folderRowMap.set(f.index, row);
			}
		}
	}

	private renderLegendSingleFolder(index: number): void {
		const f = this.graph.folders[index];
		if (!f) return;
		this.legendEl.innerHTML = "";

		const backBtn = this.el("button", "ab-back-btn", this.legendEl, "← Todas las regiones");
		backBtn.addEventListener("click", () => this.selectFolder(null));

		const banner = this.el("div", "ab-folder-banner", this.legendEl);
		const dot = this.el("span", "ab-dot", banner);
		dot.style.backgroundColor = f.colorHex;
		dot.style.color = f.colorHex;
		const info = this.el("div", "ab-folder-banner-info", banner);
		this.el("div", "ab-folder-banner-name", info, f.name);
		this.el(
			"div",
			"ab-folder-banner-sub",
			info,
			`${BRAIN_LOBES[f.lobe].label} · ${f.count.toLocaleString()} notas`,
		);

		const notes = this.graph.nodes
			.filter((n) => n.folderIndex === index)
			.sort((a, b) => b.degree - a.degree);

		const maxShown = 120;
		const list = this.el("div", "ab-folder-notes", this.legendEl);
		for (let i = 0; i < Math.min(maxShown, notes.length); i++) {
			const n = notes[i];
			const row = this.el("button", "ab-folder-row", list);
			const left = this.el("div", "ab-folder-left", row);
			const ndot = this.el("span", "ab-dot", left);
			ndot.style.backgroundColor = f.colorHex;
			ndot.style.color = f.colorHex;
			this.el("span", "ab-folder-name", left, n.title);
			this.el("span", "ab-folder-count", row, String(n.degree));

			row.addEventListener("click", () => this.renderer.flyToNode(n.id));
			row.addEventListener("dblclick", () => this.onOpenNote(n, false));
		}

		if (notes.length > maxShown) {
			this.el(
				"div",
				"ab-folder-more",
				list,
				`+${(notes.length - maxShown).toLocaleString()} notas más (usa el buscador)`,
			);
		}
	}

	public selectFolder(index: number | null): void {
		this.selectedFolder = index;
		this.setSidebarHoverRow(null);
		this.tooltipEl.classList.remove("is-visible");
		if (index === null) {
			this.renderLegendAllFolders();
		} else {
			this.renderLegendSingleFolder(index);
		}
		this.renderer.setFolderFilter(index);
	}

	/** Called when user clicks a colored 3D zone: opens the left folder notes panel & isolates that zone */
	public enterZoneFrom3D(folderIndex: number): void {
		if (this.searchOpen) this.toggleSearch(false);
		this.setLegendVisible(true);
		this.selectFolder(folderIndex);
	}

	private setSidebarHoverRow(folderIndex: number | null): void {
		if (this.highlightedSidebarFolder === folderIndex) return;
		if (this.highlightedSidebarFolder !== null) {
			this.folderRowMap.get(this.highlightedSidebarFolder)?.classList.remove("is-zone-hovered");
		}
		this.highlightedSidebarFolder = folderIndex;
		if (folderIndex !== null) {
			const row = this.folderRowMap.get(folderIndex);
			if (row) {
				row.classList.add("is-zone-hovered");
				if (this.legendVisible) row.scrollIntoView({ block: "nearest" });
			}
		}
	}

	/** Called when user hovers a colored 3D zone in overview mode */
	public handleZoneHover(folderIndex: number | null, x: number, y: number): void {
		this.setSidebarHoverRow(folderIndex);
		if (folderIndex === null) {
			this.tooltipEl.classList.remove("is-visible");
			return;
		}
		const f = this.graph.folders[folderIndex];
		if (!f) return;

		this.tooltipTitle.textContent = f.name;
		this.tooltipDot.style.backgroundColor = f.colorHex;
		this.tooltipDot.style.color = f.colorHex;
		this.tooltipFolder.textContent = BRAIN_LOBES[f.lobe].label;
		this.tooltipLinks.textContent = `· ${f.count.toLocaleString()} notas`;
		this.tooltipHint.textContent = "Clic para ver las notas de esta zona";
		this.tooltipHint.classList.remove("is-hidden");

		this.positionTooltip(x, y);
	}

	private buildTimeline(): void {
		this.timelineEl = this.el("div", "ab-timeline ab-glass is-hidden", this.root);
		this.playBtn = this.el("button", "ab-play-btn", this.timelineEl, "▶");
		this.dateLabel = this.el("span", "ab-timeline-date", this.timelineEl, this.formatTime(1.0));
		this.slider = this.el("input", "ab-timeline-slider", this.timelineEl);
		this.slider.type = "range";
		this.slider.min = "0";
		this.slider.max = "1000";
		this.slider.value = "1000";

		this.timelineSpeedBtn = this.el("button", "ab-tl-speed-btn", this.timelineEl, this.formatSpeedLabel(this.prefs.timelineSpeed));
		this.timelineSpeedBtn.title = "Cambiar velocidad de reproducción";
		this.timelineSpeedBtn.addEventListener("click", () => {
			const idx = TIMELINE_SPEEDS.findIndex((s) => s > this.prefs.timelineSpeed + 0.05);
			const next = idx >= 0 ? TIMELINE_SPEEDS[idx] : TIMELINE_SPEEDS[0];
			this.prefs.timelineSpeed = next;
			this.savePrefs();
			this.timelineSpeedBtn.textContent = this.formatSpeedLabel(next);
			this.syncSettingsControlsUI();
		});

		this.slider.addEventListener("input", () => {
			this.timelineProgress = Number(this.slider.value) / 1000;
			this.renderer.setTimeProgress(this.timelineProgress);
			this.dateLabel.textContent = this.formatTime(this.timelineProgress);
		});

		this.playBtn.addEventListener("click", () => {
			if (this.playing) {
				this.stopTimelinePlayback();
			} else {
				if (this.timelineProgress >= 0.995) {
					this.timelineProgress = 0;
					this.slider.value = "0";
					this.renderer.setTimeProgress(0);
				}
				this.playing = true;
				this.playBtn.textContent = "❚❚";
				this.playLastTs = performance.now();
				this.tickTimeline();
			}
		});
	}

	public toggleTimeline(forceState?: boolean): void {
		this.timelineVisible = forceState ?? !this.timelineVisible;
		this.timelineEl.classList.toggle("is-hidden", !this.timelineVisible);
		this.timelineBtn.classList.toggle("is-active", this.timelineVisible);
		this.root.classList.toggle("ab-timeline-visible", this.timelineVisible);
		if (!this.timelineVisible) {
			this.stopTimelinePlayback();
			this.timelineProgress = 1.0;
			this.slider.value = "1000";
			this.renderer.setTimeProgress(1.0);
			this.dateLabel.textContent = this.formatTime(1.0);
		}
	}

	private tickTimeline = (): void => {
		if (!this.playing) return;
		const now = performance.now();
		const dt = Math.min(0.1, Math.max(0, (now - this.playLastTs) / 1000));
		this.playLastTs = now;

		this.timelineProgress = Math.min(1.0, this.timelineProgress + dt * 0.08 * this.prefs.timelineSpeed);
		this.slider.value = String(Math.round(this.timelineProgress * 1000));
		this.renderer.setTimeProgress(this.timelineProgress);
		this.dateLabel.textContent = this.formatTime(this.timelineProgress);
		if (this.timelineProgress >= 1.0) {
			this.stopTimelinePlayback();
		} else {
			this.playRaf = requestAnimationFrame(this.tickTimeline);
		}
	};

	private stopTimelinePlayback(): void {
		this.playing = false;
		cancelAnimationFrame(this.playRaf);
		this.playBtn.textContent = "▶";
	}

	private formatTime(progress: number): string {
		const total = this.graph.sortedTimes.length;
		if (total === 0) return "0 notas";
		const idx = Math.min(total - 1, Math.max(0, Math.floor(progress * (total - 1))));
		const ts = this.graph.sortedTimes[idx];
		const d = new Date(ts);
		const dateStr = d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
		const visibleCount = idx + 1;
		return `${dateStr} · ${visibleCount.toLocaleString()}/${total.toLocaleString()}`;
	}

	private buildLayersLegend(): void {
		this.layersPillEl = this.el("div", "ab-layers-pill ab-glass", this.root);
		const items: Array<[string, string]> = [
			["#ffffff", "Capa 0"],
			["#0df5ff", "Capa 1"],
			["#ff38d6", "Capa 2"],
			["#ffd93b", "Ruta"],
		];
		for (const [color, label] of items) {
			const chip = this.el("span", "ab-layer-chip", this.layersPillEl);
			const dot = this.el("span", "ab-dot", chip);
			dot.style.backgroundColor = color;
			dot.style.color = color;
			this.el("span", "", chip, label);
		}
	}

	private buildStats(): void {
		this.statsEl = this.el("div", "ab-stats ab-glass", this.root);
		this.statsEl.innerHTML = `<strong>${this.graph.nodes.length.toLocaleString()}</strong> notas · <strong>${this.graph.edges.length.toLocaleString()}</strong> enlaces · <span class="ab-fps-badge">60 FPS</span>`;
		this.statsFpsEl = this.statsEl.querySelector(".ab-fps-badge") as HTMLElement;
	}

	public updateFps(fps: number): void {
		if (!this.statsFpsEl) return;
		this.statsFpsEl.textContent = `${fps} FPS`;
		this.statsFpsEl.classList.toggle("is-low", fps < 35);
	}

	private positionTooltip(x: number, y: number): void {
		const tip = this.tooltipEl;
		const width = tip.offsetWidth;
		const height = tip.offsetHeight;
		const right = this.root.clientWidth - width - 8;
		const bottom = this.root.clientHeight - height - 8;
		const left = x + 16 <= right ? x + 16 : x - width - 16;
		tip.style.left = `${Math.max(8, Math.min(right, left))}px`;
		tip.style.top = `${Math.max(8, Math.min(bottom, y - 16))}px`;
		tip.classList.add("is-visible");
	}

	private buildTooltip(): void {
		this.tooltipEl = this.el("div", "ab-tooltip ab-glass", this.root);
		this.tooltipTitle = this.el("div", "ab-tooltip-title", this.tooltipEl);
		const meta = this.el("div", "ab-tooltip-meta", this.tooltipEl);
		this.tooltipDot = this.el("span", "ab-dot", meta);
		this.tooltipFolder = this.el("span", "", meta);
		this.tooltipLinks = this.el("span", "", meta);
		this.tooltipHint = this.el("div", "ab-tooltip-hint is-hidden", this.tooltipEl);
	}

	public setModeUI(mode: ViewMode): void {
		this.brainBtn.classList.toggle("is-active", mode === "brain");
		this.universeBtn.classList.toggle("is-active", mode === "universe");
	}

	public showTooltip(node: NoteNode | null, x: number, y: number): void {
		if (!node) {
			this.tooltipEl.classList.remove("is-visible");
			return;
		}
		const col = this.graph.folders[node.folderIndex]?.colorHex ?? "#a855f7";
		this.tooltipTitle.textContent = node.title;
		this.tooltipDot.style.backgroundColor = col;
		this.tooltipDot.style.color = col;
		this.tooltipFolder.textContent = `${node.folder} (${BRAIN_LOBES[node.lobe].label})`;
		this.tooltipLinks.textContent = `· ${node.degree} enlaces`;
		this.tooltipHint.classList.add("is-hidden");

		this.positionTooltip(x, y);
	}

	private handleKeyDown(e: KeyboardEvent): void {
		if (this.root.offsetParent === null || e.defaultPrevented || e.repeat) return;
		const leaf = this.root.closest(".workspace-leaf");
		if (leaf && !leaf.classList.contains("mod-active")) return;
		const tag = (e.target as HTMLElement | null)?.tagName;
		const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target as HTMLElement)?.isContentEditable;

		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
			e.preventDefault();
			this.toggleSearch(true);
			return;
		}

		if (e.key === "Escape") {
			if (this.searchOpen) {
				e.preventDefault();
				this.toggleSearch(false);
				return;
			}
			if (this.activePopover !== null) {
				e.preventDefault();
				this.setActivePopover(null);
				return;
			}
			if (this.renderer.hasActiveRoute()) {
				e.preventDefault();
				this.pathStartId = null;
				this.pathEndId = null;
				this.pathStartInput.value = "";
				this.pathEndInput.value = "";
				this.renderer.setPathHighlight(null);
				return;
			}
			if (this.selectedFolder !== null) {
				e.preventDefault();
				this.selectFolder(null);
				return;
			}
		}

		if (inInput || e.altKey || e.ctrlKey || e.metaKey || (tag === "BUTTON" && e.code === "Space")) return;

		if (e.code === "Space") {
			e.preventDefault();
			this.renderer.toggleMode();
		} else if (e.key === "/") {
			e.preventDefault();
			this.toggleSearch(true);
		} else if (e.key === "r" || e.key === "R") {
			this.prefs.autoRotate = !this.prefs.autoRotate;
			this.renderer.setAutoRotate(this.prefs.autoRotate);
			this.savePrefs();
			this.syncSettingsControlsUI();
		} else if (e.key === "f" || e.key === "F") {
			this.renderer.resetCamera();
		} else if (e.key === "t" || e.key === "T") {
			this.toggleTimeline();
		} else if (e.key === "p" || e.key === "P") {
			this.setActivePopover("path");
		} else if (e.key === "c" || e.key === "C") {
			this.setActivePopover("settings");
		}
	}

	public dispose(): void {
		this.paneObserver.disconnect();
		this.stopTimelinePlayback();
		if (this.searchDebounceTimer !== null) window.clearTimeout(this.searchDebounceTimer);
		window.removeEventListener("keydown", this.keyHandler);
		this.root.removeEventListener("pointerdown", this.outsideClickHandler);
	}
}
