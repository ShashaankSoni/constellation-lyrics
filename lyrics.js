// Fetches synced lyrics from LRCLIB (free, no API key) and parses LRC into lines + word timings.

const CACHE = new Map();

function parseLrc(lrcText, durationMs = 0) {
  if (!lrcText) return [];
  const lines = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrcText.split(/\r?\n/)) {
    const timestamps = [];
    let match;
    regex.lastIndex = 0;
    while ((match = regex.exec(rawLine)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const msRaw = match[3] || '0';
      const ms = parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10);
      timestamps.push(min * 60000 + sec * 1000 + ms);
    }
    const text = rawLine.replace(regex, '').trim();
    if (timestamps.length > 0 && text.length > 0) {
      for (const timeMs of timestamps) {
        lines.push({ timeMs, text });
      }
    }
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);

  // Compute endMs and per-word estimated timings (or exact enhanced LRC <mm:ss.xx> if present)
  const enhancedRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>\s*([^<]+)/g;

  return lines.map((line, idx) => {
    const nextTime = idx + 1 < lines.length ? lines[idx + 1].timeMs : (durationMs > line.timeMs ? durationMs : line.timeMs + 4500);
    const endMs = Math.max(line.timeMs + 600, Math.min(nextTime, line.timeMs + 9000));

    // Check for enhanced LRC word tags
    const words = [];
    let eMatch;
    enhancedRegex.lastIndex = 0;
    while ((eMatch = enhancedRegex.exec(line.text)) !== null) {
      const min = parseInt(eMatch[1], 10);
      const sec = parseInt(eMatch[2], 10);
      const msRaw = eMatch[3] || '0';
      const ms = parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10);
      const wText = eMatch[4].trim();
      if (wText) {
        words.push({ text: wText, timeMs: min * 60000 + sec * 1000 + ms });
      }
    }

    if (words.length > 0) {
      const cleanText = words.map(w => w.text).join(' ');
      for (let i = 0; i < words.length; i++) {
        words[i].endMs = i + 1 < words.length ? words[i + 1].timeMs : endMs;
      }
      return { timeMs: line.timeMs, endMs, text: cleanText, words };
    }

    // Standard LRC: distribute words proportionally by character weight across the line window
    const rawWords = line.text.split(/\s+/).filter(Boolean);
    const totalWeight = rawWords.reduce((acc, w) => acc + Math.max(2, w.length), 0);
    const span = Math.max(400, (endMs - line.timeMs) * 0.92);
    let cursor = line.timeMs;

    for (let i = 0; i < rawWords.length; i++) {
      const weight = Math.max(2, rawWords[i].length);
      const wDur = (weight / totalWeight) * span;
      words.push({
        text: rawWords[i],
        timeMs: Math.round(cursor),
        endMs: Math.round(cursor + wDur)
      });
      cursor += wDur;
    }

    return { timeMs: line.timeMs, endMs, text: line.text, words };
  });
}

async function fetchLyrics(title, artist, album = '', durationMs = 0) {
  const cleanTitle = (title || '').replace(/\s*\(.*?\)\s*|\s*\[.*?\]\s*/g, ' ').trim();
  const key = `${title}|${artist}`.toLowerCase();
  if (CACHE.has(key)) return CACHE.get(key);

  const tryFetch = async (url) => {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ConstellationLyrics/1.0 (https://github.com/local/constellation-lyrics)' }
    });
    if (!res.ok) return null;
    return res.json();
  };

  try {
    const params = new URLSearchParams({
      track_name: title,
      artist_name: artist
    });
    if (album) params.set('album_name', album);
    if (durationMs > 0) params.set('duration', String(Math.round(durationMs / 1000)));

    let data = await tryFetch(`https://lrclib.net/api/get?${params.toString()}`);

    if (!data || (!data.syncedLyrics && !data.plainLyrics)) {
      const searchParams = new URLSearchParams({ q: `${cleanTitle} ${artist}` });
      const results = await tryFetch(`https://lrclib.net/api/search?${searchParams.toString()}`);
      if (Array.isArray(results) && results.length > 0) {
        data = results.find(r => r.syncedLyrics) || results[0];
      }
    }

    if (!data) {
      const empty = { synced: false, lines: [], plain: '' };
      CACHE.set(key, empty);
      return empty;
    }

    if (data.syncedLyrics) {
      const lines = parseLrc(data.syncedLyrics, durationMs);
      const result = { synced: true, lines, plain: data.plainLyrics || '' };
      CACHE.set(key, result);
      return result;
    }

    // Fallback: plain lyrics split into even intervals if duration is known
    const plainLines = (data.plainLyrics || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const estDur = durationMs > 10000 ? durationMs : plainLines.length * 3200;
    const step = plainLines.length > 0 ? estDur / plainLines.length : 3000;
    const fakeLrc = plainLines.map((text, i) => {
      const t = i * step;
      const m = Math.floor(t / 60000);
      const s = ((t % 60000) / 1000).toFixed(2).padStart(5, '0');
      return `[${String(m).padStart(2, '0')}:${s}] ${text}`;
    }).join('\n');

    const result = { synced: false, lines: parseLrc(fakeLrc, estDur), plain: data.plainLyrics || '' };
    CACHE.set(key, result);
    return result;
  } catch (err) {
    return { synced: false, lines: [], plain: '', error: err.message };
  }
}

const ART_CACHE = new Map();

async function fetchArtworkUrl(title, artist) {
  const cleanTitle = (title || '')
    .replace(/\s*\(.*?\)\s*|\s*\[.*?\]\s*/g, ' ')
    .replace(/\s*-\s*From\s+.*$/i, '')
    .trim();
  const primaryArtist = (artist || '').split(/[,&]|feat\.?/i)[0].trim();
  const key = `${cleanTitle}|${primaryArtist}`.toLowerCase();
  if (ART_CACHE.has(key)) return ART_CACHE.get(key);

  const tryItunes = async (term) => {
    try {
      const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=1`);
      if (!res.ok) return '';
      const json = await res.json();
      const item = json && Array.isArray(json.results) && json.results[0];
      return item && item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '600x600bb') : '';
    } catch {
      return '';
    }
  };

  const tryDeezer = async (term) => {
    try {
      const res = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=1`);
      if (!res.ok) return '';
      const json = await res.json();
      const item = json && Array.isArray(json.data) && json.data[0];
      return (item && item.album && (item.album.cover_xl || item.album.cover_big || item.album.cover_medium)) || '';
    } catch {
      return '';
    }
  };

  let url = await tryItunes(`${cleanTitle} ${primaryArtist}`.trim());
  if (!url) url = await tryDeezer(`${cleanTitle} ${primaryArtist}`.trim());
  if (!url && cleanTitle) url = await tryItunes(cleanTitle);
  if (!url && cleanTitle) url = await tryDeezer(cleanTitle);

  if (url) ART_CACHE.set(key, url);
  return url || '';
}

module.exports = { fetchLyrics, parseLrc, fetchArtworkUrl };
