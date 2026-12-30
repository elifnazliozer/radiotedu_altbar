/*!
 * RadioTEDU Now Playing
 * Opens the theme's bottom player bar into a full-screen view: cover and lyrics side by side,
 * with a line between them that can be dragged until either one fills the screen.
 * While the view is open the bar's buttons sit below the cover, or, if the listener prefers, the bar itself comes up
 * whenever the mouse moves; a button at the top switches between the two. Either way the bar keeps doing the
 * playing; this file reads it (data-rt-* attributes) and presses its buttons, so the theme needs no changes. No dependencies.
 */
(() => {
    'use strict';

    if (window.__radioteduNowPlaying === true) return; // an element with this id in a post is not us
    window.__radioteduNowPlaying = true;
    const SCRIPT = document.currentScript?.src || ''; // the station logos are beside this file

    // Posts and comments can carry data-rt-* attributes too, but WordPress strips form fields from them, and they come before the bar.
    // So the real bar is the last one with a working volume slider and a play button that is a button, not a link.
    const findPlayer = () => [...document.querySelectorAll('[data-rt-player]')].filter((node) => node.querySelector('input[data-rt-volume]')
        && node.querySelector('[data-rt-player-toggle]')?.matches('button')).pop() || null;
    const player = findPlayer();
    if (!player) return;
    const restBase = () => new URL(typeof window.RadioTEDUConfig?.restBase === 'string' ? window.RadioTEDUConfig.restBase : '/wp-json/radiotedu/v1/', location.href);

    // Nothing here is drawn on screen: the view shows icons only. These name them for screen readers and tooltips.
    const LABELS = {
        tr: {
            region: 'Şimdi çalıyor', open: 'Tam ekran aç', close: 'Küçült', lyrics: 'Sözler', divider: 'Kapak ve sözler arasındaki çizgi',
            useBar: 'Alt barı kullan (fareyi oynatınca gelir)', useDeck: 'Düğmeleri kapağın altında göster', hint: 'Farklı bir görünüm dene', live: 'Canlı', fullscreen: 'Tarayıcıyı tam ekran yap', exitFullscreen: 'Tam ekrandan çık', sync: 'Sözleri senkronla', synced: 'Sözler senkronlandı', syncFailed: 'Senkronlanamadı',
            loading: 'Sözler aranıyor', noTrack: 'Sözler için bir istasyon çal',
            error: 'Sözler yüklenemedi', retry: 'Tekrar dene',
            play: 'Oynat', pause: 'Duraklat', prev: 'Önceki istasyon', next: 'Sonraki istasyon', back: '15 saniye geri', ahead: '30 saniye ileri', seek: 'Oynatma konumu',
            mute: 'Sesi kapat', unmute: 'Sesi aç', volume: 'Ses düzeyi', stations: 'İstasyonlar', loadingStations: 'Yükleniyor…', noStations: 'İstasyonlar yüklenemedi. Biraz sonra tekrar dene.',
        },
        en: {
            region: 'Now playing', open: 'Open full screen', close: 'Minimise', lyrics: 'Lyrics', divider: 'Line between cover and lyrics',
            useBar: 'Use the bottom bar (appears when the mouse moves)', useDeck: 'Show the buttons below the cover', hint: 'Try a different look', live: 'Live', fullscreen: 'Make the browser full screen', exitFullscreen: 'Exit full screen', sync: 'Sync the lyrics', synced: 'Lyrics synced', syncFailed: 'Could not sync',
            loading: 'Looking for lyrics', noTrack: 'Play a station to see lyrics',
            error: 'Lyrics could not be loaded', retry: 'Try again',
            play: 'Play', pause: 'Pause', prev: 'Previous station', next: 'Next station', back: 'Back 15 seconds', ahead: 'Ahead 30 seconds', seek: 'Playback position',
            mute: 'Mute', unmute: 'Unmute', volume: 'Volume', stations: 'Stations', loadingStations: 'Loading…', noStations: 'Stations could not be loaded. Try again shortly.',
        },
    };
    const L = () => LABELS[String(document.documentElement.lang || 'tr').slice(0, 2).toLowerCase()] || LABELS.en;

    const pick = (selector) => player.querySelector(selector);
    const audio = pick('[data-rt-player-audio]') || document.querySelector('audio');
    const deck = window.RadioTEDUBar || null; // the bar's own functions; without them (another theme version) the bar simply stays in view
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const stacked = matchMedia('(max-width: 820px) and (orientation: portrait)'); // same query as in the CSS

    // ---- What the bar is playing ----

    const readBar = () => {
        const art = pick('[data-rt-player-art]');
        return {
            kind: player.dataset.kind || '',
            stationId: pick('[data-rt-player-favorite]')?.dataset.id || '',
            title: (pick('[data-rt-player-title]')?.textContent || '').trim(),
            subtitle: (pick('[data-rt-player-subtitle]')?.textContent || '').trim(),
            artwork: art?.src || '',
        };
    };
    const isPlaying = () => (audio ? !audio.paused : player.classList.contains('is-playing'));

    // Like fetch + json, but gives up after a while: a server that never answers must not leave the view searching for ever.
    let quietUntil = 0; // no extra questions before this moment
    const getJson = async (url, signal, ms) => {
        const control = new AbortController();
        const stop = () => control.abort();
        if (signal.aborted) stop();
        signal.addEventListener('abort', stop);
        const limit = setTimeout(stop, ms);
        try {
            const response = await fetch(url, { signal: control.signal, headers: { Accept: 'application/json' } });
            const at = performance.now();
            // The site answers 120 questions a minute per address, and a whole campus can share one. The theme needs them more than we do.
            const [left, reset] = ['RateLimit-Remaining', 'RateLimit-Reset'].map((header) => Number.parseInt(response.headers.get(header), 10));
            if (new URL(url).origin === location.origin && (response.status === 429 || left < 50)) quietUntil = at + (reset > 0 && reset <= 120 ? reset : 60) * 1000;
            return { ok: response.ok, status: response.status, date: Date.parse(response.headers.get('date')), at, body: response.ok ? await response.json() : null };
        } finally {
            clearTimeout(limit);
            signal.removeEventListener('abort', stop);
        }
    };

    // The Date header is cut to whole seconds, so each answer alone is up to a second off. Over many answers the largest
    // difference to our own clock comes ever closer to the truth.
    const skew = { most: -Infinity, count: 0 };
    const serverTime = (date, at) => {
        if (!date) return 0;
        if (Math.abs(date - at - skew.most) > 5000) { skew.most = -Infinity; skew.count = 0; } // woken from sleep, or the first answer
        skew.most = Math.max(skew.most, date - at);
        skew.count += 1;
        return at + skew.most + 1000 / (skew.count + 1);
    };

    // The song on air and how far the broadcast is into it: { track, artist, clock: { base: seconds, at: performance.now() } | null }.
    // checked_at is up to ten seconds old on arrival (the server looks up the song after stamping it, then keeps the answer for a while),
    // so the time of the response itself is what counts.
    const fetchLive = async (stationId, signal) => {
        const base = restBase();
        if (base.origin !== location.origin || !/^[\w-]+$/.test(stationId)) return { track: '', artist: '', clock: null }; // never ask another site
        const { ok, status, date, at, body } = await getJson(new URL(`stations/${encodeURIComponent(stationId)}/live?player=1`, base), signal, 15000);
        if (!ok) throw new Error(`HTTP ${status}`);
        const live = (body && 'data' in body ? body.data : body) || {};
        const now = Math.max(serverTime(date, at), Date.parse(live.checked_at) || 0);
        const seconds = now ? (now - Date.parse(live.track_started_at)) / 1000 : NaN;
        return {
            track: String(live.track || '').trim(),
            artist: String(live.artist || '').trim(),
            known: live.track_start_known, // from live-clock.php; undefined without it
            clock: seconds > -30 ? { base: Math.max(0, seconds), at } : null,
        };
    };

    // ---- How far the listener is behind the broadcast ----
    // On connecting, the stream server first sends 256 KB of recent sound in one go, and playing starts at its beginning.
    // At 320 kbit/s that is 6.5 seconds, on the data-saver stream half a minute. Every pause or stall adds to it.
    // (Measured against the live stream: right to a fifth of a second, which is what sound output adds.)
    // audio.buffered cannot tell: Chrome shows only the next two seconds of what it holds.
    const BURST_BITS = 262144 * 8;
    const bitrate = (path) => (/-low\/?$/.test(path) ? 64000 : /-flac\/?$/.test(path) ? 900000 : 320000);
    let heardFrom = null; // { at: performance.now(), time: audio.currentTime } when the current connection began to deliver
    const markConnected = () => { heardFrom = { at: performance.now(), time: audio.currentTime }; };
    if (audio) {
        ['emptied', 'loadstart'].forEach((type) => audio.addEventListener(type, () => { heardFrom = null; }));
        audio.addEventListener('loadedmetadata', markConnected);
        if (audio.readyState > 0) markConnected();
        const sofar = window.RadioTEDUSong?.soFar?.(); // this file came later than the connection
        if (sofar) heardFrom = sofar.heardFrom;
    }
    const listenerLag = () => {
        const off = heardFrom ? '' : player.dataset.abOff; // paused and let go: the song goes on, as if just tuned in
        if (!heardFrom && !off) return null;
        let burst = 0;
        try {
            const { hostname, pathname } = new URL(off || audio.currentSrc || audio.src);
            if (hostname === 'stream.radiotedu.com') burst = BURST_BITS / bitrate(pathname);
        } catch { /* no address: count only the pauses */ }
        if (off) return burst + 0.2;
        return Math.max(0, burst + 0.2 + (performance.now() - heardFrom.at) / 1000 - (audio.currentTime - heardFrom.time));
    };

    // ---- Lyrics (LRCLIB, the same source the theme uses, but keeping the timestamps) ----

    // Only the very song on air counts (see isSameSong in radiotedu-altbar-song.js): better no lyrics than those of another song.
    const isSameSong = (item, track, artist) => window.RadioTEDUSong?.isSameSong?.(item, track, artist) === true;

    const parseSynced = (source) => {
        const lines = [];
        String(source || '').split(/\r?\n/).forEach((row) => {
            const stamps = [...row.matchAll(/\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]/g)];
            const text = row.replace(/\[[^\]]*\]/g, '').trim();
            stamps.forEach((m) => lines.push({ time: Number(m[1]) * 60 + Number(m[2]), text }));
        });
        return lines.sort((a, b) => a.time - b.time).slice(0, 500);
    };
    const parsePlain = (source) => String(source || '').split(/\r?\n/).map((text) => ({ time: null, text: text.trim() })).filter((line) => line.text).slice(0, 500);

    // The archive often holds several versions of a song (single, album, video) under one name, with timestamps many seconds apart.
    // The length most entries agree on is the usual one, and among those the one whose first line comes neither early nor late.
    const usualVersion = (items) => {
        const near = (a, b) => Math.abs((Number(a.duration) || 0) - (Number(b.duration) || 0)) <= 2;
        const groups = items.map((item) => items.filter((other) => near(item, other)));
        const group = groups.reduce((most, next) => (next.length > most.length ? next : most), []);
        const first = (item) => parseSynced(item.syncedLyrics).find((line) => line.text)?.time ?? Infinity;
        return [...group].sort((a, b) => first(a) - first(b))[Math.floor((group.length - 1) / 2)];
    };

    // Bands that play without singing, but for whom the archive has nothing except wrong words. Add a name here when another turns up.
    const NO_WORDS = /^(the )?ventures$/i;

    const found = new Map(); // answers of this visit, so that reopening the view does not search again
    const findLyrics = async (track, artist, signal) => {
        const key = `${artist}\n${track}`;
        if (!found.has(key)) {
            const answer = await searchLyrics(track, artist, signal);
            if (found.size >= 40) found.delete(found.keys().next().value);
            found.set(key, answer);
        }
        return found.get(key);
    };
    const searchLyrics = async (track, artist, signal) => {
        if (!artist) {
            const parts = track.match(/^(.+?)\s+[-–—]\s+(.+)$/);
            if (parts) [, artist, track] = parts;
        }
        const clean = track.replace(/\s*[[(].*$/, '').replace(/\s[-–—]\s.*$/, '').trim() || track;
        const lead = artist.split(/\s*(?:,|;|&|\bfeat\b|\bfeaturing\b|\bft\b)/i)[0].trim() || artist;
        if (!artist) return null; // a title alone does not say which song it is
        // The last one finds artists the archive spells in another way; its answers must pass the same test.
        const queries = [[track, artist], [clean, lead], [clean, '']]
            .filter(([t, a], i, all) => all.findIndex((q) => q[0] === t && q[1] === a) === i);
        let answered = false;
        let silent = null; // the song itself was found, but without words
        for (const [t, a] of queries) {
            const query = new URLSearchParams({ track_name: t });
            if (a) query.set('artist_name', a);
            const { ok, body: results } = await getJson(`https://lrclib.net/api/search?${query}`, signal, 10000);
            if (!ok) continue;
            answered = true;
            const same = (Array.isArray(results) ? results : []).filter((item) => isSameSong(item, track, artist));
            if (!same.length) continue;
            const wordless = same.filter((item) => item.instrumental);
            const written = same.filter((item) => !item.instrumental && (item.syncedLyrics || item.plainLyrics));
            // Several people entered it as an instrumental: then the entries with words have somebody else's.
            if (!written.length || wordless.length * 4 >= same.length || NO_WORDS.test(artist)) {
                silent ||= { lines: [], synced: false, duration: Number(usualVersion(same).duration) || 0 };
                if (wordless.length) break;
                continue;
            }
            const timed = written.filter((item) => parseSynced(item.syncedLyrics).some((line) => line.text));
            const best = usualVersion(timed.length ? timed : written);
            const lines = timed.length ? parseSynced(best.syncedLyrics) : parsePlain(best.plainLyrics);
            if (lines.length) return { lines, synced: timed.length > 0, duration: Number(best.duration) || 0 };
        }
        if (!answered) throw new Error('LRCLIB unavailable');
        return silent;
    };

    // ---- Colour: every station has its own set, built around the accent in its logo ----
    // Four "lightness chroma hue" values (oklch), one per wandering glow. Keep lightness at .56 or below: white text sits on top.
    // The fifth value is the accent for the selected tab, buttons, cover shadow and progress line.
    // A new station needs a line here; until then it gets the RadioTEDU reds.
    // The new site design is rounded and has station colours of its own (the site's --station-accent).
    const isRound = document.body.classList.contains('ux-body');
    const STATION_COLORS = isRound ? {
        'radiotedu-main': ['.48 .2 28', '.42 .15 12', '.38 .1 45', '.5 .21 28', '#e31e26'],
        'radiotedu-classic': ['.46 .14 303', '.38 .12 285', '.42 .11 325', '.5 .15 303', '#7854a3'],
        'radiotedu-jazz': ['.53 .11 67', '.43 .1 48', '.46 .08 85', '.55 .115 67', '#c4833c'],
        'radiotedu-lofi': ['.5 .065 181', '.42 .07 200', '.45 .055 160', '.54 .07 181', '#649a90'],
        'radiotedu-rock': ['.46 .19 268', '.38 .15 285', '.4 .13 250', '.5 .2 268', '#3655d6'],
        'radiotedu-spark': ['.55 .13 118', '.45 .12 138', '.5 .105 100', '.56 .135 118', '#c7da44'],
        'radiotedu-ai-en': ['.52 .09 209', '.42 .08 235', '.44 .07 185', '.55 .095 209', '#0e9aa7'],
        'radiotedu-ai-fr': ['.5 .17 7', '.42 .15 350', '.44 .13 28', '.54 .18 7', '#d94e7a'],
        'radiotedu-maincharacter': ['.54 .15 42', '.46 .14 22', '.52 .11 65', '.55 .155 42', '#e86f3a'],
        'radiotedu-situation': ['.4 .03 265', '.33 .03 250', '.36 .025 285', '.43 .035 265', '#8b91a2'],
    } : {
        'radiotedu-main': ['.48 .2 28', '.42 .15 12', '.38 .1 45', '.5 .21 28', '#ed1c24'],            // red
        'radiotedu-classic': ['.45 .165 330', '.38 .13 308', '.42 .13 352', '.48 .17 330', '#a63aa1'],  // purple
        'radiotedu-jazz': ['.53 .13 61', '.43 .11 42', '.45 .09 85', '.55 .135 61', '#cf7000'],         // amber
        'radiotedu-lofi': ['.47 .19 260', '.42 .1 225', '.38 .15 280', '.5 .2 260', '#1b72ee'],         // blue
        'radiotedu-rock': ['.37 .17 297', '.3 .13 278', '.36 .14 318', '.4 .18 297', '#7a3fd0'],        // deep violet
        'radiotedu-spark': ['.55 .13 118', '.45 .12 138', '.5 .105 100', '.56 .135 118', '#d3ec10'],    // Energize: lime
        'radiotedu-ai-en': ['.48 .2 28', '.38 .03 250', '.4 .15 10', '.42 .03 250', '#ed1c24'],         // AI red with graphite
        'radiotedu-ai-fr': ['.48 .2 27', '.4 .15 264', '.4 .15 10', '.42 .16 264', '#ed1c24'],          // AI red with blue
        'radiotedu-maincharacter': ['.54 .17 18', '.47 .16 355', '.53 .13 45', '.55 .175 20', '#f0505c'], // coral
        'radiotedu-situation': ['.4 .03 265', '.33 .03 250', '.36 .025 285', '.43 .035 265', '#8b91a2'], // graphite
    };

    // Stations that never have lyrics open with the cover alone. Podcasts do too.
    const NO_LYRICS = new Set(['radiotedu-lofi', 'radiotedu-classic', 'radiotedu-ai-en', 'radiotedu-ai-fr', 'radiotedu-situation']);
    const canHaveLyrics = ({ kind, stationId }) => kind !== 'podcast' && !NO_LYRICS.has(stationId);

    // Apple serves the same cover at any size; the bar only asks for 300px.
    const largeArtwork = (src) => (/^https:\/\/[^/]+\.mzstatic\.com\//.test(src) ? src.replace(/\/\d+x\d+(bb)?(\.\w+)$/, '/800x800$1$2') : src);

    // ---- View ----

    const icon = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
    const ICONS = {
        lyrics: icon('<circle cx="16" cy="8" r="5"/><path d="m11 8.6-6.4 8.7a1.2 1.2 0 0 0 .1 1.6l.5.5a1.2 1.2 0 0 0 1.6.1L15.4 13"/>'),
        grip: icon('<path d="M9.5 7v10M14.5 7v10"/>'),
        up: icon('<path d="m6 15 6-6 6 6"/>'),
        down: icon('<path d="m6 9 6 6 6-6"/>'),
        full: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
        toBar: icon('<path d="M4 5h16v14H4zM4 14.5h16M7.5 16.8h9"/>'),
        toDeck: icon('<path d="M6.5 4h11v11h-11z"/><path d="M7 19.5h.01M12 19.5h.01M17 19.5h.01" stroke-width="3"/>'),
        offline: icon('<path d="M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1"/>'),
        retry: icon('<path d="M20 11a8 8 0 1 0-2.3 6.7M20 4v7h-7"/>'),
        sync: icon('<path d="M20 11A8 8 0 0 0 5.6 7.2L4 9M4 4v5h5M4 13a8 8 0 0 0 14.4 3.8L20 15M20 20v-5h-5"/>'),
        done: icon('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
        // the bar's own signs
        prev: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5.5 6v12M18.5 6v12L9.5 12z"/></svg>',
        next: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M18.5 6v12M5.5 6v12l9-6z"/></svg>',
        play: '<svg class="to-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
        pause: '<svg class="to-pause" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>',
        volume: icon('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="wave wave1" d="M15.2 9.2a4 4 0 0 1 0 5.6"/><path class="wave" d="M17.8 6.6a7.6 7.6 0 0 1 0 10.8"/><path class="cross" d="m15.5 9.5 5 5m0-5-5 5"/>'),
        stations: icon('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
    };

    const OPEN_MS = 560, CLOSE_MS = 440;
    // The altbar, coming and going, and all that makes room for it. The curve sets off at once, runs evenly and does not linger at the end:
    // the last few pixels of a long, slow stop are taken one by one, and the thin edge of the card shows that as a stutter.
    const BAR_MS = 480, BAR_EASE = 'cubic-bezier(.33, .2, .5, .92)', BAR_WAY = 64;
    const SPLIT_MS = 700, FADE_MS = 280; // the lyrics side closing or opening by itself; one song's text giving way to the next's
    const IDLE_MS = 2000; // the bar, where it is in use, slides away after the mouse has been still for this long
    const CSS = `
        :host { --accent: #ed1c24; --on-accent: #fff; --ink: #111113; }
        *, *::before, *::after { box-sizing: border-box; }
        [hidden] { display: none !important; }
        button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
        h2, p { margin: 0; }
        svg { width: 22px; height: 22px; display: block; flex-shrink: 0; }
        :focus-visible { outline: 2px solid #fff; outline-offset: 3px; }

        /* Sits right behind the bar (z-index 950) and rises out of it while the bar slides away below. */
        .np { position: fixed; z-index: 949; inset: 0; display: flex; flex-direction: column; overflow: hidden;
              color: #fff; font-family: "Albert Sans", "Helvetica Neue", Arial, sans-serif; -webkit-font-smoothing: antialiased;
              background-color: var(--ink); visibility: hidden; transform: translate3d(0, 100%, 0); will-change: transform; contain: layout paint style;
              transition: transform ${CLOSE_MS}ms cubic-bezier(.32, .72, 0, 1), visibility 0s ${CLOSE_MS}ms; }
        .np.is-open { visibility: visible; transform: translate3d(0, 0, 0); transition-delay: 0s; }
        .np.is-open:not(.is-settled) { transition-duration: ${OPEN_MS}ms, 0s; }

        /* Backdrop: the colours of the cover, or else the station's, wander over the site's black. It moves only while the radio plays. */
        .bg { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
        .bg::after { content: ""; position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(17, 17, 19, .1) 30%, rgba(17, 17, 19, .6)); }
        .glow { position: absolute; left: 50%; top: 50%; width: var(--size); height: var(--size); margin: calc(var(--size) / -2); will-change: transform;
                background-color: var(--color); transition: background-color 2.4s ease, opacity .9s ease;
                -webkit-mask-image: radial-gradient(closest-side, #000, rgba(0, 0, 0, .74) 30%, rgba(0, 0, 0, .3) 62%, transparent);
                mask-image: radial-gradient(closest-side, #000, rgba(0, 0, 0, .74) 30%, rgba(0, 0, 0, .3) 62%, transparent);
                animation: var(--path) var(--time) ease-in-out infinite; }
        .g1 { --size: 120vmax; --color: oklch(var(--k1)); --path: roam-a; --time: 31s; }
        .g2 { --size: 100vmax; --color: oklch(var(--k2)); --path: roam-b; --time: 37s; }
        .g3 { --size: 90vmax; --color: oklch(var(--k3)); --path: roam-c; --time: 43s; }
        .g4 { --size: 62vmax; --color: oklch(var(--k4)); --path: roam-d; --time: 29s; }
        @keyframes roam-a { 0%, 100% { transform: translate(-38vw, -34vh); } 30% { transform: translate(6vw, -42vh) scale(1.12); } 62% { transform: translate(-14vw, 30vh) scale(.92); } }
        @keyframes roam-b { 0%, 100% { transform: translate(42vw, 26vh); } 34% { transform: translate(24vw, -36vh) scale(.9); } 68% { transform: translate(-30vw, 6vh) scale(1.14); } }
        @keyframes roam-c { 0%, 100% { transform: translate(2vw, 48vh); } 28% { transform: translate(-44vw, 18vh) scale(1.1); } 66% { transform: translate(40vw, -20vh) scale(.94); } }
        @keyframes roam-d { 0%, 100% { transform: translate(-46vw, 46vh); } 36% { transform: translate(10vw, 40vh) scale(1.2); } 70% { transform: translate(48vw, -30vh) scale(.9); } }

        .glow { animation-play-state: paused; }
        .np:not(.is-live) .glow { opacity: 0; } /* paused: the lights go out */
        .is-settled.is-live .glow { animation-play-state: running; } /* nothing else moves while the view slides */

        .top { position: relative; z-index: 2; display: flex; align-items: center; padding: 14px 24px; }
        .logo { flex: none; height: 24px; width: auto; pointer-events: none; user-select: none; -webkit-user-select: none; }
        .logo.is-own { position: relative; top: 9px; height: 62px; margin-block: -10px; } /* a station's: the same name with the station's own below it */
        .tools { display: flex; gap: 4px; margin-left: auto; }
        .tool { width: 44px; height: 44px; display: grid; place-items: center; color: rgba(255, 255, 255, .85); transition: background-color .2s, color .2s; }
        .tool:hover { background: rgba(255, 255, 255, .14); color: #fff; }
        /* A speech bubble below the switch between the two looks. */
        .switch { position: relative; }
        .hint { position: absolute; right: 0; top: calc(100% + 9px); padding: 10px 14px; background: #fff; color: #111113; box-shadow: 4px 4px 0 var(--accent); font-size: 14px; line-height: 1.3; font-weight: 700; white-space: nowrap;
                visibility: hidden; opacity: 0; transform: translateY(-6px); transition: opacity .25s, transform .3s cubic-bezier(.2, .75, .25, 1), visibility 0s .3s; }
        .hint::before { content: ""; position: absolute; right: 14px; bottom: 100%; border: 8px solid transparent; border-top: 0; border-bottom-color: #fff; }
        .hint.is-on { visibility: visible; opacity: 1; transform: none; transition-delay: 0s; }

        /* --np-split is the cover's share of the space, 0 to 100. It is registered in the page style so it can animate. */
        /* --np-bar is the room the altbar takes at the bottom. When the bar slides away, the view grows into it at the same pace:
           the lyrics by their fading edge, the cover side by glide(). */
        .is-bar-away .views { --np-bar: 20px; } /* a little air below the time line */
        .np:not(.is-bar-away) .views { --np-bar: var(--bar, 92px); }
        .views { --at: calc(var(--np-split) * 1%); position: relative; z-index: 1; flex: 1; min-height: 0; overflow: hidden; transition: --np-split .45s cubic-bezier(.22, 1, .36, 1); }
        .is-shifting .views { transition: --np-split ${SPLIT_MS}ms cubic-bezier(.45, 0, .15, 1); }
        .is-dragging .views, .np:not(.is-settled) .views { transition: none; }
        .is-dragging { cursor: col-resize; user-select: none; -webkit-user-select: none; }
        .view { position: absolute; inset: 0; overflow: hidden; container-type: size; transition: visibility 0s; }
        .cover { right: auto; bottom: var(--np-bar); overflow: visible; overflow-x: clip; width: var(--at); display: grid; place-items: center; opacity: calc((var(--np-split) - 8) / 14); }
        .lyrics { left: var(--at); opacity: calc((92 - var(--np-split)) / 14); }
        [data-view="lyrics"] .cover, [data-view="cover"] .lyrics { visibility: hidden; transition-delay: .45s; }
        .is-shifting[data-view="cover"] .lyrics { transition-delay: ${SPLIT_MS}ms; }

        /* Its height ignores the bar, so that the handle stays put whichever look is chosen. */
        .divider { position: absolute; z-index: 2; top: 0; bottom: 0; left: clamp(16px, var(--at), 100% - 16px); width: 32px; margin-left: -16px;
                   display: grid; place-items: center; cursor: col-resize; touch-action: none; outline-offset: -4px; transition: opacity .3s ease, visibility 0s; }
        .divider::before { content: ""; position: absolute; top: 0; bottom: 0; left: 15px; width: 2px; background: rgba(255, 255, 255, .28); transition: opacity .2s, background-color .2s; }
        .divider:hover::before, .is-dragging .divider::before { background: rgba(255, 255, 255, .6); }
        [data-view="cover"] .divider::before, [data-view="lyrics"] .divider::before { opacity: 0; }
        .is-cover-only .divider { opacity: 0; visibility: hidden; transition-delay: 0s, .3s; }
        .grip { position: relative; display: grid; place-items: center; width: 24px; height: 56px; background: var(--accent); color: #fff; }

        .sheet { position: relative; --art: min(100cqw - 80px, 100cqh - 164px - 84px * var(--deck, 1), 640px); width: max(var(--art), min(264px, 100cqw - 16px)); padding-bottom: 12px; }
        .art { position: relative; width: var(--art); aspect-ratio: 1; background: var(--ink); box-shadow: 12px 12px 0 var(--accent); }
        .art img { width: 100%; height: 100%; display: block; object-fit: cover; }
        /* The last song's cover, on top of the new one until it has faded. */
        .art .old { position: absolute; inset: 0; }
        .words { transition: opacity ${FADE_MS}ms ease; }
        .words.is-out { opacity: 0; }
        .title { margin-top: 32px; font-size: clamp(22px, 3.4cqh, 32px); line-height: 1.2; font-weight: 800; letter-spacing: -.02em; text-wrap: balance; overflow-wrap: anywhere;
                 display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .artist { margin-top: 4px; font-size: 17px; font-weight: 500; color: rgba(255, 255, 255, .82); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .time { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; margin-top: 14px; font-size: 12px; font-weight: 600;
                font-variant-numeric: tabular-nums; color: rgba(255, 255, 255, .82); transition: opacity .4s ease; }
        .time.is-off { opacity: 0; } /* keeps its place, or the cover would jump each time it comes and goes */
        .now { min-width: 2.4em; } /* a 1 is narrower than a 2: the line would twitch with every second */
        .total:empty { display: none; }
        .rail { position: relative; min-width: 0; }
        .track { height: 4px; background: rgba(255, 255, 255, .28); overflow: hidden; }
        .fill { height: 100%; background: var(--accent); transform-origin: left; transform: scaleX(0); }

        /* The bar's buttons, below the cover: volume, the three that play, stations. */
        .deck { position: relative; z-index: 3; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; margin: 14px -11px 0; }
        .deck > :first-child { justify-self: start; }
        .deck > :last-child { justify-self: end; }
        .side { position: relative; }
        .main { display: flex; align-items: center; gap: 12px; }
        .key { width: 44px; height: 44px; display: grid; place-items: center; font-size: 14px; font-weight: 800; transition: background-color .18s; }
        .key:is(:hover, [aria-expanded="true"]) { background: rgba(255, 255, 255, .14); }
        .play { --d: 5px; flex: none; width: 54px; height: 54px; margin: 0 var(--d) var(--d) 0; display: grid; place-items: center; border: 2px solid #fff; background: var(--ink);
                box-shadow: var(--d) var(--d) 0 var(--accent); transition: transform .15s, box-shadow .15s; }
        .play:hover { transform: translate(2px, 2px); box-shadow: calc(var(--d) - 2px) calc(var(--d) - 2px) 0 var(--accent); }
        .play:active { transform: translate(var(--d), var(--d)); box-shadow: 0 0 0 var(--accent); }
        .play svg { width: 30px; height: 30px; }
        .np:not(.is-live) .to-pause, .is-live .to-play { display: none; }
        .is-waiting .play svg { animation: wait .7s ease-in-out infinite alternate; }
        @keyframes wait { to { opacity: .35; } }
        .deck [data-for="podcast"], .is-podcast .deck [data-for="station"] { display: none; }
        .is-podcast .deck [data-for="podcast"] { display: grid; }

        /* The same line and handle for the volume and for a podcast's time. */
        .slide { position: absolute; z-index: 1; inset: 50% 0 auto; width: 100%; height: 28px; margin: -14px 0 0; padding: 0; background: none; color: #fff; cursor: pointer; touch-action: none; -webkit-appearance: none; appearance: none; }
        .slide::-webkit-slider-runnable-track { height: 16px; background: none; }
        .slide::-moz-range-track { height: 16px; background: none; }
        .slide::-webkit-slider-thumb { -webkit-appearance: none; width: 7px; height: 16px; border: 0; border-radius: 0; background: #fff; transition: transform .15s; }
        .slide::-moz-range-thumb { width: 7px; height: 16px; border: 0; border-radius: 0; background: #fff; transition: transform .15s; }
        .slide:is(:hover, :active)::-webkit-slider-thumb { transform: scaleY(1.3); }
        .slide:is(:hover, :active)::-moz-range-thumb { transform: scaleY(1.3); }
        .panel { border: 1px solid rgba(255, 255, 255, .16); background: var(--ink); box-shadow: 0 10px 32px rgba(0, 0, 0, .45); }

        /* The padding below the panel bridges the way up, so the mouse never leaves on its way to the slider. */
        .vol-pop { position: absolute; left: 0; bottom: 100%; padding-bottom: 8px; visibility: hidden; opacity: 0; transform: translateY(8px); transition: opacity .16s, transform .2s cubic-bezier(.2, .75, .25, 1), visibility 0s .2s; }
        /* Below the button, clear of the song and its cover, wherever there is room for it */
        .vol.is-below .vol-pop { top: 100%; bottom: auto; padding: 10px 0 0; transform: translateY(-8px); }
        .vol.is-open .vol-pop { visibility: visible; opacity: 1; transform: none; transition-delay: 0s; }
        .vol .panel { display: flex; align-items: center; gap: 14px; width: 204px; height: 44px; padding: 0 14px 0 16px; }
        .vol .rail { flex: 1; }
        .vol .track { height: 2px; }
        .vol output { width: 34px; flex: none; text-align: right; font-size: 12px; font-weight: 600; color: rgba(255, 255, 255, .74); font-variant-numeric: tabular-nums; }
        .wave, .cross { display: none; }
        [data-level="low"] .wave1, [data-level="high"] .wave, [data-level="off"] .cross { display: inline; }
        [data-level="off"] > .key { color: #ff4d54; }

        .list { position: absolute; right: 0; bottom: calc(100% + 8px); text-align: left; width: min(300px, 100cqw - 16px); transform-origin: 100% 100%;
                transition: opacity .2s ease-out, transform .34s cubic-bezier(.16, 1, .3, 1), visibility 0s; will-change: opacity, transform; }
        .list[hidden] { display: block !important; visibility: hidden; opacity: 0; transform: translateY(16px) scale(.97); pointer-events: none;
                transition: opacity .18s ease-in, transform .22s cubic-bezier(.4, 0, .8, .4), visibility 0s .22s; } /* laid out, so that it can sink away */
        .list h2 { padding: 14px 16px 10px; font-size: 11.5px; line-height: 1.3; font-weight: 900; letter-spacing: .1em; text-transform: uppercase; }
        .list ul { list-style: none; margin: 0 0 6px; padding: 0 4px; max-height: min(168px, max(112px, 100cqh - 190px)); overflow-y: auto; overscroll-behavior: contain; scroll-snap-type: y proximity; } /* three rows, as in the bar's list, and its scroll bar */
        .list li { scroll-snap-align: start; }
        .list ul::-webkit-scrollbar { width: 17px; }
        .list ul::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
        .list ul::-webkit-scrollbar-track { background: linear-gradient(rgba(255, 255, 255, .22), rgba(255, 255, 255, .22)) center / 2px 100% no-repeat; }
        .list ul::-webkit-scrollbar-thumb { min-height: 28px; border: solid transparent; border-width: 0 6px; background: currentColor content-box; }
        .list ul::-webkit-scrollbar-thumb:is(:hover, :active) { border-width: 0 5px; }
        .is-round .list ul::-webkit-scrollbar-thumb { border-radius: 99px; }
        @supports selector(::-webkit-scrollbar) { .list ul { scrollbar-width: auto; scrollbar-color: auto; } }
        @supports not selector(::-webkit-scrollbar) { .list ul { scrollbar-width: thin; scrollbar-color: #fff rgba(255, 255, 255, .16); } }
        .list li button { position: relative; display: grid; grid-template-columns: 44px minmax(0, 1fr); align-items: center; gap: 12px; width: 100%; padding: 6px 10px 6px 12px; font-size: 15px; font-weight: 700; text-align: left; outline-offset: -2px; }
        .list li button::before { content: ""; position: absolute; left: 0; top: 6px; bottom: 6px; width: 4px; background: var(--stripe, #ed1c24); }
        .list li button:hover { background: rgba(255, 255, 255, .14); }
        .list li button[aria-current="true"] { background: var(--row, #ed1c24); color: var(--on-row, #fff); }
        .list li button[aria-current="true"]::before { display: none; }
        .list img { width: 44px; height: 44px; display: block; object-fit: cover; background: #0b0b0c; }
        .list span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .list p { padding: 4px 16px 18px; color: rgba(255, 255, 255, .74); font-size: 14px; }
        /* The cover's side pulled very narrow */
        @container (max-width: 290px) { .deck { grid-template-columns: auto; justify-content: center; margin-inline: 0; } .deck > .side { display: none; } }

        .scroller { position: absolute; inset: 40px 0 0; overflow-y: auto; overscroll-behavior: contain; padding: 6cqh clamp(24px, 20cqw - 80px, 260px) 55cqh; outline-offset: -4px;
                    scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, .35) transparent;
                    -webkit-mask-image: linear-gradient(to bottom, transparent, #000 72px); mask-image: linear-gradient(to bottom, transparent, #000 72px);
                    transform: translateY(calc(var(--np-bar) - 20px)); }
        /* The lower edge, where the lines fade out, follows the bar up and down. Drawing the fade anew for every frame stutters, so it is
           drawn once and moved: this box goes one way and the lines in it the other, which leaves them where they are. */
        .edge { position: absolute; inset: -40px 0 0; /* reaches past the top, or going down it would cut the lines off there */ transform: translateY(calc(20px - var(--np-bar))); transition: transform ${BAR_MS}ms ${BAR_EASE}; pointer-events: none;
                -webkit-mask-image: linear-gradient(to top, transparent 20px, #000 92px); mask-image: linear-gradient(to top, transparent 20px, #000 92px); }
        .edge > * { pointer-events: auto; }
        :is(.scroller, .empty) { transition: opacity ${FADE_MS + 120}ms ease, transform ${BAR_MS}ms ${BAR_EASE}; }
        .lyrics.is-out :is(.scroller, .empty, .resync) { opacity: 0; transition-duration: ${FADE_MS}ms, ${BAR_MS}ms; }
        .np:not(.is-settled) :is(.edge, .scroller, .empty) { transition: none; }
        .line { width: fit-content; max-width: 100%; padding: .26em 0; font-size: clamp(24px, 16px + 2.3cqw, 56px); line-height: 1.2; font-weight: 800; letter-spacing: -.02em;
                text-wrap: balance; overflow-wrap: anywhere; color: #fff; transition: color .3s ease; }
        .is-synced .line { cursor: default; color: rgba(255, 255, 255, .58); }
        .is-synced .line.is-now { color: #fff; }
        .source { display: inline-block; margin-top: 40px; padding: 8px 0; font-size: 14px; font-weight: 600; color: rgba(255, 255, 255, .82); }
        .source:hover { color: #fff; }

        .empty { position: absolute; inset: 0; transform: translateY(calc(var(--np-bar) / -2)); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; text-align: center; }
        .state svg { width: 96px; height: 96px; stroke-width: 1.25; color: rgba(255, 255, 255, .7); }
        /* Most answers come at once: the sign for searching only shows when it takes longer. */
        .empty[data-status="loading"] .state { animation: appear .5s .8s ease backwards, breathe 1.6s 1.3s ease-in-out infinite; }
        @keyframes appear { from { opacity: 0; } }
        @keyframes breathe { 50% { opacity: .35; } }
        .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
        .pill { display: grid; place-items: center; width: 56px; height: 48px; background: var(--accent); color: var(--on-accent);
                transition: transform .15s, opacity ${FADE_MS + 120}ms ease, background-color .2s, color .2s; }
        .pill:hover { transform: scale(1.04); }
        .empty .pill { margin-top: 14px; }
        .pills { position: absolute; right: 24px; bottom: calc(20px + var(--np-bar) + env(safe-area-inset-bottom)); display: flex; gap: 10px; }
        /* With the lyrics alone on the screen there is no cover, so no buttons below it: this one stands in. */
        .np:not([data-view="lyrics"]) .quick, .with-bar .quick { display: none; }
        /* The altbar does it all: these take no room, and fade out where they were (see glide). */
        .with-bar .deck { position: absolute; left: 0; right: 0; top: calc(100% - 12px); opacity: 0; visibility: hidden; pointer-events: none; }
        .with-bar { --deck: 0; }
        /* Where the listener can switch between the two looks, the cover has one place for both: the buttons sit in the room the
           altbar would take. So nothing but the bar and the buttons changes. (Upright windows have the lyrics there instead.) */
        @media not all and (max-width: 820px) and (orientation: portrait) {
            .has-choice { --deck: 0; }
            .has-choice:not(.is-bar-away) .cover { bottom: var(--room, 92px); }
            .has-choice .deck { position: absolute; left: 0; right: 0; top: calc(100% - 12px); }
        }
        .has-choice :is(.art, .title, .artist, .now, .time .rail, .total) { will-change: transform; } /* they glide each time the bar comes and goes */
        .has-choice .deck { will-change: opacity, transform; }
        .quick { width: 48px; }
        /* Quiet while the lyrics follow the song, in the station's accent once the listener has scrolled away. */
        .resync { width: 48px; background: var(--ink); color: #fff; }
        .resync:hover { transform: none; }
        .resync.is-away { background: var(--accent); color: var(--on-accent); }
        .tools .resync { width: 44px; height: 44px; }
        .tools .resync:not(.is-away) { background: none; color: rgba(255, 255, 255, .85); }
        .tools .resync:not(.is-away):hover { background: rgba(255, 255, 255, .14); color: #fff; }
        [data-view="cover"] .tools .resync { display: none; } /* no lyrics to bring back */
        .resync[aria-busy="true"] svg { animation: turn .8s linear infinite; }
        @keyframes turn { to { rotate: 360deg; } }

        @media (max-width: 820px) {
            .top { padding: max(10px, env(safe-area-inset-top)) 14px 6px; }
            .full { display: none; }
            .logo { height: 20px; }
            .logo.is-own { top: 5px; height: 52px; }
        }
        @media (max-height: 520px) { .top { padding-block: 8px; } .logo.is-own { top: 3px; height: 50px; } }
        /* Little height (half a phone screen, a phone on its side): song name beside the cover instead of below it. */
        @container (max-height: 380px) and (min-width: 320px) {
            .sheet { width: min(100cqw - 48px, 460px); max-width: none; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: 32px; padding: 0; }
            .art { width: max(48px, min(100cqh - 48px - 64px * var(--deck, 1), 40cqw, 200px)); }
            .deck { grid-column: 1 / -1; margin-top: 24px; }
            .has-choice .deck { top: 100%; }
            .title { margin-top: 0; }
            .artist { white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; } /* a narrow column, but room below */
        }
        /* Upright phones and tablets: cover above, lyrics below, and the line moves up and down. */
        @media (max-width: 820px) and (orientation: portrait) {
            .views { --at: min(100% * var(--np-split) / 100, 100% - var(--np-bar)); }
            .cover { right: 0; bottom: auto; width: auto; height: var(--at); overflow: clip; }
            [data-view="cover"] .cover { overflow: visible; }
            .lyrics { left: 0; top: var(--at); }
            .is-dragging { cursor: row-resize; }
            .divider { left: 0; right: 0; bottom: auto; top: clamp(16px, var(--at), 100% - var(--np-bar) - 16px); width: auto; height: 32px; margin: -16px 0 0; cursor: row-resize; }
            .divider::before { left: 0; right: 0; bottom: auto; top: 15px; width: auto; height: 2px; }
            .grip { width: 56px; height: 24px; }
            .grip svg { rotate: 90deg; }
            /* The cover in the middle, the song and its time centred below it, however the space is shared. Only on the smallest phones are they side by side. */
            @container (min-height: 340px) {
                .sheet { --air: clamp(0px, (100cqh - 340px) / 4, 27px); --art: min(100cqw - 48px, 100cqh - 143px - 69px * var(--deck, 1) - var(--air), 520px); display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; width: 100%; max-width: none; padding: 0 24px calc(16px + var(--air) / 3); text-align: center; }
                .art { width: var(--art); }
                .words { width: 100%; }
                .title { margin-top: calc(22px + var(--air) / 3); -webkit-line-clamp: 1; }
                .artist { display: block; margin-top: 4px; font-size: 16px; line-height: 1.3; white-space: nowrap; }
                .time { width: max(var(--art), 200px); max-width: 100%; margin: 12px auto 0; line-height: 1.3; }
                .deck { width: max(var(--art), min(280px, 100%)); margin: calc(10px + var(--air) / 3) 0 0; }
            }
            @container (min-height: 480px) { .title { -webkit-line-clamp: 2; } }
        }
        /* ---- The new site design ---- as in radiotedu-altbar.css: rounded, soft shadows, plain signs. The radii are the site's own. */
        .is-round { --ink: var(--surface-player, #121218); --r: var(--radius-lg, 18px); --r2: var(--radius-btn, 9px); }
        .is-round :is(.tool, .key, .pill, .hint, .grip, .list li button, .list img) { border-radius: var(--r2); }
        .is-round .hint { box-shadow: 0 12px 32px rgba(0, 0, 0, .45); }
        .is-round .art, .is-round .art img { border-radius: min(var(--r), 9cqh); } /* a small cover in a low window gets smaller corners */
        .is-round .art { box-shadow: 0 24px 56px rgba(0, 0, 0, .45); }
        .is-round .panel { border-radius: var(--r); box-shadow: 0 12px 32px rgba(0, 0, 0, .45); }
        .is-round :is(.track, .fill) { border-radius: 2px; }
        /* Play, previous and next are plain signs, play a white disc, as in radiotedu-altbar.css. */
        .is-round .main { justify-self: center; justify-content: space-between; gap: 0; width: 100%; max-width: 208px; } /* closer together where the cover is small */
        @container (min-width: 290.02px) { .is-round .deck { grid-template-columns: 44px minmax(0, 1fr) 44px; } }
        .is-round .main .key { width: 50px; border-radius: 99px; }
        .is-round .main .key svg { width: 23px; height: 23px; stroke-linejoin: round; }
        .is-round .play, .is-round .play:hover { --d: 0px; width: 58px; height: 58px; margin-block: -2px; border: 0; border-radius: 50%; box-shadow: none; }
        .is-round .play svg { width: 58px; height: 58px; }
        .is-round .play:is(:hover, :active) { transform: none; }
        /* The signs rest in a light grey; under the mouse, or with their panel open, they grow a little and turn white (as in the bar). */
        .is-round :is(.tool, .key, .play), .is-round :is(.tool, .key, .play):is(:hover, [aria-expanded="true"]) { background: none; color: #b9b9c1; transition: color .18s, transform .18s; }
        .is-round :is(.tool, .key, .play) svg { transition: transform .18s ease-out; }
        .is-round :is(.tool, .key, .play):is(:focus-visible, [aria-expanded="true"]) { color: #fff; }
        .is-round .key[aria-expanded="true"] svg { transform: scale(1.14); }
        @media (hover: hover) {
            .is-round :is(.tool, .key, .play):hover { color: #fff; }
            .is-round :is(.tool, .key, .play):hover svg, .is-round .key:not(:has(svg)):hover { transform: scale(1.14); }
            .is-round .play:hover svg { transform: scale(1.06); }
        }
        .is-round :is(.key, .play):active svg { transform: scale(1); }
        .is-round .slide::-webkit-slider-thumb { width: 14px; height: 14px; margin-top: 1px; border-radius: 50%; }
        .is-round .slide::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; }
        .is-round .slide:is(:hover, :active)::-webkit-slider-thumb { transform: scale(1.15); }
        .is-round .slide:is(:hover, :active)::-moz-range-thumb { transform: scale(1.15); }
        .is-round .list ul { margin-bottom: 8px; padding: 0 8px; }
        .is-round .list li button { padding-left: 14px; }
        .is-round .list li button::before { left: 3px; top: 12px; bottom: 12px; border-radius: 4px; }
        /* The station that is on, as in the bar's list: a dark row, its colour round the logo and in the bars */
        .is-round .list li button { grid-template-columns: 44px minmax(0, 1fr) 20px; }
        .is-round .list li button[aria-current="true"] { background: rgba(255, 255, 255, .09); color: #fff; }
        .is-round .list li button[aria-current="true"] img { box-shadow: 0 0 0 2px var(--stripe); }
        .bars { display: none; align-items: flex-end; justify-content: center; gap: 2px; height: 14px; color: color-mix(in srgb, var(--stripe) 75%, #fff); }
        .is-round .list li button[aria-current="true"] .bars { display: flex; }
        .bars i { width: 3px; height: 100%; border-radius: 2px; background: currentColor; transform-origin: bottom; transform: scaleY(.3); animation: bars .9s ease-in-out infinite alternate; }
        .bars i:nth-child(2) { animation-delay: -.5s; } .bars i:nth-child(3) { animation-delay: -.25s; }
        @keyframes bars { from { transform: scaleY(.25); } to { transform: scaleY(1); } }
        .np:not(.is-live) .bars i { display: none; }
        .np:not(.is-live) .bars::before { content: ""; width: 11px; height: 14px; background: currentColor; clip-path: polygon(0 0, 100% 50%, 0 100%); }
        @media (prefers-reduced-motion: reduce) {
            .np, .np.is-open { transform: none; transition: opacity .2s ease, visibility 0s .2s; }
            .np { opacity: 0; }
            .np.is-open { opacity: 1; transition-delay: 0s; }
            .list, .list[hidden], .views, .divider, .words, .time, .edge, .scroller, .empty, .resync { transition: none !important; }
            .glow, .state, .resync svg, .play svg { animation: none !important; }
            .is-waiting .play svg { opacity: .5; }
            .bars i { animation: none !important; }
            .g1 { transform: translate(-34vw, -30vh); } .g2 { transform: translate(38vw, 10vh); } .g3 { transform: translate(0, 46vh); } .g4 { transform: translate(-44vw, 44vh); }
        }
    `;

    const host = document.createElement('div');
    host.setAttribute('data-rt-nowplaying', '');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
        <style>${CSS}</style>
        <section class="np${isRound ? ' is-round' : ''}" role="dialog" data-view="split">
            <div class="bg" aria-hidden="true">
                <i class="glow g1"></i><i class="glow g2"></i><i class="glow g3"></i><i class="glow g4"></i>
            </div>
            <header class="top">
                <img class="logo" alt="RadioTEDU" hidden>
                <div class="tools">
                    <div class="switch"><button type="button" class="tool choice"></button><button type="button" class="hint"></button></div>
                    <button type="button" class="tool full">${ICONS.full}</button>
                    <button type="button" class="tool close">${ICONS.down}</button>
                </div>
            </header>
            <div class="views">
                <div class="view cover">
                    <div class="sheet">
                        <div class="art"><img alt=""></div>
                        <div class="words">
                            <h2 class="title"></h2>
                            <p class="artist"></p>
                            <div class="time is-off"><span class="now"></span><div class="rail"><div class="track"><div class="fill"></div></div><input class="slide seek" type="range" min="0" max="100" step="0.1" value="0" hidden></div><span class="total"></span></div>
                        </div>
                        <div class="deck">
                            <div class="side vol">
                                <button type="button" class="key vol-key" aria-expanded="false">${ICONS.volume}</button>
                                <div class="vol-pop"><div class="panel"><div class="rail"><div class="track"><div class="fill"></div></div><input class="slide level" type="range" min="0" max="1" step="0.01"></div><output></output></div></div>
                            </div>
                            <div class="main">
                                <button type="button" class="key prev" data-for="station">${ICONS.prev}</button>
                                <button type="button" class="key back" data-for="podcast">−15</button>
                                <button type="button" class="play">${ICONS.play}${ICONS.pause}</button>
                                <button type="button" class="key next" data-for="station">${ICONS.next}</button>
                                <button type="button" class="key ahead" data-for="podcast">+30</button>
                            </div>
                            <div class="side stations">
                                <button type="button" class="key list-key" aria-expanded="false" aria-controls="np-stations">${ICONS.stations}</button>
                                <div class="list panel" id="np-stations" hidden><h2></h2><ul></ul><p hidden></p></div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="view lyrics">
                    <div class="edge"><div class="scroller" tabindex="0" hidden></div></div>
                    <div class="empty"><div class="state"></div><p class="sr" role="status"></p><button type="button" class="pill action" hidden></button></div>
                    <div class="pills"><button type="button" class="pill quick">${ICONS.play}${ICONS.pause}</button><button type="button" class="pill resync" hidden>${ICONS.sync}</button></div>
                    <p class="sr sync-text" role="status"></p>
                </div>
                <div class="divider" role="separator" tabindex="0" aria-valuemin="0" aria-valuemax="100"><span class="grip">${ICONS.grip}</span></div>
            </div>
        </section>`;

    const $ = (selector) => root.querySelector(selector);
    const el = {
        logo: $('.logo'), np: $('.np'), full: $('.full'), close: $('.close'),
        views: $('.views'), divider: $('.divider'), art: $('.art img'), words: $('.words'), title: $('.title'), artist: $('.artist'), time: $('.time'), now: $('.now'), total: $('.total'), fill: $('.fill'),
        choice: $('.choice'), hint: $('.hint'), deck: $('.deck'), seek: $('.seek'), quick: $('.quick'), play: $('.play'), vol: $('.vol'), volKey: $('.vol-key'), level: $('.level'), volFill: $('.vol .fill'), volText: $('.vol output'),
        stations: $('.stations'), listKey: $('.list-key'), list: $('.list'), rows: $('.list ul'), note: $('.list p'),
        lyricsView: $('.lyrics'), sheet: $('.sheet'), scroller: $('.scroller'), empty: $('.empty'), state: $('.state'), stateText: $('.sr'), action: $('.action'), resync: $('.resync'), tools: $('.tools'), pills: $('.pills'), syncText: $('.sync-text'),
    };

    // Page-level rules: only the few things outside the shadow root that must react to the open view.
    const pageStyle = document.createElement('style');
    pageStyle.textContent = `
        @property --np-split { syntax: '<number>'; inherits: true; initial-value: 50; }
        /* Hiding the page's scrollbar must not shift anything: its width is given back to the page and the bar. */
        html.rt-np-open { overflow: hidden; }
        .rt-np-open body { padding-right: var(--rt-np-gap, 0px); }
        .rt-np-open .rt-player { border-right: var(--rt-np-gap, 0px) solid transparent; }
        .rt-np-open .rt-player { will-change: transform, opacity; } /* stays painted while it waits below the screen */
        .rt-np-bar-away .rt-player { transform: translateY(calc(100% + 16px)); }
        @media (prefers-reduced-motion: reduce) { .rt-np-open .rt-player { transition: none; } }
        .rt-np-open .rt-player__lyrics { display: none !important; }
        .rt-np-open :is([id^="rt-winter-"], [class^="rt-winter-"]) { visibility: hidden !important; }
        .rt-player__art { cursor: pointer; }
        .rt-np-launch svg { width: 20px; height: 20px; fill: none; }
        @media (max-width: 820px) { .rt-np-launch { display: none !important; } }
    `;

    // ---- State ----

    let isOpen = false;
    let split = 50;         // the cover's share of the space: 0 = lyrics only, 100 = cover only
    let view = 'split';     // 'cover' | 'split' | 'lyrics', follows from split
    let bar = readBar();
    let songKey = null;     // station + title + artist currently shown
    let retryTimer = null;
    let retries = 0;
    let songRequest = null; // AbortController for that song's requests
    let clock = null;       // { base: seconds into the song, at: performance.now() }
    let song = { status: 'idle', lines: [], synced: false, duration: 0 };
    let lyricsAllowed = null; // whether the current station can have lyrics; null = decide afresh
    let following = true;
    let activeLine = -1;
    let drawn = null;       // the song whose lines are on screen: during a change of song that is still the one before
    let timer = null;
    let returnFocus = null;
    let slideTimer = null;
    let settled = Promise.resolve(); // resolves when the opening slide has finished

    // Seconds into the song for what is coming out of the speakers right now. Below zero: the listener still hears the song before.
    // A paused station goes on (see radiotedu-altbar.js). While stalled it stands still by itself, as the lag then grows as fast as the clock.
    const position = () => {
        const lag = listenerLag();
        if (!clock || lag === null) return null;
        return clock.base + (performance.now() - clock.at) / 1000 - lag;
    };

    // The server takes the moment it first saw a song for its start. If nobody was listening before us, that moment is
    // just when we tuned in, halfway through the song. Such a start is worth nothing: better no highlighted line than a wrong one.
    let tuned = window.RadioTEDUSong?.soFar?.().tuned || { id: null, at: 0, titles: [] };
    const watchStation = () => {
        const now = readBar();
        if (now.stationId !== tuned.id) tuned = { id: now.stationId, at: performance.now(), titles: [] };
        if (now.title && tuned.titles.length < 3 && !tuned.titles.includes(now.title)) tuned.titles.push(now.title);
    };
    // titles[0] is the station's own name, shown until the first song is known
    const usableClock = (live) => {
        if (typeof live.known === 'boolean') return live.known ? live.clock : null; // the server can tell
        const first = tuned.titles.indexOf(live.track);
        const unsure = live.clock && first >= 0 && first <= 1 && live.clock.base <= (live.clock.at - tuned.at) / 1000 + 2;
        return unsure ? null : live.clock;
    };

    const formatTime = (seconds) => {
        const two = (n) => String(Math.floor(n)).padStart(2, '0');
        return seconds < 3600 ? `${Math.floor(seconds / 60)}:${two(seconds % 60)}` : `${Math.floor(seconds / 3600)}:${two((seconds % 3600) / 60)}:${two(seconds % 60)}`;
    };

    // ---- Rendering ----

    // Icons on a bright accent (Energize lime) must be dark to stay visible. In the new design the site does so from its amber on.
    const inkOn = (color) => {
        const [red, green, blue] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
        return red * 0.299 + green * 0.587 + blue * 0.114 > (isRound ? 110 : 170) ? '#111113' : '#fff';
    };
    const setStationColors = (stationId) => {
        const colors = STATION_COLORS[stationId] || STATION_COLORS['radiotedu-main'];
        const accent = colors[4];
        host.style.setProperty('--accent', accent);
        host.style.setProperty('--on-accent', inkOn(accent));
    };

    // Each station has a logo of its own, made from the station logo set (for dark ground, as the view is dark in both themes).
    // Podcasts and stations without one get the site's own white logo, from the page it is already on.
    const LOGOS = {
        'radiotedu-main': 'RadioTEDU Select', 'radiotedu-classic': 'RadioTEDU Classic', 'radiotedu-jazz': 'RadioTEDU Jazz', 'radiotedu-lofi': 'RadioTEDU Lo-Fi', 'radiotedu-rock': 'RadioTEDU Rock',
        'radiotedu-spark': 'RadioTEDU Energize', 'radiotedu-ai-en': 'RadioTEDU AI English', 'radiotedu-ai-fr': 'RadioTEDU AI Français', 'radiotedu-maincharacter': 'RadioTEDU Main Character',
    };
    let logoWanted = null;
    const showLogo = () => {
        const id = bar.kind ? bar.stationId : 'radiotedu-main'; // nothing chosen yet: what the play button starts
        const name = SCRIPT && bar.kind !== 'podcast' && Object.hasOwn(LOGOS, id) ? LOGOS[id] : '';
        const plain = document.querySelector('img[src*="radiotedu-logo-white"]')?.src || '';
        const src = name ? new URL(`logo/${id}.webp${new URL(SCRIPT).search}`, SCRIPT).href : plain;
        if (src === logoWanted) return;
        logoWanted = src;
        const put = (url, isOwn) => {
            if (!url) { el.logo.hidden = true; return; }
            const next = new Image();
            next.onload = () => {
                if (logoWanted !== src) return; // another station by now
                el.logo.src = url;
                el.logo.alt = isOwn ? name : 'RadioTEDU';
                el.logo.classList.toggle('is-own', isOwn);
                el.logo.hidden = false;
            };
            next.onerror = () => { if (logoWanted === src) put(isOwn ? plain : '', false); }; // no broken picture
            next.src = url;
        };
        put(src, !!name);
    };

    // The backdrop takes the colours of the cover. The station's own stand in until there is one to read; from one song to the next the old colours wait for the new.
    let painted = { stationId: null, src: null };
    const paintBackdrop = async () => {
        const { stationId, artwork: src } = bar;
        if (painted.stationId === stationId && painted.src === src) return;
        const paint = (colors) => colors.forEach((color, i) => host.style.setProperty(`--k${i + 1}`, color));
        const own = (STATION_COLORS[stationId] || STATION_COLORS['radiotedu-main']).slice(0, 4);
        if (painted.stationId !== stationId) paint(own);
        painted = { stationId, src };
        const logo = bar.kind === 'station' && src.startsWith(`${location.origin}/`); // the station's own picture, not a song's cover
        const [first, second] = (src && !logo && await window.RadioTEDUSong?.coverColors?.(src)) || [];
        if (painted.stationId !== stationId || painted.src !== src) return; // another song by now
        const glow = (lightness, { chroma, hue }, turn = 0) => `${lightness} ${chroma.toFixed(3)} ${((hue + turn + 360) % 360).toFixed(1)}`;
        paint(first ? [glow('.48', first), glow('.42', second), glow('.38', first, 18), glow('.48', second, -12)] : own);
    };

    const isStill = () => !el.np.classList.contains('is-settled') || reducedMotion.matches; // closed, sliding or asked to be calm: change at once

    // The new cover comes up through the old one. Nothing happens before it has arrived, so there is never an empty frame.
    const swapCover = (src) => {
        el.art.dataset.src = src;
        const show = (next) => {
            if (el.art.dataset.src !== src) return; // yet another song by now
            const box = el.art.parentNode;
            if (!isStill() && !el.art.hidden && el.art.getAttribute('src')) {
                const old = el.art.cloneNode();
                old.className = 'old';
                old.removeAttribute('data-src');
                box.querySelectorAll('.old').forEach((node, i, all) => { if (i < all.length - 1) node.remove(); }); // skipping quickly must not pile them up
                box.append(old);
                const go = () => { old.animate({ opacity: [1, 0] }, { duration: 400, easing: 'ease', fill: 'forwards' }).onfinish = () => old.remove(); };
                el.art.hidden = !next;
                if (next) { el.art.src = next; el.art.decode().then(go, go); } else go();
                return;
            }
            el.art.hidden = !next;
            if (next) el.art.src = next;
        };
        if (!src) { show(''); return; }
        const large = largeArtwork(src);
        const upgrade = () => {
            if (large === src) return;
            const preload = new Image();
            preload.onload = () => settled.then(() => { if (el.art.dataset.src === src) el.art.src = large; });
            preload.src = large;
        };
        if (isStill()) { show(src); upgrade(); return; }
        const first = new Image();
        first.onload = first.onerror = () => { show(src); upgrade(); };
        first.src = src;
    };

    let wordsTimer = null;
    let nextWords = ''; // already fading towards these: the bar reports several times a second, and starting over each time would never get there
    const setWords = (title, artist) => {
        const key = `${title}\n${artist}`;
        if (nextWords === key && !isStill()) return;
        clearTimeout(wordsTimer);
        nextWords = '';
        const { words } = el;
        const write = () => {
            nextWords = '';
            const before = el.art.getBoundingClientRect().top;
            el.title.textContent = title;
            el.artist.textContent = artist;
            words.classList.remove('is-out');
            // A title of two lines pushes the cover up: let it glide there.
            el.sheet.getAnimations().forEach((animation) => animation.cancel());
            const jump = before - el.art.getBoundingClientRect().top;
            if (!isStill() && Math.abs(jump) > 0.5) el.sheet.animate([{ transform: `translateY(${jump}px)` }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.32, .72, 0, 1)' });
        };
        if (el.title.textContent === title && el.artist.textContent === artist) { words.classList.remove('is-out'); return; }
        if (isStill()) { write(); return; }
        words.classList.add('is-out');
        nextWords = key;
        wordsTimer = setTimeout(write, FADE_MS);
    };

    const renderBar = () => {
        el.np.classList.toggle('is-podcast', bar.kind === 'podcast');
        el.seek.hidden = bar.kind !== 'podcast';
        nameButtons();
        markCurrent();
        setStationColors(bar.stationId); showLogo();
        paintBackdrop();
        const words = [bar.title, bar.subtitle];
        setWords(...(bar.kind === 'podcast' ? words : window.RadioTEDUSong?.twoLines?.(...words, bar.stationId) ?? words));
        if (el.art.dataset.src !== bar.artwork) swapCover(bar.artwork);
    };

    // The altbar's time line makes way for the one in here. Not a CSS transition either (see slideBar).
    const fadeLine = (away) => {
        const line = document.querySelector('.rt-ab-progress');
        const from = line && getComputedStyle(line).opacity;
        document.documentElement.classList.toggle('rt-np-on', away);
        if (!line || reducedMotion.matches) return;
        line.getAnimations().forEach((animation) => animation.cancel());
        line.animate({ opacity: [from, away ? 0 : 1] }, { duration: 500, easing: 'ease' });
    };

    // The lyrics side: open while there is, or may be, something to read; without lyrics it closes and the cover has the screen.
    let shut = false;
    let kept = 50; // where the listener had the line before it closed
    let shiftTimer = null;
    const shutLyrics = (next) => {
        if (shut === next) return 0;
        shut = next;
        el.np.classList.toggle('is-cover-only', shut);
        const moving = !isStill();
        clearTimeout(shiftTimer);
        el.np.classList.toggle('is-shifting', moving);
        if (moving) shiftTimer = setTimeout(() => el.np.classList.remove('is-shifting'), SPLIT_MS + 50);
        if (shut) kept = split;
        setSplit(shut ? 100 : kept);
        return moving ? SPLIT_MS : 0;
    };

    // Old lines fade out, new ones fade in. When the side has to open first, they wait for that: lines re-wrapping on the way are no sight.
    let fadeTimer = null;
    let idleSince = 0; // no song known: waits a little for one, then the side closes too
    const renderLyrics = () => {
        clearTimeout(fadeTimer);
        const { status } = song;
        let wait = 0;
        if (status === 'idle') idleSince ||= performance.now(); else if (status !== 'loading') idleSince = 0;
        if (status === 'none' || (idleSince && performance.now() - idleSince > 7000)) shutLyrics(true);
        else if (status === 'ready' && lyricsAllowed) wait = shutLyrics(false);
        const draw = () => { drawLyrics(); el.lyricsView.classList.remove('is-out'); };
        if (isStill()) { draw(); return; }
        el.lyricsView.classList.add('is-out');
        fadeTimer = setTimeout(draw, Math.max(wait, FADE_MS));
    };

    const drawLyrics = () => {
        const l = L();
        const ready = song.status === 'ready';
        drawn = song;
        el.scroller.hidden = !ready;
        el.empty.hidden = ready;
        el.resync.hidden = !(ready && song.synced);
        showSync('idle');
        el.action.hidden = true;
        activeLine = -1;
        following = true;
        if (!ready) {
            const { status } = song;
            const failed = status === 'error';
            el.empty.dataset.status = status;
            el.state.innerHTML = status === 'none' ? '' : failed ? ICONS.offline : ICONS.lyrics;
            el.stateText.textContent = { loading: l.loading, error: l.error, idle: l.noTrack }[status] || '';
            el.action.hidden = !failed;
            if (!failed) return;
            el.action.innerHTML = ICONS.retry;
            el.action.title = l.retry;
            el.action.setAttribute('aria-label', l.retry);
            return;
        }
        const lines = song.lines.map((line, index) => {
            const node = document.createElement('p');
            node.className = 'line';
            node.dataset.index = index;
            node.textContent = line.text || '♪';
            return node;
        });
        const source = document.createElement('a');
        source.className = 'source';
        source.href = 'https://lrclib.net';
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        source.textContent = 'LRCLIB';
        el.scroller.classList.toggle('is-synced', song.synced);
        el.scroller.replaceChildren(...lines, source);
        el.scroller.scrollTop = 0;
        tick(true);
    };

    const scrollToLine = (index, smooth) => {
        const node = el.scroller.querySelector(`[data-index="${index}"]`);
        if (!node) return;
        const top = node.offsetTop - (el.scroller.clientHeight - player.offsetHeight) * 0.36 + node.offsetHeight / 2;
        el.scroller.scrollTo({ top, behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant' });
    };

    // The line below the song. A station often cannot tell when the song began (see usableClock): then the line stays empty
    // and says "Live" with the song's length, as a gap in its place looks broken and a made-up time would be wrong.
    const showTime = (pos, known) => {
        let now = song.duration && (known || pos < 0) && pos !== null ? Math.min(Math.max(0, pos), song.duration) : null; // below zero: the song before is still being heard
        let total = song.duration;
        if (now === null && song.status !== 'loading') { // stations without lyrics have no clock here, but the bar's
            const own = window.RadioTEDUSong?.getTime({ kind: bar.kind, stationId: bar.stationId, title: bar.title, stationName: tuned.titles[0] });
            total ||= own?.total || 0;
            if (total && own?.now != null) now = Math.min(own.now, total);
        }
        const wasLive = el.time.classList.contains('is-live');
        const live = now === null && bar.kind === 'station' && (song.status !== 'loading' || wasLive);
        el.time.classList.toggle('is-live', live);
        el.time.classList.toggle('is-off', now === null && !live);
        if (now === null && !live) return;
        const texts = [live ? L().live : formatTime(now), total ? formatTime(total) : ''];
        [el.now, el.total].forEach((node, i) => { if (node.textContent !== texts[i]) node.textContent = texts[i]; });
        el.fill.style.transform = `scaleX(${live ? 0 : now / total})`;
    };

    function tick(jump = false) {
        showPlaying();
        if (bar.kind === 'podcast') { el.time.classList.remove('is-live'); showPodcast(); return; }
        const pos = position();
        // Past the end by a margin means the clock belongs to something else (jingle, wrong start): stop pretending.
        const known = pos !== null && pos >= 0 && (!song.duration || pos < song.duration + 15);

        showTime(pos, known);

        if (view === 'cover' || song.status !== 'ready' || !song.synced || drawn !== song) return;
        let index = -1;
        if (known) while (index + 1 < song.lines.length && song.lines[index + 1].time <= pos + 0.2) index += 1;
        el.resync.classList.toggle('is-away', !following && index >= 0);
        if (index === activeLine && !jump) return;
        const smooth = activeLine >= 0 && !jump;
        activeLine = index;
        el.scroller.querySelector('.is-now')?.classList.remove('is-now');
        if (index < 0) return;
        el.scroller.querySelector(`[data-index="${index}"]`).classList.add('is-now');
        if (following) scrollToLine(index, smooth);
    }

    // ---- Song loading (only while the view is open) ----

    // ---- Watching for the next song ----
    // The server knows a song's start only as well as somebody was asking when it began (see live-clock.php). The theme asks every
    // five seconds, and not at all in a background tab. So close to the expected end we ask more often; the answer itself is not needed.
    // Only for listeners who have used the lyrics before, and never for stations without lyrics.
    const WATCH_MS = 2500;
    const STALE_MS = 60000;
    const stuck = new Set(); // stations whose quick answer does not get renewed
    const usesLyrics = () => { try { return localStorage.getItem('rt_np_lyrics') === '1'; } catch { return isOpen; } };
    let endsAt = null;      // performance.now() at which the broadcast should reach the next song
    let titleSince = performance.now();
    let watchedTitle = '';
    let watchCount = 0;
    const noteTitle = (title) => {
        if (title === watchedTitle) return false;
        watchedTitle = title;
        titleSince = performance.now();
        endsAt = null;
        return true;
    };
    const expectEnd = (live, result) => { endsAt = live?.clock && result?.duration && usableClock(live) ? live.clock.at + (result.duration - live.clock.base) * 1000 : null; };
    const scout = async (now) => { // the view is closed: learn the length of the new song (and have its lyrics ready)
        try {
            const { signal } = new AbortController();
            const live = await fetchLive(now.stationId, signal);
            if (!live.track || live.track !== now.title) return;
            const result = await findLyrics(live.track, live.artist, signal);
            if (watchedTitle === now.title) expectEnd(live, result);
        } catch { /* the fixed times below do as well */ }
    };
    const watch = () => {
        const now = readBar();
        if (now.kind !== 'station' || !now.stationId || !canHaveLyrics(now) || !(isPlaying() || isOpen) || !usesLyrics()) return;
        const time = performance.now();
        if (noteTitle(now.title) && !isOpen && now.title !== tuned.titles[0]) scout(now);
        watchCount += 1;
        const age = (time - titleSince) / 1000;
        const soon = endsAt ? time > endsAt - 25000 && time < endsAt + 30000 : age < 25 || (age > 150 && age < 420); // just after a change it may be a jingle, with the song still to come
        if (!soon && !(document.hidden && watchCount % 2 === 0)) return;
        if (time < quietUntil || (stuck.has(now.stationId) && watchCount % 2)) return; // the theme's own answer is renewed every five seconds only
        const base = restBase();
        if (base.origin !== location.origin) return;
        const ask = async (kind) => {
            const { ok, date, body } = await getJson(new URL(`stations/${encodeURIComponent(now.stationId)}/live?${kind}=1`, base), new AbortController().signal, 8000);
            const seen = Date.parse((body && 'data' in body ? body.data : body)?.checked_at);
            return ok && !(date - seen > STALE_MS);
        };
        // "clock" is the lighter question with the fresher answer, but on the site its cached answer has been seen stuck for months: then nobody
        // looks for the next song at all. An old answer sends us to the theme's own question from then on.
        (stuck.has(now.stationId) ? ask('player') : ask('clock').then((fresh) => { if (!fresh) { stuck.add(now.stationId); return ask('player'); } return true; })).catch(() => {});
    };
    setInterval(watch, WATCH_MS);

    // Failed or not on air yet: try again by itself, less and less often.
    const retryLater = () => {
        clearTimeout(retryTimer);
        if (!isOpen || retries >= 6) return;
        retries += 1;
        retryTimer = setTimeout(loadSong, Math.min(30000, 3000 * 2 ** (retries - 1)));
    };

    const loadSong = async () => {
        clearTimeout(retryTimer);
        songRequest?.abort();
        const request = songRequest = new AbortController();
        const { kind, stationId, title, subtitle } = bar;
        const key = songKey;
        clock = null;
        song = { status: 'idle', lines: [], synced: false, duration: 0 };

        if (kind !== 'station' || !stationId || !lyricsAllowed) { renderLyrics(); return; }
        song.status = 'loading';
        renderLyrics();
        let next, again = false;
        try {
            // Without the station's answer the bar still knows the song: its lyrics can be read, only not followed.
            const live = await fetchLive(stationId, request.signal).catch(() => null);
            if (request.signal.aborted) return;
            again = !live?.track;
            const track = live?.track || (title === tuned.titles[0] ? '' : title);
            if (!track || track !== title) {
                next = { status: live ? 'idle' : 'error' }; // the bar has not caught up, or there is no song
                again = true;
            } else {
                clock = live?.track ? usableClock(live) : null;
                const result = await findLyrics(track, live?.track ? live.artist : subtitle, request.signal);
                if (live?.track) { noteTitle(title); expectEnd(live, result); }
                next = { ...result, status: result?.lines.length ? 'ready' : 'none' };
            }
        } catch {
            next = { status: 'error' };
            again = true;
        }
        await settled; // new lines would make the slide stutter
        if (request.signal.aborted) return;
        song = { lines: [], synced: false, duration: 0, ...next };
        renderLyrics();
        tick(true);
        if (!again) return;
        if (song.status === 'ready') refreshClock(request); else retryLater();
    };

    // The lyrics are there but the station did not answer: fetch only the clock, without redrawing anything.
    const refreshClock = async (request) => {
        for (const wait of [3000, 6000, 12000, 24000]) {
            await new Promise((resolve) => { setTimeout(resolve, wait); });
            if (request.signal.aborted || clock) return;
            const live = await fetchLive(bar.stationId, request.signal).catch(() => null);
            if (request.signal.aborted || clock) return;
            if (live && live.track === bar.title) { clock = usableClock(live); tick(true); return; }
        }
    };

    // Twice a minute the station is asked again where the song is, so that a wrong start does not last until the next song.
    // Nothing is redrawn: only the line being sung may change. Not with the lyrics out of sight, nor when the site is busy.
    const KEEP_MS = 30000;
    const keepClock = async () => {
        const request = songRequest;
        if (!isOpen || document.hidden || view === 'cover' || song.status !== 'ready' || !song.synced || performance.now() < quietUntil) return;
        try {
            const live = await fetchLive(bar.stationId, request.signal);
            if (request.signal.aborted || live.track !== bar.title) return;
            const fresh = usableClock(live);
            if (!fresh) return;
            const start = ({ base, at }) => base - at / 1000;
            if (clock && Math.abs(start(fresh) - start(clock)) < 0.25) return; // the same, but for the rounding
            clock = fresh;
            tick();
        } catch { /* the old clock keeps running */ }
    };
    setInterval(keepClock, KEEP_MS);

    // ---- Sync button ----

    let syncTimer = null;
    const showSync = (state) => {
        const l = L();
        clearTimeout(syncTimer);
        el.resync.setAttribute('aria-busy', String(state === 'busy'));
        el.resync.innerHTML = { done: ICONS.done, failed: ICONS.offline }[state] || ICONS.sync;
        el.syncText.textContent = { done: l.synced, failed: l.syncFailed }[state] || '';
        if (state === 'done' || state === 'failed') syncTimer = setTimeout(showSync, 1400, 'idle');
    };

    // Asks the station again where the song is and brings the sung line back into view.
    // The timing is the station's alone: the lines themselves cannot be tapped to change it.
    const syncLyrics = async () => {
        const request = songRequest;
        if (!request || el.resync.getAttribute('aria-busy') === 'true') return;
        const { stationId, title } = bar;
        following = true;
        tick(true);
        showSync('busy');
        let state = 'failed';
        try {
            let live = await fetchLive(stationId, request.signal);
            for (let i = 0; i < 2 && !live.track; i += 1) { // an empty answer now and then is normal
                await new Promise((resolve) => { setTimeout(resolve, 2500); });
                live = await fetchLive(stationId, request.signal);
            }
            const fresh = live.track === title ? usableClock(live) : null;
            if (fresh) clock = fresh;
            if (live.track === title && clock) state = 'done';
        } catch { /* the old clock keeps running */ }
        if (request.signal.aborted) return; // another song took over and has already reset the button
        showSync(state);
        tick(true);
    };

    // Now and then the station answers without a song for a moment and the bar falls back to the station's name.
    // The song that is playing stays up for that long instead of vanishing and coming back.
    const HOLD_MS = 30000;
    let blankSince = 0;
    const update = () => {
        const now = readBar();
        const blank = now.stationId === bar.stationId && now.title !== bar.title && now.title === tuned.titles[0] && (song.status === 'ready' || song.status === 'none');
        if (!blank) blankSince = 0;
        else if (!blankSince) { blankSince = performance.now(); setTimeout(() => { if (isOpen) update(); }, HOLD_MS + 100); return; }
        else if (performance.now() - blankSince < HOLD_MS) return;
        bar = now;
        renderBar();
        const allowed = canHaveLyrics(bar);
        if (allowed !== lyricsAllowed) {
            lyricsAllowed = allowed;
            if (!allowed) shutLyrics(true); // opening it again is for the lyrics themselves to do
        }
        const key = [bar.kind, bar.stationId, bar.title, bar.subtitle].join('\n');
        if (key === songKey) return;
        songKey = key;
        retries = 0;
        loadSong();
    };

    let queued = false;
    const observer = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        setTimeout(() => { queued = false; if (isOpen) update(); }, 60);
    });

    // ---- Open / close / switch ----

    const middle = () => (stacked.matches ? 57 : 50); // on phones the cover, with its song below it, needs a little more than half
    const setSplit = (value) => {
        split = Math.min(100, Math.max(0, value));
        const before = view;
        view = split === 0 ? 'lyrics' : split === 100 ? 'cover' : 'split';
        el.np.dataset.view = view;
        el.views.style.setProperty('--np-split', split.toFixed(2));
        el.divider.setAttribute('aria-valuenow', String(Math.round(split)));
        el.divider.setAttribute('aria-orientation', stacked.matches ? 'horizontal' : 'vertical');
        if (before === 'cover' && view !== 'cover') { following = true; tick(true); }
    };
    const setView = (next) => setSplit({ cover: 100, split: middle(), lyrics: 0 }[next]);

    const hasMouse = matchMedia('(hover: hover) and (pointer: fine)');
    // Buttons below the cover, or the bar that comes with the mouse: the listener's choice, remembered. Without a mouse it is always the buttons.
    let likesBar = false;
    try { likesBar = localStorage.getItem('rt_np_bar') === '1'; } catch { /* storage may be off */ }
    const withBar = () => !deck || (likesBar && hasMouse.matches);
    const barHeight = () => (withBar() ? player.offsetHeight : 0); // what it takes away from the view
    const measureBar = () => {
        host.style.setProperty('--bar', `${barHeight()}px`);
        host.style.setProperty('--room', `${player.offsetHeight}px`);
    };
    const covered = () => document.querySelectorAll('.rt-header, .rt-nav, main, .rt-footer');

    const relabel = () => {
        const l = L();
        el.np.setAttribute('aria-label', l.region);
        el.divider.setAttribute('aria-label', l.divider);
        el.scroller.setAttribute('aria-label', l.lyrics);
        const name = (node, text) => { if (node) { node.setAttribute('aria-label', text); node.title = text; } };
        name(el.close, l.close);
        name(el.resync, l.sync);
        el.hint.textContent = l.hint;
        name(el.choice, withBar() ? l.useDeck : l.useBar);
        name(el.full, document.fullscreenElement ? l.exitFullscreen : l.fullscreen);
        name(launcher, isOpen ? l.close : l.open);
        nameButtons();
    };

    const lockPage = () => {
        const page = document.documentElement;
        if (page.classList.contains('rt-np-open')) return; // reopened while still closing
        const width = () => page.getBoundingClientRect().width;
        const before = width();
        page.classList.add('rt-np-open');
        restWinter(true);
        page.style.setProperty('--rt-np-gap', `${Math.max(0, width() - before)}px`); // the scrollbar's exact width: a rounded one moves the bar a hair
        covered().forEach((node) => { node.inert = true; });
    };
    const unlockPage = () => {
        document.documentElement.classList.remove('rt-np-open');
        restWinter(false);
        document.documentElement.style.removeProperty('--rt-np-gap');
        covered().forEach((node) => { node.inert = false; });
    };

    // The site's snow and fairy lights are out of sight behind this view, yet they are drawn anew for every frame. On a laptop's own
    // graphics that alone fills the whole frame time, and everything in here stutters. A canvas without a size costs nothing to draw on:
    // they get theirs back on closing. Nothing else about them is touched, so the snowmen are still there.
    const winterSizes = new Map();
    const restWinter = (rest) => {
        if (rest) {
            document.querySelectorAll('canvas[class^="rt-winter-"], [class^="rt-winter-"] canvas').forEach((canvas) => {
                if (!canvas.width || !canvas.height) return;
                winterSizes.set(canvas, [canvas.width, canvas.height]);
                canvas.width = 0;
                canvas.height = 0;
            });
            return;
        }
        winterSizes.forEach(([width, height], canvas) => {
            if (!canvas.width) canvas.width = width;
            if (!canvas.height) canvas.height = height;
        });
        winterSizes.clear();
    };
    // The snow sizes its canvases anew a moment after the window has changed.
    let winterTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(winterTimer);
        if (isOpen) winterTimer = setTimeout(() => { if (document.documentElement.classList.contains('rt-np-open')) restWinter(true); }, 300);
    });

    // Not a CSS transition: the site's theme switch turns those off across the page at times.
    let barSlide = null;
    let barAway = false;
    // The cover side takes its new shape at once and is moved there from the old one with transforms alone: sizing it anew
    // for every frame stutters, and the letters tremble.
    let gliding = false;
    // The buttons do not travel: they go out where they are, and come on in their new place once the cover has all but arrived.
    const fadeDeck = (out, was, seen) => {
        const { deck: node } = el;
        node.getAnimations().forEach((animation) => animation.cancel());
        node.style.width = '';
        if (!out) {
            node.animate({ opacity: [0, 1] }, { duration: 240, delay: 200, easing: 'ease-out', fill: 'backwards' });
            return;
        }
        node.style.width = `${was.width}px`; // the row keeps its old width too, or the outer buttons would twitch
        const now = node.getBoundingClientRect();
        const stay = `translate(${was.left - now.left}px, ${was.top - now.top}px)`;
        node.animate([{ opacity: seen, transform: stay, visibility: 'visible' }, { opacity: 0, transform: stay, visibility: 'visible' }], { duration: 140, easing: 'ease-out' })
            .onfinish = () => { node.style.width = ''; };
    };
    const glide = (change) => {
        if (gliding || isStill() || drag || view === 'lyrics') { change(); return; }
        gliding = true;
        const parts = [el.art.parentNode, el.title, el.artist, el.now, el.time.querySelector('.rail'), el.total];
        const boxes = () => parts.map((node) => node.getBoundingClientRect());
        const before = boxes();
        const hadDeck = !el.np.classList.contains('with-bar');
        const deckBox = el.deck?.getBoundingClientRect();
        const deckSeen = el.deck && getComputedStyle(el.deck).opacity;
        change();
        el.sheet.getAnimations().forEach((animation) => animation.cancel());
        parts.forEach((node) => node.getAnimations().forEach((animation) => { if (animation.id === 'glide') animation.cancel(); }));
        const after = boxes();
        parts.forEach((node, i) => {
            const [a, b] = [before[i], after[i]];
            if (!a.width || !b.width) return;
            if (['left', 'top', 'width', 'height'].every((side) => Math.abs(a[side] - b[side]) < 0.5)) return;
            const sized = node === parts[0] || node === parts[4]; // the others hold letters: moved, never stretched
            const from = `translate(${a.left - b.left}px, ${a.top - b.top}px)${sized ? ` scale(${a.width / b.width}, ${a.height / b.height})` : ''}`;
            node.animate([{ transformOrigin: '0 0', transform: from }, { transformOrigin: '0 0', transform: 'none' }], { id: 'glide', duration: BAR_MS, easing: BAR_EASE });
        });
        if (el.deck && hadDeck === el.np.classList.contains('with-bar')) fadeDeck(hadDeck, deckBox, deckSeen);
        gliding = false;
    };
    const slideBar = (away) => {
        player.inert = away && !withBar(); // a bar that comes back by itself can also be reached with the Tab key
        // Every move of the mouse comes through here: only a real change may start the glide. Not while closing: nothing else moves then.
        const wide = away && withBar();
        if (isOpen && el.np.classList.contains('is-bar-away') !== wide) glide(() => el.np.classList.toggle('is-bar-away', wide));
        if (away === barAway) return;
        barAway = away;
        const { transform, opacity } = getComputedStyle(player);
        const halfway = barSlide?.playState === 'running';
        const below = { transform: `translateY(${BAR_WAY}px)`, opacity: 0 };
        const there = { transform: 'translateY(0)', opacity: 1 };
        const from = halfway ? { transform, opacity } : away ? there : below;
        // Fully there for the half of the way that is next to its place: a rise that is seen, not a bar that is suddenly there.
        const between = { offset: 0.5, opacity: away ? from.opacity : 1 };
        barSlide?.cancel();
        document.documentElement.classList.toggle('rt-np-bar-away', away);
        if (reducedMotion.matches) return;
        barSlide = player.animate([{ ...from, easing: BAR_EASE }, between, away ? below : there], { duration: BAR_MS });
    };

    let idleTimer = null;
    let mouseAt = '';
    const barInUse = () => drag || player.matches(':focus-within:has(:focus-visible)')
        || [...player.querySelectorAll('[aria-expanded="true"]')].some((node) => node !== launcher); // an open menu
    const hideBar = () => {
        if (!isOpen || !hasMouse.matches) return;
        if (barInUse()) { idleTimer = setTimeout(hideBar, IDLE_MS); return; }
        slideBar(true);
    };
    const showBar = () => {
        clearTimeout(idleTimer);
        slideBar(isOpen && !withBar());
        if (isOpen && withBar()) idleTimer = setTimeout(hideBar, IDLE_MS);
    };
    const wake = (event) => {
        if (!isOpen || !withBar()) return;
        if (event.type === 'pointermove') {
            // Browsers also report a "move" when something slides under a mouse that is standing still.
            const at = `${event.screenX},${event.screenY}`;
            if (at === mouseAt) return;
            mouseAt = at;
        }
        showBar();
    };
    ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin'].forEach((type) => addEventListener(type, wake, { capture: true, passive: true }));

    const applyChoice = () => {
        // Where there are two looks to switch between, the sync button sits at the top: the same place in both. On a phone it stays by the lyrics, near the thumb.
        const home = hasMouse.matches ? el.tools : el.pills;
        if (el.resync.parentNode !== home) home[hasMouse.matches ? 'prepend' : 'append'](el.resync);
        el.choice.hidden = !deck || !hasMouse.matches;
        el.np.classList.toggle('has-choice', !el.choice.hidden);
        if (el.choice.hidden) hideHint();
        el.choice.innerHTML = withBar() ? ICONS.toDeck : ICONS.toBar;
        openList(false);
        showVolume(false);
        glide(() => {
            el.np.classList.toggle('with-bar', withBar());
            measureBar();
            if (isOpen) showBar();
        });
        relabel();
    };
    // The bubble that points the switch out: on the first few openings, and never again once the listener has switched.
    const HINT_TIMES = 3, HINT_AFTER_MS = 1500, HINT_MS = 7000;
    let hintTimer = null;
    const hideHint = () => { clearTimeout(hintTimer); el.hint.classList.remove('is-on'); };
    const showHint = () => {
        clearTimeout(hintTimer);
        if (el.choice.hidden) return;
        let shown = HINT_TIMES; // where nothing can be remembered it would come up every time: better not at all
        try { if (localStorage.getItem('rt_np_bar') === null) shown = Number(localStorage.getItem('rt_np_hint')) || 0; } catch { /* storage may be off */ }
        if (shown >= HINT_TIMES) return;
        hintTimer = setTimeout(() => {
            try { localStorage.setItem('rt_np_hint', String(shown + 1)); } catch { return; }
            el.hint.classList.add('is-on');
            hintTimer = setTimeout(hideHint, HINT_MS);
        }, HINT_AFTER_MS);
    };

    // The cover and the words glide to their new places; the buttons fade in.
    const choose = () => {
        hideHint();
        likesBar = !likesBar;
        try { localStorage.setItem('rt_np_bar', likesBar ? '1' : '0'); } catch { /* storage may be off */ }
        applyChoice();
    };
    hasMouse.addEventListener('change', applyChoice); // a tablet put on or taken off its keyboard

    const afterSlide = (ms, done) => {
        clearTimeout(slideTimer);
        slideTimer = setTimeout(done, reducedMotion.matches ? 220 : ms + 30);
    };

    // On a phone the back button means "close this", not "leave the site" (which would stop the radio): the open view gets
    // a history entry of its own. The theme answers every step back by loading the page again, so it must not hear of these;
    // that takes a listener registered before the theme's, which the plugin prints in the page head. Without it: no entry.
    let ownStep = false;
    const canStep = () => !hasMouse.matches && window.__rtNpEarly === true;
    const addStep = () => { if (canStep() && !history.state?.rtNowPlaying) history.pushState({ ...history.state, rtNowPlaying: true }, ''); };
    const dropStep = () => { if (canStep() && history.state?.rtNowPlaying) { ownStep = true; history.back(); } };
    window.__rtNpBack = (event) => {
        if (!ownStep && !isOpen) return;
        event.stopImmediatePropagation();
        if (ownStep) ownStep = false; else close();
    };

    // Everything that costs layout happens before or after the slide, so that only the slide itself runs in between.
    // Both directions are CSS transitions: reversing halfway continues from where the view is.
    const open = () => {
        if (isOpen) return;
        // The theme's own expanded bar and this view are two answers to the same tap; only one may show.
        if (document.body.classList.contains('rt-player-expanded')) pick('[data-rt-player-expand]')?.click();
        isOpen = true;
        returnFocus = document.activeElement;
        measureBar();
        lockPage();
        observer.observe(player, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'data-kind', 'data-id'] });
        settled = new Promise((resolve) => {
            afterSlide(OPEN_MS, () => { el.np.classList.add('is-settled'); resolve(); });
        });
        if (canHaveLyrics(readBar())) { try { localStorage.setItem('rt_np_lyrics', '1'); } catch { /* storage may be off */ } }
        songKey = null; // the clock may have gone stale while closed
        song.status = 'idle';
        lyricsAllowed = null;
        setSplit(middle());
        kept = split;
        shut = null; // open halfway, unless this very song is known to have no lyrics
        const now = readBar();
        shutLyrics(!canHaveLyrics(now) || found.get(`${now.subtitle}\n${now.title}`)?.lines.length === 0);
        fadeLine(true);
        showBar();
        if (deck) { showLevel(); if (!el.rows.children.length) deck.stations().then(drawList); }
        showHint();
        update();
        launcher.setAttribute('aria-expanded', 'true');
        launcher.innerHTML = ICONS.down;
        relabel();
        void el.np.offsetHeight; // lay everything out now, not during the slide
        el.np.classList.add('is-open');
        timer = setInterval(tick, 200);
        el.close.focus({ preventScroll: true });
        addStep();
    };

    const close = () => {
        if (!isOpen) return;
        isOpen = false;
        fadeLine(false);
        hideHint();
        showBar();
        openList(false);
        showVolume(false);
        clearInterval(timer);
        observer.disconnect();
        clearTimeout(retryTimer);
        songRequest?.abort();
        endDrag();
        dropStep();
        launcher.setAttribute('aria-expanded', 'false');
        launcher.innerHTML = ICONS.up;
        relabel();
        el.np.classList.remove('is-open', 'is-settled');
        afterSlide(CLOSE_MS, () => {
            unlockPage();
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
            returnFocus?.focus?.({ preventScroll: true });
        });
    };

    // ---- The bar's buttons, below the cover ----

    let showSign = null; // the round design's play turns into pause, as in the bar
    if (isRound && deck?.playSign) {
        el.play.innerHTML = ICONS.play.replace('class="to-play" ', '');
        showSign = deck.playSign(el.play.querySelector('svg'));
        ['prev', 'next'].forEach((name) => { const sign = pick(`.rt-ab-${name} svg`); if (sign) $(`.${name}`).innerHTML = sign.outerHTML; });
    }
    function showPlaying() {
        const playing = isPlaying();
        showSign?.(playing, el.np.classList.contains('is-settled'));
        el.np.classList.toggle('is-live', playing);
        el.np.classList.toggle('is-waiting', player.classList.contains('is-buffering'));
        const text = playing ? L().pause : L().play;
        if (el.play.title !== text) [el.play, el.quick].forEach((button) => { button.title = text; button.setAttribute('aria-label', text); });
    }
    function nameButtons() {
        if (!deck) return;
        const l = L();
        const say = (selector, text) => { const node = $(selector); node.title = text; node.setAttribute('aria-label', text); };
        say('.prev', pick('.rt-ab-prev')?.title || l.prev); // with the station's name
        say('.next', pick('.rt-ab-next')?.title || l.next);
        say('.back', l.back);
        say('.ahead', l.ahead);
        say('.list-key', l.stations);
        el.list.querySelector('h2').textContent = l.stations;
        el.seek.setAttribute('aria-label', l.seek);
        el.level.setAttribute('aria-label', l.volume);
        showLevel();
        showPlaying();
    }
    const toggle = () => { pick('[data-rt-player-toggle]').click(); showPlaying(); };
    [el.play, el.quick].forEach((button) => button.addEventListener('click', toggle));
    [['.prev', -1], ['.next', 1]].forEach(([selector, step]) => $(selector).addEventListener('click', async () => { if (!await deck.change(step)) openList(true); }));
    [['.back', 0], ['.ahead', 1]].forEach(([selector, index]) => $(selector).addEventListener('click', () => { player.querySelectorAll('[data-rt-skip]')[index]?.click(); tick(true); }));
    ['play', 'playing', 'pause', 'waiting', 'error'].forEach((type) => audio?.addEventListener(type, () => { if (isOpen) setTimeout(showPlaying); })); // after the bar has heard of it

    // A podcast can be wound: the line gets the bar's handle, and the elapsed time shows the minute under the mouse.
    let pointed = null;
    function showPodcast() {
        const total = Number.isFinite(audio?.duration) ? audio.duration : 0;
        el.time.classList.toggle('is-off', !total);
        const at = total ? audio.currentTime / total : 0;
        el.seek.value = String(at * 100);
        el.fill.style.transform = `scaleX(${at})`;
        el.now.textContent = formatTime(pointed === null ? audio?.currentTime || 0 : pointed * total);
        el.total.textContent = formatTime(total);
        el.seek.setAttribute('aria-valuetext', `${formatTime(audio?.currentTime || 0)} / ${formatTime(total)}`);
    }
    el.seek.addEventListener('input', () => {
        if (Number.isFinite(audio.duration)) audio.currentTime = (Number(el.seek.value) / 100) * audio.duration;
        showPodcast();
    });
    el.seek.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return;
        const box = el.seek.getBoundingClientRect();
        pointed = Math.min(1, Math.max(0, (event.clientX - box.left - 3.5) / (box.width - 7))); // the handle is 7px wide
        showPodcast();
    });
    el.seek.addEventListener('pointerleave', () => { pointed = null; if (bar.kind === 'podcast') showPodcast(); });

    // Volume, as in the bar: a click mutes, resting the mouse on it brings up the slider, a finger's first tap does too.
    const LINGER_MS = 220;
    const settable = (() => { const probe = new Audio(); probe.volume = 0.5; return probe.volume === 0.5; })(); // iPhones leave the volume to their own keys
    let holding = false;
    let closing = null;
    let touched = false;
    function showVolume(open) {
        clearTimeout(closing);
        if (open && !settable) return;
        if (open && !el.vol.classList.contains('is-open')) {
            // Down to the lyrics, when they lie below the cover, or to the end of the page. It takes 54 pixels.
            const key = el.vol.getBoundingClientRect();
            const lyrics = $('.lyrics').getBoundingClientRect();
            const isAbove = getComputedStyle($('.lyrics')).visibility !== 'hidden' && lyrics.left < key.right && lyrics.top > key.top;
            el.vol.classList.toggle('is-below', (isAbove ? lyrics.top : $('.views').getBoundingClientRect().bottom - 4) - key.bottom >= 54);
        }
        el.vol.classList.toggle('is-open', open);
        el.volKey.setAttribute('aria-expanded', String(open));
    }
    const leaveVolume = () => { clearTimeout(closing); if (!holding) closing = setTimeout(showVolume, LINGER_MS, false); };
    function showLevel() {
        const level = !audio || audio.muted ? 0 : audio.volume;
        if (!holding) el.level.value = String(level);
        el.volFill.style.transform = `scaleX(${level})`;
        el.volText.textContent = `${Math.round(level * 100)}%`;
        el.vol.dataset.level = level === 0 ? 'off' : level < 0.5 ? 'low' : 'high';
        el.volKey.setAttribute('aria-label', level === 0 ? L().unmute : L().mute);
    }
    audio?.addEventListener('volumechange', showLevel);
    el.level.addEventListener('input', () => deck.setVolume(Number(el.level.value)));
    const nudge = (step) => deck.setVolume((audio.muted ? 0 : audio.volume) + step);
    el.volKey.addEventListener('pointerdown', (event) => { touched = event.pointerType === 'touch'; });
    el.volKey.addEventListener('click', () => { if (touched && settable && !el.vol.classList.contains('is-open')) showVolume(true); else deck.toggleMute(); });
    el.volKey.addEventListener('keydown', (event) => {
        const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[event.key];
        if (step) { nudge(step); event.preventDefault(); }
    });
    el.vol.addEventListener('pointerenter', (event) => { if (event.pointerType !== 'touch' && el.list.hidden) showVolume(true); });
    el.vol.addEventListener('pointerleave', (event) => { if (event.pointerType !== 'touch') leaveVolume(); });
    el.vol.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) showVolume(true); });
    el.vol.addEventListener('focusout', (event) => { if (!el.vol.contains(event.relatedTarget) && !el.vol.matches(':hover')) leaveVolume(); });
    el.vol.addEventListener('wheel', (event) => { event.preventDefault(); if (event.deltaY) nudge(event.deltaY < 0 ? 0.05 : -0.05); }, { passive: false });
    el.level.addEventListener('pointerdown', () => { holding = true; });
    ['pointerup', 'pointercancel'].forEach((type) => addEventListener(type, () => {
        if (!holding) return;
        holding = false;
        if (!el.vol.matches(':hover')) leaveVolume();
    }));

    // Stations: the bar's list in the same colours. A playing row is a little darker where white text needs it.
    const ROW_COLORS = { 'radiotedu-jazz': '#ad5d00', 'radiotedu-lofi': '#1b6be0', 'radiotedu-maincharacter': '#d02f3f' };
    function markCurrent() {
        el.rows.querySelectorAll('button').forEach((row) => row.setAttribute('aria-current', String(row.dataset.station === deck?.currentId())));
    }
    const drawList = (items) => {
        if (el.rows.children.length !== items.length) {
            el.rows.replaceChildren(...items.map((item) => {
                const entry = document.createElement('li');
                entry.innerHTML = '<button type="button"><img alt="" width="44" height="44" decoding="async" referrerpolicy="no-referrer"><span></span><b class="bars" aria-hidden="true"><i></i><i></i><i></i></b></button>';
                const row = entry.firstChild;
                const own = STATION_COLORS[item.id]?.[4];
                row.dataset.station = item.id;
                row.querySelector('span').textContent = window.RadioTEDUSong?.shortName?.(item.title, item.id) || item.title;
                row.querySelector('img').src = item.artwork;
                if (own) {
                    row.style.setProperty('--stripe', own);
                    row.style.setProperty('--row', (!isRound && ROW_COLORS[item.id]) || own);
                    if (isRound) row.style.setProperty('--on-row', inkOn(own));
                    else if (item.id === 'radiotedu-spark') row.style.setProperty('--on-row', '#111113'); // lime
                }
                row.addEventListener('click', () => { if (item.id !== deck.currentId() || !isPlaying()) deck.play(item); });
                return entry;
            }));
        }
        markCurrent();
    };
    async function openList(open, restoreFocus = false) {
        if (!open && el.list.hidden) return;
        el.list.hidden = !open;
        el.listKey.setAttribute('aria-expanded', String(open));
        if (!open) { if (restoreFocus) el.listKey.focus({ preventScroll: true }); return; }
        showVolume(false);
        el.note.hidden = el.rows.children.length > 0;
        el.note.textContent = L().loadingStations;
        const items = await deck.stations();
        drawList(items);
        el.note.hidden = items.length > 0;
        el.note.textContent = L().noStations;
        const row = el.rows.querySelector('[aria-current="true"]');
        if (row) el.rows.scrollTop += row.getBoundingClientRect().top - el.rows.getBoundingClientRect().top - row.offsetHeight; // with its neighbours
    }
    el.listKey.addEventListener('click', () => openList(el.list.hidden));
    el.listKey.addEventListener('pointerenter', () => { if (!el.rows.children.length) deck?.stations().then(drawList); }); // full height from the start
    el.stations.addEventListener('keydown', (event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step || el.list.hidden) return;
        const items = [...el.rows.querySelectorAll('button')];
        const at = items.indexOf(root.activeElement);
        (at < 0 ? items.find((row) => row.getAttribute('aria-current') === 'true') || items[0] : items[(at + step + items.length) % items.length])?.focus();
        event.preventDefault();
    });
    el.stations.addEventListener('focusout', (event) => { if (event.relatedTarget && !el.stations.contains(event.relatedTarget)) openList(false); });
    // One Escape closes what is open here, the next one the view.
    el.np.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || (el.list.hidden && !el.vol.classList.contains('is-open'))) return;
        openList(false, true);
        showVolume(false);
        event.preventDefault();
    });
    addEventListener('pointerdown', (event) => {
        if (!isOpen) return;
        const path = event.composedPath();
        if (!path.includes(el.stations)) openList(false);
        if (!path.includes(el.vol)) showVolume(false);
    }, true);
    if (!deck) { el.deck.remove(); el.quick.remove(); } // the bar is still there

    // ---- Events ----

    const waiting = pick('.rt-np-launch'); // the bar has put it there already
    const launcher = waiting || document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'rt-icon-button rt-np-launch';
    launcher.setAttribute('aria-expanded', 'false');
    if (!waiting) launcher.innerHTML = ICONS.up; // it has its icon, and may be held down right now
    launcher.addEventListener('click', () => (isOpen ? close() : open()));

    // Capture phase: on phones the theme opens its own expanded bar from these same taps.
    player.addEventListener('click', (event) => {
        const target = event.target;
        const phone = innerWidth <= 820;
        const onLyrics = target.closest('[data-rt-player-lyrics-toggle]');
        const onSong = target.closest('.rt-player__art') || (phone && target.closest('.rt-player__identity, [data-rt-player-expand]'));
        if (onLyrics && isOpen) { if (!shut) setView(view === 'lyrics' ? 'split' : 'lyrics'); }
        else if (onSong) { if (isOpen) close(); else open(); }
        else return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);

    el.close.addEventListener('click', close);


    // Dragging the line. Near an edge the larger side takes the whole screen; the grip stays there to pull it back.
    const EDGE = 22;
    let drag = null;
    const along = (event) => (stacked.matches ? event.clientY : event.clientX);
    el.divider.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        const box = el.views.getBoundingClientRect();
        const size = stacked.matches ? box.height : box.width;
        drag = { from: split, start: along(event), size, moved: false };
        el.divider.setPointerCapture(event.pointerId);
    });
    // The browser's own text selection or drag-and-drop would cancel the pointer halfway.
    ['mousedown', 'dragstart'].forEach((type) => el.divider.addEventListener(type, (event) => event.preventDefault()));
    const moveDrag = (event) => {
        if (!drag) return;
        const distance = along(event) - drag.start;
        if (!drag.moved && Math.abs(distance) < 4) return;
        drag.moved = true;
        el.np.classList.add('is-dragging');
        // .1 and 99.9: both sides stay rendered until the line is let go
        setSplit(Math.min(99.9, Math.max(0.1, drag.from + (distance / drag.size) * 100)));
    };
    const endDrag = () => {
        if (!drag) return;
        const { from, moved } = drag;
        drag = null;
        el.np.classList.remove('is-dragging');
        if (!moved) { setSplit(middle()); return; } // a plain click brings the line back to the middle
        // Pulled out of an edge: open up even if the pull was short.
        if (from === 0 && split > 6 && split < EDGE) setSplit(EDGE + 8);
        else if (from === 100 && split < 94 && split > 100 - EDGE) setSplit(100 - EDGE - 8);
        else if (split < EDGE) setSplit(0);
        else if (split > 100 - EDGE) setSplit(100);
        else if (Math.abs(split - middle()) < 3) setSplit(middle());
    };
    el.divider.addEventListener('pointermove', moveDrag);
    el.divider.addEventListener('pointerup', (event) => { moveDrag(event); endDrag(); }); // a quick flick can end without a last move event
    el.divider.addEventListener('pointercancel', endDrag);
    el.divider.addEventListener('keydown', (event) => {
        const step = { ArrowLeft: -10, ArrowUp: -10, ArrowRight: 10, ArrowDown: 10 }[event.key];
        if (step) {
            const next = split + step;
            setSplit(next < EDGE ? (step < 0 ? 0 : 30) : next > 100 - EDGE ? (step > 0 ? 100 : 70) : next);
        } else if (event.key === 'Home') setSplit(0);
        else if (event.key === 'End') setSplit(100);
        else if (event.key === 'Enter') setSplit(middle());
        else return;
        event.preventDefault();
    });
    stacked.addEventListener('change', () => { // the phone was turned: a line in the middle stays in the middle
        const before = stacked.matches ? 50 : 57;
        if (kept === before) kept = middle();
        setSplit(split === before ? middle() : split);
    });
    // Lines wrap differently as the space changes: keep the sung one in place.
    new ResizeObserver(() => { if (isOpen && following && activeLine >= 0) scrollToLine(activeLine, false); }).observe(el.scroller);

    el.action.addEventListener('click', () => { retries = 0; loadSong(); });
    addEventListener('online', () => { if (isOpen && (song.status === 'error' || song.status === 'loading')) { retries = 0; loadSong(); } });

    // A cover that cannot be loaded gives way to the station's picture, never to a broken-image mark.
    el.art.addEventListener('error', () => {
        const spare = window.RadioTEDUConfig?.defaultStation?.artwork;
        if (typeof spare === 'string' && spare && el.art.src !== spare) el.art.src = spare; else el.art.hidden = true;
    });

    [el.choice, el.hint].forEach((button) => button.addEventListener('click', () => { if (button === el.hint) el.choice.focus({ preventScroll: true }); choose(); }));
    el.full.hidden = !document.fullscreenEnabled;
    el.full.addEventListener('click', () => {
        const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
        change.catch(() => {});
    });
    document.addEventListener('fullscreenchange', relabel);

    // Reading ahead stops the auto-scroll until the listener asks for it back.
    const stopFollowing = () => { if (song.synced && activeLine >= 0) { following = false; el.resync.classList.add('is-away'); } };
    el.scroller.addEventListener('wheel', stopFollowing, { passive: true });
    el.scroller.addEventListener('touchmove', stopFollowing, { passive: true });
    el.scroller.addEventListener('pointerdown', (event) => { if (event.target === el.scroller) stopFollowing(); }); // scrollbar drag
    el.scroller.addEventListener('keydown', (event) => { if (/^(Arrow|Page)(Up|Down)$|^(Home|End| )$/.test(event.key)) stopFollowing(); });
    el.resync.addEventListener('click', syncLyrics);

    // Swipe down on the header or cover closes the view.
    let touchStart = null;
    el.np.addEventListener('touchstart', (event) => {
        const touch = event.touches[0];
        touchStart = event.touches.length === 1 && !event.composedPath().some((node) => node === el.lyricsView || node === el.divider || node === el.deck || node === el.seek) ? { x: touch.clientX, y: touch.clientY } : null;
    }, { passive: true });
    el.np.addEventListener('touchend', (event) => {
        if (!touchStart) return;
        const touch = event.changedTouches[0];
        if (touch.clientY - touchStart.y > 90 && Math.abs(touch.clientX - touchStart.x) < 80) close();
        touchStart = null;
    }, { passive: true });

    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && isOpen && !event.defaultPrevented) close(); });
    document.addEventListener('radiotedu:routechange', close);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && isOpen) tick(true); });
    new ResizeObserver(() => { if (isOpen) measureBar(); }).observe(player);
    new MutationObserver(() => { relabel(); if (isOpen) { renderBar(); renderLyrics(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

    // Runs also while closed: tells whether a song's start time can be trusted (see usableClock).
    new MutationObserver(watchStation).observe(player, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-id'] });
    watchStation();

    document.head.append(pageStyle);
    player.before(host);
    if (!waiting) pick('.rt-player__actions')?.append(launcher);
    setStationColors(bar.stationId); showLogo();
    paintBackdrop();
    setView('split');
    applyChoice();
})();
