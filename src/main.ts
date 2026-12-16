import { Plugin } from "obsidian";
import { AstroBrainView, VIEW_TYPE_ASTRO_BRAIN } from "./view";

export default class AstroBrainPlugin extends Plugin {
	async onload(): Promise<void> {
		this.registerView(VIEW_TYPE_ASTRO_BRAIN, (leaf) => new AstroBrainView(leaf));

		this.addRibbonIcon("brain-circuit", "Open Astro Brain", () => {
			void this.activateView();
		});

		this.addCommand({
			id: "open-astro-brain",
			name: "Open 3D Brain & Universe",
			callback: () => {
				void this.activateView();
			},
		});

		this.addCommand({
			id: "toggle-astro-brain-mode",
			name: "Toggle Brain / Universe Mode",
			callback: () => {
				const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_ASTRO_BRAIN);
				if (leaves.length > 0 && leaves[0].view instanceof AstroBrainView) {
					leaves[0].view.toggleMode();
				}
			},
		});
	}

	async activateView(): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(VIEW_TYPE_ASTRO_BRAIN);
		if (existing.length > 0) {
			workspace.revealLeaf(existing[0]);
			return;
		}
		const leaf = workspace.getLeaf("tab");
		await leaf.setViewState({ type: VIEW_TYPE_ASTRO_BRAIN, active: true });
		workspace.revealLeaf(leaf);
	}
}

