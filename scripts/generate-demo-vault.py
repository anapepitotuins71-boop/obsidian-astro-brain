#!/usr/bin/env python3
"""Generate a fictional demo vault for Astro Brain.

Every note is invented nonsense: made-up words, places and projects. It exists only
to show off the 3D brain, the zones, the links and the tools without exposing a real vault.

Usage:
    python3 scripts/generate-demo-vault.py [output_dir] [--json data.json]
"""

import json
import random
import shutil
import sys
from pathlib import Path

SEED = 42
rng = random.Random(SEED)

SYL = ["zor", "bla", "quix", "nef", "tro", "mi", "lu", "vash", "pel", "dra", "ko", "sim",
       "ufa", "gri", "tel", "bo", "fen", "rax", "olo", "pim", "sku", "dor", "ein", "wab",
       "tur", "naz", "glo", "pex", "yum", "chi", "bri", "vok"]

ADJ = ["cuántico", "lunar", "invertido", "brillante", "silencioso", "fractal", "dormido",
       "elástico", "oxidado", "flotante", "tímido", "eléctrico", "salado", "nocturno",
       "turquesa", "imposible", "esponjoso", "magnético", "absurdo", "transparente"]

NOUNS = ["tetera", "faro", "molino", "espiral", "brújula", "cometa", "pingüino", "reloj",
         "puente", "cristal", "nube", "tornillo", "jardín", "laberinto", "submarino",
         "farol", "acordeón", "volcán", "biblioteca", "caracol"]

VERBS = ["calibra", "susurra", "pliega", "orbita", "desenreda", "cataloga", "hornea",
         "ilumina", "traduce", "rebota", "archiva", "dibuja", "comprime", "riega"]


def word(n: int | None = None) -> str:
    n = n or rng.randint(2, 3)
    return "".join(rng.choice(SYL) for _ in range(n)).capitalize()


def sentence() -> str:
    return (f"El {rng.choice(NOUNS)} {rng.choice(ADJ)} de {word()} "
            f"{rng.choice(VERBS)} {rng.randint(2, 99)} {rng.choice(NOUNS)}s cada {rng.choice(['martes', 'eclipse', 'siesta', 'luna llena', 'tormenta'])}.")


# (folder name, note count, title factory, tag)
FOLDERS = [
    ("00 Inicio", 6, lambda i: ["Bienvenida", "Mapa general", "Cómo leer esta bóveda",
                                 "Índice maestro", "Atajos", "Preguntas frecuentes"][i], "inicio"),
    ("01 Proyectos", 120, lambda i: f"Proyecto {word()} {rng.choice(ADJ)}", "proyecto"),
    ("02 Ideas y borradores", 90, lambda i: f"Idea: {rng.choice(NOUNS)} {rng.choice(ADJ)} {i}", "idea"),
    ("03 Método", 60, lambda i: f"Método {word()} paso {i + 1}", "metodo"),
    ("04 Mapas de lugares inventados", 330, lambda i: f"Región de {word(3)}", "mapa"),
    ("05 Patrones visuales", 220, lambda i: f"Patrón {rng.choice(ADJ)} {word()}", "patron"),
    ("06 Diseño", 70, lambda i: f"Diseño de {rng.choice(NOUNS)} {word()}", "diseno"),
    ("07 Glosario", 260, lambda i: f"{word()} (término)", "glosario"),
    ("08 Referencias y libros", 110, lambda i: f"Libro «El {rng.choice(NOUNS)} {rng.choice(ADJ)}» vol. {i + 1}", "referencia"),
    ("09 Herramientas", 80, lambda i: f"Herramienta {word()}-{rng.randint(10, 99)}", "herramienta"),
    ("10 Scripts", 60, lambda i: f"Script {word().lower()}.py", "script"),
    ("11 Pruebas", 40, lambda i: f"Prueba {word()} #{i + 1}", "prueba"),
    ("12 Diario", 120, lambda i: f"Diario 2026-{(i // 28) % 12 + 1:02d}-{i % 28 + 1:02d}", "diario"),
]

# Which folders like to link to each other (creates believable cross-lobe pathways)
AFFINITY = {
    "01 Proyectos": ["02 Ideas y borradores", "03 Método", "09 Herramientas", "12 Diario"],
    "02 Ideas y borradores": ["01 Proyectos", "06 Diseño", "05 Patrones visuales"],
    "03 Método": ["10 Scripts", "07 Glosario", "04 Mapas de lugares inventados"],
    "04 Mapas de lugares inventados": ["07 Glosario", "05 Patrones visuales", "08 Referencias y libros"],
    "05 Patrones visuales": ["04 Mapas de lugares inventados", "06 Diseño", "07 Glosario"],
    "06 Diseño": ["05 Patrones visuales", "02 Ideas y borradores"],
    "07 Glosario": ["08 Referencias y libros", "04 Mapas de lugares inventados"],
    "08 Referencias y libros": ["07 Glosario", "03 Método"],
    "09 Herramientas": ["10 Scripts", "11 Pruebas", "01 Proyectos"],
    "10 Scripts": ["09 Herramientas", "11 Pruebas", "03 Método"],
    "11 Pruebas": ["10 Scripts", "09 Herramientas"],
    "12 Diario": ["01 Proyectos", "02 Ideas y borradores", "11 Pruebas"],
}


