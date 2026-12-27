/*!
 * RadioTEDU Mini Player, in the look of the altbar
 * Document Picture-in-Picture mini player. No dependencies.
 * Connects to the page's player through window.RadioTEDUPlayer (v1) and the
 * 'radiotedu:playerstate' event, or, on radiotedu.com, through a built-in
 * adapter for the theme's player bar (no theme changes needed).
 */
(() => {
    'use strict';

    if (window.__radioteduMiniPlayer === true) return; // an element with this id in a post is not us
    window.__radioteduMiniPlayer = true;

    const API_VERSION = 1;
    const SPOTIFY_HOSTS = ['open.spotify.com'];
    // Official Amazon storefronts only (a loose amazon.* pattern would also match domains Amazon does not own).
    const AMAZON_DOMAINS = new Set([
        'amazon.com', 'amazon.com.tr', 'amazon.co.uk', 'amazon.de', 'amazon.fr', 'amazon.it', 'amazon.es', 'amazon.nl',
        'amazon.se', 'amazon.pl', 'amazon.com.be', 'amazon.ca', 'amazon.com.mx', 'amazon.com.br', 'amazon.com.au',
        'amazon.co.jp', 'amazon.in', 'amazon.ae', 'amazon.sa', 'amazon.sg', 'amazon.eg',
    ]);
    const isAmazonHost = (hostname) => AMAZON_DOMAINS.has(hostname.toLowerCase().replace(/^(www|music)\./, ''));
    const supported = 'documentPictureInPicture' in window;

    const LABELS = {
        tr: { open: 'Mini oynatıcı', play: 'Oynat', pause: 'Duraklat', prev: 'Önceki istasyon', next: 'Sonraki istasyon', links: 'Şarkıyı bul', spotify: 'Spotify\'da dinle', amazon: 'Amazon\'da ara', windowTitle: 'Mini Oynatıcı', live: 'Canlı yayın', onAir: 'Canlı', back: '15 saniye geri', forward: '30 saniye ileri', seek: 'Bölümde ilerle' },
        en: { open: 'Mini player', play: 'Play', pause: 'Pause', prev: 'Previous station', next: 'Next station', links: 'Find this track', spotify: 'Listen on Spotify', amazon: 'Search on Amazon', windowTitle: 'Mini Player', live: 'Live radio', onAir: 'Live', back: 'Back 15 seconds', forward: 'Forward 30 seconds', seek: 'Seek' },
    };
    const currentLang = () => {
        const lang = String(document.documentElement.lang || window.RadioTEDUConfig?.language || 'tr').slice(0, 2).toLowerCase();
        return LABELS[lang] ? lang : 'tr';
    };
    const labels = () => LABELS[currentLang()];

    // ---- Data validation ----

    const text = (value, max = 300) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

    const safeUrl = (value, hosts) => {
        if (typeof value !== 'string' || !value) return '';
        try {
            const url = new URL(value, location.href);
            const allowed = url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === location.origin);
            const hostAllowed = !hosts || (typeof hosts === 'function' ? hosts(url.hostname) : hosts.includes(url.hostname));
            if (!allowed || !hostAllowed) return '';
            return url.href;
        } catch {
            return '';
        }
    };

    const normalize = (raw) => {
        const s = raw && typeof raw === 'object' ? raw : {};
        const title = text(s.title);
        const subtitle = text(s.subtitle);
        // hasTrack: false → only a station/podcast name is known, so "find this track" links make no sense
        const query = s.hasTrack === false ? '' : `${title} ${subtitle}`.trim();
        return {
            title,
            subtitle,
            artwork: safeUrl(s.artwork),
            playing: s.playing === true,
            kind: s.kind === 'podcast' ? 'podcast' : 'station',
            stationId: text(s.stationId, 80),
            station: text(s.stationName, 80),
            canSwitchStation: s.canSwitchStation !== false,
            spotifyUrl: query ? (safeUrl(s.spotifyUrl, SPOTIFY_HOSTS) || `https://open.spotify.com/search/${encodeURIComponent(query)}`) : '',
            amazonUrl: query ? (safeUrl(s.amazonUrl, isAmazonHost) || `https://www.amazon.com/s?k=${encodeURIComponent(query)}&i=digital-music`) : '',
        };
    };

    // ---- Colours: the same accent per station as in the now playing view, with two darker glows (oklch) for when there is no cover ----

    const STATIONS = {
        'radiotedu-main': ['#ed1c24', '.42 .17 28', '.32 .1 12'],
        'radiotedu-classic': ['#a63aa1', '.4 .15 330', '.32 .12 308'],
        'radiotedu-jazz': ['#cf7000', '.46 .11 61', '.36 .09 42'],
        'radiotedu-lofi': ['#1b72ee', '.42 .16 260', '.36 .09 225'],
        'radiotedu-rock': ['#7a3fd0', '.36 .16 297', '.28 .12 278'],
        'radiotedu-spark': ['#d3ec10', '.46 .11 118', '.36 .09 138'],
        'radiotedu-ai-en': ['#ed1c24', '.42 .17 28', '.34 .03 250'],
        'radiotedu-ai-fr': ['#ed1c24', '.42 .17 27', '.34 .12 264'],
        'radiotedu-maincharacter': ['#f0505c', '.46 .15 18', '.38 .13 355'],
    };
    const stationColors = (id) => (Object.hasOwn(STATIONS, id) ? STATIONS[id] : STATIONS['radiotedu-main']); // also for podcasts
    const isBright = (hex) => {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        return r * 0.299 + g * 0.587 + b * 0.114 > 170;
    };
    // Apple serves the same cover at any size; the bar only asks for 300px.
    const largeArtwork = (src) => (/^https:\/\/[^/]+\.mzstatic\.com\//.test(src) ? src.replace(/\/\d+x\d+(bb)?(\.\w+)$/, '/600x600$1$2') : src);

    // ---- Player connection ----
    // 1) window.RadioTEDUPlayer (v1), if the page provides one (e.g. the React app).
    // 2) Otherwise a built-in adapter for the radiotedu.com WordPress theme: it reads the theme's player bar
    //    (data-rt-* attributes) and drives it through the theme's own buttons, so the theme needs no changes.

    // Posts and comments can carry data-rt-* attributes too, but WordPress strips form fields from them, and they come before the bar.
    // So the real bar is the last one with a working volume slider and a play button that is a button, not a link.
    const findPlayer = () => [...document.querySelectorAll('[data-rt-player]')].filter((node) => node.querySelector('input[data-rt-volume]')
        && node.querySelector('[data-rt-player-toggle]')?.matches('button')).pop() || null;

    const isStationId = (id) => /^[\w-]+$/.test(id || '');

    let adapter = null;
    const themeAdapter = () => {
        if (adapter && adapter.player.isConnected && adapter.player.matches('[data-rt-player]')) return adapter;
        adapter = null;
        const player = findPlayer();
        if (!player) return null;

        const pick = (selector) => player.querySelector(selector);
        const restBase = (() => {
            try {
                const base = window.RadioTEDUConfig?.restBase;
                const url = new URL(typeof base === 'string' ? base : '/wp-json/radiotedu/v1/', location.href);
                return url.origin === location.origin ? url.href : ''; // never send requests to another site
            } catch {
                return '';
            }
        })();
        const getJson = async (path) => {
            if (!restBase) return null;
            const response = await fetch(new URL(path, restBase), {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
                signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined, // a slow server must not pile up requests
            });
            if (!response.ok) return null;
            const body = await response.json();
            return body && typeof body === 'object' && !Array.isArray(body) && 'data' in body ? body.data : body;
        };

        const names = new Map(); // station id → its name; the bar itself only shows the song
        const readState = () => {
            const art = pick('[data-rt-player-art]');
            const amazon = pick('[data-rt-buy-amazon]');
            const kind = player.dataset.kind || null;
            const amazonUrl = amazon && !amazon.hidden ? amazon.href : '';
            return {
                version: API_VERSION,
                kind,
                stationId: pick('[data-rt-player-favorite]')?.dataset.id || null,
                playing: player.classList.contains('is-playing'),
                title: pick('[data-rt-player-title]')?.textContent || '',
                subtitle: pick('[data-rt-player-subtitle]')?.textContent || '',
                artwork: art?.currentSrc || art?.src || '',
                amazonUrl,
                // the theme shows store links only while a song's details are known
                hasTrack: kind === 'station' && Boolean(amazonUrl),
                stationName: kind === 'station' ? names.get(pick('[data-rt-player-favorite]')?.dataset.id) || '' : '',
                canSwitchStation: kind !== 'podcast',
            };
        };

        // The theme stops refreshing now-playing data while the tab is hidden; the mini player fetches it itself then.
        let live = null;
        const getState = () => {
            const s = readState();
            if (live && document.hidden && s.kind === 'station' && live.stationId === s.stationId) {
                return { ...s, title: live.track, subtitle: live.artist || s.subtitle, artwork: live.artwork || s.artwork, amazonUrl: live.amazon || s.amazonUrl, hasTrack: true };
            }
            return s;
        };

        let lastJson = '';
        let queued = false;
        const emit = () => {
            queued = false;
            const state = getState();
            const json = JSON.stringify(state);
            if (json === lastJson) return;
            lastJson = json;
            document.dispatchEvent(new CustomEvent('radiotedu:playerstate', { detail: state }));
        };
        const queueEmit = () => {
            if (queued) return;
            queued = true;
            setTimeout(emit, 50);
        };

        let polling = false;
        const pollLive = async () => {
            const s = readState();
            if (polling || !document.hidden || s.kind !== 'station' || !isStationId(s.stationId) || /lo-?fi/i.test(s.stationId)) return;
            polling = true;
            try {
                const data = await getJson(`stations/${encodeURIComponent(s.stationId)}/live?player=1`);
                const track = text(data?.track);
                live = track ? {
                    stationId: s.stationId,
                    track,
                    artist: text(data.artist),
                    artwork: text(data.artwork_url, 2000),
                    amazon: text(data.purchase?.amazon, 2000),
                } : null;
                queueEmit();
            } catch {
                /* keep the last known state */
            } finally {
                polling = false;
            }
        };
        const onVisibility = () => {
            if (!document.hidden) live = null; // the theme refreshes itself again
            else pollLive();
            queueEmit();
        };

        let observer = null;
        let liveTimer = null;
        const connect = (enabled) => {
            if (enabled && !observer) {
                observer = new MutationObserver(queueEmit);
                observer.observe(player, {
                    subtree: true, childList: true, characterData: true,
                    attributes: true, attributeFilter: ['class', 'src', 'href', 'hidden', 'data-kind', 'data-id'],
                });
                document.addEventListener('visibilitychange', onVisibility);
                liveTimer = setInterval(pollLive, 5000);
                pollLive();
                loadStations().then(queueEmit);
            } else if (!enabled && observer) {
                observer.disconnect();
                observer = null;
                clearInterval(liveTimer);
                document.removeEventListener('visibilitychange', onVisibility);
                live = null;
                lastJson = '';
            }
        };

        let stations = null;
        const loadStations = () => {
            if (!stations) {
                stations = getJson('stations')
                    .then((list) => (Array.isArray(list) ? list : [])
                        .filter((item) => item && isStationId(item.id) && /^https:\/\//i.test(String(item.streams?.default || '')))
                        .map((item) => ({ id: String(item.id), src: String(item.streams.default), title: text(item.title), artwork: safeUrl(item.artwork) })))
                    .catch(() => [])
                    .then((list) => {
                        list.forEach((item) => names.set(item.id, item.title));
                        if (!list.length) stations = null; // try again next time
                        return list;
                    });
            }
            return stations;
        };
        const seek = (seconds) => {
            if (readState().kind === 'podcast' && Number.isFinite(audio?.duration)) audio.currentTime = Math.max(0, Math.min(audio.duration - 0.5, seconds));
        };

        const switchStation = async (step) => {
            const s = readState();
            if (s.kind === 'podcast') return;
            const own = pick(step > 0 ? '.rt-ab-next' : '.rt-ab-prev'); // the altbar's buttons, which also know the stations' pictures
            if (own) { own.click(); return; }
            const list = await loadStations();
            if (!list.length) return;
            const index = list.findIndex((item) => item.id === s.stationId);
            const target = list[index < 0 ? (step > 0 ? 0 : list.length - 1) : (index + step + list.length) % list.length];
            // Same data attributes as the theme's own station buttons; the theme's click handler starts the station.
            const button = document.createElement('button');
            button.type = 'button';
            button.hidden = true;
            Object.assign(button.dataset, { rtPlay: 'station', id: target.id, src: target.src, title: target.title, subtitle: labels().live, artwork: target.artwork });
            document.body.append(button);
            button.click();
            button.remove();
        };

        adapter = {
            player,
            version: API_VERSION,
            getState,
            toggle: () => pick('[data-rt-player-toggle]')?.click(),
            next: () => switchStation(1),
            prev: () => switchStation(-1),
            setBackgroundMetadata: connect,
            getTime: () => window.RadioTEDUSong?.getTime?.(getState()) || null,
            seek,
        };
        return adapter;
    };

    const getPlayer = () => {
        const api = window.RadioTEDUPlayer;
        if (api && api.version === API_VERSION) return api;
        return themeAdapter();
    };

    // ---- Picture-in-Picture window ----

    const ICONS = {
        // the altbar's own icons
        prev: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5.5 6v12M18.5 6v12L9.5 12z"/></svg>',
        next: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M18.5 6v12M5.5 6v12l9-6z"/></svg>',
        play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>',
        spotify: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>',
        amazon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.2 9.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 1.9-1.4L21 7H7M10 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM19 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>',
        links: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>',
        // the arcs of the site's logo, for songs without a cover
        signal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><circle cx="5" cy="19" r="2.500" fill="currentColor" stroke="none"/><path d="M3.500 11a9.500 9.500 0 0 1 9.500 9.500M3.500 4A16.500 16.500 0 0 1 20 20.500"/></svg>',
        launcher: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 10V5.5h-17v13H10M13 13h7.500v5.500H13z"/></svg>',
    };

    // How it shrinks follows Spotify's mini player (see the media queries).
    const CSS = `
        *, *::before, *::after { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #111113; }
        body { color: #fff; font-family: "Albert Sans", "Helvetica Neue", Arial, sans-serif; user-select: none; -webkit-font-smoothing: antialiased; }
        button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
        :is(button, a, [role="slider"]):focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
        [hidden] { display: none !important; }

        .mp { --accent: #ed1c24; --on-accent: #fff; --glow1: transparent; --glow2: transparent; --drop: 10px; --soft: rgba(255, 255, 255, .74); --line: rgba(255, 255, 255, .16);
              position: relative; isolation: isolate; width: 100%; height: 100%; overflow: hidden; background: #111113;
              display: grid; grid-template: minmax(0, 1fr) auto auto / minmax(0, 1fr) auto; grid-template-areas: "cover cover" "info links" "time time"; }

        /* The cover's colours wander over the site's black, only while the radio plays. */
        .mp-glow { position: absolute; z-index: -1; width: 130vmax; height: 130vmax; left: 50%; top: 50%; margin: -65vmax; pointer-events: none; opacity: 0; transition: background-color 1.6s ease, opacity .9s ease;
                   -webkit-mask-image: radial-gradient(closest-side, #000, rgba(0, 0, 0, .5) 45%, transparent); mask-image: radial-gradient(closest-side, #000, rgba(0, 0, 0, .5) 45%, transparent);
                   animation: mp-roam 26s ease-in-out infinite alternate; animation-play-state: paused; }
        .mp-glow1 { background-color: var(--glow1); --from: translate(-46vw, -40vh); --to: translate(-8vw, -58vh) scale(1.12); }
        .mp-glow2 { background-color: var(--glow2); --from: translate(48vw, 46vh); --to: translate(8vw, 30vh) scale(1.15); animation-duration: 34s; }
        .is-playing .mp-glow { animation-play-state: running; opacity: 1; } /* paused: the lights go out */
        @keyframes mp-roam { from { transform: var(--from); } to { transform: var(--to); } }

        /* Where to find the song: beside its name */
        .mp-links { grid-area: links; align-self: center; margin: 18px 12px 0 0; width: 36px; height: 36px; display: grid; place-items: center; transition: background-color .18s; }
        .mp-links:is(:hover, [aria-expanded="true"]) { background: rgba(255, 255, 255, .14); }
        .mp-links svg { width: 20px; height: 20px; }

        /* Cover with the hard shadow in the station's colour */
        .mp-stage { grid-area: cover; min-height: 0; margin: 20px 20px 0; container-type: size; display: grid; place-items: center; }
        .mp-cover { position: relative; --size: min(100cqw - var(--drop), 100cqh - var(--drop)); width: var(--size); height: var(--size); margin: 0 var(--drop) var(--drop) 0;
                    background: #1d1d20; box-shadow: var(--drop) var(--drop) 0 var(--accent); transition: box-shadow .5s; }
        .mp-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .mp-ph { width: 100%; height: 100%; display: grid; place-items: center; color: var(--accent); }
        .mp-ph svg { width: 42%; height: 42%; }

        .mp-info { grid-area: info; min-width: 0; padding: 18px 8px 0 20px; }
        /* extra padding (cancelled by negative margin) keeps descenders like y/g/p from being clipped */
        .mp-title-wrap { overflow: hidden; white-space: nowrap; width: 100%; min-width: 0; padding: 2px 0 6px; margin: -2px 0 -6px;
                         -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); }
        .mp-title-wrap.is-scrolled { -webkit-mask-image: linear-gradient(to right, transparent, #000 16px, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to right, transparent, #000 16px, #000 calc(100% - 22px), transparent); }
        .mp-title { display: inline-block; margin: 0; white-space: nowrap; font-size: 22px; line-height: 1.2; font-weight: 800; letter-spacing: -.02em; }
        .mp-artist { margin-top: 2px; font-size: 15px; line-height: 1.35; font-weight: 500; color: var(--soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        /* Time: elapsed, line, length; what is not known makes way for a mark that this is live. */
        .mp-time { grid-area: time; display: flex; align-items: center; gap: 10px; height: 20px; margin: 10px 20px 18px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; color: rgba(255, 255, 255, .86); }
        .mp-track { flex: 1; min-width: 0; position: relative; height: 20px; display: flex; align-items: center; touch-action: none; }
        .mp-track::before { content: ""; position: absolute; inset: 8px 0; background: rgba(255, 255, 255, .26); }
        .mp-track[role="slider"] { cursor: pointer; }
        .mp-fill { position: relative; width: 100%; height: 4px; background: var(--accent); transform-origin: left; transform: scaleX(0); transition: background-color .5s; }
        .mp-time span:empty { display: none; }
        .mp-air { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 900; letter-spacing: .08em; text-transform: uppercase; }
        .mp-air::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
        .is-playing .mp-air::before { animation: mp-blink 1.8s ease-in-out infinite; }
        @keyframes mp-blink { 50% { opacity: .3; } }

        /* Controls: the altbar's middle, in the station's colour. They lie on the cover and show only while the mouse is on it (or the keyboard on them). */
        .mp-cover::after { content: ""; position: absolute; inset: 0; background: rgba(17, 17, 19, .72); opacity: 0; transition: opacity .2s; }
        .mp-controls { grid-area: cover; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 18px; margin: 20px 20px 0; padding: 0 var(--drop) var(--drop) 0;
                       opacity: 0; transition: opacity .2s; pointer-events: none; }
        .mp-controls button { pointer-events: auto; }
        .mp:has(.mp-cover:hover, .mp-controls :is(:hover, :focus-visible)) .mp-controls,
        .mp:has(.mp-cover:hover, .mp-controls :is(:hover, :focus-visible)) .mp-cover::after { opacity: 1; }
        .mp-nav { flex: none; width: 44px; height: 44px; display: grid; place-items: center; transition: background-color .18s; }
        .mp-nav:hover { background: rgba(255, 255, 255, .12); }
        .mp-nav svg { width: 24px; height: 24px; }
        .mp-nav b { font-size: 14px; font-weight: 800; }
        .mp-nav b:empty, [data-kind="podcast"] .mp-nav svg { display: none; }
        .mp-play { --d: 5px; flex: none; width: 52px; height: 52px; margin: 0 var(--d) var(--d) 0; display: grid; place-items: center; border: 2px solid #fff; background: #111113;
                   box-shadow: var(--d) var(--d) 0 var(--accent); transition: transform .15s, box-shadow .15s; }
        .mp-play:hover { transform: translate(2px, 2px); box-shadow: calc(var(--d) - 2px) calc(var(--d) - 2px) 0 var(--accent); }
        .mp-play:active { transform: translate(var(--d), var(--d)); box-shadow: 0 0 0 var(--accent); }
        .mp-play svg { width: 28px; height: 28px; }

        .mp-menu { position: fixed; top: 0; left: 0; z-index: 10; min-width: 190px; max-width: calc(100vw - 8px); padding: 5px; border: 1px solid var(--line, rgba(255, 255, 255, .16)); background: #111113; box-shadow: 5px 5px 0 var(--accent, #ed1c24); overflow-y: auto; }
        .mp-menu a { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 10px; color: #fff; text-decoration: none; font-size: 14px; font-weight: 700; white-space: nowrap; }
        .mp-menu a:is(:hover, :focus-visible) { background: rgba(255, 255, 255, .12); outline: none; }
        .mp-menu svg { width: 20px; height: 20px; flex-shrink: 0; }

        /* From here down the window shrinks in Spotify's steps: first everything gets
           smaller; below 140px two rows; below 110px a single one, whose buttons go as it gets narrower. */
        @media (max-height: 419.98px) {
            .mp { --drop: 7px; }
            .mp-links { margin: 10px 12px 0 0; }
            .mp-stage { margin: 14px 16px 0; }
            .mp-info { padding: 10px 8px 0 16px; }
            .mp-title { font-size: 18px; }
            .mp-artist { font-size: 13px; }
            .mp-time { margin: 4px 16px 10px; }
            .mp-controls { gap: 8px; margin: 14px 16px 0; }
            .mp-play { --d: 4px; width: 44px; height: 44px; }
            .mp-play svg { width: 24px; height: 24px; }
            .mp-nav { width: 38px; height: 38px; }
        }
        /* No height left for the numbers: the time is a line along the bottom edge. */
        @media (max-height: 239.98px) {
            .mp-stage, .mp-controls { margin-top: 10px; }
            .mp-info { padding: 6px 8px 12px 16px; }
            .mp-title { font-size: 16px; }
            .mp-artist { font-size: 12px; margin-top: 0; }
            .mp-links { margin: 0 12px 6px 0; }
            .mp-time { position: absolute; left: 0; right: 0; bottom: 0; display: block; height: 4px; margin: 0; }
            .mp-time span { display: none; }
            .mp-track { height: 4px; }
            .mp-track::before { inset: 0; }
            .mp-play { --d: 3px; width: 36px; height: 36px; }
            .mp-play svg { width: 20px; height: 20px; }
            .mp-nav { width: 34px; height: 34px; }
        }
        /* Two rows */
        @media (max-height: 139.98px) {
            .mp { --drop: 4px; grid-template: auto auto / auto minmax(0, 1fr) auto; grid-template-areas: "cover info links" "ctl ctl ctl"; align-content: center; align-items: center; row-gap: 4px; padding-bottom: 4px; }
            .mp-stage { container-type: normal; margin: 0 0 0 12px; }
            .mp-cover { --size: 44px; }
            .mp-cover::after { display: none; }
            .mp-info { padding: 0 8px 0 12px; }
            .mp-title { font-size: 14px; }
            .mp-links { margin: 0 8px 0 0; }
            .mp-controls { grid-area: ctl; gap: 18px; margin: 0; padding: 0; opacity: 1; }
        }
        /* Single row */
        @media (max-height: 109.98px) {
            .mp { grid-template: minmax(0, 1fr) / auto minmax(0, 1fr) auto auto; grid-template-areas: "cover info links ctl"; }
            .mp-cover { --size: min(40px, 100vh - 16px); }
            .mp-title { font-size: 13px; }
            .mp-artist { font-size: 11px; }
            .mp-controls { gap: 2px; padding-right: 10px; }
            .mp-play { width: 32px; height: 32px; margin-inline: 3px 6px; }
            .mp-play svg { width: 18px; height: 18px; }
            .mp-nav { width: 30px; height: 30px; }
        }
        @media (max-height: 109.98px) and (max-width: 399.98px) { .mp-links { display: none; } }
        @media (max-height: 109.98px) and (max-width: 339.98px) { .mp-prev { display: none; } }
        @media (max-height: 109.98px) and (max-width: 279.98px) { .mp-next { display: none; } }

        @media (prefers-reduced-motion: reduce) { .mp *, .mp *::before { animation: none !important; transition: none !important; } }
    `;

    const TEMPLATE = `
        <div class="mp" data-mp-root>
            <i class="mp-glow mp-glow1" aria-hidden="true"></i><i class="mp-glow mp-glow2" aria-hidden="true"></i>
            <div class="mp-stage">
                <div class="mp-cover">
                    <img data-mp-art alt="" referrerpolicy="no-referrer" hidden>
                    <div class="mp-ph" data-mp-ph aria-hidden="true">${ICONS.signal}</div>
                </div>
            </div>
            <div class="mp-info">
                <div class="mp-title-wrap" data-mp-title-wrap><h1 class="mp-title" data-mp-title></h1></div>
                <div class="mp-artist" data-mp-artist></div>
            </div>
            <button type="button" class="mp-links" data-mp-links aria-haspopup="menu" aria-expanded="false" aria-controls="mp-menu">${ICONS.links}</button>
            <div class="mp-time">
                <span data-mp-now></span>
                <div class="mp-track" data-mp-track><div class="mp-fill" data-mp-fill></div></div>
                <span data-mp-total></span>
            </div>
            <div class="mp-controls">
                <button type="button" class="mp-nav mp-prev" data-mp-prev>${ICONS.prev}<b></b></button>
                <button type="button" class="mp-play" data-mp-play></button>
                <button type="button" class="mp-nav mp-next" data-mp-next>${ICONS.next}<b></b></button>
            </div>
            <div class="mp-menu" id="mp-menu" role="menu" data-mp-menu hidden>
                <a role="menuitem" data-mp-spotify target="_blank" rel="noopener noreferrer">${ICONS.spotify}<span data-mp-spotify-label></span></a>
                <a role="menuitem" data-mp-amazon target="_blank" rel="noopener noreferrer">${ICONS.amazon}<span data-mp-amazon-label></span></a>
            </div>
        </div>`;

    let pip = null;
    let opening = false;

    const setLaunchersPressed = (pressed) => {
        document.querySelectorAll('[data-rt-miniplayer-open]').forEach((node) => node.setAttribute('aria-pressed', String(pressed)));
    };

    // The window is a page of its own and does not know the site's font.
    const fontRules = () => {
        let rules = '';
        for (const sheet of document.styleSheets) {
            try {
                for (const rule of sheet.cssRules) {
                    if (rule instanceof CSSFontFaceRule && /Albert Sans/.test(rule.style.fontFamily || rule.cssText)) {
                        rules += rule.cssText.replace(/url\("?([^")]+)"?\)/g, (all, url) => `url("${new URL(url, sheet.href || location.href).href}")`);
                    }
                }
            } catch { /* a style sheet of another site: not readable, and not ours */ }
        }
        return rules;
    };

    const formatTime = (seconds) => {
        const whole = Math.floor(seconds);
        const hours = Math.floor(whole / 3600);
        return `${hours ? `${hours}:${String(Math.floor(whole / 60) % 60).padStart(2, '0')}` : Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
    };

    const buildWindow = (win) => {
        const doc = win.document;
        // Not <style> elements: the window inherits the page's content policy, which may forbid those.
        const sheet = new win.CSSStyleSheet();
        sheet.replaceSync(fontRules() + CSS);
        doc.adoptedStyleSheets = [sheet];
        doc.body.innerHTML = TEMPLATE; // static markup only; all data is set via textContent / attributes

        const q = (selector) => doc.querySelector(selector);
        const el = {
            root: q('[data-mp-root]'), art: q('[data-mp-art]'), ph: q('[data-mp-ph]'),
            prev: q('[data-mp-prev]'), play: q('[data-mp-play]'), next: q('[data-mp-next]'),
            now: q('[data-mp-now]'), total: q('[data-mp-total]'), track: q('[data-mp-track]'), fill: q('[data-mp-fill]'),
            titleWrap: q('[data-mp-title-wrap]'), title: q('[data-mp-title]'), artist: q('[data-mp-artist]'),
            links: q('[data-mp-links]'), menu: q('[data-mp-menu]'),
            spotify: q('[data-mp-spotify]'), spotifyLabel: q('[data-mp-spotify-label]'),
            amazon: q('[data-mp-amazon]'), amazonLabel: q('[data-mp-amazon-label]'),
        };

        let current = null;
        let rootHover = false;
        let titleHover = false;
        const compact = win.matchMedia('(max-height: 139.98px)');

        // Long titles scroll to their end while hovered (whole window in compact phases, title only in full phase).
        const updateScroll = () => {
            const active = titleHover || (rootHover && compact.matches);
            const overflow = el.title.scrollWidth - el.titleWrap.clientWidth;
            if (active && overflow > 0) {
                el.title.style.transition = `transform ${Math.max(1.8, overflow / 35)}s linear`;
                el.title.style.transform = `translateX(${-overflow - 6}px)`;
                el.titleWrap.classList.add('is-scrolled');
            } else {
                el.title.style.transition = 'transform .5s linear';
                el.title.style.transform = 'translateX(0)';
                el.titleWrap.classList.remove('is-scrolled');
            }
        };
        el.root.addEventListener('mouseenter', () => { rootHover = true; updateScroll(); });
        el.root.addEventListener('mouseleave', () => { rootHover = false; updateScroll(); });
        el.titleWrap.addEventListener('mouseenter', () => { titleHover = true; updateScroll(); });
        el.titleWrap.addEventListener('mouseleave', () => { titleHover = false; updateScroll(); });
        win.addEventListener('resize', updateScroll);

        const applyColor = (id) => {
            const [accent] = stationColors(id);
            const { style: css } = el.root;
            css.setProperty('--accent', accent);
            css.setProperty('--on-accent', isBright(accent) ? '#111113' : '#fff');
        };

        // The background takes the colours of the cover; the station's own stand in when there is none to read.
        const applyGlows = async (s) => {
            const logo = s.kind === 'station' && s.artwork.startsWith(`${location.origin}/`); // the station's own picture, not a song's cover
            const cover = (s.artwork && !logo && await window.RadioTEDUSong?.coverColors?.(s.artwork)) || [];
            if (current?.artwork !== s.artwork || current.stationId !== s.stationId) return; // another song by now
            const [, own1, own2] = stationColors(s.stationId);
            const glow = (lightness, color) => `${lightness} ${color.chroma.toFixed(3)} ${color.hue.toFixed(1)}`; // dark enough for white text
            el.root.style.setProperty('--glow1', `oklch(${cover[0] ? glow('.42', cover[0]) : own1})`);
            el.root.style.setProperty('--glow2', `oklch(${cover[1] ? glow('.35', cover[1]) : own2})`);
        };

        el.art.addEventListener('error', () => { el.art.hidden = true; el.ph.hidden = false; }); // the logo's arcs, never a broken-image mark

        let lastRaw = null;
        const render = (raw) => {
            lastRaw = raw;
            const s = normalize(raw);
            if (s.kind === 'station') ['title', 'subtitle'].forEach((key) => { s[key] = window.RadioTEDUSong?.shortLine?.(s[key], s.stationId) ?? s[key]; });
            const l = labels();
            doc.documentElement.lang = currentLang();
            const prev = current;
            current = s;

            if (!prev || prev.title !== s.title) {
                el.title.textContent = s.title || '—';
                el.titleWrap.title = s.title;
                updateScroll();
            }
            el.artist.textContent = s.subtitle;
            doc.title = `${s.title ? `${s.title} • ` : ''}${l.windowTitle}`;

            if (!prev || prev.artwork !== s.artwork) {
                el.art.hidden = !s.artwork;
                el.ph.hidden = Boolean(s.artwork);
                if (s.artwork) {
                    // The last cover stays until the next one can be painted: never an empty square in between.
                    const src = largeArtwork(s.artwork);
                    const put = () => { if (current?.artwork === s.artwork) el.art.src = src; };
                    if (prev?.artwork && el.art.getAttribute('src')) {
                        const next = new Image();
                        next.referrerPolicy = 'no-referrer';
                        next.src = src;
                        next.decode().then(put, put);
                    } else el.art.src = src;
                }
                else el.art.removeAttribute('src');
            }
            if (!prev || prev.stationId !== s.stationId) applyColor(s.stationId);
            if (!prev || prev.stationId !== s.stationId || prev.artwork !== s.artwork) applyGlows(s);
            el.root.dataset.kind = s.kind;
            el.root.classList.toggle('is-playing', s.playing);
            el.art.alt = s.title;

            if (!prev || prev.playing !== s.playing) el.play.innerHTML = s.playing ? ICONS.pause : ICONS.play;
            const playLabel = s.playing ? l.pause : l.play;
            el.play.setAttribute('aria-label', playLabel);
            el.play.title = playLabel;

            const steps = s.kind === 'podcast' ? [[el.prev, l.back, '−15'], [el.next, l.forward, '+30']] : [[el.prev, l.prev, ''], [el.next, l.next, '']];
            steps.forEach(([button, label, skip]) => {
                button.hidden = !s.canSwitchStation && !skip;
                button.querySelector('b').textContent = skip;
                button.setAttribute('aria-label', label);
                button.title = label;
            });
            el.track.setAttribute('aria-label', l.seek);
            tick();
            [[el.spotify, el.spotifyLabel, s.spotifyUrl, l.spotify], [el.amazon, el.amazonLabel, s.amazonUrl, l.amazon]].forEach(([link, label, url, labelText]) => {
                link.hidden = !url;
                if (url) link.href = url;
                else link.removeAttribute('href');
                label.textContent = labelText;
            });
            el.links.hidden = !s.spotifyUrl && !s.amazonUrl;
            if (el.links.hidden) closeMenu();
            el.links.setAttribute('aria-label', l.links);
            el.links.title = l.links;
        };

        // ---- Time ----
        function tick() {
            let time = null;
            try { time = getPlayer()?.getTime?.() || null; } catch { /* shown as live */ }
            const hasNow = Boolean(time) && time.now != null;
            const known = hasNow && time.total > 0;
            // What is missing is not filled in by a moving bar, which would look like something that never finishes loading: it says that this is live.
            const onAir = current?.kind === 'podcast' ? '' : labels().onAir;
            const show = (node, value, live) => { if (node.textContent !== value) node.textContent = value; node.classList.toggle('mp-air', live && Boolean(value)); };
            show(el.now, hasNow ? formatTime(time.now) : onAir, !hasNow);
            show(el.total, time?.total > 0 ? formatTime(time.total) : hasNow ? onAir : '', hasNow && !known);
            const canSeek = known && !time.live;
            el.track.tabIndex = canSeek ? 0 : -1;
            if (canSeek) el.track.setAttribute('role', 'slider'); else el.track.removeAttribute('role');
            if (!known) { el.fill.style.transform = ''; return; }
            el.fill.style.transform = `scaleX(${Math.min(1, time.now / time.total)})`;
            if (canSeek) {
                el.track.setAttribute('aria-valuemin', '0');
                el.track.setAttribute('aria-valuemax', String(Math.round(time.total)));
                el.track.setAttribute('aria-valuenow', String(Math.round(time.now)));
                el.track.setAttribute('aria-valuetext', formatTime(time.now));
            }
        }
        const ticking = win.setInterval(tick, 500);
        const seekTo = (event) => {
            const time = getPlayer()?.getTime?.();
            if (!time || time.live) return;
            const box = el.track.getBoundingClientRect();
            call('seek', Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * time.total);
            tick();
        };
        el.track.addEventListener('pointerdown', (event) => { el.track.setPointerCapture(event.pointerId); seekTo(event); });
        el.track.addEventListener('pointermove', (event) => { if (event.buttons & 1) seekTo(event); });
        const skip = (seconds) => {
            const time = getPlayer()?.getTime?.();
            if (time && !time.live) { call('seek', time.now + seconds); tick(); }
        };
        el.track.addEventListener('keydown', (event) => {
            const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[event.key];
            if (step) { event.preventDefault(); skip(step); }
        });

        // Links menu: opens above the button when there is room, otherwise below, and fills a very small window.
        const menuItems = () => [...el.menu.querySelectorAll('a:not([hidden])')];
        const positionMenu = () => {
            const pad = 4, gap = 6;
            el.menu.style.maxHeight = '';
            const b = el.links.getBoundingClientRect();
            const m = el.menu.getBoundingClientRect();
            const width = win.innerWidth, height = win.innerHeight;
            const left = Math.max(pad, Math.min(b.right - m.width, width - m.width - pad));
            let top;
            if (m.height <= b.top - gap - pad) top = b.top - gap - m.height;
            else if (m.height <= height - b.bottom - gap - pad) top = b.bottom + gap;
            else {
                top = pad;
                el.menu.style.maxHeight = `${height - pad * 2}px`;
            }
            el.menu.style.left = `${left}px`;
            el.menu.style.top = `${top}px`;
        };
        const openMenu = (focusFirst) => {
            el.menu.hidden = false;
            el.links.setAttribute('aria-expanded', 'true');
            positionMenu();
            if (focusFirst) menuItems()[0]?.focus();
        };
        function closeMenu(restoreFocus = false) {
            if (el.menu.hidden) return;
            el.menu.hidden = true;
            el.links.setAttribute('aria-expanded', 'false');
            if (restoreFocus) el.links.focus();
        }
        el.links.addEventListener('click', (event) => {
            if (el.menu.hidden) openMenu(event.detail === 0); // detail 0 = keyboard activation
            else closeMenu();
        });
        el.menu.addEventListener('click', (event) => {
            if (event.target.closest('a')) closeMenu();
        });
        el.menu.addEventListener('keydown', (event) => {
            const items = menuItems();
            const index = items.indexOf(doc.activeElement);
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                items[(index + step + items.length) % items.length]?.focus();
            } else if (event.key === 'Tab') {
                closeMenu();
            }
        });
        doc.addEventListener('pointerdown', (event) => {
            if (!el.menu.hidden && !el.menu.contains(event.target) && !el.links.contains(event.target)) closeMenu();
        });
        doc.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeMenu(true);
        });
        win.addEventListener('resize', () => {
            if (!el.menu.hidden) positionMenu();
        });

        const call = (method, ...args) => {
            try {
                const result = getPlayer()?.[method]?.(...args);
                if (result && typeof result.catch === 'function') result.catch(() => {});
            } catch (error) {
                console.warn('[RadioTEDU Mini Player]', error);
            }
        };
        el.play.addEventListener('click', () => call('toggle'));
        el.prev.addEventListener('click', () => (current?.kind === 'podcast' ? skip(-15) : call('prev')));
        el.next.addEventListener('click', () => (current?.kind === 'podcast' ? skip(30) : call('next')));
        doc.addEventListener('keydown', (event) => {
            if (event.code === 'Space' && !event.target.closest?.('button, a')) {
                event.preventDefault();
                call('toggle');
            }
        });

        const onState = (event) => {
            try { render(event.detail); } catch (error) { console.warn('[RadioTEDU Mini Player]', error); }
        };
        document.addEventListener('radiotedu:playerstate', onState);

        const closeWithOpener = () => win.close();
        window.addEventListener('pagehide', closeWithOpener);

        call('setBackgroundMetadata', true);

        win.addEventListener('pagehide', () => {
            win.clearInterval(ticking);
            call('setBackgroundMetadata', false);
            document.removeEventListener('radiotedu:playerstate', onState);
            window.removeEventListener('pagehide', closeWithOpener);
            if (pip && pip.win === win) pip = null;
            setLaunchersPressed(false);
        }, { once: true });

        // used when the site language changes: same state, new labels
        if (pip && pip.win === win) pip.relabel = () => render(lastRaw);

        try { render(getPlayer()?.getState()); } catch (error) { console.warn('[RadioTEDU Mini Player]', error); }
    };

    // Must run synchronously inside the click handler: requestWindow needs user activation.
    const toggleMiniPlayer = async () => {
        if (!supported || !getPlayer()) return;
        if (pip) {
            pip.win.close();
            return;
        }
        if (opening) return;
        opening = true;
        let win = null;
        try {
            win = await window.documentPictureInPicture.requestWindow({ width: 360, height: 452, disallowReturnToOpener: true });
            pip = { win };
            buildWindow(win);
            setLaunchersPressed(true);
        } catch (error) {
            pip = null;
            try { win?.close(); } catch { /* already closed */ } // never leave an empty window behind
            console.warn('[RadioTEDU Mini Player]', error);
        } finally {
            opening = false;
        }
    };

    // ---- Launcher button in the site's player bar ----

    // Only in the bar itself: a post must not be able to open the window or stand in for the button. An app with its own player places them itself.
    const launchers = () => [...((window.RadioTEDUPlayer?.version === API_VERSION ? document : themeAdapter()?.player)?.querySelectorAll('[data-rt-miniplayer-open]') || [])];

    const ensureLauncher = () => {
        const available = supported && Boolean(getPlayer());
        const existing = launchers();
        existing.forEach((node) => { node.hidden = !available; });
        if (!available || existing.length) return;

        const actions = themeAdapter()?.player.querySelector('.rt-player__actions');
        if (!actions) return;
        const l = labels();
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'rt-icon-button rt-miniplayer-open';
        button.setAttribute('data-rt-miniplayer-open', '');
        button.setAttribute('aria-label', l.open);
        button.setAttribute('aria-pressed', String(Boolean(pip)));
        button.title = l.open;
        button.innerHTML = ICONS.launcher;
        actions.insertBefore(button, actions.querySelector('.rt-volume'));
    };

    document.addEventListener('click', (event) => {
        const trigger = event.target.closest?.('[data-rt-miniplayer-open]');
        if (!trigger || !launchers().includes(trigger)) return;
        event.preventDefault();
        toggleMiniPlayer();
    });

    // Re-label when the site language changes without a reload (e.g. a TR/EN toggle).
    new MutationObserver(() => {
        const l = labels();
        document.querySelectorAll('.rt-miniplayer-open[data-rt-miniplayer-open]').forEach((node) => {
            node.setAttribute('aria-label', l.open);
            node.title = l.open;
        });
        try {
            pip?.relabel?.();
        } catch (error) {
            console.warn('[RadioTEDU Mini Player]', error);
        }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

    document.addEventListener('radiotedu:routechange', ensureLauncher);
    // for players that register window.RadioTEDUPlayer after this script has run (e.g. SPA apps)
    document.addEventListener('radiotedu:playerready', ensureLauncher);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureLauncher, { once: true });
    else ensureLauncher();
})();
