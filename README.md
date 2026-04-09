# ☀️ SDO Solar Image Explorer

An interactive web app for exploring real-time and historical imagery from NASA's **Solar Dynamics Observatory (SDO)** — the spacecraft that has been continuously photographing the Sun since 2010.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy)

---

## Features

### 🔭 Multi-Wavelength Viewer
Browse the Sun across **11 wavelengths** from AIA and HMI instruments — each revealing different layers and temperatures of solar activity:

| Wavelength | Layer | Temp | False Color |
|---|---|---|---|
| 94 Å | Flaring regions | 6.3 MK | Green |
| 131 Å | Flaring / Transition | 0.4–10 MK | Teal |
| 171 Å | Quiet corona, loops | 1 MK | Gold |
| 193 Å | Corona, coronal holes | 1.5 MK | Bronze |
| 211 Å | Active regions | 2 MK | Violet |
| 304 Å | Chromosphere | 0.05 MK | Red/Orange |
| 335 Å | Active region corona | 2.5 MK | Blue |
| 1600 Å | Upper photosphere | 0.1 MK | Yellow |
| 1700 Å | Photosphere surface | 0.005 MK | Pink |
| HMI Continuum | Visible surface | 5800 K | Grayscale |
| HMI Magnetogram | Magnetic field | — | Grayscale |

### ⏱️ Time Controls
- **Date/time picker** — browse any date from May 2010 to now
- **"Latest" button** — jump to most recent available image
- **Step buttons** — navigate ±1h, ±6h, ±1d

### 🔲 Comparison Mode
Side-by-side **2×2 grid** showing four wavelengths simultaneously at the same timestamp, each with its own dropdown selector.

### 🎬 Animation Mode
Build and export time-lapse animations:
- Set a **start/end time range** (presets: 6h, 12h, 24h, 48h)
- Choose **interval** (30min → 6h) and **resolution** (256 → 1024px)
- Frames load concurrently with per-frame status indicators
- Full **playback controls**: play/pause, step, scrubber, FPS
- **Export PNG** — save any single frame
- **Export GIF** — render the full animation as a downloadable animated GIF

### 🔍 Zoom & Pan
- Scroll wheel or pinch-to-zoom (up to 5×)
- Click-drag to pan when zoomed
- Double-click to reset

### ℹ️ Info Panel
- Per-wavelength temperature, feature description, and false-color explanation
- Collapsible **NOAA Solar Activity Discussion** — live space weather text from NOAA SWPC

---

## Data Sources

| Source | Used For |
|---|---|
| [Helioviewer API](https://api.helioviewer.org/docs/v2/) | Solar imagery (no API key required) |
| [NOAA SWPC](https://www.swpc.noaa.gov/) | Solar activity discussion text |

All imagery is sourced from NASA's SDO mission via the Helioviewer project, which provides open access to the full archive.

---

## Tech Stack

- **Vanilla HTML/CSS/JS** — no framework, no build step
- [gif.js](https://github.com/jnordberg/gif.js) — client-side GIF encoding via Web Workers
- Deployed as a **static site** on [Render](https://render.com)

---

## Local Development

```bash
git clone https://github.com/decoher3nce/sdo-solar-explorer.git
cd sdo-solar-explorer
python3 -m http.server 3000
# open http://localhost:3000
```

No dependencies to install. The only external resource is the gif.js CDN script loaded at runtime.

---

## Deployment

This repo includes a `render.yaml` for one-click Render deployment.

### Deploy to Render

1. Fork or push this repo to your GitHub account
2. Go to [dashboard.render.com](https://dashboard.render.com) → **New +** → **Static Site**
3. Connect your GitHub repo
4. Render auto-detects `render.yaml` — click **Create Static Site**
5. Live in ~30 seconds at `https://sdo-solar-explorer.onrender.com`

### Manual settings (if not using render.yaml)

| Setting | Value |
|---|---|
| Build Command | *(leave empty)* |
| Publish Directory | `.` |
| Auto-Deploy | Yes |

---

## Project Structure

```
sdo-solar-explorer/
├── index.html      # App layout and DOM structure
├── styles.css      # Dark theme, responsive layout, animations
├── app.js          # SolarExplorer class — all app logic
├── render.yaml     # Render static site config
└── README.md
```

---

## Screenshots

### Single View — 304 Å Chromosphere
The Sun's chromosphere in false-color red/orange, showing prominences and filaments.

### Comparison Mode
Four wavelengths at the same timestamp — useful for correlating activity across layers.

### Animation Mode
Time-lapse of 24 frames over 24 hours, exportable as PNG or animated GIF.

---

## License

MIT — imagery courtesy of NASA/SDO and the AIA, EVE, and HMI science teams.
