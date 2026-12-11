# FLAPPY ARCADE (Local Edition)

A retro arcade-styled Flappy Bird browser game built with **HTML5 Canvas**, **CSS**, and **vanilla JavaScript** — no frameworks, external game engines, or external runtime dependencies.

> **Current Storage Mode:** **LOCAL ONLY** — Pilot callsigns, personal best scores, mute preference, and the Top 10 leaderboard are stored strictly in your browser via `localStorage`. Firebase and cloud deployment are not connected yet.

---

## Features

- **Retro Arcade Cabinet UI:** CRT scanline overlay, twinkling night sky, drifting pixel clouds, parallax city silhouette, scrolling ground, flap/crash particles, and impact screen shake/flash.
- **Pilot Callsign Entry:** Nickname setup screen (`2–12` characters: `A–Z`, `0–9`, `_`, `-`), editable anytime from the header or start/game-over screens.
- **Escalating Difficulty Tiers:** Pipe scroll speed, gap height, and pipe spacing scale dynamically with your score across 5 speed tiers:
  - `LV 1 • CHILL` (0+ pts)
  - `LV 2 • BRISK` (8+ pts)
  - `LV 3 • TURBO` (18+ pts)
  - `LV 4 • HYPER` (30+ pts)
  - `LV 5 • INSANE` (45+ pts)
- **Medals & Score Milestones:**
  - **Bronze Wing:** 10+ points
  - **Silver Wing:** 20+ points
  - **Gold Wing:** 35+ points
  - **Platinum Crown:** 50+ points
- **Synthesized Retro SFX:** Pure Web Audio API 8-bit sound effects (flap, score, milestone arpeggio, hit, crash, UI click) with a persistent mute toggle.
- **Local Leaderboard Panel:** Displays the top 10 local runs (`#`, `PILOT`, `MEDAL`, `SCORE`), highlights the active pilot, and includes a `CLEAR SCORES` action.

---

## Controls

| Action | Keyboard | Mouse / Touch |
| :--- | :--- | :--- |
| Flap / Start Flight | `Space`, `↑`, or `W` | Left-click or tap on the canvas |
| Confirm Callsign / Start / Restart | `Enter` (or `Space` after Game Over cooldown) | Click action buttons |
| Pause / Resume | `P` or `Esc` | Click `II PAUSE` / `RESUME` |
| Toggle Sound Effects | `M` | Click `SFX ON / OFF` |

---

## Project Architecture

```text
.
├── .gitignore
├── README.md
└── public/
    ├── index.html   # Arcade shell, canvas, overlays (nickname/start/pause/gameover), local leaderboard
    ├── style.css    # Retro cabinet styling, CRT scanlines, medal emblems, responsive layout
    └── game.js      # Modular game engine, audio synth, renderer, and localStorage adapter
```

Inside `public/game.js`, responsibilities are separated into clean layers so cloud services (such as Firebase Auth/Firestore) can be integrated later with minimal changes:

1. **`CONFIG`, `MEDALS`, `DIFFICULTY_TIERS`, `STATES`** — Tunable physics constants, canvas dimensions (`400×600`), medal thresholds, and speed tier definitions.
2. **`LocalStorageService`** — Persistence boundary (`getNickname`, `setNickname`, `getPersonalBest`, `setPersonalBest`, `getLeaderboard`, `submitRun`, `clearLeaderboard`, `getMuted`, `setMuted`) marked for future cloud replacement or sync.
3. **`SoundEngine`** — Zero-asset Web Audio API synthesizer initialized lazily on first user gesture.
4. **`FlappyArcadeGame`** — Delta-time normalized game loop (`requestAnimationFrame`), circle-vs-rectangle collision checks, Canvas 2D renderer, and DOM synchronization.

---

## Current `localStorage` Implementation

All persistence currently runs client-side in the browser using these keys:

| Key | Purpose |
| :--- | :--- |
| `flappy_arcade_nickname` | Active pilot callsign |
| `flappy_arcade_best` | Highest personal score achieved locally |
| `flappy_arcade_leaderboard` | JSON array of up to 10 top local runs (`nickname`, `score`, `medalId`, `medalShort`, `tierLabel`, `timestamp`) |
| `flappy_arcade_muted` | Persisted sound mute state (`"true"` / `"false"`) |

---

## Running Locally

Serve the `public/` directory with any static HTTP server. For example, using Node.js:

```bash
npx serve public
```

Or with Python:

```bash
python -m http.server 4173 --directory public
```

Then open `http://localhost:4173` (or the port printed by your server) in your browser.
