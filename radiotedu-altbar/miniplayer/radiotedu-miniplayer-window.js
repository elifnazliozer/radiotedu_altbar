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
        tr: { open: 'Mini oynatıcı', play: 'Oynat', pause: 'Duraklat', prev: 'Önceki istasyon', next: 'Sonraki istasyon', links: 'Şarkıyı bul', spotify: 'Spotify\'da dinle', amazon: 'Amazon\'da ara', windowTitle: 'Mini Oynatıcı', live: 'Canlı yayın', onAir: 'Canlı', back: '15 saniye geri', forward: '30 saniye ileri', seek: 'Bölümde ilerle', like: 'Beğen', noLinks: 'Bu şarkı için bağlantı yok', volume: 'Ses', mute: 'Sesi kapat', unmute: 'Sesi aç', stations: 'İstasyonlar' },
        en: { open: 'Mini player', play: 'Play', pause: 'Pause', prev: 'Previous station', next: 'Next station', links: 'Find this track', spotify: 'Listen on Spotify', amazon: 'Search on Amazon', windowTitle: 'Mini Player', live: 'Live radio', onAir: 'Live', back: 'Back 15 seconds', forward: 'Forward 30 seconds', seek: 'Seek', like: 'Like', noLinks: 'No links for this track', volume: 'Volume', mute: 'Mute', unmute: 'Unmute', stations: 'Stations' },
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

    // The altbar has its own logo for every station. A page's RadioTEDUPlayer names the site's older picture instead: ours takes its place, a song's cover stays.
    const logos = new Map(); // station id -> address
    const logosReady = Promise.resolve(window.RadioTEDUBar?.stations()).then((list) => list?.forEach((item) => logos.set(item.id, item.artwork))).catch(() => {});
    // Kept at hand from the page's first quiet moment: otherwise the window asks for each of them only when it is to be shown, and stays empty until it comes.
    const atHand = new Map(); // address -> the same picture in memory
    const local = (src) => atHand.get(src) || src;
    let fetching = null;
    const fetchLogos = () => (fetching ||= logosReady.then(() => Promise.all([...new Set(logos.values())].map(async (src) => {
        if (!src.startsWith(`${location.origin}/`)) return;
        try {
            const response = await fetch(src);
            if (response.ok) atHand.set(src, URL.createObjectURL(await response.blob()));
        } catch { /* loaded in the window then, as any picture */ }
    }))));
    // The covers of what is on at every station, at hand as well: address -> picture, there once it can be painted.
    const covers = new Map();
    const coverOf = (id) => largeArtwork(safeUrl(window.RadioTEDUSong?.onAir?.(id)?.artwork));
    const fetchCover = async (id, tell) => {
        const src = coverOf(id);
        if (src && !covers.has(src)) {
            const picture = new Image();
            picture.referrerPolicy = 'no-referrer';
            picture.src = src;
            try { await picture.decode(); } catch { return; } // the station's logo stays
            covers.set(src, picture);
            if (covers.size > 40) covers.delete(covers.keys().next().value);
        }
        tell?.(id);
    };
    const lookAround = (ids, tell, age) => window.RadioTEDUSong?.lookOnAir?.(ids, (id) => fetchCover(id, tell), age);
    const lookEverywhere = (tell) => logosReady.then(() => lookAround([...logos.keys()], tell, 45000));
    const ownLogo = (address, id) => (logos.has(id) && address.startsWith(`${location.origin}/`) && /\/images\/stations\/|\/assets\/radiotedu-situation\./.test(address) ? logos.get(id) : address);

    const normalize = (raw) => {
        const s = raw && typeof raw === 'object' ? raw : {};
        const title = text(s.title);
        const subtitle = text(s.subtitle);
        // hasTrack: false → only a station/podcast name is known, so "find this track" links make no sense
        const query = s.hasTrack === false || window.RadioTEDUSong?.isStationName?.(title) ? '' : `${title} ${subtitle}`.trim();
        return {
            title,
            subtitle,
            artwork: safeUrl(s.kind === 'podcast' ? s.artwork : ownLogo(safeUrl(s.artwork), s.stationId)),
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

    const isOpera = /\bOPR\//.test(navigator.userAgent);
    const isRound = () => document.body.classList.contains('ux-body'); // the new site design
    // Its station colours (the site's --station-accent)
    const NEW_STATIONS = {
        'radiotedu-main': ['#e31e26', '.42 .17 28', '.32 .1 12'],
        'radiotedu-classic': ['#7854a3', '.42 .13 303', '.33 .11 285'],
        'radiotedu-jazz': ['#c4833c', '.46 .1 67', '.36 .08 48'],
        'radiotedu-lofi': ['#649a90', '.44 .06 181', '.36 .06 200'],
        'radiotedu-rock': ['#3655d6', '.42 .17 268', '.33 .13 285'],
        'radiotedu-spark': ['#c7da44', '.46 .11 118', '.36 .09 138'],
        'radiotedu-ai-en': ['#0e9aa7', '.45 .08 209', '.36 .07 235'],
        'radiotedu-ai-fr': ['#d94e7a', '.44 .15 7', '.36 .13 350'],
        'radiotedu-maincharacter': ['#e86f3a', '.46 .13 42', '.38 .12 22'],
        'radiotedu-situation': ['#8b91a2', '.36 .03 265', '.29 .03 250'],
    };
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
        'radiotedu-situation': ['#8b91a2', '.36 .03 265', '.29 .03 250'],
    };
    const stationColors = (id) => {
        const all = isRound() ? NEW_STATIONS : STATIONS;
        return Object.hasOwn(all, id) ? all[id] : all['radiotedu-main']; // also for podcasts
    };
    const isBright = (hex) => {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        return r * 0.299 + g * 0.587 + b * 0.114 > (isRound() ? 110 : 170); // in the new design the site writes dark from its amber on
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
                artwork: art?.src || '', // not currentSrc, which still names the picture before for a moment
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
            const audio = pick('[data-rt-player-audio]');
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
        // One drawing for both signs and the disc under them: they share a centre, and a press only shows the one or the other.
        play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><mask id="mp-cut" maskUnits="userSpaceOnUse" x="-1" y="-1" width="26" height="26"><path fill="#fff" d="M-1-1h26v26H-1z"/><g><path class="to-play" d="M8 5v14l11-7z"/><path class="to-pause" d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></g></mask><circle class="disc" cx="12" cy="12" r="12" mask="url(#mp-cut)"/><g><path class="to-play" d="M8 5v14l11-7z"/><path class="to-pause" d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></g></svg>',
        spotify: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>',
        amazon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.2 9.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 1.9-1.4L21 7H7M10 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM19 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>',
        heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.300S3.500 15.300 3.500 9.200A4.700 4.700 0 0 1 12 6.500a4.700 4.700 0 0 1 8.500 2.700c0 6.100-8.500 11.100-8.500 11.100Z"/></svg>',
        volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/><path class="wave wave1" d="M15.200 9.200a4 4 0 0 1 0 5.600"/><path class="wave" d="M17.800 6.600a7.600 7.600 0 0 1 0 10.800"/><path class="cross" d="m15.500 9.500 5 5m0-5-5 5"/></svg>',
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
              --ease: cubic-bezier(.22, 1, .36, 1); --leave: .45s ease .12s; /* what the mouse brings glides in, and lingers a moment before it fades */
              position: relative; isolation: isolate; width: 100%; height: 100%; overflow: hidden; background: #111113;
              display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr) auto; grid-template-areas: "cover cover" "info acts"; }

        /* The cover's colours wander over the site's black, only while the radio plays. */
        .mp-glow { position: absolute; z-index: -1; width: 130vmax; height: 130vmax; left: 50%; top: 50%; margin: -65vmax; pointer-events: none; opacity: 0; transition: background-color 1.6s ease, opacity .9s ease;
                   -webkit-mask-image: radial-gradient(closest-side, #000, rgba(0, 0, 0, .5) 45%, transparent); mask-image: radial-gradient(closest-side, #000, rgba(0, 0, 0, .5) 45%, transparent);
                   animation: mp-roam 26s ease-in-out infinite alternate; animation-play-state: paused; }
        .mp-glow1 { background-color: var(--glow1); --from: translate(-46vw, -40vh); --to: translate(-8vw, -58vh) scale(1.12); }
        .mp-glow2 { background-color: var(--glow2); --from: translate(48vw, 46vh); --to: translate(8vw, 30vh) scale(1.15); animation-duration: 34s; }
        .is-playing .mp-glow { animation-play-state: running; opacity: 1; } /* paused: the lights go out */
        @keyframes mp-roam { from { transform: var(--from); } to { transform: var(--to); } }

        /* Like and shop: beside the song's name */
        .mp-acts { grid-area: acts; align-self: center; display: flex; gap: 2px; margin: 0 12px 4px 0; }
        .mp-act { flex: none; width: 36px; height: 36px; display: grid; place-items: center; transition: background-color .18s, color .18s; }
        .mp-act:is(:hover, [aria-expanded="true"]) { background: rgba(255, 255, 255, .14); }
        .mp-act svg { width: 21px; height: 21px; }
        .mp-act:disabled { opacity: .35; background: none; cursor: default; }
        .mp-like[aria-pressed="true"] { color: #ff4d54; }
        .mp-like[aria-pressed="true"] svg { fill: currentColor; }

        /* Cover with the hard shadow in the station's colour */
        .mp-stage { grid-area: cover; min-height: 0; margin: 20px 20px 0; container-type: size; display: grid; place-items: center; }
        .mp-cover { position: relative; width: var(--size); height: var(--size); margin: 0 var(--drop) var(--drop) 0;
                    background: #1d1d20; box-shadow: var(--drop) var(--drop) 0 var(--accent); transition: box-shadow .5s; }
        .mp-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .mp-ph { width: 100%; height: 100%; display: grid; place-items: center; color: var(--accent); }
        .mp-ph svg { width: 42%; height: 42%; }

        .mp-info { grid-area: info; min-width: 0; padding: 16px 8px 20px 20px; }
        /* extra padding (cancelled by negative margin) keeps descenders like y/g/p from being clipped */
        .mp-title-wrap { overflow: hidden; white-space: nowrap; width: 100%; min-width: 0; padding: 2px 0 6px; margin: -2px 0 -6px;
                         -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); }
        .mp-title-wrap.is-scrolled { -webkit-mask-image: linear-gradient(to right, transparent, #000 16px, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to right, transparent, #000 16px, #000 calc(100% - 22px), transparent); }
        .mp-title { display: inline-block; margin: 0; white-space: nowrap; font-size: 22px; line-height: 1.2; font-weight: 800; letter-spacing: -.02em; }
        .mp-artist { margin-top: 2px; font-size: 15px; line-height: 1.35; font-weight: 500; color: var(--soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        /* How far the song is: always there as a thin line along the bottom edge. */
        .mp-edge { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(255, 255, 255, .2); pointer-events: none; }
        .mp-edge i { display: block; height: 100%; background: var(--accent); transform-origin: left; transform: scaleX(0); transition: background-color .5s; }
        /* A podcast can be wound: over its cover the line comes with numbers and can be dragged, in place of the one below. The radio only has the one below. */
        .mp-time { grid-area: cover; z-index: 1; align-self: end; display: flex; align-items: center; gap: 10px; height: 20px; margin: 0 20px; padding: 0 calc(14px + var(--drop)) 0 14px; bottom: calc(10px + var(--drop)); position: relative;
                   font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; color: #fff; opacity: 0; translate: 0 8px; transition: opacity var(--leave), translate var(--leave); pointer-events: none; }
        .mp-time .mp-track { pointer-events: auto; }
        .mp-track { flex: 1; min-width: 0; position: relative; height: 20px; display: flex; align-items: center; touch-action: none; }
        .mp-track::before { content: ""; position: absolute; inset: 8px 0; background: rgba(255, 255, 255, .26); }
        .mp-track[role="slider"] { cursor: pointer; }
        .mp-fill { position: relative; width: 100%; height: 4px; background: var(--accent); transform-origin: left; transform: scaleX(0); transition: background-color .5s; }
        .mp-time span:empty { display: none; }
        @media (min-height: 240px) { .mp:not(.can-seek) .mp-time { display: none; } }
        .mp-edge { transition: opacity .3s ease-out; }
        .can-seek.is-shown .mp-edge { opacity: 0; }
        .mp-air { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 900; letter-spacing: .08em; text-transform: uppercase; }
        .mp-air::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
        .is-playing .mp-air::before { animation: mp-blink 1.8s ease-in-out infinite; }
        @keyframes mp-blink { 50% { opacity: .3; } }

        /* Controls: volume, the altbar's middle, stations. They lie on the cover and show only while the mouse is on it (or the keyboard on them, or a panel of theirs is open). */
        .mp-cover::after { content: ""; position: absolute; inset: 0; background: linear-gradient(rgba(17, 17, 19, .58), rgba(17, 17, 19, .66) 55%, rgba(17, 17, 19, .86)); opacity: 0; transition: opacity var(--leave); }
        .mp-cover img { transition: scale .7s var(--ease); }
        .mp-controls { grid-area: cover; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 10px; margin: 20px 20px 0; padding: 0 var(--drop) var(--drop) 0;
                       opacity: 0; transition: opacity var(--leave); pointer-events: none; }
        .mp-controls button { pointer-events: auto; }
        /* The buttons spread out from the middle. */
        .mp-controls { --out: 0; }
        .mp-play { scale: calc(1 - .1 * var(--out)); }
        .mp-prev { translate: calc(10px * var(--out)); }
        .mp-next { translate: calc(-10px * var(--out)); }
        .mp-side:first-child { translate: calc(22px * var(--out)); }
        .mp-side:last-child { translate: calc(-22px * var(--out)); }
        .mp:not(.is-shown) .mp-controls { --out: 1; }
        .is-shown :is(.mp-controls, .mp-time), .is-shown .mp-cover::after { opacity: 1; translate: none; transition: opacity .32s ease-out, translate .5s var(--ease); }
        .is-round.is-shown .mp-cover img { scale: 1.03; }
        .mp-nav { flex: none; width: 44px; height: 44px; display: grid; place-items: center; transition: background-color .18s, translate .5s var(--ease); }
        .mp-nav:is(:hover, [aria-expanded="true"]) { background: rgba(255, 255, 255, .14); }
        .mp-nav svg { width: 24px; height: 24px; }
        .mp-side svg { width: 21px; height: 21px; }
        .wave, .cross { display: none; }
        [data-level="low"] .wave1, [data-level="high"] .wave, [data-level="off"] .cross { display: inline; }
        [data-level="off"] { color: #ff4d54; }
        .mp-nav b { font-size: 14px; font-weight: 800; }
        .mp-nav b:empty, [data-kind="podcast"] :is(.mp-prev, .mp-next) svg { display: none; }
        .mp-play { --d: 5px; flex: none; width: 52px; height: 52px; margin: 0 var(--d) var(--d) 0; display: grid; place-items: center; border: 2px solid #fff; background: #111113;
                   box-shadow: var(--d) var(--d) 0 var(--accent); transition: transform .15s, box-shadow .15s, scale .5s var(--ease); }
        .mp-play:hover { transform: translate(2px, 2px); box-shadow: calc(var(--d) - 2px) calc(var(--d) - 2px) 0 var(--accent); }
        .mp-play:active { transform: translate(var(--d), var(--d)); box-shadow: 0 0 0 var(--accent); }
        .mp-play svg { width: 28px; height: 28px; }
        .mp-play .disc, .mp:not(.is-playing) .to-pause, .is-playing .to-play { display: none; }

        .mp-panel { position: fixed; top: 0; left: 0; z-index: 10; max-width: calc(100vw - 8px); padding: 5px; border: 1px solid var(--line, rgba(255, 255, 255, .16)); background: #111113; box-shadow: 5px 5px 0 var(--accent, #ed1c24); overflow-y: auto;
                    transition: opacity .28s ease-out, translate .4s var(--ease), display .4s allow-discrete; }
        .mp-panel[hidden] { opacity: 0; translate: 0 8px; pointer-events: none; transition-timing-function: ease; transition-duration: .22s; }
        @starting-style { .mp-panel:not([hidden]) { opacity: 0; translate: 0 8px; } }
        .mp-menu { min-width: 190px; }
        .mp-menu a { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 10px; color: #fff; text-decoration: none; font-size: 14px; font-weight: 700; white-space: nowrap; }
        .mp-menu a:is(:hover, :focus-visible) { background: rgba(255, 255, 255, .12); outline: none; }
        .mp-menu svg { width: 20px; height: 20px; flex-shrink: 0; }

        /* Volume: a slim upright slider over its button; lying across the ones beside it where there is no height for that. */
        .mp-level { box-sizing: border-box; width: 26px; height: var(--h, 108px); padding: 0; overflow: hidden; }
        .mp-level:not(.is-flat) .mp-rail { position: absolute; left: 50%; top: 50%; width: calc(var(--h, 108px) - 18px); translate: -50% -50%; rotate: -90deg; }
        .mp-level.is-flat { display: flex; align-items: center; width: 116px; height: 26px; padding: 0 9px; }
        .mp-level[hidden] { display: none; }
        .mp-rail { position: relative; flex: 1; height: 28px; }
        .mp-rail::before, .mp-rail i { content: ""; position: absolute; left: 0; top: 13px; height: 2px; }
        .mp-rail::before { right: 0; background: rgba(255, 255, 255, .28); }
        .mp-rail i { background: var(--accent); }
        .mp-rail input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; background: none; cursor: pointer; -webkit-appearance: none; appearance: none; }
        .mp-rail input::-webkit-slider-thumb { -webkit-appearance: none; width: 7px; height: 16px; border: 0; background: #fff; }

        /* Stations: the neighbours look in from both sides of the cover. Drag it, or press one of them, and it takes the middle. */
        .mp-strip { position: relative; }
        .mp-stage { position: relative; --size: min(100cqw - var(--drop), 100cqh - var(--drop)); --step: calc(var(--size) + var(--drop) + 12px); }
        .has-peeks .mp-stage { --size: min(100cqw - var(--drop), 100cqh - var(--drop), 100vw - 72px); }
        .has-peeks .mp-stage { touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
        .has-peeks.is-dragging .mp-stage { cursor: grabbing; }
        .mp-peek { position: absolute; top: 0; width: var(--size); height: var(--size); overflow: hidden; background: #1d1d20; opacity: .45; transition: opacity .25s; }
        .mp-peek:first-child { left: calc(-1 * var(--step)); }
        .mp-peek:last-child { left: var(--step); }
        .mp-peek:hover { opacity: .8; }
        .mp-peek img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .mp-strip img { -webkit-user-drag: none; }
        .mp:not(.has-peeks) :is(.mp-peek, .mp-dots) { display: none; }
        /* All of them as dots, for those further away */
        .mp-dots { position: absolute; z-index: 1; left: 0; right: var(--drop); bottom: calc((100cqh - var(--size) - var(--drop)) / 2 + var(--drop) + 8px); display: flex; justify-content: center; opacity: 0; transition: opacity var(--leave); pointer-events: none; }
        .mp-dots button { width: 14px; height: 22px; display: grid; place-items: center; }
        .is-shown .mp-dots { opacity: 1; transition: opacity .32s ease-out; }
        .is-shown .mp-dots button { pointer-events: auto; }
        .mp-dots i { width: 6px; height: 6px; background: rgba(255, 255, 255, .45); transition: background-color .2s, scale .2s; }
        .mp-dots button:hover i { background: #fff; scale: 1.3; }
        .mp-dots [aria-current="true"] i { background: var(--own); scale: 1.5; }
        .mp-dots button:focus-visible { outline-offset: -2px; }
        @media (max-height: 239.98px) { .mp-dots { display: none; } }
        @media (max-height: 139.98px) { .mp-peek { display: none; } }

        /* From here down the window shrinks in Spotify's steps: first everything gets
           smaller; below 140px two rows; below 110px a single one, whose buttons go as it gets narrower. */
        @media (max-height: 419.98px) {
            .mp { --drop: 7px; }
            .mp-acts { margin: 0 10px 4px 0; }
            .mp-stage { margin: 14px 16px 0; }
            .mp-info { padding: 10px 8px 14px 16px; }
            .mp-title { font-size: 18px; }
            .mp-artist { font-size: 13px; }
            .mp-time { margin: 0 16px; bottom: calc(6px + var(--drop)); }
            .mp-controls { gap: 6px; margin: 14px 16px 0; }
            .mp-play { --d: 4px; width: 44px; height: 44px; }
            .mp-play svg { width: 24px; height: 24px; }
            .mp-nav { width: 38px; height: 38px; }
        }
        /* A small window: like and shop give their room to the song's name until the mouse comes. */
        @media (max-height: 299.98px), (max-width: 299.98px) {
            .mp-acts { max-width: 80px; overflow: hidden; transition: max-width .4s var(--ease), opacity .3s ease-out; }
            .mp-act:focus-visible { outline-offset: -2px; }
            .mp:not(:hover, :has(:focus-visible), .is-busy) .mp-acts { max-width: 0; opacity: 0; transition: max-width .45s ease .12s, opacity .3s ease .12s; }
        }
        /* No height left for the numbers: only the line along the bottom edge, which takes over a podcast's seeking. */
        @media (max-height: 239.98px) {
            .mp-stage, .mp-controls { margin-top: 10px; }
            .mp-info { padding: 6px 8px 12px 16px; }
            .mp-title { font-size: 16px; }
            .mp-artist { font-size: 12px; margin-top: 0; }
            .mp-controls { gap: 4px; }
            .mp-edge { display: none; }
            .mp-time { grid-area: auto; position: absolute; left: 0; right: 0; bottom: 0; display: block; height: 4px; margin: 0; padding: 0; opacity: 1; translate: none; }
            .mp-time span { display: none; }
            .mp-track { height: 4px; }
            .mp-track::before { inset: 0; }
            .mp-play { --d: 3px; width: 36px; height: 36px; }
            .mp-play svg { width: 20px; height: 20px; }
            .mp-nav { width: 34px; height: 34px; }
        }
        /* Two rows */
        @media (max-height: 139.98px) {
            .mp { --drop: 4px; grid-template: auto auto / auto minmax(0, 1fr) auto; grid-template-areas: "cover info acts" "ctl ctl ctl"; align-content: center; align-items: center; row-gap: 4px; padding-bottom: 4px; }
            .mp-stage { container-type: normal; margin: 0 0 0 12px; }
            .mp .mp-stage { --size: 44px; }
            .mp-cover::after { display: none; }
            .mp-info { padding: 0 8px 0 12px; }
            .mp-title { font-size: 14px; }
            .mp-acts { margin: 0 8px 0 0; }
            .mp-side { opacity: 0; transition: opacity .35s ease, translate .5s var(--ease), background-color .18s; }
            .mp:is(:hover, :has(:focus-visible), .is-busy) .mp-side { opacity: 1; translate: none; }
            .mp.mp.mp .mp-controls { --out: 0; } /* always in sight here */
            .mp:not(:hover, :has(:focus-visible), .is-busy) .mp-side { --out: 1; }
            .mp.mp.mp .mp-cover img { scale: none; }
            .mp-controls { grid-area: ctl; gap: 10px; margin: 0; padding: 0; opacity: 1; }
        }
        /* Single row */
        @media (max-height: 109.98px) {
            .mp { grid-template: minmax(0, 1fr) / auto minmax(0, 1fr) auto auto; grid-template-areas: "cover info acts ctl"; }
            .mp .mp-acts, .mp-side { display: none; }
            .mp .mp-stage { --size: min(40px, 100vh - 16px); }
            .mp-title { font-size: 13px; }
            .mp-artist { font-size: 11px; }
            .mp-controls { gap: 2px; padding-right: 10px; }
            .mp-play { width: 36px; height: 36px; margin-inline: 3px 4px; }
            .mp-play svg { width: 20px; height: 20px; }
            .mp-nav { width: 30px; height: 30px; }
        }
        @media (max-height: 109.98px) and (max-width: 339.98px) { .mp-prev { display: none; } }

        /* ---- The new site design ---- as in radiotedu-altbar.css: rounded, soft shadows. */
        .mp.is-round { --drop: 0px; background: #121218; }
        .is-round :is(.mp-cover, .mp-peek) { border-radius: min(var(--r), 7vh); }
        .is-round .mp-cover::after { inset: -1px; will-change: opacity; } /* cut by the cover together with its picture: cut twice, a white cover shone through at the corners */
        .is-round .mp-cover img { will-change: scale; }
        .is-round .mp-cover { overflow: hidden; box-shadow: 0 10px 28px rgba(0, 0, 0, .45); }
        .is-round :is(.mp-act, .mp-nav, .mp-menu a) { border-radius: var(--r2); }
        .is-round .mp-dots i { border-radius: 50%; }
        .is-round .mp-rail :is(i, input) { border-radius: 2px; }
        .is-round .mp-rail input::-webkit-slider-thumb { width: 13px; height: 13px; border-radius: 50%; }
        .is-round .mp-edge i { border-radius: 0 2px 2px 0; }
        .is-round .mp-panel { border-radius: var(--r); background: #121218; box-shadow: 0 12px 32px rgba(0, 0, 0, .45); }
        .is-round .mp-menu { padding: 8px; }
        .is-round .mp-track::before, .is-round .mp-fill { border-radius: 2px; }
        /* Play: a white disc with the sign cut out of it, so that the cover shows through. Beside it, close by, solid arrows. All with soft corners. */
        .is-round .mp-play, .is-round .mp-play:hover { --d: 0px; border: 0; border-radius: 50%; background: none; box-shadow: none; }
        .is-round .mp-play mask g { color: #000; }
        .is-round .mp-play svg > g { display: none; }
        .is-round .mp-play svg { width: 100%; height: 100%; overflow: visible; } /* or the disc's edge is cut flat on four sides */
        .is-round .mp-play .disc { display: inline; fill: #fff; }
        .is-round .mp-play g { transform: translate(12px, 12px) scale(.6) translate(-12px, -12px); }
        .is-round :is(.mp-play g, .mp-prev, .mp-next) path { stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
        .is-round .to-play { d: path("M9 7v10l7.6-5z"); stroke-width: 3; }
        .is-round .to-pause { d: path("M8 7v10M16 7v10"); stroke-width: 4.4; }
        .is-round .mp-prev path { d: path("M5 6.5v11M18.5 7v10L11 12z"); stroke-width: 3; }
        .is-round .mp-next path { d: path("M19 6.5v11M5.5 7v10L13 12z"); stroke-width: 3; }
        .is-round .mp-nav svg { stroke-linejoin: round; stroke-linecap: round; }
        .is-round :is(.mp-prev, .mp-next) svg { width: 22px; height: 22px; }
        .is-round .mp-play:is(:hover, :active) { transform: none; } /* it stays put under the finger */
        @media (min-height: 420px) { .is-round .mp-controls { gap: 6px; } .is-round :is(.mp-prev, .mp-next) { width: 38px; height: 38px; } .is-round .mp-side:first-child { margin-right: 8px; } .is-round .mp-side:last-child { margin-left: 8px; } }
        .is-round .mp-play:active svg { opacity: .8; }

        /* ---- Opera ---- moves the window when the top 35px of the page are dragged, buttons or not, so that no click arrives there.
           Nothing to press may lie in it. */
        @media (max-height: 139.98px) {
            .mp.is-opera { align-content: end; padding-bottom: 8px; }
            .is-opera .mp-acts { align-self: end; }
        }
        /* The single row is the exception: there everything is in the middle, above the time line, as in other browsers. At the smallest heights only the
           lower part of a button is then below those 35px, so what is right below a button belongs to it too. */
        @media (max-height: 109.98px) {
            .mp.is-opera { align-content: stretch; padding-bottom: 4px; }
            .is-opera .mp-play { width: 32px; height: 32px; }
            .is-opera .mp-controls > button::after { content: ""; position: absolute; inset: 0 -1px -16px; }
        }

        @media (prefers-reduced-motion: reduce) { .mp *, .mp *::before, .mp *::after { animation: none !important; transition: none !important; } }
    `;

    const TEMPLATE = `
        <div class="mp" data-mp-root>
            <i class="mp-glow mp-glow1" aria-hidden="true"></i><i class="mp-glow mp-glow2" aria-hidden="true"></i>
            <div class="mp-stage">
                <div class="mp-strip" data-mp-strip>
                    <button type="button" class="mp-peek" tabindex="-1"><img alt="" referrerpolicy="no-referrer" draggable="false"></button>
                    <div class="mp-cover">
                        <img data-mp-art alt="" referrerpolicy="no-referrer" draggable="false" hidden>
                        <div class="mp-ph" data-mp-ph aria-hidden="true">${ICONS.signal}</div>
                    </div>
                    <button type="button" class="mp-peek" tabindex="-1"><img alt="" referrerpolicy="no-referrer" draggable="false"></button>
                </div>
                <div class="mp-dots" role="group" data-mp-dots></div>
            </div>
            <div class="mp-info">
                <div class="mp-title-wrap" data-mp-title-wrap><h1 class="mp-title" data-mp-title></h1></div>
                <div class="mp-artist" data-mp-artist></div>
            </div>
            <div class="mp-acts">
                <button type="button" class="mp-act mp-like" data-mp-like aria-pressed="false">${ICONS.heart}</button>
                <button type="button" class="mp-act" data-mp-links aria-haspopup="menu" aria-expanded="false" aria-controls="mp-menu">${ICONS.amazon}</button>
            </div>
            <div class="mp-time">
                <span data-mp-now></span>
                <div class="mp-track" data-mp-track><div class="mp-fill" data-mp-fill></div></div>
                <span data-mp-total></span>
            </div>
            <div class="mp-controls">
                <button type="button" class="mp-nav mp-side" data-mp-vol aria-expanded="false" aria-controls="mp-level">${ICONS.volume}</button>
                <button type="button" class="mp-nav mp-prev" data-mp-prev>${ICONS.prev}<b></b></button>
                <button type="button" class="mp-play" data-mp-play>${ICONS.play}</button>
                <button type="button" class="mp-nav mp-next" data-mp-next>${ICONS.next}<b></b></button>
                <span class="mp-nav mp-side" data-mp-even aria-hidden="true"></span>
            </div>
            <div class="mp-edge" aria-hidden="true"><i data-mp-edge></i></div>
            <div class="mp-panel mp-level" id="mp-level" data-mp-level hidden><div class="mp-rail"><i></i><input type="range" min="0" max="1" step="0.01"></div></div>
            <div class="mp-panel mp-menu" id="mp-menu" role="menu" data-mp-menu hidden>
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
            links: q('[data-mp-links]'), menu: q('[data-mp-menu]'), like: q('[data-mp-like]'), edge: q('[data-mp-edge]'),
            vol: q('[data-mp-vol]'), level: q('[data-mp-level]'), slider: q('[data-mp-level] input'), levelFill: q('[data-mp-level] i'),
            strip: q('[data-mp-strip]'), cover: q('.mp-cover'), peeks: [...doc.querySelectorAll('.mp-peek')], dots: q('[data-mp-dots]'), even: q('[data-mp-even]'),
            spotify: q('[data-mp-spotify]'), spotifyLabel: q('[data-mp-spotify-label]'),
            amazon: q('[data-mp-amazon]'), amazonLabel: q('[data-mp-amazon-label]'),
        };

        if (isOpera) el.root.classList.add('is-opera');
        if (isRound()) {
            // The window has none of the page's variables: the radii are handed over.
            const site = getComputedStyle(document.body);
            el.root.classList.add('is-round');
            el.root.style.setProperty('--r', site.getPropertyValue('--radius-lg').trim() || '18px');
            el.root.style.setProperty('--r2', site.getPropertyValue('--radius-btn').trim() || '9px');
        }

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

        // A page that forbids pictures from memory gets them by their address.
        const byAddress = (img) => {
            const address = [...atHand].find(([, memory]) => memory === img.getAttribute('src'))?.[0];
            if (address) img.src = address;
            return Boolean(address);
        };
        el.peeks.forEach((peek) => peek.firstElementChild.addEventListener('error', (event) => byAddress(event.target)));
        el.art.addEventListener('error', () => { if (byAddress(el.art)) return; el.art.hidden = true; el.ph.hidden = false; }); // the logo's arcs, never a broken-image mark

        const name = (button, label) => { button.setAttribute('aria-label', label); button.title = label; };
        // Just after a change of station the player knows its name and logo only, for up to some seconds. What looked in from the side stays until it knows more.
        let arrived = -Infinity;
        let settling = null;
        const bridge = (s) => {
            const known = window.RadioTEDUSong?.onAir?.(s.stationId);
            const item = all.find(({ id }) => id === s.stationId);
            if (!item || !known?.title || performance.now() - known.at > 60000) return;
            if (s.title === short(item)) { s.title = known.title; s.subtitle = known.artist; }
            const cover = coverOf(s.stationId);
            if (s.title === known.title && s.artwork.startsWith(`${location.origin}/`) && covers.has(cover)) s.artwork = cover;
        };
        let lastRaw = null;
        const render = (raw) => {
            lastRaw = raw;
            const s = normalize(raw);
            if (s.kind === 'station') [s.title, s.subtitle] = window.RadioTEDUSong?.twoLines?.(s.title, s.subtitle, s.stationId) ?? [s.title, s.subtitle];
            const l = labels();
            doc.documentElement.lang = currentLang();
            const prev = current;
            const turned = prev?.kind === 'station' && s.kind === 'station' && prev.stationId !== s.stationId;
            if (turned) {
                arrived = win.performance.now();
                win.clearTimeout(settling);
                settling = win.setTimeout(() => render(lastRaw), 4100);
            }
            if (s.kind === 'station' && win.performance.now() - arrived < 4000) bridge(s);
            current = s;
            if (turned) turn(prev.stationId, s.stationId);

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
                    const src = local(largeArtwork(s.artwork));
                    const put = () => { if (current?.artwork === s.artwork && el.art.src !== src) el.art.src = src; };
                    if (!el.art.getAttribute('src') && src !== s.artwork && !src.startsWith('blob:')) el.art.src = s.artwork; // the bar's smaller one is there already
                    if (el.art.getAttribute('src')) {
                        const next = new win.Image(); // of this window: then it is at hand the moment the cover asks for it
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
            el.links.disabled = !s.spotifyUrl && !s.amazonUrl;
            if (el.links.disabled && !el.menu.hidden) closePanel();
            name(el.links, el.links.disabled ? l.noLinks : l.links);
            showLike();
            const bar = window.RadioTEDUBar; // the altbar's own functions; another player has no such buttons
            el.vol.hidden = el.even.hidden = !bar;
            el.dots.setAttribute('aria-label', l.stations);
            el.slider.setAttribute('aria-label', l.volume);
            showLevel();
            showPeeks();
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
            el.root.classList.toggle('can-seek', canSeek);
            el.track.tabIndex = canSeek ? 0 : -1;
            if (canSeek) el.track.setAttribute('role', 'slider'); else el.track.removeAttribute('role');
            el.fill.style.transform = el.edge.style.transform = known ? `scaleX(${Math.min(1, time.now / time.total)})` : '';
            if (!known) return;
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

        // ---- Panels: volume and where to find the song. One at a time; it opens above its button when there is room, otherwise below, and fills a very small window. ----
        let panel = null; // { node, button }
        let drag = null; // { x, dx, moved, at }: the cover under the pointer
        const place = () => {
            const { node, button } = panel;
            const pad = 4, gap = 6, roof = isOpera ? 36 : pad; // see the styles for Opera
            node.style.maxHeight = '';
            const b = button.getBoundingClientRect();
            if (node === el.level) {
                // Over its button; without the height for it across the buttons beside it. Never downwards: the song's name is there.
                const room = b.top - gap - roof;
                const flat = room < 72;
                node.classList.toggle('is-flat', flat);
                node.style.setProperty('--h', `${Math.min(108, Math.floor(room))}px`);
                node.style.width = flat ? `${el.next.getBoundingClientRect().left + 3 - b.right}px` : ''; // up to the next button
                if (flat) {
                    node.style.left = `${b.right + 2}px`;
                    node.style.top = `${b.top + (b.height - node.offsetHeight) / 2}px`;
                    return;
                }
            }
            const m = { width: node.offsetWidth, height: node.offsetHeight }; // not its box on screen: it is still gliding in
            const width = win.innerWidth, height = win.innerHeight;
            const above = b.top - gap - roof, below = height - b.bottom - gap - pad;
            let top;
            if (m.height <= above) top = b.top - gap - m.height;
            else if (m.height <= below) top = b.bottom + gap;
            else {
                node.style.maxHeight = `${height - roof - pad}px`;
                top = Math.max(roof, (height - m.height) / 2);
            }
            node.style.left = `${Math.max(pad, Math.min(node === el.menu ? b.right - m.width : b.left + (b.width - m.width) / 2, width - m.width - pad))}px`;
            node.style.top = `${top}px`;
        };
        function closePanel(restoreFocus = false) {
            if (!panel) return;
            const { node, button } = panel;
            panel = null;
            node.hidden = true;
            button.setAttribute('aria-expanded', 'false');
            el.root.classList.remove('is-busy');
            showControls();
            if (restoreFocus) button.focus();
        }
        const openPanel = (node, button) => {
            closePanel();
            panel = { node, button };
            node.hidden = false;
            button.setAttribute('aria-expanded', 'true');
            el.root.classList.add('is-busy'); // what it belongs to stays in sight
            showControls();
            place();
        };
        // The buttons on the cover: while the mouse is over it, the keyboard on them or a panel of theirs open.
        const zone = '.mp-stage:hover, :is(.mp-controls, .mp-dots) :is(:hover, :focus-visible), .mp-track:is(:hover, :focus-visible)';
        function showControls() { el.root.classList.toggle('is-shown', Boolean(!drag?.moved && (panel || q(zone)))); }
        ['pointerover', 'pointerout', 'pointermove', 'focusin', 'focusout'].forEach((type) => el.root.addEventListener(type, () => win.setTimeout(showControls)));
        doc.documentElement.addEventListener('pointerleave', () => win.setTimeout(showControls));
        const items = (node) => [...node.querySelectorAll('a:not([hidden]), button')];
        const withArrows = (node) => node.addEventListener('keydown', (event) => {
            const all = items(node);
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (step) {
                event.preventDefault();
                all[(all.indexOf(doc.activeElement) + step + all.length) % all.length]?.focus();
            } else if (event.key === 'Tab') closePanel();
        });
        withArrows(el.menu);
        doc.addEventListener('pointerdown', (event) => {
            if (panel && !panel.node.contains(event.target) && !panel.button.contains(event.target)) closePanel();
        });
        doc.addEventListener('keydown', (event) => { if (event.key === 'Escape') closePanel(true); });
        win.addEventListener('resize', () => { if (panel) place(); });

        el.links.addEventListener('click', (event) => {
            if (!el.menu.hidden) { closePanel(); return; }
            openPanel(el.menu, el.links);
            if (event.detail === 0) items(el.menu)[0]?.focus(); // detail 0 = keyboard activation
        });
        el.menu.addEventListener('click', (event) => { if (event.target.closest('a')) closePanel(); });

        // Like and volume are the altbar's own: a page's RadioTEDUPlayer knows neither.
        const page = findPlayer();
        const heart = page?.querySelector('[data-rt-player-favorite]') || null;
        function showLike() {
            el.like.hidden = !heart || heart.hidden;
            if (el.like.hidden) return;
            el.like.disabled = heart.disabled;
            el.like.setAttribute('aria-pressed', String(heart.classList.contains('is-active') || heart.getAttribute('aria-pressed') === 'true'));
            name(el.like, heart.getAttribute('aria-label') || labels().like);
        }
        const hearts = new MutationObserver(showLike);
        if (heart) hearts.observe(heart, { attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-label', 'hidden', 'disabled'] });
        el.like.addEventListener('click', () => heart?.click());

        // ---- Stations: the altbar's list, as a strip of covers. The middle one is what is on; only its two neighbours are there besides it. ----
        let all = [];
        let waiting = null; // the strip stays where it was let go until the station has changed
        const at = (id) => Math.max(0, all.findIndex((item) => item.id === id));
        const beside = (step) => all[(at(window.RadioTEDUBar?.currentId()) + step + all.length) % all.length];
        const short = (item) => window.RadioTEDUSong?.shortName?.(item.title, item.id) || item.title;
        const pictureOf = (item) => (covers.has(coverOf(item.id)) ? coverOf(item.id) : item.artwork); // what is on there, else its logo
        const setPeek = (side, src) => { const img = el.peeks[side].firstElementChild; if (img.getAttribute('src') !== local(src)) img.src = local(src); };
        function showPeeks() {
            const on = all.length > 2 && current?.kind === 'station';
            el.root.classList.toggle('has-peeks', on);
            if (!on) return;
            [-1, 1].forEach((step, side) => {
                const item = beside(step);
                if (!el.peeks[side].dataset.old) setPeek(side, pictureOf(item));
                el.peeks[side].setAttribute('aria-label', short(item));
            });
            const id = window.RadioTEDUBar.currentId();
            const focused = el.dots.contains(doc.activeElement);
            [...el.dots.children].forEach((dot) => {
                const isOn = dot.dataset.station === id;
                dot.setAttribute('aria-current', String(isOn));
                dot.tabIndex = isOn ? 0 : -1;
                if (isOn && focused) dot.focus({ preventScroll: true });
            });
        }
        const isCalm = () => compact.matches || win.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const offset = () => parseFloat(win.getComputedStyle(el.strip).translate) || 0;
        const glideHome = (from) => {
            el.strip.getAnimations().forEach((animation) => animation.cancel());
            el.strip.style.translate = '';
            return el.strip.animate([{ translate: `${from}px` }, { translate: '0px' }], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
        };
        // The station has changed, here or anywhere else: the new cover is put in the middle and the strip set back by one, so that nothing seems to have happened; then it glides.
        function turn(from, to) {
            win.clearTimeout(waiting);
            const moved = offset();
            const [a, b] = [at(from), at(to)];
            const ahead = (b - a + all.length) % all.length;
            if (all.length < 3 || a === b || isCalm()) { el.strip.style.translate = ''; return; }
            const step = ahead <= all.length / 2 ? 1 : -1;
            const [old, fresh] = [el.peeks[step > 0 ? 0 : 1], el.peeks[step > 0 ? 1 : 0]];
            const last = el.art.getAttribute('src');
            if (last) { old.dataset.old = '1'; setPeek(step > 0 ? 0 : 1, last); }
            delete fresh.dataset.old;
            if (!el.art.hidden) el.art.src = local(pictureOf(all[b])); // at hand already: it was looking in from the side
            const width = parseFloat(win.getComputedStyle(el.peeks[1]).left) || el.cover.offsetWidth;
            const glide = glideHome(Math.max(-1.4 * width, Math.min(1.4 * width, step * width + moved)));
            el.cover.animate({ opacity: [.45, 1] }, { duration: 300, easing: 'ease-out' });
            old.getAnimations().forEach((animation) => animation.cancel());
            old.animate({ opacity: [1, .45] }, { duration: 300, easing: 'ease-out' });
            glide.onfinish = () => { delete old.dataset.old; showPeeks(); lookBeside(); };
        }
        // While the window is open its two neighbours are kept up to date; the others were asked when it opened.
        const isBeside = (id) => all.length > 2 && [-1, 1].some((step) => beside(step).id === id);
        const lookBeside = () => { if (el.root.classList.contains('has-peeks') && !compact.matches) lookAround([-1, 1].map((step) => beside(step).id), (id) => { if (isBeside(id)) showPeeks(); }); };
        const looking = win.setInterval(lookBeside, 25000);
        const choose = (item) => {
            if (!item) return;
            closePanel();
            if (item.id !== window.RadioTEDUBar.currentId() || !current?.playing) window.RadioTEDUBar.play(item);
        };
        const letGo = (step) => {
            const from = offset();
            if (!step) { glideHome(from); return; }
            choose(beside(step));
            waiting = win.setTimeout(() => { if (offset() && !drag) glideHome(offset()); }, 1500);
        };
        let dragged = false; // the click that ends a drag is none
        const stage = q('.mp-stage');
        stage.addEventListener('pointerdown', (event) => {
            dragged = false;
            if (event.button !== 0 || compact.matches || !el.root.classList.contains('has-peeks')) return;
            drag = { id: event.pointerId, x: event.clientX, dx: 0, start: 0, moved: false, time: event.timeStamp };
        });
        stage.addEventListener('pointermove', (event) => {
            if (!drag || event.pointerId !== drag.id) return;
            const dx = event.clientX - drag.x;
            if (!drag.moved) {
                if (Math.abs(dx) < 5) return;
                drag.moved = dragged = true;
                win.clearTimeout(waiting);
                drag.start = offset();
                el.strip.getAnimations().forEach((animation) => animation.cancel());
                stage.setPointerCapture(event.pointerId);
                el.root.classList.add('is-dragging');
                showControls();
            }
            const width = el.cover.offsetWidth;
            drag.dx = Math.max(-width, Math.min(width, drag.start + dx));
            el.strip.style.translate = `${drag.dx}px`;
        });
        const endDrag = (event) => {
            if (!drag || event.pointerId !== drag.id) return;
            const { dx, moved, time } = drag;
            drag = null;
            el.root.classList.remove('is-dragging');
            if (!moved) return;
            const quick = event.timeStamp - time < 250 && Math.abs(dx) > 24;
            const far = Math.abs(dx) > el.cover.offsetWidth * .22;
            letGo(event.type === 'pointerup' && (quick || far) ? -Math.sign(dx) : 0);
            showControls();
        };
        ['pointerup', 'pointercancel'].forEach((type) => stage.addEventListener(type, endDrag));
        el.peeks.forEach((peek, side) => peek.addEventListener('click', () => { if (!dragged) choose(beside(side ? 1 : -1)); }));
        let wheeled = 0;
        stage.addEventListener('wheel', (event) => { // two fingers sideways
            if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || !el.root.classList.contains('has-peeks')) return;
            event.preventDefault();
            const rested = event.timeStamp - wheeled > 300;
            wheeled = event.timeStamp;
            if (rested && Math.abs(event.deltaX) > 3) choose(beside(Math.sign(event.deltaX)));
        }, { passive: false });
        doc.addEventListener('keydown', (event) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (!step || event.defaultPrevented || event.target.closest?.('input, [role="slider"], .mp-panel') || !el.root.classList.contains('has-peeks')) return;
            event.preventDefault();
            choose(beside(step));
        });
        window.RadioTEDUBar?.stations().then((list) => {
            all = list;
            el.dots.replaceChildren(...all.map((item) => {
                const dot = doc.createElement('button');
                dot.type = 'button';
                dot.dataset.station = item.id;
                dot.style.setProperty('--own', stationColors(item.id)[0]);
                name(dot, short(item));
                dot.append(doc.createElement('i'));
                dot.addEventListener('click', () => choose(item));
                return dot;
            }));
            showPeeks();
            lookEverywhere((id) => { if (isBeside(id)) showPeeks(); }).then(lookBeside);
        }).catch(() => {});

        // Volume, as in the altbar: a click mutes, resting the mouse on it brings up the slider
        const sound = page?.querySelector('[data-rt-player-audio]') || null;
        let leaving = null;
        let sliding = false;
        function showLevel() {
            if (!sound) return;
            const level = sound.muted ? 0 : sound.volume;
            if (!sliding) el.slider.value = String(level);
            el.levelFill.style.width = `${level * 100}%`;
            el.slider.setAttribute('aria-valuetext', `${Math.round(level * 100)}%`);
            el.vol.dataset.level = level === 0 ? 'off' : level < 0.5 ? 'low' : 'high';
            el.vol.setAttribute('aria-label', level === 0 ? labels().unmute : labels().mute);
        }
        const nudge = (step) => window.RadioTEDUBar?.setVolume((sound?.muted ? 0 : sound?.volume ?? 0) + step);
        const stay = () => { win.clearTimeout(leaving); if (!panel) openPanel(el.level, el.vol); };
        const leave = () => { win.clearTimeout(leaving); leaving = win.setTimeout(() => { if (!sliding && !el.level.hidden) closePanel(); }, 250); };
        sound?.addEventListener('volumechange', showLevel);
        let tapped = false;
        el.vol.addEventListener('pointerdown', (event) => { tapped = event.pointerType === 'touch'; });
        el.vol.addEventListener('click', () => { if (tapped && el.level.hidden) stay(); else window.RadioTEDUBar?.toggleMute(); });
        el.vol.addEventListener('keydown', (event) => {
            const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[event.key];
            if (step) { event.preventDefault(); stay(); nudge(step); }
        });
        el.vol.addEventListener('blur', leave);
        el.slider.addEventListener('input', () => window.RadioTEDUBar?.setVolume(Number(el.slider.value)));
        el.slider.addEventListener('pointerdown', () => { sliding = true; });
        ['pointerup', 'pointercancel'].forEach((type) => win.addEventListener(type, () => { if (sliding) { sliding = false; if (!el.level.matches(':hover')) leave(); } }));
        [el.vol, el.level].forEach((node) => {
            node.addEventListener('pointerenter', (event) => { if (event.pointerType !== 'touch') stay(); });
            node.addEventListener('pointerleave', (event) => { if (event.pointerType !== 'touch') leave(); });
            node.addEventListener('wheel', (event) => { event.preventDefault(); if (event.deltaY) nudge(event.deltaY < 0 ? 0.05 : -0.05); }, { passive: false });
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
            if (event.code === 'Space' && !event.target.closest?.('button, a, input')) {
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
            win.clearInterval(looking);
            win.clearTimeout(settling);
            sound?.removeEventListener('volumechange', showLevel);
            hearts.disconnect();
            call('setBackgroundMetadata', false);
            document.removeEventListener('radiotedu:playerstate', onState);
            window.removeEventListener('pagehide', closeWithOpener);
            if (pip && pip.win === win) pip = null;
            setLaunchersPressed(false);
        }, { once: true });

        // used when the site language changes: same state, new labels
        if (pip && pip.win === win) pip.relabel = () => render(lastRaw);

        logosReady.then(() => pip?.relabel?.());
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
            win = await window.documentPictureInPicture.requestWindow({ width: 360, height: 428, disallowReturnToOpener: true });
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

    // The stations' logos: once the page itself is done, or as soon as the mouse is on the button. On a data-saving connection only then.
    if (supported) {
        const whenQuiet = () => { if (!navigator.connection?.saveData) (window.requestIdleCallback || setTimeout)(fetchLogos, { timeout: 4000 }); };
        if (document.readyState === 'complete') whenQuiet(); else window.addEventListener('load', whenQuiet, { once: true });
        ['pointerover', 'focusin'].forEach((type) => document.addEventListener(type, (event) => { if (!fetching && event.target.closest?.('[data-rt-miniplayer-open]')) fetchLogos(); }));
        // What the stations are playing: when the mouse comes to the bar, before the button is pressed.
        ['pointerover', 'focusin'].forEach((type) => document.addEventListener(type, (event) => { if (event.pointerType !== 'touch' && event.target.closest?.('[data-rt-player]')) lookEverywhere(); }, { passive: true }));
        if (matchMedia('(hover: hover)').matches && themeAdapter()?.player.matches(':hover')) lookEverywhere(); // it is there already: that is why this file was fetched
    }
})();
