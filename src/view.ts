import { getAllTags, ItemView, WorkspaceLeaf } from "obsidian";
import { AstroBrainHUD } from "./hud";
import { buildVaultGraph } from "./layout";
import { AstroBrainRenderer } from "./renderer";
import { NoteNode, VaultGraph } from "./types";

export const VIEW_TYPE_ASTRO_BRAIN = "astro-brain-view";

export class AstroBrainView extends ItemView {
	private renderer: AstroBrainRenderer | null = null;
	private hud: AstroBrainHUD | null = null;

	constructor(leaf: WorkspaceLeaf) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_ASTRO_BRAIN;
	}

	getDisplayText(): string {
		return "Astro Brain";
	}

	getIcon(): string {
		return "brain-circuit";
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.style.padding = "0";
		this.contentEl.style.overflow = "hidden";

		const root = this.contentEl.createDiv({ cls: "astro-brain-root" });
		const graph = this.readVaultGraph();

		this.renderer = new AstroBrainRenderer(root, graph, {
			onHover: (node, x, y) => this.hud?.showTooltip(node, x, y),
			onClick: (node, event) => this.openNote(node, event.metaKey || event.ctrlKey),
			onZoneHover: (folderIdx, x, y) => this.hud?.handleZoneHover(folderIdx, x, y),
			onZoneClick: (folderIdx) => this.hud?.enterZoneFrom3D(folderIdx),
			onModeChange: (mode) => this.hud?.setModeUI(mode),
			onFpsUpdate: (fps) => this.hud?.updateFps(fps),
		});

		this.hud = new AstroBrainHUD({
			container: root,
			graph,
			renderer: this.renderer,
			onOpenNote: (node, newTab) => this.openNote(node, newTab),
		});

		const activeFile = this.app.workspace.getActiveFile();
		if (activeFile) {
			this.renderer.setActiveNotePath(activeFile.path);
		}

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				const f = this.app.workspace.getActiveFile();
				this.renderer?.setActiveNotePath(f ? f.path : null);
			}),
		);
	}

	private readVaultGraph(): VaultGraph {
		const files = this.app.vault.getMarkdownFiles();
		const rawNotes = files.map((f) => {
			const cache = this.app.metadataCache.getFileCache(f);
			const tags = cache ? (getAllTags(cache) ?? []) : [];
			return {
				path: f.path,
				title: f.basename,
				ctime: f.stat.ctime || f.stat.mtime,
				tags,
			};
		});

		// Skip attachments before allocating link pairs for large vaults.
		const paths = new Set(files.map((file) => file.path));
		const rawLinks: Array<[string, string]> = [];
		const resolved = this.app.metadataCache.resolvedLinks;
		for (const srcPath in resolved) {
			if (!paths.has(srcPath)) continue;
			const targets = resolved[srcPath];
			for (const dstPath in targets) {
				if (paths.has(dstPath)) rawLinks.push([srcPath, dstPath]);
			}
		}

		return buildVaultGraph(rawNotes, rawLinks);
	}

	private openNote(node: NoteNode, newTab: boolean): void {
		void this.app.workspace.openLinkText(node.path, "", newTab);
	}

	public toggleMode(): void {
		this.renderer?.toggleMode();
	}

	async onClose(): Promise<void> {
		this.hud?.dispose();
		this.hud = null;
		this.renderer?.dispose();
		this.renderer = null;
	}
}