def safe(title: str) -> str:
    for ch in '\\/:*?"<>|#^[]':
        title = title.replace(ch, "")
    return title.strip()


def main() -> None:
    args = sys.argv[1:]
    json_out = None
    if "--json" in args:
        i = args.index("--json")
        json_out = Path(args[i + 1])
        del args[i:i + 2]
    out = Path(args[0]) if args else Path(__file__).resolve().parent.parent / "demo-vault"

    # Never touch anything that is not clearly our demo folder
    if out.exists():
        marker = out / ".astro-brain-demo"
        if not marker.exists():
            sys.exit(f"Refusing to overwrite {out}: it is not a generated demo vault.")
        for child in out.iterdir():
            if child.name in (".obsidian",):
                continue
            if child.is_dir():
                shutil.rmtree(child)
            else:
                child.unlink()
    out.mkdir(parents=True, exist_ok=True)
    (out / ".astro-brain-demo").write_text("Generated by scripts/generate-demo-vault.py\n")

    # 1. Plan titles
    notes: dict[str, list[str]] = {}
    used: set[str] = set()
    for folder, count, factory, _tag in FOLDERS:
        titles = []
        for i in range(count):
            t = safe(factory(i))
            while t in used:
                t = safe(f"{t} {word(1)}")
            used.add(t)
            titles.append(t)
        notes[folder] = titles

    index_title = {folder: f"Índice de {folder[3:].lower()}" for folder, *_ in FOLDERS if folder != "00 Inicio"}

    # 2. Build links (preferential attachment inside each folder => natural hubs)
    links: dict[tuple[str, str], set[str]] = {}
    for folder, _count, _f, _tag in FOLDERS:
        titles = notes[folder]
        weights = [1.0] * len(titles)
        for idx, t in enumerate(titles):
            targets: set[str] = set()
            if folder != "00 Inicio":
                targets.add(index_title[folder])
            for _ in range(rng.randint(1, 4)):
                j = rng.choices(range(len(titles)), weights=weights)[0]
                if j != idx:
                    targets.add(titles[j])
                    weights[j] += 0.6
            for other in AFFINITY.get(folder, []):
                if rng.random() < 0.35:
                    targets.add(rng.choice(notes[other]))
            links[(folder, t)] = targets

    # Home notes link to all folder indexes
    for t in notes["00 Inicio"]:
        links[("00 Inicio", t)] = set(rng.sample(list(index_title.values()), k=min(6, len(index_title))))
    links[("00 Inicio", "Índice maestro")] = set(index_title.values())

    # 3. Write notes
    raw_notes = []
    raw_links = []
    title_to_path: dict[str, str] = {}
    for folder, _count, _f, tag in FOLDERS:
        for t in notes[folder]:
            title_to_path[t] = f"{folder}/{t}.md"
        if folder in index_title:
            title_to_path[index_title[folder]] = f"{folder}/{index_title[folder]}.md"

    base_ts = 1767225600000  # 2026-01-01
    for folder, _count, _f, tag in FOLDERS:
        (out / folder).mkdir(exist_ok=True)
        for t in notes[folder]:
            body = [
                "---",
                f"tags: [demo, {tag}]",
                "---",
                "",
                f"# {t}",
                "",
                "> Nota de demostración inventada. Nada de esto es real.",
                "",
                " ".join(sentence() for _ in range(rng.randint(2, 4))),
                "",
                "## Relacionado",
            ]
            for target in sorted(links[(folder, t)]):
                body.append(f"- [[{target}]]")
                raw_links.append([title_to_path[t], title_to_path[target]])
            (out / folder / f"{t}.md").write_text("\n".join(body) + "\n", encoding="utf-8")
            raw_notes.append({
                "path": title_to_path[t], "title": t, "folder": folder,
                "ctime": base_ts + rng.randint(0, 340) * 86400000, "tags": [f"#demo", f"#{tag}"],
            })

        if folder in index_title:
            it = index_title[folder]
            body = ["---", f"tags: [demo, indice, {tag}]", "---", "", f"# {it}", "",
                    f"Todas las notas inventadas de **{folder}**.", ""]
            for t in notes[folder]:
                body.append(f"- [[{t}]]")
                raw_links.append([title_to_path[it], title_to_path[t]])
            (out / folder / f"{it}.md").write_text("\n".join(body) + "\n", encoding="utf-8")
            raw_notes.append({"path": title_to_path[it], "title": it, "folder": folder,
                              "ctime": base_ts, "tags": ["#demo", "#indice"]})

    readme = out / "LEEME.md"
    readme.write_text(
        "# Bóveda de demostración de Astro Brain\n\n"
        "Todas las notas son **inventadas** (palabras sin sentido) y existen solo para mostrar el plugin.\n"
        "Ábrela en Obsidian como bóveda, activa *Astro Brain* y pulsa el icono del cerebro.\n",
        encoding="utf-8",
    )
    raw_notes.append({"path": "LEEME.md", "title": "LEEME", "folder": "Root", "ctime": base_ts, "tags": []})

    total = len(raw_notes)
    print(f"Demo vault: {out}  notes={total}  links={len(raw_links)}")

    if json_out:
        json_out.write_text(json.dumps({"rawNotes": raw_notes, "rawLinks": raw_links}), encoding="utf-8")
        print(f"Preview data: {json_out}")


if __name__ == "__main__":
    main()

