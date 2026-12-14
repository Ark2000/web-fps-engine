# Example games

[Play the games](https://k2krark2k.site/games/) · [Browse the catalog](games.json) · [Raw JSON](https://raw.githubusercontent.com/Ark2000/web-fps-engine/main/example/games.json)

To publish a game, add a 1280 × 720 WebP screenshot to `covers/<slug>.webp` and
add an entry to `games.json` in the same commit on `main`. The site checks
for changes every 15 minutes. Array order is display order, newest first.

Catalog version 1 uses UTF-8. Each entry in `games` has these required strings.

| Field | Meaning |
| --- | --- |
| `slug` | Unique lowercase letters, digits and hyphens |
| `url` | HTTPS link to play the game |
| `repository` | HTTPS link to the source repository |
| `title_zh`, `title_en` | Chinese and English titles |
| `sub_zh`, `sub_en` | Short captions in each language |
| `color` | Background color in #RRGGBB format |
| `cover` | `covers/<slug>.webp`, relative to the JSON file |

For a consistent snapshot, read the JSON and covers at the same Git commit.
