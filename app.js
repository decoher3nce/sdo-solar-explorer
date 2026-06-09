/**
 * SDO Solar Image Explorer
 *
 * Interactive viewer for NASA Solar Dynamics Observatory imagery,
 * powered by the Helioviewer API (https://api.helioviewer.org/docs/v2/).
 *
 * Modes:
 *   single  — single wavelength with zoom/pan
 *   compare — 2×2 grid of four selectable wavelengths
 *   animate — time-lapse builder with PNG/GIF export
 *
 * No API key required. All data is public.
 */

// Wavelength definitions — each maps to a Helioviewer sourceId and carries
// display metadata (color, glow, temperature, description).
const WAVELENGTHS = [
  { id: 'aia94',   name: '94 Å',   sourceId: 8,  color: '#00ff00', glowColor: 'rgba(0,255,0,0.12)',   temp: '6.3 MK',   layer: 'Flaring regions',        desc: 'Hot flare plasma. Highlights active regions at extreme temperatures. Green false color.' },
  { id: 'aia131',  name: '131 Å',  sourceId: 9,  color: '#00c8ff', glowColor: 'rgba(0,200,255,0.12)', temp: '0.4 & 10 MK', layer: 'Flaring / Transition',  desc: 'Dual temperature response — shows both transition region and flare plasma. Teal false color.' },
  { id: 'aia171',  name: '171 Å',  sourceId: 10, color: '#ffcc00', glowColor: 'rgba(255,204,0,0.15)', temp: '1 MK',     layer: 'Quiet corona, loops',    desc: 'Quiet corona and magnetic loops. The most iconic SDO wavelength. Gold false color.' },
  { id: 'aia193',  name: '193 Å',  sourceId: 11, color: '#cc9966', glowColor: 'rgba(204,153,102,0.12)', temp: '1.5 MK', layer: 'Corona, coronal holes',  desc: 'Hot corona and coronal holes (dark regions). Bronze false color.' },
  { id: 'aia211',  name: '211 Å',  sourceId: 12, color: '#9966cc', glowColor: 'rgba(153,102,204,0.12)', temp: '2 MK',   layer: 'Active regions',         desc: 'Active regions and hotter corona. Violet false color.' },
  { id: 'aia304',  name: '304 Å',  sourceId: 13, color: '#ff4400', glowColor: 'rgba(255,68,0,0.15)',  temp: '0.05 MK',  layer: 'Chromosphere',           desc: 'Chromosphere and transition region. Shows prominences and filaments. Red/orange false color.' },
  { id: 'aia335',  name: '335 Å',  sourceId: 14, color: '#3366ff', glowColor: 'rgba(51,102,255,0.12)', temp: '2.5 MK',  layer: 'Active region corona',   desc: 'Active regions at high temperature. Blue false color.' },
  { id: 'aia1600', name: '1600 Å', sourceId: 15, color: '#cccc00', glowColor: 'rgba(204,204,0,0.12)', temp: '0.1 MK',   layer: 'Upper photosphere',      desc: 'Upper photosphere and transition region. Continuum with C IV. Yellow false color.' },
  { id: 'aia1700', name: '1700 Å', sourceId: 16, color: '#ffaacc', glowColor: 'rgba(255,170,204,0.12)', temp: '0.005 MK', layer: 'Photosphere surface',  desc: 'Temperature minimum and photosphere. Pink false color.' },
  { id: 'hmic',    name: 'HMI Cont.', sourceId: 18, color: '#aaaaaa', glowColor: 'rgba(200,200,200,0.08)', temp: '5800 K', layer: 'Visible light surface', desc: 'White-light continuum — the Sun as our eyes would see it. Shows sunspots. Grayscale.' },
  { id: 'hmim',    name: 'HMI Mag.', sourceId: 19, color: '#888888', glowColor: 'rgba(150,150,150,0.08)', temp: 'N/A',    layer: 'Magnetic field',         desc: 'Line-of-sight magnetogram. White = positive polarity, black = negative. Reveals magnetic structure.' },
];

const API_BASE = 'https://api.helioviewer.org/v2';
const DEFAULT_COMPARE = [10, 13, 11, 19]; // sourceIds: 171Å, 304Å, 193Å, HMI Mag

