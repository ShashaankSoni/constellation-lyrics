(() => {
  const edgeCanvas = document.getElementById('edge-canvas');
  const edgeCtx = edgeCanvas.getContext('2d');
  const constCanvas = document.getElementById('constellation-canvas');
  const constCtx = constCanvas.getContext('2d');
  const lyricsStage = document.getElementById('lyrics-stage');

  const dateDisplay = document.getElementById('date-display');
  const timeDisplay = document.getElementById('time-display');
  const trackPill = document.getElementById('track-pill');
  const albumArtEl = document.getElementById('album-art');
  const trackTitleEl = document.getElementById('track-title');
  const trackArtistEl = document.getElementById('track-artist');
  const unlockHintEl = document.getElementById('unlock-hint');

  const settingsDrawer = document.getElementById('settings-drawer');
  const albumBackdropEl = document.getElementById('album-backdrop');
  const albumVignetteEl = document.getElementById('album-vignette');
  const waterTurbEl = document.getElementById('water-turb');
  const waterDispEl = document.getElementById('water-disp');
  const floatingCoverBgEl = document.getElementById('floating-cover-bg');
  const floatingCoverImgEl = document.getElementById('floating-cover-img');
  const smokeLayerEl = document.getElementById('smoke-layer');
  const smokeWisps = document.querySelectorAll('.smoke-wisp');
  const posterStageEl = document.getElementById('poster-stage');
  const posterCardEl = document.getElementById('poster-card');
  const posterArtEl = document.getElementById('poster-art');
  const posterTitleEl = document.getElementById('poster-title');
  const posterArtistEl = document.getElementById('poster-artist');
  const drawerMiniArtEl = document.getElementById('drawer-mini-art');
  const drawerSongNameEl = document.getElementById('drawer-song-name');
  const btnPlayPauseEl = document.getElementById('btn-play-pause');

  const optEdgeEnabled = document.getElementById('opt-edge-enabled');
  const optEdgeMode = document.getElementById('opt-edge-mode');
  const optEdgeAnim = document.getElementById('opt-edge-anim');
  const optEdgeThickness = document.getElementById('opt-edge-thickness');
  const optEdgeIntensity = document.getElementById('opt-edge-intensity');
  const optPosterIntro = document.getElementById('opt-poster-intro');
  const optBgMode = document.getElementById('opt-bg-mode');
  const optLyricOffset = document.getElementById('opt-lyric-offset');
  const offsetValEl = document.getElementById('offset-val');
  const optIdleSeconds = document.getElementById('opt-idle-seconds');
  const optIdleMusicOnly = document.getElementById('opt-idle-music-only');
  const optShowTrack = document.getElementById('opt-show-track');
  const colorWheelCanvas = document.getElementById('color-wheel');
  const cwSwatchEl = document.getElementById('cw-swatch');
  const cwHexEl = document.getElementById('cw-hex');

  let settings = {
    edgeEnabled: true,
    edgeMode: 'album',
    edgeAnimation: 'sweep',
    edgeIntensity: 1.0,
    edgeThickness: 1.0,
    customColor: '#ff3b5c',
    posterIntro: true,
    backgroundMode: 'smoky',
    lyricOffsetMs: 0,
    idleSeconds: 60,
    idleMusicOnly: true,
    showTrackPill: true
  };
  let sweepAngle = 0;
  let lastEdgeTime = 0;
  let trackChangedAt = 0;
  let isPosterActive = false;

  let mediaState = {
    active: false,
    title: '',
    artist: '',
    album: '',
    status: 'Stopped',
    positionMs: 0,
    durationMs: 0,
    lastUpdatedMs: 0,
    thumbnail: ''
  };

  let lyricsData = { synced: false, lines: [] };
  let activeGroupKey = '';
  let activeNodes = []; // { word, x, y, el, starOffsetX, starOffsetY, seed }
  let lastActiveWordKey = '';
  let wordPulse = 0;
  let lockedAt = 0;

  // Album art extracted colors
  let albumColors = [
    [225, 228, 238],
    [150, 165, 200]
  ];

  // Audio analyser state
  let analyser = null;
  let freqData = null;
  let audioMetrics = { bass: 0, mids: 0, highs: 0, energy: 0, beat: 0 };
  let bassAvg = 0.1;
  let audioInitAttempted = false;

  // Resize canvases
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    edgeCanvas.width = Math.floor(window.innerWidth * dpr);
    edgeCanvas.height = Math.floor(window.innerHeight * dpr);
    constCanvas.width = Math.floor(window.innerWidth * dpr);
    constCanvas.height = Math.floor(window.innerHeight * dpr);
    edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    constCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Re-layout current constellation on resize
    if (activeGroupKey) {
      const key = activeGroupKey;
      activeGroupKey = '';
      lastRenderedGroupWords = null;
      void key;
    }
  }
  window.addEventListener('resize', resize);
  resize();

  // Clock update
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function updateClock() {
    const now = new Date();
    dateDisplay.textContent = `${DAYS[now.getDay()]} ${MONTHS[now.getMonth()]} ${now.getDate()}`;
    let h = now.getHours() % 12;
    if (h === 0) h = 12;
    const m = String(now.getMinutes()).padStart(2, '0');
    timeDisplay.textContent = `${h}:${m}`;
  }
  updateClock();
  setInterval(updateClock, 1000);

  // Initialize system audio loopback via Electron displayMedia handler
  async function initSystemAudio() {
    if (audioInitAttempted) return;
    audioInitAttempted = true;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      });
      // Stop video immediately — we only need the loopback audio track
      stream.getVideoTracks().forEach(t => t.stop());
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) return;

      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(new MediaStream(audioTracks));
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.56;
      src.connect(analyser);
      freqData = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      // Fallback to word/tempo-synced pulse
    }
  }

  function updateAudioMetrics() {
    wordPulse *= 0.88;
    audioMetrics.beat *= 0.82;

    if (analyser && freqData) {
      analyser.getByteFrequencyData(freqData);
      let bassSum = 0;
      let midSum = 0;
      let highSum = 0;
      for (let i = 0; i < 6; i++) bassSum += freqData[i];
      for (let i = 6; i < 28; i++) midSum += freqData[i];
      for (let i = 28; i < 64; i++) highSum += freqData[i];

      const rawBass = bassSum / (6 * 255);
      const rawMids = midSum / (22 * 255);
      const rawHighs = highSum / (36 * 255);
      const rawEnergy = rawBass * 0.55 + rawMids * 0.3 + rawHighs * 0.15;

      if (rawEnergy > 0.008) {
        bassAvg = bassAvg * 0.94 + rawBass * 0.06;
        const delta = rawBass - bassAvg;
        if (delta > 0.045) {
          audioMetrics.beat = Math.min(1, Math.max(audioMetrics.beat, delta * 3.8));
        }
        audioMetrics.bass += (rawBass - audioMetrics.bass) * 0.52;
        audioMetrics.mids += (rawMids - audioMetrics.mids) * 0.42;
        audioMetrics.highs += (rawHighs - audioMetrics.highs) * 0.42;
        audioMetrics.energy += (rawEnergy - audioMetrics.energy) * 0.46;
        return;
      }
    }

    // Fallback: smooth lyric-word / ambient breathing pulse when playing
    const isPlaying = mediaState.active && mediaState.status === 'Playing';
    const t = performance.now() * 0.001;
    const targetBass = isPlaying ? Math.min(1, 0.16 + wordPulse * 0.72 + Math.sin(t * 2.6) * 0.08) : 0.04;
    const targetMids = isPlaying ? Math.min(1, 0.12 + wordPulse * 0.48 + Math.cos(t * 1.9) * 0.06) : 0.03;
    const targetHighs = isPlaying ? Math.min(1, 0.1 + wordPulse * 0.38) : 0.02;

    if (isPlaying && wordPulse > 0.65) {
      audioMetrics.beat = Math.max(audioMetrics.beat, wordPulse * 0.8);
    }

    audioMetrics.bass += (targetBass - audioMetrics.bass) * 0.24;
    audioMetrics.mids += (targetMids - audioMetrics.mids) * 0.22;
    audioMetrics.highs += (targetHighs - audioMetrics.highs) * 0.22;
    audioMetrics.energy = audioMetrics.bass * 0.6 + audioMetrics.mids * 0.25 + audioMetrics.highs * 0.15;
  }

  // Extract 2 accent colors from album thumbnail
  function extractAlbumColors(dataUri) {
    if (!dataUri) return;
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 16;
        c.height = 16;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, 16, 16);
        const px = g.getImageData(0, 0, 16, 16).data;
        let best1 = [220, 225, 240];
        let best2 = [140, 160, 210];
        let maxSat1 = -1;
        let maxSat2 = -1;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], gr = px[i + 1], b = px[i + 2];
          const max = Math.max(r, gr, b);
          const min = Math.min(r, gr, b);
          const lum = (max + min) / 2;
          if (lum < 35 || lum > 235) continue;
          const sat = (max - min) / (max || 1);
          if (sat > maxSat1) {
            maxSat2 = maxSat1;
            best2 = best1;
            maxSat1 = sat;
            best1 = [r, gr, b];
          } else if (sat > maxSat2 && Math.abs(r - best1[0]) + Math.abs(gr - best1[1]) + Math.abs(b - best1[2]) > 70) {
            maxSat2 = sat;
            best2 = [r, gr, b];
          }
        }
        albumColors = [best1, best2];
      } catch {}
    };
    img.src = dataUri;
  }

  // Deterministic PRNG for constellation node placement
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // Build constellation groups (combine short adjacent lines so 6-14 words appear like the photo)
  function getWordGroups(lines) {
    const groups = [];
    let current = [];
    let startMs = 0;
    let endMs = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (current.length === 0) {
        startMs = line.timeMs;
      }
      current.push(...line.words);
      endMs = line.endMs;

      const nextLine = lines[i + 1];
      const gap = nextLine ? nextLine.timeMs - line.endMs : 99999;
      if (current.length >= 8 || gap > 1400 || i === lines.length - 1) {
        groups.push({
          key: `${startMs}:${current.map(w => w.text).join('_')}`,
          startMs,
          endMs,
          words: current
        });
        current = [];
      }
    }
    return groups;
  }

  let cachedGroups = [];
  let lastRenderedGroupWords = null;

  function layoutConstellation(group) {
    lyricsStage.innerHTML = '';
    activeNodes = [];

    if (!group || group.words.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = mediaState.active && mediaState.title
        ? `${mediaState.title} — Instrumental / Syncing`
        : 'Play Spotify to begin constellation lyrics';
      lyricsStage.appendChild(empty);
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const rng = mulberry32(hashString(group.key));
    const count = group.words.length;

    // Distribute horizontally in loose left-to-right flow with organic vertical scatter
    const marginX = w * 0.16;
    const spanX = w * 0.68;
    const centerY = h * 0.54;
    const spanY = h * 0.34;

    const nodes = group.words.map((word, idx) => {
      const progress = count > 1 ? idx / (count - 1) : 0.5;
      // Add controlled jitter so it forms a constellation rather than a straight line
      const baseX = marginX + progress * spanX + (rng() - 0.5) * (spanX * 0.28);
      const baseY = centerY + (rng() - 0.5) * spanY;
      return {
        word,
        x: Math.max(w * 0.14, Math.min(w * 0.86, baseX)),
        y: Math.max(h * 0.32, Math.min(h * 0.78, baseY)),
        starDx: (rng() - 0.5) * 26,
        starDy: rng() > 0.5 ? -22 - rng() * 14 : 22 + rng() * 14,
        seed: rng() * Math.PI * 2
      };
    });

    // Repulsion pass so words never collide
    const minDistX = Math.max(105, w * 0.085);
    const minDistY = Math.max(58, h * 0.075);
    for (let iter = 0; iter < 18; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[j].x - nodes[i].x;
          const dy = nodes[j].y - nodes[i].y;
          if (Math.abs(dx) < minDistX && Math.abs(dy) < minDistY) {
            const pushX = (dx >= 0 ? 1 : -1) * (minDistX - Math.abs(dx)) * 0.25;
            const pushY = (dy >= 0 ? 1 : -1) * (minDistY - Math.abs(dy)) * 0.35;
            nodes[i].x = Math.max(w * 0.13, Math.min(w * 0.87, nodes[i].x - pushX));
            nodes[j].x = Math.max(w * 0.13, Math.min(w * 0.87, nodes[j].x + pushX));
            nodes[i].y = Math.max(h * 0.31, Math.min(h * 0.79, nodes[i].y - pushY));
            nodes[j].y = Math.max(h * 0.31, Math.min(h * 0.79, nodes[j].y + pushY));
          }
        }
      }
    }

    // Create DOM word elements (GPU-composited transform only — no layout reflows)
    for (const n of nodes) {
      const el = document.createElement('div');
      el.className = 'lyric-word';
      el.textContent = n.word.text;
      el.style.transform = `translate3d(${n.x}px, ${n.y}px, 0) translate(-50%, -50%) scale(0.36)`;
      lyricsStage.appendChild(el);
      n.el = el;
      n.curScale = 0.36;
      n.curOpacity = 0.28;
      activeNodes.push(n);
    }
  }

  // Color helpers (shared by Edge Lighting, Stars, Lines, and Active Word Glow)
  function hexToRgb(hex) {
    const clean = (hex || '#ff3b5c').replace('#', '');
    if (clean.length !== 6) return [255, 59, 92];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [
      Math.round(hue2rgb(h + 1 / 3) * 255),
      Math.round(hue2rgb(h) * 255),
      Math.round(hue2rgb(h - 1 / 3) * 255)
    ];
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  function getThemeRgb(timeSec) {
    const mode = settings.edgeMode;
    if (mode === 'custom') {
      return hexToRgb(settings.customColor);
    }
    if (mode === 'album') {
      return albumColors[0];
    }
    if (mode === 'spectrum') {
      return hslToRgb((timeSec * 22) % 360, 0.9, 0.62);
    }
    if (mode === 'ember') {
      return [255, 110, 60];
    }
    return [255, 255, 255];
  }

  // Draw 4-pointed sparkle star (✦) with optional active halo reticle (⊕)
  function drawStar(ctx, x, y, radius, alpha, glow, rgb = [255, 255, 255], withRing = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
    if (glow > 0) {
      ctx.shadowColor = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(1, alpha * 1.1)})`;
      ctx.shadowBlur = glow;
    }
    const inner = radius * 0.24;
    ctx.beginPath();
    ctx.moveTo(0, -radius);
    ctx.quadraticCurveTo(inner * 0.5, -inner * 0.5, radius, 0);
    ctx.quadraticCurveTo(inner * 0.5, inner * 0.5, 0, radius);
    ctx.quadraticCurveTo(-inner * 0.5, inner * 0.5, -radius, 0);
    ctx.quadraticCurveTo(-inner * 0.5, -inner * 0.5, 0, -radius);
    ctx.closePath();
    ctx.fill();

    if (withRing) {
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.65, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(0.85, alpha * 0.72)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.restore();
  }

  function getEdgePalette(timeSec) {
    const mode = settings.edgeMode;
    if (mode === 'custom') {
      const [r, g, b] = hexToRgb(settings.customColor);
      const soft = [Math.min(255, Math.round(r * 0.72 + 55)), Math.min(255, Math.round(g * 0.72 + 55)), Math.min(255, Math.round(b * 0.72 + 55))];
      return [`rgb(${r},${g},${b})`, `rgb(${soft.join(',')})`];
    }
    if (mode === 'album') {
      return [
        `rgb(${albumColors[0].join(',')})`,
        `rgb(${albumColors[1].join(',')})`
      ];
    }
    if (mode === 'spectrum') {
      const h1 = (timeSec * 22) % 360;
      const h2 = (h1 + 110) % 360;
      return [`hsl(${h1}, 90%, 62%)`, `hsl(${h2}, 90%, 60%)`];
    }
    if (mode === 'ember') {
      return ['rgb(255, 130, 50)', 'rgb(255, 65, 95)'];
    }
    // Monochrome silver/white (matches photo)
    return ['rgb(255, 255, 255)', 'rgb(185, 195, 215)'];
  }

  function renderEdgeLighting(timeSec) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    edgeCtx.clearRect(0, 0, w, h);

    if (!settings.edgeEnabled) return;

    const dt = lastEdgeTime ? Math.min(0.05, timeSec - lastEdgeTime) : 0.016;
    lastEdgeTime = timeSec;

    const intensity = settings.edgeIntensity || 1.0;
    const thickness = settings.edgeThickness || 1.0;
    const bass = audioMetrics.bass;
    const mids = audioMetrics.mids;
    const highs = audioMetrics.highs;
    const beat = audioMetrics.beat || 0;

    const [c1, c2] = getEdgePalette(timeSec);

    if (settings.edgeAnimation === 'halfborder') {
      // Phase 1 (song intro / poster): still, gently breathing neon border
      // Phase 2 (lyrics playing): that same neon border starts flowing around the bezel
      const isPlaying = mediaState.active && mediaState.status === 'Playing';
      const beatSurge = Math.min(1, beat * 1.15 + Math.max(0, bass - 0.14) * 1.0);
      const breathe = 0.5 + 0.5 * Math.sin(timeSec * 2.1);

      const inset = 3;
      const rad = 14;
      edgeCtx.save();
      edgeCtx.globalCompositeOperation = 'screen';
      edgeCtx.lineCap = 'round';
      edgeCtx.lineJoin = 'round';

      if (isPosterActive || !isPlaying) {
        // Still breathing border: top edge + right side (~70% down), no left side
        const tubeWidth = (2.6 + breathe * 1.8 + bass * 2.2) * thickness;
        const glowAlpha = Math.min(0.9, (0.35 + breathe * 0.35 + bass * 0.25) * intensity);

        const diagGrad = edgeCtx.createLinearGradient(0, 0, w, h);
        diagGrad.addColorStop(0.00, c1);
        diagGrad.addColorStop(0.45, c2);
        diagGrad.addColorStop(0.75, c1);
        diagGrad.addColorStop(0.95, 'rgba(0,0,0,0)');
        diagGrad.addColorStop(1.00, 'rgba(0,0,0,0)');

        const drawStill = (lw, alpha) => {
          edgeCtx.globalAlpha = alpha;
          edgeCtx.strokeStyle = diagGrad;
          edgeCtx.lineWidth = lw;
          edgeCtx.beginPath();
          edgeCtx.moveTo(inset, inset);
          edgeCtx.lineTo(w - inset - rad, inset);
          edgeCtx.quadraticCurveTo(w - inset, inset, w - inset, inset + rad);
          edgeCtx.lineTo(w - inset, h - inset - rad);
          edgeCtx.stroke();
        };
        drawStill(tubeWidth * 4.2, glowAlpha * 0.16);
        drawStill(tubeWidth * 2.0, glowAlpha * 0.38);
        drawStill(tubeWidth, glowAlpha);
      } else {
        // Lyrics started -> same neon border starts flowing smoothly!
        const speed = 0.65 + beatSurge * 2.1 + mids * 0.4;
        sweepAngle = (sweepAngle + dt * speed) % (Math.PI * 2);

        const cx = w / 2;
        const cy = h / 2;
        const tubeWidth = (2.6 + beatSurge * 5.8) * thickness;
        const glowAlpha = Math.min(0.95, (0.42 + beatSurge * 0.52) * intensity);

        const conic = edgeCtx.createConicGradient(sweepAngle, cx, cy);
        conic.addColorStop(0.00, 'rgba(0,0,0,0)');
        conic.addColorStop(0.08, c2);
        conic.addColorStop(0.22, c1);
        conic.addColorStop(0.36, 'rgba(0,0,0,0)');
        conic.addColorStop(0.50, 'rgba(0,0,0,0)');
        conic.addColorStop(0.58, c1);
        conic.addColorStop(0.72, c2);
        conic.addColorStop(0.86, 'rgba(0,0,0,0)');
        conic.addColorStop(1.00, 'rgba(0,0,0,0)');

        const drawFlow = (lw, alpha) => {
          edgeCtx.globalAlpha = alpha;
          edgeCtx.strokeStyle = conic;
          edgeCtx.lineWidth = lw;
          edgeCtx.beginPath();
          edgeCtx.roundRect(inset, inset, w - inset * 2, h - inset * 2, rad);
          edgeCtx.stroke();
        };
        drawFlow(tubeWidth * 4.4, glowAlpha * 0.16);
        drawFlow(tubeWidth * 2.1, glowAlpha * 0.38);
        drawFlow(tubeWidth, glowAlpha);
      }

      edgeCtx.restore();
      return;
    }

    if (settings.edgeAnimation !== 'pulse') {
      // Beat-reactive glowing neon tube flowing along the screen borders (surges on beats/drops, rests between beats)
      const isPlaying = mediaState.active && mediaState.status === 'Playing';
      const beatSurge = Math.min(1, beat * 1.15 + Math.max(0, bass - 0.18) * 1.1);
      const speed = isPlaying ? (0.08 + beatSurge * 2.4 + mids * 0.35) : 0.04;
      sweepAngle = (sweepAngle + dt * speed) % (Math.PI * 2);

      const cx = w / 2;
      const cy = h / 2;
      const tubeWidth = (2.2 + beatSurge * 6.5) * thickness;
      const glowAlpha = isPlaying
        ? Math.min(0.95, (0.08 + beatSurge * 0.85) * intensity)
        : 0.06 * intensity;

      // Subtle edge ambient bleed only when beat/bass hits
      if (beatSurge > 0.06) {
        const baseSpread = (16 + beatSurge * 48) * thickness * intensity;
        edgeCtx.save();
        edgeCtx.globalCompositeOperation = 'screen';
        edgeCtx.globalAlpha = Math.min(0.45, beatSurge * 0.34 * intensity);
        const topGrad = edgeCtx.createLinearGradient(0, 0, 0, baseSpread);
        topGrad.addColorStop(0, c1);
        topGrad.addColorStop(1, 'rgba(0,0,0,0)');
        edgeCtx.fillStyle = topGrad;
        edgeCtx.fillRect(0, 0, w, baseSpread);

        const botGrad = edgeCtx.createLinearGradient(0, h, 0, h - baseSpread);
        botGrad.addColorStop(0, c2);
        botGrad.addColorStop(1, 'rgba(0,0,0,0)');
        edgeCtx.fillStyle = botGrad;
        edgeCtx.fillRect(0, h - baseSpread, w, baseSpread);
        edgeCtx.restore();
      }

      // Rounded neon tube arcs flowing around the bezel
      edgeCtx.save();
      edgeCtx.globalCompositeOperation = 'screen';
      edgeCtx.lineCap = 'round';
      edgeCtx.lineJoin = 'round';

      const conic = edgeCtx.createConicGradient(sweepAngle, cx, cy);
      conic.addColorStop(0.00, 'rgba(0,0,0,0)');
      conic.addColorStop(0.06, c2);
      conic.addColorStop(0.13, c1);
      conic.addColorStop(0.20, 'rgba(0,0,0,0)');
      conic.addColorStop(0.50, 'rgba(0,0,0,0)');
      conic.addColorStop(0.56, c1);
      conic.addColorStop(0.63, c2);
      conic.addColorStop(0.70, 'rgba(0,0,0,0)');
      conic.addColorStop(1.00, 'rgba(0,0,0,0)');

      const inset = 3;
      const rad = 14;
      const drawBorderTube = (lw, alpha) => {
        edgeCtx.globalAlpha = alpha;
        edgeCtx.strokeStyle = conic;
        edgeCtx.lineWidth = lw;
        edgeCtx.beginPath();
        edgeCtx.roundRect(inset, inset, w - inset * 2, h - inset * 2, rad);
        edgeCtx.stroke();
      };

      // Soft outer tube halo + crisp inner neon tube core
      drawBorderTube(tubeWidth * 4.5, glowAlpha * 0.16);
      drawBorderTube(tubeWidth * 2.2, glowAlpha * 0.36);
      drawBorderTube(tubeWidth, glowAlpha);
      edgeCtx.restore();
      return;
    }

    // Ambient Pulse mode (all 4 edges)
    const spread = (32 + bass * 85) * thickness * intensity;
    const alpha = Math.min(0.88, (0.14 + bass * 0.48 + mids * 0.16) * intensity);

    edgeCtx.save();
    edgeCtx.globalCompositeOperation = 'screen';
    edgeCtx.globalAlpha = alpha;

    const topGrad = edgeCtx.createLinearGradient(0, 0, 0, spread);
    topGrad.addColorStop(0, c1);
    topGrad.addColorStop(0.35, c2);
    topGrad.addColorStop(1, 'rgba(0,0,0,0)');
    edgeCtx.fillStyle = topGrad;
    edgeCtx.fillRect(0, 0, w, spread);

    const botGrad = edgeCtx.createLinearGradient(0, h, 0, h - spread);
    botGrad.addColorStop(0, c2);
    botGrad.addColorStop(0.35, c1);
    botGrad.addColorStop(1, 'rgba(0,0,0,0)');
    edgeCtx.fillStyle = botGrad;
    edgeCtx.fillRect(0, h - spread, w, spread);

    const sideSpread = spread * 0.72;
    const leftGrad = edgeCtx.createLinearGradient(0, 0, sideSpread, 0);
    leftGrad.addColorStop(0, c1);
    leftGrad.addColorStop(1, 'rgba(0,0,0,0)');
    edgeCtx.fillStyle = leftGrad;
    edgeCtx.fillRect(0, 0, sideSpread, h);

    const rightGrad = edgeCtx.createLinearGradient(w, 0, w - sideSpread, 0);
    rightGrad.addColorStop(0, c2);
    rightGrad.addColorStop(1, 'rgba(0,0,0,0)');
    edgeCtx.fillStyle = rightGrad;
    edgeCtx.fillRect(w - sideSpread, 0, sideSpread, h);

    const rimAlpha = Math.min(0.9, (0.12 + bass * 0.55 + highs * 0.2) * intensity);
    edgeCtx.globalAlpha = rimAlpha;
    edgeCtx.strokeStyle = c1;
    edgeCtx.lineWidth = (2 + bass * 2.5) * thickness;
    edgeCtx.strokeRect(1, 1, w - 2, h - 2);

    edgeCtx.restore();
  }

  let smoothPosMs = 0;
  let lastFramePerf = 0;

  function getCurrentPositionMs(nowMs) {
    if (!mediaState.active) return 0;
    const dt = lastFramePerf ? Math.min(100, nowMs - lastFramePerf) : 16;
    lastFramePerf = nowMs;

    const reported = mediaState.status === 'Playing'
      ? mediaState.positionMs + Math.max(0, Date.now() - mediaState.lastUpdatedMs)
      : mediaState.positionMs;

    if (mediaState.status === 'Playing') {
      smoothPosMs += dt;
      const drift = reported - smoothPosMs;
      if (Math.abs(drift) > 260) {
        smoothPosMs = reported;
      } else {
        smoothPosMs += drift * 0.24;
      }
    } else {
      smoothPosMs = reported;
    }

    // +180ms visual lead compensates for Windows SMTC + CSS animation attack so words pop on beat
    return (mediaState.durationMs > 0 ? Math.min(smoothPosMs, mediaState.durationMs) : smoothPosMs) + 180 + (settings.lyricOffsetMs || 0);
  }

  function updateWaterDistortion(timeSec) {
    if (!waterTurbEl || !waterDispEl) return;
    const bgMode = settings.backgroundMode || 'smoky';
    if (bgMode !== 'smoky' || !mediaState.active || !mediaState.thumbnail) return;

    const fx = (0.0065 + Math.sin(timeSec * 0.22) * 0.0018).toFixed(4);
    const fy = (0.0095 + Math.cos(timeSec * 0.18) * 0.0022).toFixed(4);
    const scale = (10 + Math.sin(timeSec * 0.35) * 6 + audioMetrics.bass * 18).toFixed(1);
    waterTurbEl.setAttribute('baseFrequency', `${fx} ${fy}`);
    waterDispEl.setAttribute('scale', scale);
  }

  function renderFrame(nowMs) {
    const timeSec = nowMs * 0.001;
    updateAudioMetrics();
    renderEdgeLighting(timeSec);
    updateWaterDistortion(timeSec);

    const w = window.innerWidth;
    const h = window.innerHeight;
    constCtx.clearRect(0, 0, w, h);

    // Update active lyric group & word states
    const posMs = getCurrentPositionMs(nowMs);
    const themeRgb = getThemeRgb(timeSec);
    let currentGroup = null;

    if (cachedGroups.length > 0) {
      for (let i = 0; i < cachedGroups.length; i++) {
        const g = cachedGroups[i];
        const nextStart = i + 1 < cachedGroups.length ? cachedGroups[i + 1].startMs : g.endMs + 2500;
        if (posMs >= g.startMs - 250 && posMs < nextStart - 250) {
          currentGroup = g;
          break;
        }
      }
    }

    // Song Poster Intro + fade/distort transition into lyrics
    const firstStartMs = cachedGroups.length > 0 ? cachedGroups[0].startMs : 999999999;
    const inIntroBeforeLyrics = cachedGroups.length > 0 && posMs < firstStartMs - 450;
    const justChangedTrack = mediaState.active && (nowMs - trackChangedAt < 2300) && posMs < firstStartMs + 2500;
    const inLongInstrumental = cachedGroups.length > 0 && !currentGroup && posMs > firstStartMs;
    const showPoster = !!(settings.posterIntro && mediaState.active && mediaState.title && (inIntroBeforeLyrics || justChangedTrack || inLongInstrumental));
    isPosterActive = showPoster;

    posterStageEl.classList.toggle('poster-hidden', !showPoster);
    lyricsStage.classList.toggle('lyrics-dimmed', showPoster);
    if (showPoster) {
      posterCardEl.style.boxShadow = `0 24px 70px rgba(0, 0, 0, 0.85), 0 0 46px rgba(${themeRgb[0]}, ${themeRgb[1]}, ${themeRgb[2]}, ${0.18 + audioMetrics.bass * 0.25})`;
    }

    const nextKey = currentGroup ? currentGroup.key : '__empty__';
    if (nextKey !== activeGroupKey) {
      activeGroupKey = nextKey;
      layoutConstellation(currentGroup);
    }

    // Draw ambient subtle background stars when empty (skip if poster is centered)
    if (activeNodes.length === 0) {
      if (!showPoster) {
        for (let i = 0; i < 12; i++) {
          const sx = ((Math.sin(i * 78.233) * 0.5 + 0.5) * 0.72 + 0.14) * w;
          const sy = ((Math.cos(i * 45.164) * 0.5 + 0.5) * 0.48 + 0.3) * h;
          const pulse = 0.15 + 0.15 * Math.sin(timeSec * 1.2 + i);
          drawStar(constCtx, sx, sy, 4 + audioMetrics.bass * 3, pulse, 6, themeRgb);
        }
      }
      requestAnimationFrame(renderFrame);
      return;
    }

    // Determine active word index
    let activeIdx = -1;
    for (let i = 0; i < activeNodes.length; i++) {
      const wd = activeNodes[i].word;
      if (posMs >= wd.timeMs - 80 && posMs <= wd.endMs + 120) {
        activeIdx = i;
        break;
      }
    }
    if (activeIdx === -1) {
      // Pick closest past word in group
      for (let i = activeNodes.length - 1; i >= 0; i--) {
        if (posMs >= activeNodes[i].word.timeMs) {
          activeIdx = i;
          break;
        }
      }
    }

    if (activeIdx !== -1) {
      const wk = `${activeGroupKey}:${activeIdx}`;
      if (wk !== lastActiveWordKey) {
        lastActiveWordKey = wk;
        wordPulse = 1.0;
      }
    }

    // Compute live drifting positions with smooth GPU-only lerp
    const pts = activeNodes.map((n, idx) => {
      const driftX = Math.sin(timeSec * 0.65 + n.seed) * 4;
      const driftY = Math.cos(timeSec * 0.55 + n.seed * 1.3) * 4;
      const px = n.x + driftX;
      const py = n.y + driftY;

      const isActive = idx === activeIdx;
      const isPast = activeIdx !== -1 && idx < activeIdx;

      const targetScale = isActive
        ? 1.0 + audioMetrics.bass * 0.08
        : (isPast ? 0.46 : 0.36);
      const targetOpacity = isActive ? 1.0 : (isPast ? 0.56 : 0.28);

      n.curScale += (targetScale - n.curScale) * 0.38;
      n.curOpacity += (targetOpacity - n.curOpacity) * 0.38;

      const nextClass = isActive
        ? 'lyric-word active'
        : (isPast ? 'lyric-word past' : 'lyric-word');
      if (n.el.className !== nextClass) {
        n.el.className = nextClass;
      }

      n.el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%) scale(${n.curScale.toFixed(3)})`;
      n.el.style.opacity = n.curOpacity.toFixed(3);

      return {
        sx: px + n.starDx,
        sy: py + n.starDy,
        isActive,
        isPast
      };
    });

    // Draw constellation lines & star nodes (fade out cleanly while poster intro is centered)
    if (!showPoster) {
      constCtx.save();
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const lit = a.isActive || b.isActive || (a.isPast && b.isPast);
        constCtx.strokeStyle = lit
          ? `rgba(${themeRgb[0]}, ${themeRgb[1]}, ${themeRgb[2]}, ${0.26 + audioMetrics.energy * 0.2})`
          : `rgba(${themeRgb[0]}, ${themeRgb[1]}, ${themeRgb[2]}, 0.11)`;
        constCtx.lineWidth = lit ? 1.15 : 0.85;
        constCtx.beginPath();
        constCtx.moveTo(a.sx, a.sy);
        constCtx.lineTo(b.sx, b.sy);
        constCtx.stroke();

        // Subtle cross-link every few nodes for constellation web look (like the photo)
        if (i + 3 < pts.length && i % 2 === 0) {
          const c = pts[i + 3];
          constCtx.strokeStyle = `rgba(${themeRgb[0]}, ${themeRgb[1]}, ${themeRgb[2]}, 0.08)`;
          constCtx.lineWidth = 0.75;
          constCtx.beginPath();
          constCtx.moveTo(a.sx, a.sy);
          constCtx.lineTo(c.sx, c.sy);
          constCtx.stroke();
        }
      }
      constCtx.restore();

      // Draw 4-pointed star nodes in chosen theme color (active node gets halo ring ⊕)
      for (const p of pts) {
        if (p.isActive) {
          drawStar(constCtx, p.sx, p.sy, 8.5 + audioMetrics.bass * 3.5, 0.96, 16, themeRgb, true);
        } else if (p.isPast) {
          drawStar(constCtx, p.sx, p.sy, 5.2, 0.62, 6, themeRgb);
        } else {
          drawStar(constCtx, p.sx, p.sy, 4.2, 0.35, 3, themeRgb);
        }
      }

      // Tint active word glow with chosen theme color
      if (activeIdx !== -1 && activeNodes[activeIdx]) {
        activeNodes[activeIdx].el.style.textShadow =
          `0 0 18px rgba(${themeRgb[0]}, ${themeRgb[1]}, ${themeRgb[2]}, 0.65), 0 0 42px rgba(${themeRgb[0]}, ${themeRgb[1]}, ${themeRgb[2]}, 0.32)`;
      }
    }

    requestAnimationFrame(renderFrame);
  }

  // Interactive Circular HSL Color Wheel
  function drawColorWheel() {
    if (!colorWheelCanvas) return;
    const ctx = colorWheelCanvas.getContext('2d');
    const size = colorWheelCanvas.width;
    const r = size / 2;
    const img = ctx.createImageData(size, size);
    const data = img.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - r;
        const dy = y - r;
        const dist = Math.hypot(dx, dy);
        if (dist <= r - 1) {
          const angle = Math.atan2(dy, dx) * (180 / Math.PI) + 180;
          const sat = Math.min(1, dist / (r - 1));
          const [rr, gg, bb] = hslToRgb(angle, sat, 0.5 + (1 - sat) * 0.45);
          const idx = (y * size + x) * 4;
          data[idx] = rr;
          data[idx + 1] = gg;
          data[idx + 2] = bb;
          data[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function pickColorFromWheel(e) {
    const rect = colorWheelCanvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const dx = e.clientX - rect.left - cx;
    const dy = e.clientY - rect.top - cy;
    const maxR = cx - 1;
    const dist = Math.min(maxR, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx) * (180 / Math.PI) + 180;
    const sat = Math.min(1, dist / maxR);
    const [r, g, b] = hslToRgb(angle, sat, 0.5 + (1 - sat) * 0.45);
    const hex = rgbToHex(r, g, b);
    cwSwatchEl.style.background = hex;
    cwHexEl.textContent = hex.toUpperCase();
    window.constellationAPI.updateSettings({ edgeMode: 'custom', customColor: hex });
  }

  if (colorWheelCanvas) {
    drawColorWheel();
    let draggingWheel = false;
    colorWheelCanvas.addEventListener('pointerdown', (e) => {
      draggingWheel = true;
      colorWheelCanvas.setPointerCapture(e.pointerId);
      pickColorFromWheel(e);
    });
    colorWheelCanvas.addEventListener('pointermove', (e) => {
      if (draggingWheel) pickColorFromWheel(e);
    });
    colorWheelCanvas.addEventListener('pointerup', () => { draggingWheel = false; });
    colorWheelCanvas.addEventListener('pointercancel', () => { draggingWheel = false; });
  }

  // Sync settings UI
  function applySettingsToUI() {
    optEdgeEnabled.checked = settings.edgeEnabled;
    optEdgeMode.value = settings.edgeMode;
    optEdgeAnim.value = settings.edgeAnimation || 'sweep';
    optEdgeThickness.value = String(settings.edgeThickness || 1.0);
    optEdgeIntensity.value = String(settings.edgeIntensity);
    optPosterIntro.checked = settings.posterIntro !== false;
    optBgMode.value = settings.backgroundMode || (settings.albumBackdrop ? 'cover' : 'black');
    optLyricOffset.value = String(settings.lyricOffsetMs || 0);
    if (offsetValEl) offsetValEl.textContent = `${settings.lyricOffsetMs || 0}ms`;
    optIdleSeconds.value = String(settings.idleSeconds);
    optIdleMusicOnly.checked = settings.idleMusicOnly;
    optShowTrack.checked = settings.showTrackPill;
    if (cwSwatchEl && cwHexEl) {
      const hex = settings.customColor || '#ff3b5c';
      cwSwatchEl.style.background = hex;
      cwHexEl.textContent = hex.toUpperCase();
    }
    updateTrackPill();
  }

  function updateTrackPill() {
    const bgMode = settings.backgroundMode || (settings.albumBackdrop ? 'cover' : 'black');
    const hasArt = !!(mediaState.active && mediaState.thumbnail);

    if (hasArt && (bgMode === 'cover' || bgMode === 'smoky')) {
      albumBackdropEl.style.backgroundImage = `url("${mediaState.thumbnail}")`;
      albumBackdropEl.classList.add('visible');
      albumBackdropEl.classList.toggle('smoky-bg', bgMode === 'smoky');
      albumVignetteEl.classList.toggle('visible', bgMode === 'smoky');
    } else {
      albumBackdropEl.classList.remove('visible', 'smoky-bg');
      albumVignetteEl.classList.remove('visible');
    }

    if (hasArt && bgMode === 'smoky') {
      smokeLayerEl.classList.add('visible');
      const [r, g, b] = getThemeRgb(performance.now() * 0.001);
      const mr = Math.round(r * 0.35 + 255 * 0.65);
      const mg = Math.round(g * 0.35 + 255 * 0.65);
      const mb = Math.round(b * 0.35 + 255 * 0.65);
      smokeWisps.forEach((wisp) => {
        wisp.style.background = `radial-gradient(ellipse at 40% 45%, rgba(${mr}, ${mg}, ${mb}, 0.24), rgba(${mr}, ${mg}, ${mb}, 0.07) 45%, rgba(0, 0, 0, 0) 74%)`;
      });
    } else {
      smokeLayerEl.classList.remove('visible');
    }

    if (mediaState.active && mediaState.title) {
      posterTitleEl.textContent = mediaState.title;
      posterArtistEl.textContent = mediaState.artist || '';
      drawerSongNameEl.textContent = mediaState.title;
      btnPlayPauseEl.textContent = mediaState.status === 'Playing' ? '⏸' : '▶';
      btnPlayPauseEl.title = mediaState.status === 'Playing' ? 'Pause' : 'Play';
      if (mediaState.thumbnail) {
        posterArtEl.src = mediaState.thumbnail;
        posterArtEl.style.display = 'block';
        drawerMiniArtEl.src = mediaState.thumbnail;
        drawerMiniArtEl.style.display = 'block';
      } else {
        posterArtEl.style.display = 'none';
        drawerMiniArtEl.style.display = 'none';
      }
    } else {
      drawerSongNameEl.textContent = 'No song playing';
      drawerMiniArtEl.style.display = 'none';
      btnPlayPauseEl.textContent = '▶';
    }

    if (settings.showTrackPill && mediaState.active && mediaState.title) {
      trackPill.classList.remove('hidden');
      trackTitleEl.textContent = mediaState.title;
      trackArtistEl.textContent = mediaState.artist ? `· ${mediaState.artist}` : '';
      if (mediaState.thumbnail) {
        albumArtEl.src = mediaState.thumbnail;
        albumArtEl.style.display = 'block';
      } else {
        albumArtEl.style.display = 'none';
      }
    } else {
      trackPill.classList.add('hidden');
    }
  }

  // IPC listeners
  let lastUiTrackKey = '';
  window.constellationAPI.onMediaUpdate((data) => {
    const thumbChanged = data.thumbnail && data.thumbnail !== mediaState.thumbnail;
    const trackKey = `${data.title}|${data.artist}`;
    if (trackKey !== lastUiTrackKey || (mediaState.status !== 'Playing' && data.status === 'Playing')) {
      lastUiTrackKey = trackKey;
      smoothPosMs = data.positionMs || 0;
      trackChangedAt = performance.now();
    }
    mediaState = data;
    if (thumbChanged) extractAlbumColors(data.thumbnail);
    updateTrackPill();
  });

  window.constellationAPI.onLyricsUpdate((data) => {
    lyricsData = data || { synced: false, lines: [] };
    cachedGroups = getWordGroups(lyricsData.lines || []);
    activeGroupKey = '';
  });

  window.constellationAPI.onSettingsUpdate((data) => {
    settings = { ...settings, ...data };
    applySettingsToUI();
  });

  window.constellationAPI.onLockStateChange((locked) => {
    if (locked) {
      lockedAt = performance.now();
      unlockHintEl.classList.remove('faded');
      setTimeout(() => unlockHintEl.classList.add('faded'), 4500);
      initSystemAudio();
    }
  });

  // Settings Drawer controls
  function toggleSettings(force) {
    const show = typeof force === 'boolean' ? force : settingsDrawer.classList.contains('hidden');
    settingsDrawer.classList.toggle('hidden', !show);
  }

  optEdgeEnabled.addEventListener('change', () => window.constellationAPI.updateSettings({ edgeEnabled: optEdgeEnabled.checked }));
  optEdgeMode.addEventListener('change', () => window.constellationAPI.updateSettings({ edgeMode: optEdgeMode.value }));
  optEdgeAnim.addEventListener('change', () => window.constellationAPI.updateSettings({ edgeAnimation: optEdgeAnim.value }));
  optEdgeThickness.addEventListener('input', () => window.constellationAPI.updateSettings({ edgeThickness: parseFloat(optEdgeThickness.value) }));
  optEdgeIntensity.addEventListener('input', () => window.constellationAPI.updateSettings({ edgeIntensity: parseFloat(optEdgeIntensity.value) }));
  optPosterIntro.addEventListener('change', () => window.constellationAPI.updateSettings({ posterIntro: optPosterIntro.checked }));
  optBgMode.addEventListener('change', () => window.constellationAPI.updateSettings({ backgroundMode: optBgMode.value }));
  optLyricOffset.addEventListener('input', () => {
    const val = parseInt(optLyricOffset.value, 10);
    if (offsetValEl) offsetValEl.textContent = `${val}ms`;
    window.constellationAPI.updateSettings({ lyricOffsetMs: val });
  });
  optIdleSeconds.addEventListener('change', () => window.constellationAPI.updateSettings({ idleSeconds: parseInt(optIdleSeconds.value, 10) }));
  optIdleMusicOnly.addEventListener('change', () => window.constellationAPI.updateSettings({ idleMusicOnly: optIdleMusicOnly.checked }));
  optShowTrack.addEventListener('change', () => window.constellationAPI.updateSettings({ showTrackPill: optShowTrack.checked }));

  document.getElementById('close-settings').addEventListener('click', () => toggleSettings(false));
  document.getElementById('btn-unlock').addEventListener('click', () => {
    toggleSettings(false);
    window.constellationAPI.unlock();
  });
  btnPlayPauseEl.addEventListener('click', () => {
    window.constellationAPI.togglePlayPause();
  });
  document.getElementById('btn-next-song').addEventListener('click', () => {
    window.constellationAPI.nextSong();
  });
  document.getElementById('btn-demo').addEventListener('click', () => {
    toggleSettings(false);
    window.constellationAPI.startDemo();
  });

  // Keyboard & click unlock
  window.addEventListener('keydown', (e) => {
    if (e.key === 's' || e.key === 'S') {
      toggleSettings();
      return;
    }
    if (e.key === 'Escape') {
      if (!settingsDrawer.classList.contains('hidden')) {
        toggleSettings(false);
      } else {
        window.constellationAPI.unlock();
      }
    }
  });

  window.addEventListener('click', (e) => {
    if (!settingsDrawer.classList.contains('hidden')) {
      if (!settingsDrawer.contains(e.target)) {
        toggleSettings(false);
      }
      return;
    }
    if (performance.now() - lockedAt > 900) {
      window.constellationAPI.unlock();
    }
  });

  // Load initial settings & start loop
  window.constellationAPI.getSettings().then((s) => {
    settings = { ...settings, ...s };
    applySettingsToUI();
  });

  initSystemAudio();
  requestAnimationFrame(renderFrame);
})();
