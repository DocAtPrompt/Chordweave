# Eingebettete Schriften

Alle Schriften stehen unter der SIL Open Font License 1.1. Die Lizenztexte liegen in `public/licenses/` (Vite kopiert
sie nach `dist/licenses/`, damit liegen sie der Web-App, der Mac-App und dem Windows-Installer bei). Die Schriften sind
auf die Zeichen der App verkleinert (`pyftsubset` aus fontTools 4.68 mit brotli, Ausgabe woff2), damit Browser und
Mac-App ohne externe Server auskommen. Beim Verkleinern bleiben **alle Namenseinträge** erhalten (`--name-IDs='*'`),
darunter Copyright (0), Marke (7), Lizenz (13) und Lizenz-URL (14).

| Datei | Quelle | Zeichen |
|---|---|---|
| `InterVariable-subset.woff2` | npm `inter-ui` 4.1.1, `variable/InterVariable.woff2` (Achsen opsz, wght) | Latin, Satzzeichen, Pfeile, geometrische Formen |
| `ChordweaveSerif-Variable.woff2` | npm `source-serif` 4.5.1, `WOFF2/VAR/SourceSerif4Variable-Roman.ttf.woff2` (Achsen wght, opsz) | wie Inter; **umbenannt** in „Chordweave Serif“, weil die OFL für veränderte Fassungen den Reserved Font Name „Source“ verbietet |
| `JetBrainsMonoVariable-latin.woff2` | npm `@fontsource-variable/jetbrains-mono` 5.3.0, `files/jetbrains-mono-latin-wght-normal.woff2` (unverändert) | Latin |
| `NotoMusic-accidentals.woff2` | npm `@fontsource/noto-music` 5.3.0, `files/noto-music-music-400-normal.woff2` | ♩ ♪ ♫ ♬ ♭ ♮ ♯ 𝄪 𝄫 (Inter und Source Serif 4 haben keine Vorzeichen) |

Die beiden Fontsource-Dateien enthalten schon in der Quelle nur die Lizenz-URL (14), keinen Lizenztext (13); der
Lizenztext liegt in `public/licenses/`.

## Befehle

```sh
U='U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0300-0308,U+2000-206F,U+20AC,U+2122,U+2190-21FF,U+2212,U+2215,U+2248,U+2260,U+2264-2265,U+2300-23FF,U+25A0-25FF,U+2713-2717,U+FEFF,U+FFFD'

pyftsubset inter-ui/variable/InterVariable.woff2 --unicodes="$U" \
  --layout-features='kern,calt,case,cv11,ss01,tnum' --name-IDs='*' --flavor=woff2 \
  --output-file=InterVariable-subset.woff2

pyftsubset source-serif/WOFF2/VAR/SourceSerif4Variable-Roman.ttf.woff2 --unicodes="$U" \
  --layout-features='kern,liga,sups' --name-IDs='*' --flavor=woff2 \
  --output-file=serif-subset.woff2

pyftsubset @fontsource/noto-music/files/noto-music-music-400-normal.woff2 \
  --unicodes='U+2669-266F,U+1D12A-1D12B' --name-IDs='*' --flavor=woff2 \
  --output-file=NotoMusic-accidentals.woff2
```

Umbenennen der Serifenschrift (alle Namenseinträge außer Copyright 0, Marke 7, Lizenz 13 und Lizenz-URL 14;
„Source Serif 4“ → „Chordweave Serif“, „SourceSerif4“ → „ChordweaveSerif“, betrifft u. a. Familie 1, voller Name 4,
PostScript-Name 6, Varianten-Präfix 25 und die Namen der Instanzen ab 256):

```python
from fontTools.ttLib import TTFont

t = TTFont("serif-subset.woff2")
for n in t["name"].names:
    if n.nameID in (0, 7, 13, 14):
        continue
    s = n.toUnicode()
    n.string = s.replace("Source Serif 4", "Chordweave Serif").replace("SourceSerif4", "ChordweaveSerif")
assert not [n for n in t["name"].names if n.nameID not in (0, 7, 13, 14) and "Source" in n.toUnicode()]
t.flavor = "woff2"
t.save("ChordweaveSerif-Variable.woff2")
```
