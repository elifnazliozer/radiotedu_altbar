/*!
 * RadioTEDU Altbar: what the bar, the now playing view and the mini player all need to know about the song.
 * The colours of its cover, how long it is, where it is, and whether an entry in the lyrics archive is really it. Shows nothing itself. No dependencies.
 */
(() => {
    'use strict';

    // The real bar, as in radiotedu-altbar.js.
    const player = [...document.querySelectorAll('[data-rt-player]')].filter((node) => node.querySelector('input[data-rt-volume]')
        && node.querySelector('[data-rt-player-toggle]')?.matches('button')).pop();
    if (!player) return;
    const pick = (selector) => player.querySelector(selector);
    const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 300) : '');
    const restBase = (() => {
        try {
            const base = window.RadioTEDUConfig?.restBase;
            const url = new URL(typeof base === 'string' ? base : '/wp-json/radiotedu/v1/', location.href);
            return url.origin === location.origin ? url.href : ''; // never send requests to another site
        } catch {
            return '';
        }
    })();

    // ---- Cover ----

    // The two colours a cover is mostly made of, as { chroma, hue } in oklch; whoever paints with them picks the lightness. [] when it cannot be read.
    const oklch = (red, green, blue) => {
        const [r, g, b] = [red, green, blue].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
        const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
        return { a: A, b: B, chroma: Math.hypot(A, B), hue: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
    };
    const mainColors = (pixels) => {
        const bins = Array.from({ length: 24 }, () => ({ weight: 0, a: 0, b: 0 }));
        let all = 0;
        for (let i = 0; i < pixels.length; i += 4) {
            const c = oklch(pixels[i], pixels[i + 1], pixels[i + 2]);
            all += 1;
            if (c.chroma < 0.03) continue; // black, white and grey have no hue
            const bin = bins[Math.floor(c.hue / 15) % 24];
            bin.weight += c.chroma; bin.a += c.a * c.chroma; bin.b += c.b * c.chroma;
        }
        const around = bins.map((bin, i) => [bins[(i + 23) % 24], bin, bins[(i + 1) % 24]].reduce((sum, next) => ({ weight: sum.weight + next.weight, a: sum.a + next.a, b: sum.b + next.b }), { weight: 0, a: 0, b: 0 }));
        const best = (list) => list.reduce((most, next) => (next.weight > most.weight ? next : most), { weight: 0, a: 0, b: 0 });
        const hue = (c) => (Math.atan2(c.b, c.a) * 180 / Math.PI + 360) % 360;
        const chroma = (c) => Math.min(0.17, Math.max(0.07, Math.hypot(c.a, c.b) / c.weight * 1.6)); // livelier than the cover, as it also gets darker
        const first = best(around);
        if (first.weight < all * 0.004) return [{ chroma: 0.008, hue: 260 }, { chroma: 0.008, hue: 260 }]; // a black and white cover
        const apart = (c) => { const d = Math.abs(hue(c) - hue(first)); return Math.min(d, 360 - d); };
        const second = best(around.filter((c) => c.weight > first.weight * 0.15 && apart(c) > 40));
        return [{ chroma: chroma(first), hue: hue(first) }, second.weight
            ? { chroma: chroma(second), hue: hue(second) } : { chroma: chroma(first) * 0.7, hue: (hue(first) + 340) % 360 }];
    };
    const colorsOf = new Map();
    const coverColors = (src) => {
        if (!colorsOf.has(src)) {
            if (colorsOf.size >= 60) colorsOf.delete(colorsOf.keys().next().value);
            colorsOf.set(src, new Promise((resolve) => {
                const image = new Image();
                image.crossOrigin = 'anonymous';
                image.referrerPolicy = 'no-referrer';
                image.onerror = () => { colorsOf.delete(src); resolve([]); };
                image.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = canvas.height = 40;
                        const context = canvas.getContext('2d', { willReadFrequently: true });
                        context.drawImage(image, 0, 0, 40, 40);
                        resolve(mainColors(context.getImageData(0, 0, 40, 40).data));
                    } catch { resolve([]); }
                };
                // A size of its own: the copies on the page were fetched without permission to read them, and the browser would hand those out again.
                image.src = src.replace(/(\.mzstatic\.com\/.*\/)\d+x\d+(bb)?(\.\w+)$/, '$1100x100$2$3');
            }));
        }
        return colorsOf.get(src);
    };

    // ---- Is this LRCLIB entry the very song on air? ----
    // Same title, same artist, same version, or it is another song: many share a title, and one's words must never stand under another's name.

    const letters = (value) => value.toLowerCase().replace(/ı/g, 'i').normalize('NFKD').replace(/[\u0300-\u036f'’‘`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const FEAT = /[\s([]+(?:feat|featuring|ft)\b\.?.*$/i;
    // What releases add to a title without it becoming another song: "- Remastered 2011", "(Radio Edit)", "[from ...]". Other brackets and dashes are part of the name ("Pt. 2").
    const EXTRA = /\b(remaster(ed)?|version|versiyon|edit|mono|stereo|single|album|original|orijinal|deluxe|bonus|explicit|soundtrack|from|official|video|audio|lyrics?|remix|mix|live|canlı|acoustic|akustik|unplugged|sped|slowed|extended|demo|cover|instrumental|enstrümantal|enstrumantal|karaoke|with|prod)(?=$|[^\p{L}])/iu;
    const titleOf = (value) => {
        const title = String(value || '').replace(FEAT, '');
        const short = title.replace(/\s*(\([^)]*\)|\[[^\]]*\])/g, (part) => (EXTRA.test(part) ? '' : part)).replace(/\s[-–—]\s+([^-–—]*)$/, (part) => (EXTRA.test(part) ? '' : part));
        return letters(short) || letters(title);
    };
    // A remix or live take has other words, timing and length than the original; an instrumental has no words at all.
    const version = (title) => (String(title || '').toLowerCase().match(/[([][^)\]]*[)\]]|\s[-–—]\s.*$/g) || []).join(' ')
        .match(/\b(remix|mix|live|canlı|acoustic|akustik|unplugged|sped|slowed|extended|demo|cover|instrumental|enstrümantal|enstrumantal|karaoke)(?=$|[^\p{L}])/u)?.[1] || '';
    // The names in "A, B & C feat. D"; the whole counts too, for bands with an "and" in their name.
    const namesOf = (value) => {
        const all = String(value || '');
        return new Set([all, ...all.split(/\s*(?:,|;|\/|&|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bvs\b\.?|\s(?:x|and|ve|with)\s)\s*/i)].map((name) => letters(name).replace(/^the /, '')).filter(Boolean));
    };
    const isSameSong = (item, track, artist) => {
        const got = item?.trackName || item?.name;
        const title = titleOf(track);
        if (!title || titleOf(got) !== title || version(got) !== version(track)) return false;
        const names = namesOf(item.artistName);
        return [...namesOf(artist)].some((name) => names.has(name));
    };

    // ---- How long a song is (the length most of its entries agree on) ----

    const lengths = new Map();
    const songLength = async (track, artist) => {
        const key = `${artist}\n${track}`;
        if (lengths.has(key)) return lengths.get(key);
        if (!titleOf(track) || !letters(artist)) return 0;
        const query = new URLSearchParams({ track_name: track.replace(/\s*[[(].*$/, '').trim() || track, artist_name: artist });
        const response = await fetch(`https://lrclib.net/api/search?${query}`, { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer', signal: AbortSignal.timeout?.(10000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const items = await response.json();
        const all = (Array.isArray(items) ? items : []).filter((item) => isSameSong(item, track, artist)).map((item) => Number(item.duration) || 0).filter((seconds) => seconds > 20);
        const groups = all.map((seconds) => all.filter((other) => Math.abs(other - seconds) <= 2));
        const usual = groups.reduce((most, next) => (next.length > most.length ? next : most), []).sort((a, b) => a - b);
        const length = usual[Math.floor((usual.length - 1) / 2)] || 0;
        if (lengths.size >= 60) lengths.delete(lengths.keys().next().value);
        lengths.set(key, length);
        return length;
    };

    // ---- Where the song is ----
    // The same reckoning as in the now playing view, where it is explained. The broadcast's position from the server's start time,
    // less what the listener is behind (the stream server first sends 256 KB of recent sound, and every pause adds to it).
    const audio = pick('[data-rt-player-audio]');
    const BURST_BITS = 262144 * 8;
    const bitrate = (path) => (/-low\/?$/.test(path) ? 64000 : /-flac\/?$/.test(path) ? 900000 : 320000);
    let heardFrom = null;
    const markConnected = () => { heardFrom = { at: performance.now(), time: audio.currentTime }; };
    if (audio) {
        ['emptied', 'loadstart'].forEach((type) => audio.addEventListener(type, () => { heardFrom = null; }));
        audio.addEventListener('loadedmetadata', markConnected);
        if (audio.readyState > 0) markConnected();
    }
    const listenerLag = () => {
        const off = heardFrom ? '' : player.dataset.abOff; // paused and let go: as if just tuned in
        if (!heardFrom && !off) return null;
        let burst = 0;
        try {
            const { hostname, pathname } = new URL(off || audio.currentSrc || audio.src);
            if (hostname === 'stream.radiotedu.com') burst = BURST_BITS / bitrate(pathname);
        } catch { /* no address: count only the pauses */ }
        if (off) return burst + 0.2;
        return Math.max(0, burst + 0.2 + (performance.now() - heardFrom.at) / 1000 - (audio.currentTime - heardFrom.time));
    };
    // A song already on when we tuned in may have an unknown start: the server then only knows when it was first asked.
    let tuned = { id: null, at: 0, titles: [] };
    const watchStation = () => {
        const id = pick('[data-rt-player-favorite]')?.dataset.id || '';
        const title = text(pick('[data-rt-player-title]')?.textContent);
        if (id !== tuned.id) tuned = { id, at: performance.now(), titles: [] };
        if (title && tuned.titles.length < 3 && !tuned.titles.includes(title)) tuned.titles.push(title);
    };
    watchStation();
    new MutationObserver(watchStation).observe(player, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-id'] });

    // For the now playing view, which is fetched only when somebody is about to use it: what has been heard and seen so far.
    const soFar = () => ({ heardFrom, tuned: { ...tuned, titles: [...tuned.titles] } });

    let song = { key: '', length: 0, clock: null };
    let nextTry = 0;
    let tries = 0;
    const unlisted = new Set(); // stations the site keeps no record of: asking again is no use
    const loadSong = async (key, stationId, title) => {
        nextTry = Infinity;
        try {
            const response = await fetch(new URL(`stations/${encodeURIComponent(stationId)}/live?player=1`, restBase), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout?.(12000) });
            const at = performance.now();
            if (response.status === 404) unlisted.add(stationId);
            const body = response.ok ? await response.json() : null;
            const data = (body && 'data' in body ? body.data : body) || {};
            if (song.key !== key || text(data.track) !== title) return;
            const now = Math.max(Date.parse(response.headers.get('date')) + 500 || 0, Date.parse(data.checked_at) || 0);
            const seconds = (now - Date.parse(data.track_started_at)) / 1000;
            const first = tuned.titles.indexOf(title);
            const known = typeof data.track_start_known === 'boolean' ? data.track_start_known
                : !(first >= 0 && first <= 1 && seconds <= (at - tuned.at) / 1000 + 2);
            const length = await songLength(title, text(data.artist));
            if (song.key !== key) return;
            song.length = length;
            if (!known || !(seconds > -30)) { tries = 99; return; } // no use asking again for this song
            song.clock = { base: Math.max(0, seconds), at };
        } catch { /* tried again below */ } finally {
            if (song.key === key) { tries += 1; nextTry = song.clock || tries > 5 ? Infinity : performance.now() + 4000 * tries; }
        }
    };
    // { now, total, live } in seconds: now is null and total 0 while they are not known, all is null before anything plays.
    // Asks the server at most a few times per song, and only while somebody calls this.
    const getTime = (s) => {
        if (!audio) return null;
        if (s.kind === 'podcast') return audio.duration > 0 && Number.isFinite(audio.duration) ? { now: audio.currentTime, total: audio.duration, live: false } : null;
        if (s.kind !== 'station' || !/^[\w-]+$/.test(s.stationId || '') || !restBase) return null;
        const key = `${s.stationId}\n${s.title}`;
        if (song.key !== key) { song = { key, length: 0, clock: null }; nextTry = 0; tries = 0; }
        if (!song.clock && performance.now() >= nextTry && !unlisted.has(s.stationId) && s.title && s.title !== s.stationName) loadSong(key, s.stationId, s.title);
        const lag = listenerLag();
        const now = song.clock && lag !== null ? song.clock.base + (performance.now() - song.clock.at) / 1000 - lag : -1;
        // Past the end by a margin means the clock belongs to something else (jingle, wrong start): stop pretending.
        const sound = now >= 0 && now < (song.length ? song.length + 15 : 900);
        return { now: sound ? (song.length ? Math.min(now, song.length) : now) : null, total: song.length, live: true };
    };

    // ---- Short names ----
    // On screen "RadioTEDU Rock" is just "Rock", and the main station "Select". Only what is shown: favourites and the watch for the next song keep the full names.
    const MAIN = 'radiotedu-main';
    const shortName = (title, id) => {
        const full = String(title || '').trim();
        return full === 'RadioTEDU' ? (id === MAIN ? 'Select' : full) : full.replace(/^RadioTEDU\s+(?=\S)/, '');
    };
    // For a line that may also be a song: shortened only if it is a station's name. Before anything is chosen (no id) the bar
    // says "RadioTEDU", and its play button starts the main station. Not for podcasts.
    const STATIONS = ['RadioTEDU Classic', 'RadioTEDU Jazz', 'RadioTEDU Lo-Fi', 'RadioTEDU Rock', 'RadioTEDU Energize', 'RadioTEDU AI English', 'RadioTEDU AI Français', 'RadioTEDU Main Character', 'RadioTEDU Select', 'RadioTEDU Situation'];
    // Between two songs, and on the AI stations all the time, the broadcast names itself in place of a song. These two do it by another name.
    const ALIASES = { 'RadioTEDU English': 'AI English', 'RadioTEDU Français': 'AI Français' };
    const shortLine = (line, id) => (line === 'RadioTEDU' && (!id || id === MAIN) ? 'Select' : STATIONS.includes(line) ? shortName(line, id) : Object.hasOwn(ALIASES, line) ? ALIASES[line] : line);
    const isStationName = (line) => line === 'RadioTEDU' || STATIONS.includes(line) || Object.hasOwn(ALIASES, line);
    // Title and the line below it, which does not say the same once more. For the first moment after a change of station the new site
    // design writes the station's name above "artist - song": the song takes its place at once, rather than half a second later.
    const NAMES = new Set([...STATIONS.map((line) => shortName(line)), ...Object.values(ALIASES)]);
    const twoLines = (title, subtitle, id) => {
        const [first, second] = [shortLine(title, id), shortLine(subtitle, id)];
        const both = NAMES.has(first) && /^(.+?) - (.+)$/.exec(second);
        if (both) return [both[2], both[1]];
        return [first, first && first === second ? (/^en/i.test(document.documentElement.lang) ? 'Live radio' : 'Canlı yayın') : second];
    };

    // ---- What the other stations are playing ----
    // The site answers for one station at a time, slowly, and at most 120 times a minute for everybody behind the same address (a whole campus,
    // perhaps). So nothing is asked before somebody is about to look, three at a time, and not again while the last answer is younger than `age`.
    const playing = new Map(); // station id -> { title, artist, artwork, at }, title '' while no song is known
    const asked = new Map(); // station id -> when
    let restUntil = 0;
    const onAir = (id) => playing.get(id) || null;
    const lookOnAir = async (ids, tell, age = 20000) => {
        const queue = ids.filter((id) => /^[\w-]+$/.test(id) && !unlisted.has(id) && !(performance.now() - asked.get(id) < age));
        queue.forEach((id) => asked.set(id, performance.now()));
        const work = async () => {
            for (let id = queue.shift(); id && restBase && performance.now() >= restUntil; id = queue.shift()) {
                try {
                    const response = await fetch(new URL(`stations/${encodeURIComponent(id)}/live?player=1`, restBase), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout?.(12000) });
                    if (response.status === 404) unlisted.add(id);
                    if (response.status === 429) restUntil = performance.now() + 60000;
                    if (!response.ok) continue;
                    const body = await response.json();
                    const data = (body && 'data' in body ? body.data : body) || {};
                    const title = isStationName(text(data.track)) ? '' : text(data.track);
                    playing.set(id, { title, artist: text(data.artist), artwork: title && typeof data.artwork_url === 'string' ? data.artwork_url : '', at: performance.now() });
                    tell?.(id);
                } catch { /* the station's logo stays */ }
            }
        };
        await Promise.all([work(), work(), work()]);
        queue.forEach((id) => asked.delete(id)); // not asked after all
    };

    Object.defineProperty(window, 'RadioTEDUSong', { value: Object.freeze({ coverColors, getTime, isSameSong, shortName, shortLine, isStationName, twoLines, onAir, lookOnAir, soFar }) });
})();