// ─────────────────────────────────────────
// Utility helpers
// ─────────────────────────────────────────

// Helioviewer requires ISO 8601 with no milliseconds, e.g. "2024-01-01T12:00:00Z"
function formatDateForAPI(d) {
  return d.getUTCFullYear() + '-' +
    String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
    String(d.getUTCDate()).padStart(2, '0') + 'T' +
    String(d.getUTCHours()).padStart(2, '0') + ':' +
    String(d.getUTCMinutes()).padStart(2, '0') + ':' +
    String(d.getUTCSeconds()).padStart(2, '0') + 'Z';
}

function formatUTC(d) {
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function dateToLocalInput(d) {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

// Build a Helioviewer takeScreenshot URL that returns a PNG directly.
// imageScale = arcseconds/pixel; the full solar disk spans ~2400 arcsec,
// so imageScale = 2400/width fits the disk within `width` pixels.
function buildScreenshotUrl(sourceId, date, width = 1024) {
  const dateStr = formatDateForAPI(date);
  const imageScale = 2400 / width;
  return `${API_BASE}/takeScreenshot/?date=${dateStr}&imageScale=${imageScale}&layers=[${sourceId},1,100]&display=true&width=${width}&height=${width}&x0=0&y0=0&watermark=false`;
}

// Helioviewer's takeScreenshot endpoint sends no Access-Control-Allow-Origin
// header, so an <img> from it loads fine for display but TAINTS any canvas it's
// drawn onto — making canvas.toBlob() (PNG export) and gif.js's getImageData()
// (GIF encoding) throw a SecurityError. Routing the identical request through the
// wsrv.nl image proxy (Cloudflare-backed, echoes `Access-Control-Allow-Origin: *`,
// caches by URL) yields a CORS-clean, pixel-identical PNG we can read back.
// Used only at export time; live playback still loads directly for speed.
function corsProxyUrl(directUrl) {
  return 'https://wsrv.nl/?url=' + encodeURIComponent(directUrl.replace(/^https?:\/\//, '')) + '&output=png';
}

// --- Main App ---
class SolarExplorer {
  constructor() {
    this.currentDate = new Date();
    this.currentWavelength = WAVELENGTHS[2]; // 171 Å
    this.mode = 'single'; // 'single' | 'compare' | 'animate'
    this.infoOpen = false;
    this.zoomLevel = 1;
    this.panX = 0;
    this.panY = 0;
    this.isPanning = false;
    this.panStart = { x: 0, y: 0 };
    this.weatherLoaded = false;

    // Animation state
    this.animFrames = [];       // [{date, url, img, status}]
    this.animIdx = 0;
    this.animPlaying = false;
    this.animInterval = null;
    this.animFps = 8;
    this.workerBlobUrl = null;

    this.init();
  }

  init() {
    this.buildWavelengthPills();
    this.buildCompareSelects();
    this.bindEvents();
    this.setDate(new Date());
    this.selectWavelength(this.currentWavelength);
    this.initAnimDefaults();
    this.preloadGifWorker();
  }

  // gif.js web workers must be same-origin to avoid CORS errors.
  // We fetch the worker script from the CDN and re-host it as a blob URL.
  async preloadGifWorker() {
    try {
      const res = await fetch('https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.worker.js');
      const blob = await res.blob();
      this.workerBlobUrl = URL.createObjectURL(blob);
    } catch {
      // Will fallback to direct URL
    }
  }

  // --- Wavelength Pills ---
  buildWavelengthPills() {
    const container = document.getElementById('wavelength-pills');
    container.innerHTML = WAVELENGTHS.map(wl => `
      <button class="wl-pill" data-id="${wl.id}" style="--wl-color: ${wl.color}">
        <span class="wl-name">${wl.name}</span>
        <span class="wl-desc">${wl.layer}</span>
      </button>
    `).join('');
  }

  buildCompareSelects() {
    document.querySelectorAll('.compare-select').forEach((sel, i) => {
      sel.innerHTML = WAVELENGTHS.map(wl =>
        `<option value="${wl.sourceId}" ${wl.sourceId === DEFAULT_COMPARE[i] ? 'selected' : ''}>${wl.name} — ${wl.layer}</option>`
      ).join('');
    });
  }

  // --- Events ---
  bindEvents() {
    // Wavelength pills
    document.getElementById('wavelength-pills').addEventListener('click', e => {
      const pill = e.target.closest('.wl-pill');
      if (!pill) return;
      const wl = WAVELENGTHS.find(w => w.id === pill.dataset.id);
      if (wl) this.selectWavelength(wl);
    });

    // View toggles
    document.getElementById('btn-single').addEventListener('click', () => this.setMode('single'));
    document.getElementById('btn-compare').addEventListener('click', () => this.setMode('compare'));
    document.getElementById('btn-animate').addEventListener('click', () => this.setMode('animate'));
    document.getElementById('btn-info').addEventListener('click', () => this.toggleInfo());
    document.getElementById('close-info').addEventListener('click', () => this.toggleInfo());

    // Time controls
    document.getElementById('btn-latest').addEventListener('click', () => this.setDate(new Date()));
    document.getElementById('datetime-picker').addEventListener('change', e => {
      if (e.target.value) this.setDate(new Date(e.target.value + 'Z'));
    });
    document.querySelectorAll('.btn-step').forEach(btn => {
      btn.addEventListener('click', () => {
        const step = parseInt(btn.dataset.step, 10);
        this.setDate(new Date(this.currentDate.getTime() + step));
      });
    });

    // Compare selects
    document.querySelectorAll('.compare-select').forEach(sel => {
      sel.addEventListener('change', () => this.loadCompareImages());
    });

    // Zoom/Pan for single view
    const container = document.getElementById('img-container-single');
    this.bindZoomPan(container, 'solar-img-single');

    // Frame scrubber
    document.getElementById('frame-scrubber').addEventListener('input', e => {
      this.showFrame(parseInt(e.target.value, 10));
    });

    // FPS slider
    document.getElementById('fps-slider').addEventListener('input', e => {
      this.animFps = parseInt(e.target.value, 10);
      document.getElementById('fps-value').textContent = this.animFps;
      if (this.animPlaying) {
        clearInterval(this.animInterval);
        this.animInterval = setInterval(() => this.advanceFrame(), 1000 / this.animFps);
      }
    });
  }

  bindZoomPan(container, imgId) {
    container.addEventListener('wheel', e => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.15 : 0.15;
      this.setZoom(this.zoomLevel + delta, imgId);
    }, { passive: false });

    container.addEventListener('mousedown', e => {
      if (this.zoomLevel <= 1) return;
      this.isPanning = true;
      this.panStart = { x: e.clientX - this.panX, y: e.clientY - this.panY };
    });
    window.addEventListener('mousemove', e => {
      if (!this.isPanning) return;
      this.panX = e.clientX - this.panStart.x;
      this.panY = e.clientY - this.panStart.y;
      this.applyTransform(imgId);
    });
    window.addEventListener('mouseup', () => { this.isPanning = false; });

    let lastTouchDist = 0;
    container.addEventListener('touchstart', e => {
      if (e.touches.length === 2) {
        lastTouchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      } else if (e.touches.length === 1 && this.zoomLevel > 1) {
        this.isPanning = true;
        this.panStart = { x: e.touches[0].clientX - this.panX, y: e.touches[0].clientY - this.panY };
      }
    }, { passive: true });
    container.addEventListener('touchmove', e => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const delta = (dist - lastTouchDist) * 0.005;
        this.setZoom(this.zoomLevel + delta, imgId);
        lastTouchDist = dist;
      } else if (this.isPanning && e.touches.length === 1) {
        this.panX = e.touches[0].clientX - this.panStart.x;
        this.panY = e.touches[0].clientY - this.panStart.y;
        this.applyTransform(imgId);
      }
    }, { passive: false });
    container.addEventListener('touchend', () => { this.isPanning = false; });

    container.addEventListener('dblclick', () => {
      this.zoomLevel = 1; this.panX = 0; this.panY = 0;
      this.applyTransform(imgId);
    });
  }

  // --- Zoom ---
  setZoom(level, imgId) {
    this.zoomLevel = Math.max(1, Math.min(5, level));
    if (this.zoomLevel === 1) { this.panX = 0; this.panY = 0; }
    this.applyTransform(imgId);
  }

  applyTransform(imgId) {
    const img = document.getElementById(imgId);
    if (img) {
      img.style.transform = `scale(${this.zoomLevel}) translate(${this.panX / this.zoomLevel}px, ${this.panY / this.zoomLevel}px)`;
    }
  }

  // --- Mode ---
  setMode(mode) {
    this.mode = mode;
    document.getElementById('btn-single').classList.toggle('active', mode === 'single');
    document.getElementById('btn-compare').classList.toggle('active', mode === 'compare');
    document.getElementById('btn-animate').classList.toggle('active', mode === 'animate');
    document.getElementById('single-view').classList.toggle('active', mode === 'single');
    document.getElementById('compare-view').classList.toggle('active', mode === 'compare');
    document.getElementById('animate-view').classList.toggle('active', mode === 'animate');

    // Show/hide playback bar
    const bar = document.getElementById('playback-bar');
    if (mode === 'animate' && this.animFrames.some(f => f.status === 'loaded')) {
      bar.classList.remove('hidden');
    } else {
      bar.classList.add('hidden');
    }

    if (mode === 'single') {
      this.stopPlay();
      this.loadSingleImage();
    } else if (mode === 'compare') {
      this.stopPlay();
      this.loadCompareImages();
    } else if (mode === 'animate') {
      this.updateAnimGlow();
    }
  }

  // --- Info Panel ---
  toggleInfo() {
    this.infoOpen = !this.infoOpen;
    document.getElementById('info-panel').classList.toggle('open', this.infoOpen);
    document.getElementById('btn-info').classList.toggle('active', this.infoOpen);
    if (this.infoOpen) this.updateInfoPanel();
  }

  updateInfoPanel() {
    const wl = this.currentWavelength;
    const html = `
      <div class="info-card">
        <h4><span class="info-swatch" style="background:${wl.color}"></span>${wl.name} — ${wl.layer}</h4>
        <p><strong>Temperature:</strong> ${wl.temp}</p>
        <p>${wl.desc}</p>
      </div>
      <h3 style="margin-bottom:8px; font-size:0.8rem; color:var(--text-dim);">All Wavelengths</h3>
      ${WAVELENGTHS.map(w => `
        <div class="info-card" style="padding:8px 10px; ${w.id === wl.id ? 'border-color:' + w.color : ''}">
          <h4 style="font-size:0.75rem"><span class="info-swatch" style="background:${w.color}"></span>${w.name}</h4>
          <p>${w.temp} — ${w.layer}</p>
        </div>
      `).join('')}
    `;
    document.getElementById('info-content').innerHTML = html;
  }

  toggleSolarWeather() {
    const el = document.getElementById('solar-weather');
    const isExpanded = el.classList.contains('expanded');
    el.classList.toggle('expanded');
    el.classList.toggle('collapsed');
    if (!isExpanded && !this.weatherLoaded) {
      this.loadSolarWeather();
    }
  }

  async loadSolarWeather() {
    const loading = document.getElementById('weather-loading');
    const text = document.getElementById('weather-text');
    loading.style.display = 'block';
    try {
      const res = await fetch('https://services.swpc.noaa.gov/text/discussion.txt');
      const data = await res.text();
      text.textContent = data;
      this.weatherLoaded = true;
    } catch {
      text.textContent = 'Unable to load solar weather discussion. The NOAA endpoint may require a CORS proxy.';
    }
    loading.style.display = 'none';
  }

  // --- Date ---
  setDate(date) {
    const now = new Date();
    if (date > now) date = now;
    const sdoStart = new Date('2010-05-01T00:00:00Z');
    if (date < sdoStart) date = sdoStart;

    this.currentDate = date;

    const picker = document.getElementById('datetime-picker');
    picker.value = dateToLocalInput(date);
    document.getElementById('utc-display').textContent = formatUTC(date);

    if (this.mode === 'single') {
      this.loadSingleImage();
    } else if (this.mode === 'compare') {
      this.loadCompareImages();
    }
  }

  // --- Load Single ---
  loadSingleImage() {
    const img = document.getElementById('solar-img-single');
    const skeleton = document.getElementById('skeleton-single');
    const error = document.getElementById('error-single');
    const glow = document.getElementById('glow-single');
    const label = document.getElementById('label-single');
    const wl = this.currentWavelength;

    this.zoomLevel = 1; this.panX = 0; this.panY = 0;
    img.style.transform = '';
    img.classList.remove('loaded');
    skeleton.classList.remove('hidden');
    error.classList.remove('visible');
    glow.style.background = `radial-gradient(circle, ${wl.glowColor} 0%, transparent 70%)`;

    const url = buildScreenshotUrl(wl.sourceId, this.currentDate, 1024);
    const loader = new Image();
    loader.onload = () => {
      img.src = url;
      img.classList.add('loaded');
      skeleton.classList.add('hidden');
      label.textContent = `${wl.name} — ${wl.layer} — ${formatUTC(this.currentDate)}`;
    };
    loader.onerror = () => {
      skeleton.classList.add('hidden');
      error.classList.add('visible');
      label.textContent = `${wl.name} — Error loading image`;
    };
    loader.src = url;
  }

  retryLoad() {
    document.getElementById('error-single').classList.remove('visible');
    this.loadSingleImage();
  }

  // --- Load Compare ---
  loadCompareImages() {
    document.querySelectorAll('.compare-cell').forEach((cell, i) => {
      const sel = cell.querySelector('.compare-select');
      const sourceId = parseInt(sel.value, 10);
      const wl = WAVELENGTHS.find(w => w.sourceId === sourceId) || WAVELENGTHS[0];
      const img = cell.querySelector('.compare-img');
      const skeleton = cell.querySelector('.loading-skeleton');
      const error = cell.querySelector('.error-overlay');
      const label = cell.querySelector('.compare-label');
      const glow = cell.querySelector('.solar-glow');

      img.classList.remove('loaded');
      skeleton.classList.remove('hidden');
      error.classList.remove('visible');
      error.classList.add('hidden');
      glow.style.background = `radial-gradient(circle, ${wl.glowColor} 0%, transparent 70%)`;

      const url = buildScreenshotUrl(sourceId, this.currentDate, 512);
      const loader = new Image();
      loader.onload = () => {
        img.src = url;
        img.classList.add('loaded');
        skeleton.classList.add('hidden');
        label.textContent = `${wl.name} — ${wl.layer}`;
      };
      loader.onerror = () => {
        skeleton.classList.add('hidden');
        error.classList.remove('hidden');
        error.classList.add('visible');
        label.textContent = `${wl.name} — Error`;
      };
      loader.src = url;
    });
  }

  // --- Select Wavelength ---
  selectWavelength(wl) {
    this.currentWavelength = wl;
    document.querySelectorAll('.wl-pill').forEach(pill => {
      pill.classList.toggle('active', pill.dataset.id === wl.id);
    });
    if (this.mode === 'single') this.loadSingleImage();
    if (this.mode === 'animate') this.updateAnimGlow();
    if (this.infoOpen) this.updateInfoPanel();
  }

  // ─────────────────────────────────────────────────────
  // ANIMATION MODE
  //
  // Flow:
  //   1. User sets start/end dates and interval
  //   2. fetchFrames() builds the frame list and fires concurrent image loads
  //   3. Each loaded frame is stored as {date, url, img, status}
  //   4. showFrame(idx) sets the display image and updates the scrubber
  //   5. Play/pause advances frames at `animFps` frames per second
  //   6. exportPNG() draws the current frame to a canvas and downloads it
  //   7. exportGIF() encodes all loaded frames via gif.js and downloads
  // ─────────────────────────────────────────────────────

  initAnimDefaults() {
    // Default: end = now, start = 24h ago
    const now = new Date();
    const start = new Date(now.getTime() - 24 * 3600000);
    document.getElementById('anim-end').value = dateToLocalInput(now);
    document.getElementById('anim-start').value = dateToLocalInput(start);
  }

  setAnimPreset(preset) {
    const end = new Date();
    let hours = 24;
    if (preset === '6h') hours = 6;
    else if (preset === '12h') hours = 12;
    else if (preset === '24h') hours = 24;
    else if (preset === '48h') hours = 48;
    const start = new Date(end.getTime() - hours * 3600000);
    document.getElementById('anim-end').value = dateToLocalInput(end);
    document.getElementById('anim-start').value = dateToLocalInput(start);
  }

  updateAnimGlow() {
    const glow = document.getElementById('glow-anim');
    if (glow) {
      glow.style.background = `radial-gradient(circle, ${this.currentWavelength.glowColor} 0%, transparent 70%)`;
    }
  }

  async fetchFrames() {
    const startVal = document.getElementById('anim-start').value;
    const endVal = document.getElementById('anim-end').value;
    if (!startVal || !endVal) return;

    const startDate = new Date(startVal + 'Z');
    const endDate = new Date(endVal + 'Z');
    if (endDate <= startDate) return;

    const interval = parseInt(document.getElementById('anim-interval').value, 10);
    const resolution = parseInt(document.getElementById('anim-resolution').value, 10);
    const wl = this.currentWavelength;

    // Stop any current playback
    this.stopPlay();

    // Build frame list
    this.animFrames = [];
    let t = startDate.getTime();
    while (t <= endDate.getTime()) {
      this.animFrames.push({
        date: new Date(t),
        url: buildScreenshotUrl(wl.sourceId, new Date(t), resolution),
        img: null,
        status: 'pending' // pending | loading | loaded | error
      });
      t += interval;
    }

    if (this.animFrames.length === 0) return;

    // Show frames section
    document.getElementById('frames-section').style.display = '';
    this.renderFramesList();
    this.updateAnimProgress(0);

    // Show skeleton in display
    const skeleton = document.getElementById('skeleton-anim');
    skeleton.classList.remove('hidden');
    document.getElementById('solar-img-anim').classList.remove('loaded');
    this.updateAnimGlow();

    // Disable fetch button during load
    const fetchBtn = document.getElementById('btn-fetch-frames');
    fetchBtn.disabled = true;
    fetchBtn.textContent = 'Fetching...';

    // Fetch frames with concurrency control
    let loaded = 0;
    const total = this.animFrames.length;
    const concurrency = 4;
    let nextIdx = 0;

    const loadNext = async () => {
      while (nextIdx < total) {
        const idx = nextIdx++;
        const frame = this.animFrames[idx];
        frame.status = 'loading';
        this.updateFrameItem(idx);

        await new Promise(resolve => {
          const img = new Image();
          img.onload = () => {
            frame.img = img;
            frame.status = 'loaded';
            loaded++;
            this.updateFrameItem(idx);
            this.updateAnimProgress(loaded / total);
            // Show first frame immediately
            if (loaded === 1) this.showFrame(idx);
            resolve();
          };
          img.onerror = () => {
            frame.status = 'error';
            loaded++;
            this.updateFrameItem(idx);
            this.updateAnimProgress(loaded / total);
            resolve();
          };
          img.src = frame.url;
        });

        // Small delay between requests
        if (nextIdx < total) {
          await new Promise(r => setTimeout(r, 150));
        }
      }
    };

    // Run concurrent workers
    const workers = [];
    for (let i = 0; i < concurrency; i++) {
      workers.push(loadNext());
    }
    await Promise.all(workers);

    // Done loading
    fetchBtn.disabled = false;
    fetchBtn.textContent = 'Fetch Frames';

    const loadedFrames = this.animFrames.filter(f => f.status === 'loaded');
    if (loadedFrames.length > 0) {
      this.animIdx = 0;
      this.showFrame(0);

      // Setup scrubber
      const scrubber = document.getElementById('frame-scrubber');
      scrubber.max = this.animFrames.length - 1;
      scrubber.value = 0;

      // Show playback bar
      document.getElementById('playback-bar').classList.remove('hidden');
      this.updateAnimStatus(`${loadedFrames.length} frames ready`);
    } else {
      this.updateAnimStatus('No frames loaded');
    }
  }

  renderFramesList() {
    const list = document.getElementById('frames-list');
    list.innerHTML = this.animFrames.map((f, i) => {
      const timeStr = f.date.toISOString().slice(0, 19).replace('T', ' ');
      return `<div class="frame-item${i === this.animIdx ? ' active' : ''}" data-idx="${i}" onclick="app.showFrame(${i})">
        <span class="frame-dot" id="fdot-${i}"></span>
        <span>${timeStr}</span>
      </div>`;
    }).join('');
  }

  updateFrameItem(idx) {
    const dot = document.getElementById(`fdot-${idx}`);
    if (!dot) return;
    const frame = this.animFrames[idx];
    dot.classList.toggle('loaded', frame.status === 'loaded');
    dot.classList.toggle('error', frame.status === 'error');
  }

  updateAnimProgress(pct) {
    document.getElementById('anim-fill').style.width = `${pct * 100}%`;
  }

  updateAnimStatus(text) {
    document.getElementById('anim-status').textContent = text;
  }

  showFrame(idx) {
    if (idx < 0 || idx >= this.animFrames.length) return;
    const frame = this.animFrames[idx];
    this.animIdx = idx;

    const img = document.getElementById('solar-img-anim');
    const skeleton = document.getElementById('skeleton-anim');

    if (frame.status === 'loaded' && frame.img) {
      img.src = frame.url;
      img.classList.add('loaded');
      skeleton.classList.add('hidden');
    } else {
      img.classList.remove('loaded');
      if (frame.status === 'pending' || frame.status === 'loading') {
        skeleton.classList.remove('hidden');
      }
    }

    // Update scrubber
    document.getElementById('frame-scrubber').value = idx;

    // Update playback label
    const wl = this.currentWavelength;
    const timeStr = frame.date.toISOString().slice(0, 19).replace('T', ' ');
    document.getElementById('playback-label').textContent =
      `${wl.name} · ${wl.layer} · ${timeStr} UTC · ${idx + 1}/${this.animFrames.length}`;

    // Highlight active frame in list
    document.querySelectorAll('.frame-item').forEach((el, i) => {
      el.classList.toggle('active', i === idx);
    });

    // Scroll frame into view
    const activeItem = document.querySelector(`.frame-item[data-idx="${idx}"]`);
    if (activeItem) activeItem.scrollIntoView({ block: 'nearest' });
  }

  // Playback controls
  togglePlay() {
    if (this.animPlaying) {
      this.stopPlay();
    } else {
      this.startPlay();
    }
  }

  startPlay() {
    if (this.animFrames.length === 0) return;
    this.animPlaying = true;
    document.getElementById('btn-play-anim').innerHTML = '&#9646;&#9646; Pause';
    this.animInterval = setInterval(() => this.advanceFrame(), 1000 / this.animFps);
  }

  stopPlay() {
    this.animPlaying = false;
    if (this.animInterval) clearInterval(this.animInterval);
    this.animInterval = null;
    const btn = document.getElementById('btn-play-anim');
    if (btn) btn.innerHTML = '&#9654; Play';
  }

  advanceFrame() {
    let next = this.animIdx + 1;
    if (next >= this.animFrames.length) next = 0;
    // Skip error frames
    let attempts = 0;
    while (this.animFrames[next].status !== 'loaded' && attempts < this.animFrames.length) {
      next = (next + 1) % this.animFrames.length;
      attempts++;
    }
    this.showFrame(next);
  }

  prevFrame() {
    let prev = this.animIdx - 1;
    if (prev < 0) prev = this.animFrames.length - 1;
    this.showFrame(prev);
  }

  nextFrame() {
    let next = this.animIdx + 1;
    if (next >= this.animFrames.length) next = 0;
    this.showFrame(next);
  }

  // Load a CORS-clean copy of a frame's image (via the proxy) so it can be drawn
  // to a canvas and read back without tainting. Cached on the frame so repeated
  // exports (PNG then GIF, or multiple GIFs) don't re-fetch. A timeout guards
  // against a proxied request that never fires load/error (e.g. proxy stall),
  // which would otherwise freeze the whole export — on timeout we reject so the
  // caller can skip the frame rather than hang.
  loadExportImage(frame, timeoutMs = 30000) {
    if (frame.exportImg) return Promise.resolve(frame.exportImg);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => { img.src = ''; reject(new Error('proxy image timed out')); }, timeoutMs);
      img.onload = () => { clearTimeout(timer); frame.exportImg = img; resolve(img); };
      img.onerror = () => { clearTimeout(timer); reject(new Error('proxy image load failed')); };
      img.src = corsProxyUrl(frame.url);
    });
  }

  // --- Export PNG ---
  async exportPNG() {
    const frame = this.animFrames[this.animIdx];
    if (!frame || frame.status !== 'loaded') return;

    let img;
    try {
      img = await this.loadExportImage(frame);
    } catch {
      alert('Could not prepare this frame for export — the image proxy is unavailable. Please try again.');
      return;
    }

    const canvas = document.getElementById('export-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    ctx.drawImage(img, 0, 0);

    canvas.toBlob(blob => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const timeStr = frame.date.toISOString().slice(0, 19).replace(/:/g, '-');
      a.download = `sdo_${this.currentWavelength.id}_${timeStr}.png`;
      a.href = url;
      a.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }

  // --- Export GIF ---
  async exportGIF() {
    const loadedFrames = this.animFrames.filter(f => f.status === 'loaded');
    if (loadedFrames.length < 2) return;

    if (typeof GIF === 'undefined') {
      alert('GIF library not loaded. Check your connection.');
      return;
    }

    // Stop playback during export
    this.stopPlay();

    // Show overlay. Export runs in two phases: (1) prepare — load CORS-clean
    // copies of every frame through the proxy, since the directly-loaded display
    // images would taint the canvas; (2) encode via gif.js.
    const overlay = document.createElement('div');
    overlay.className = 'gif-overlay';
    overlay.innerHTML = `
      <p id="gif-phase">Preparing frames…</p>
      <div class="gif-progress-bar"><div class="gif-progress-fill" id="gif-enc-fill"></div></div>
      <p id="gif-enc-status" style="font-size:0.75rem;color:var(--text-dim)">0%</p>
      <button class="btn btn-sm" id="gif-cancel">Cancel</button>
    `;
    document.body.appendChild(overlay);

    const fillEl = () => document.getElementById('gif-enc-fill');
    const statusEl = () => document.getElementById('gif-enc-status');
    const phaseEl = () => document.getElementById('gif-phase');
    const setProgress = (p, suffix = '') => {
      if (fillEl()) fillEl().style.width = `${p * 100}%`;
      if (statusEl()) statusEl().textContent = `${Math.round(p * 100)}%${suffix}`;
    };

    let cancelled = false;
    let gif = null;
    document.getElementById('gif-cancel').onclick = () => {
      cancelled = true;
      if (gif) gif.abort();
      overlay.remove();
    };

    // --- Phase 1: prepare CORS-clean frames (concurrent, with progress) ---
    const exportImgs = new Array(loadedFrames.length);
    let prepared = 0;
    let nextIdx = 0;
    const concurrency = 4;
    const prepareNext = async () => {
      while (nextIdx < loadedFrames.length) {
        const i = nextIdx++;
        if (cancelled) return;
        try {
          exportImgs[i] = await this.loadExportImage(loadedFrames[i]);
        } catch {
          exportImgs[i] = null; // skip frames the proxy couldn't deliver
        }
        prepared++;
        if (!cancelled) setProgress(prepared / loadedFrames.length, ` (${prepared}/${loadedFrames.length})`);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => prepareNext()));
    if (cancelled) return;

    const usable = exportImgs.filter(Boolean);
    if (usable.length < 2) {
      overlay.remove();
      alert('Could not prepare frames for GIF export — the image proxy is unavailable. Please try again.');
      return;
    }

    // --- Phase 2: encode ---
    if (phaseEl()) phaseEl().textContent = 'Encoding GIF…';
    setProgress(0);

    const delay = Math.round(1000 / this.animFps);
    const w = usable[0].naturalWidth;
    const h = usable[0].naturalHeight;

    gif = new GIF({
      workers: 2,
      quality: 10,
      width: w,
      height: h,
      workerScript: this.workerBlobUrl || 'https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.worker.js',
    });

    // Draw each prepared frame to canvas and add
    const canvas = document.getElementById('export-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = w;
    canvas.height = h;

    for (const im of usable) {
      if (cancelled) return;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(im, 0, 0, w, h);
      gif.addFrame(ctx, { copy: true, delay });
    }

    gif.on('progress', p => {
      if (cancelled) return;
      setProgress(p);
    });

    gif.on('finished', blob => {
      if (cancelled) return;
      overlay.remove();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const wl = this.currentWavelength;
      const startStr = loadedFrames[0].date.toISOString().slice(0, 10);
      a.download = `sdo_${wl.id}_${startStr}_${usable.length}frames.gif`;
      a.href = url;
      a.click();
      URL.revokeObjectURL(url);
    });

    gif.render();
  }
}

// Initialize
const app = new SolarExplorer();
