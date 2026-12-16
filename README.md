# Astro Brain for Obsidian

Visualize any Obsidian vault as a **glowing 3D anatomical brain** and a **spiral-galaxy universe**, built with Three.js, custom GLSL shaders, and a **Liquid Glass** HUD.

Press `Space` at any time to smoothly morph between **Brain** and **Universe** modes.

![Astro Brain - 3D Brain Mode](docs/brain.png)

## Features

- **Brain ↔ Universe Morph (`Space`)**: Automatically maps your vault's folders to semantic brain lobes (Frontal, Parietal, Occipital, Temporal, Cerebellum, Brainstem) in 3D, or expands them into tilted spiral galaxies.
- **Interactive Zone Spotlight**: Hover over any colored region in 3D (or in the left sidebar) to highlight only that zone's nodes, pathways, cortical shell patch, and nebula glow. Click a zone to isolate it and browse its notes.
- **Neural Cascade & Shortest-Path Finder (`P`)**: Hover or select a note to see 1st-hop (cyan) and 2nd-hop (magenta) synaptic cascades, or trace the shortest path between any two notes in golden-cyan beams.
- **Liquid Glass HUD & Full Customization (`C`)**: Toggle any visual layer on or off (3D brain shell, axons, synaptic pulses, nebulae, cosmos dust, auto-rotation, Liquid Glass effect, bottom stats), switch color lenses (Lobes, Hub Heatmap, Recency, Orphans), adjust speeds, and pick GPU performance modes (`Auto` / `High` / `Turbo`).
- **Timeline Playback (`T`) & Advanced Search (`/`)**: Replay how your vault grew chronologically or filter thousands of notes by title, path, `#tag`, lobe, folder, and link count.

## Screenshots

| Universe Mode | Zone Highlight | Liquid Glass Settings |
|---|---|---|
| ![Universe Mode](docs/universe.png) | ![Zone Highlight](docs/zone-hover.png) | ![Settings Panel](docs/settings-glass.png) |

## Demo Vault Included

This repository includes a completely fictional [`demo-vault/`](demo-vault/) with ~1,580 invented notes (nonsense words and made-up places) so you can test and preview Astro Brain without exposing any personal notes.

- Open `demo-vault/` as a vault in Obsidian, or regenerate it anytime with:
  ```bash
  python3 scripts/generate-demo-vault.py demo-vault
  ```

## Installation (Manual / Development)

1. Clone this repository and install dependencies:
   ```bash
   npm install
   npm run build
   ```
2. Copy `main.js`, `manifest.json`, and `styles.css` into your vault's `.obsidian/plugins/astro-brain/` directory.
3. Enable **Astro Brain** in Obsidian under **Settings → Community plugins**.

Or install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat) by adding `anapepitotuins71-boop/obsidian-astro-brain` as a beta plugin.

## Keyboard Shortcuts

- `Space`: Morph between Brain and Universe
- `/`: Open Advanced Search
- `P`: Open Neural Path Finder
- `T`: Toggle Timeline
- `C`: Open Settings & Customization
- `R`: Toggle Auto-rotation
- `F`: Reset / Center Camera
- `Esc`: Close active panel / clear route / exit isolated zone

## License

[MIT](LICENSE)

