/*!
 * RadioTEDU Altbar
 * Turns the theme's bottom player bar into a card floating in the middle: song on the left, play in the exact middle between previous and next station,
 * volume, quality, station list and now playing on the right.
 * The theme's own elements are moved, not copied, so its player script keeps driving them and the theme needs no changes.
 * Without this file the theme's bar is back as it was. No dependencies.
 */
(() => {
    'use strict';

    // This file's own address: the stations' pictures and the code that is fetched later are beside it. A cache plugin may have put this code
    // into a file of its own, elsewhere; then the address the plugin has written into the page counts, or else the usual one.
    const SCRIPT = [document.currentScript?.src, window.__rtAltbar]
        .find((address) => typeof address === 'string' && /\/radiotedu-altbar\.js(\?|$)/.test(address))
        || `${location.origin}/wp-content/plugins/radiotedu-altbar/radiotedu-altbar.js`;

    // Posts and comments can carry data-rt-* attributes too, but WordPress strips form fields from them, and they come before the bar.
    // So the real bar is the last one with a working volume slider and a play button that is a button, not a link.
    const findPlayer = () => [...document.querySelectorAll('[data-rt-player]')].filter((node) => node.querySelector('input[data-rt-volume]')
        && node.querySelector('[data-rt-player-toggle]')?.matches('button')).pop() || null;
    const player = findPlayer();
    if (!player || player.classList.contains('rt-ab')) return;

    const pick = (selector) => player.querySelector(selector);
    const el = {
        audio: pick('[data-rt-player-audio]'), art: pick('.rt-player__art'), artImg: pick('[data-rt-player-art]'),
        identity: pick('.rt-player__identity'), eyebrow: pick('[data-rt-player-type]'), title: pick('[data-rt-player-title]'),
        controls: pick('.rt-player__controls'), toggle: pick('[data-rt-player-toggle]'), timeline: pick('.rt-player__timeline'),
        favorite: pick('[data-rt-player-favorite]'), store: pick('[data-rt-player-store]'), storeToggle: pick('[data-rt-player-store-toggle]'),
        quality: pick('[data-rt-player-quality]'), qualityToggle: pick('[data-rt-quality-toggle]'),
        actions: pick('.rt-player__actions'), slider: pick('[data-rt-volume]'),
    };
    if (Object.values(el).some((node) => !node)) return; // another theme version: better its own bar than half of this one

    const LABELS = {
        tr: { prev: 'Önceki istasyon', next: 'Sonraki istasyon', mute: 'Sesi kapat', unmute: 'Sesi aç', volume: 'Ses düzeyi', stations: 'İstasyonlar', view: 'Tam ekran aç', mini: 'Mini oynatıcı', live: 'Canlı yayın', more: 'Diğer', quality: 'Yayın kalitesi', buy: 'Şarkıyı satın al', oneQuality: 'Bu yayında tek kalite var.', noBuy: 'Bu şarkı için bağlantı yok.', failed: 'İstasyonlar yüklenemedi. Biraz sonra tekrar dene.', loading: 'Yükleniyor…' },
        en: { prev: 'Previous station', next: 'Next station', mute: 'Mute', unmute: 'Unmute', volume: 'Volume', stations: 'Stations', view: 'Open full screen', mini: 'Mini player', live: 'Live radio', more: 'More', quality: 'Stream quality', buy: 'Buy this track', oneQuality: 'This stream has a single quality.', noBuy: 'No links for this track.', failed: 'Stations could not be loaded. Try again shortly.', loading: 'Loading…' },
    };
    const L = () => LABELS[String(document.documentElement.lang || 'tr').slice(0, 2).toLowerCase()] || LABELS.en;

    const icon = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
    const ICONS = {
        prev: icon('<path d="M5.5 6v12M18.5 6v12L9.5 12z"/>'),
        next: icon('<path d="M18.5 6v12M5.5 6v12l9-6z"/>'),
        volume: icon('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="wave wave1" d="M15.2 9.2a4 4 0 0 1 0 5.6"/><path class="wave wave2" d="M17.8 6.6a7.6 7.6 0 0 1 0 10.8"/><path class="cross" d="m15.5 9.5 5 5m0-5-5 5"/>'),
        more: icon('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.4"/>'),
        stations: icon('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
    };

    const make = (tag, className, html = '') => {
        const node = document.createElement(tag);
        node.className = className;
        if (tag === 'button') node.type = 'button';
        node.innerHTML = html;
        return node;
    };
    const name = (node, text) => { node.setAttribute('aria-label', text); node.title = text; };

    // ---- Layout ----

    const card = make('div', 'rt-ab-card');
    const tint = make('div', 'rt-ab-tint', '<i></i>');
    const left = make('div', 'rt-ab-left');
    const center = make('div', 'rt-ab-center');
    const line = make('div', 'rt-ab-line');
    const chip = make('span', 'rt-ab-chip');
    const prev = make('button', 'rt-ab-step rt-ab-prev', ICONS.prev);
    const next = make('button', 'rt-ab-step rt-ab-next', ICONS.next);

    const vol = make('div', 'rt-ab-vol', '<div class="rt-ab-vol-pop"><div class="rt-ab-panel"></div></div>');
    const volButton = make('button', 'rt-icon-button rt-ab-vol-btn', ICONS.volume);
    const volText = document.createElement('output');
    const track = make('span', 'rt-ab-track', '<i></i>');
    const fill = track.firstChild;

    const stations = make('div', 'rt-ab-stations');
    const listButton = make('button', 'rt-icon-button', ICONS.stations);
    const list = make('div', 'rt-ab-list rt-ab-panel', '<h2></h2><ul></ul><p hidden></p>');
    list.hidden = true;
    list.id = 'rt-ab-stations';
    listButton.setAttribute('aria-controls', list.id);
    listButton.setAttribute('aria-expanded', 'false');
    volButton.setAttribute('aria-expanded', 'false');

    const more = make('div', 'rt-ab-more');
    const moreButton = make('button', 'rt-icon-button', ICONS.more);
    const menu = make('div', 'rt-ab-menu rt-ab-panel', '<h2></h2><div class="rt-ab-tiers"></div><p></p><h2></h2><div class="rt-ab-buy"></div><p></p>');
    menu.hidden = true;
    menu.id = 'rt-ab-menu';
    moreButton.setAttribute('aria-controls', menu.id);
    moreButton.setAttribute('aria-expanded', 'false');
    more.append(moreButton, menu);

    player.insertBefore(card, el.art);
    card.append(tint, left);
    left.append(el.art, el.identity, el.favorite, el.store);
    el.identity.prepend(line);
    line.append(el.eyebrow, chip);
    card.append(center, el.actions);
    center.append(el.controls, el.timeline);
    // The theme's pause sign is drawn half a unit right of the middle.
    el.toggle.querySelector('.rt-player__pause-icon path')?.setAttribute('d', 'M6.5 5h4v14h-4zM13.5 5h4v14h-4z');
    // In the round design play turns into pause and back: the triangle, cut down the middle, opens into the two bars.
    const PLAY = [8, 5, 13.5, 8.5, 13.5, 15.5, 8, 19, 13.5, 8.5, 19, 12, 19, 12, 13.5, 15.5];
    const PAUSE = [5.85, 5, 9.3, 5, 9.3, 19, 5.85, 19, 14.7, 5, 18.15, 5, 18.15, 19, 14.7, 19];
    // A white disc with the sign cut out of it: what is behind the button shows through.
    const playSign = (svg) => {
        svg.setAttribute('viewBox', '-2 -2 52 52'); // some room round the disc, or its edge is cut flat on four sides
        svg.innerHTML = '<mask id="rt-play-cut" maskUnits="userSpaceOnUse" x="-2" y="-2" width="52" height="52"><rect x="-2" y="-2" width="52" height="52" fill="#fff" style="stroke:none"/><path transform="translate(24 24) scale(1.42) translate(-12 -12)" style="fill:#000;stroke:#000;stroke-width:1.2;stroke-linejoin:round"/></mask><circle cx="24" cy="24" r="24" mask="url(#rt-play-cut)" style="fill:#fff;stroke:none"/>';
        const path = svg.querySelector('path');
        let at = null; // 0 is play, 1 is pause
        let goal = null;
        let frame = 0;
        const draw = () => {
            const p = PLAY.map((from, i) => +(from + (PAUSE[i] - from) * at).toFixed(2));
            path.setAttribute('d', [0, 8].map((i) => `M${p[i]} ${p[i + 1]}L${p[i + 2]} ${p[i + 3]} ${p[i + 4]} ${p[i + 5]} ${p[i + 6]} ${p[i + 7]}z`).join(''));
        };
        return (playing, smooth = true) => {
            const to = playing ? 1 : 0;
            if (to === goal && smooth) return;
            goal = to;
            cancelAnimationFrame(frame);
            if (at === null || !smooth || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) { at = to; draw(); return; }
            const from = at;
            const start = performance.now();
            const step = (now) => {
                const t = Math.min(1, Math.max(0, now - start) / 260);
                at = from + (to - from) * (t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
                draw();
                if (t < 1) frame = requestAnimationFrame(step);
            };
            frame = requestAnimationFrame(step);
        };
    };
    const signSvg = document.body.classList.contains('ux-body') && el.toggle.querySelector('.rt-player__pause-icon') && el.toggle.querySelector('.rt-player__play-icon');
    if (signSvg) {
        // Previous and next: as tall as the sign in the disc, a thick line and a full triangle
        [[prev, 'M.75.75h2v16.5h-2z', 'M4.4 9 17.25 1.2v15.6z'], [next, 'M15.25.75h2v16.5h-2z', 'M13.6 9 .75 1.2v15.6z']].forEach(([button, line, arrow]) => {
            button.innerHTML = `<svg viewBox="0 0 18 18" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="${line}${arrow}"/></svg>`;
        });
        const show = playSign(signSvg);
        const follow = () => show(player.classList.contains('is-playing'));
        follow();
        new MutationObserver(follow).observe(player, { attributes: true, attributeFilter: ['class'] });
    }
    el.toggle.before(prev);
    el.toggle.after(next);
    // The theme's volume label stays behind, empty and hidden: the mini player looks for it when placing its own button.
    vol.prepend(volButton);
    vol.querySelector('.rt-ab-panel').append(track, volText);
    track.append(el.slider);
    stations.append(listButton, list);
    el.actions.prepend(vol, stations, more);
    player.classList.add('rt-ab');

    // ---- Stations ----

    const config = window.RadioTEDUConfig || {};
    const MAIN = 'radiotedu-main'; // what the play button starts when nothing has been chosen
    // The API gives every station the same picture. Each has its own beside this file: its logo from the station logo set, on a square. Unknown stations keep the API's.
    const PICTURES = ['main', 'classic', 'jazz', 'lofi', 'rock', 'spark', 'ai-en', 'ai-fr', 'maincharacter', 'situation'].map((name) => `radiotedu-${name}`);
    const picture = (item) => (PICTURES.includes(item.id) ? new URL(`stations/${item.id}.webp${new URL(SCRIPT).search}`, SCRIPT).href : String(item.artwork || ''));

    // Started from a button on the page, or playing a song without a cover, a station shows the theme's picture of it: ours takes its place.
    // Between two songs the last cover stays until the next one is there. The theme shows the station's picture for the moment in
    // which it asks for the song, so that one has to wait a little: often the song's cover has arrived by then.
    // Not so when the station itself changes: the name is new at once, and the picture comes with it.
    const PICTURE_WAIT_MS = 900;
    const FADE_MS = 350;
    const ownPictures = new Set(PICTURES.map((id) => picture({ id })));
    let onScreen = '';
    let held = '';
    let pictured = ''; // the station the picture on screen belongs to
    let holdTimer = null;
    let turn = 0;
    // The last picture lies on top until the next one can be painted. It is kept loaded all along: one made at the moment it is
    // needed comes a frame late. Two of them, since the next change may come while the first is still fading.
    const spares = [0, 1].map(() => {
        const node = el.artImg.cloneNode();
        node.removeAttribute('data-rt-player-art');
        node.removeAttribute('src');
        node.className = 'rt-ab-art-last';
        node.decoding = 'sync';
        el.art.append(node);
        return node;
    });
    let last = spares[0];
    let covering = false;
    const setPicture = (src) => {
        if (el.artImg.getAttribute('src') !== src) el.artImg.src = src;
        pictures.takeRecords(); // our own change is no news
    };
    const showPicture = (src) => {
        const from = onScreen;
        const mine = ++turn;
        onScreen = src;
        clearTimeout(holdTimer);
        held = '';
        if (from && !covering) {
            // Going through the stations fast, the picture just left may not be loaded here yet: then the one before it stays a moment longer, rather than nothing.
            const ready = (node) => node.getAttribute('src') && node.complete && node.naturalWidth > 0;
            const same = spares.find((node) => node.getAttribute('src') === from);
            if (same && ready(same)) last = same;
            else if (!ready(last)) {
                last = same || spares.find((node) => node !== last);
                if (last.getAttribute('src') !== from) last.src = from;
            }
            spares.forEach((node) => node.getAnimations().forEach((animation) => animation.cancel()));
            last.style.opacity = '1';
            covering = true;
        }
        setPicture(src);
        const fade = () => {
            if (mine !== turn) return;
            const spare = spares.find((node) => node !== last);
            if (spare.getAttribute('src') !== src) spare.src = src;
            last.style.opacity = '0';
            if (covering && !matchMedia('(prefers-reduced-motion: reduce)').matches) last.animate({ opacity: [1, 0] }, { duration: FADE_MS, easing: 'ease' });
            covering = false;
        };
        el.artImg.decode().then(fade, fade);
    };
    const samePicture = () => {
        const src = el.artImg.getAttribute('src') || '';
        const name = !player.dataset.kind && /\/radiotedu-player-logo\.\w+$/.test(src) ? MAIN // nothing chosen yet: what the play button starts
            : /\/(?:images\/stations\/(?:[\w-]+\/)*|releases\/[\w\/-]+\/assets\/)(radiotedu-[\w-]+)\.\w+(?:\?.*)?$/.exec(src)?.[1].replace('energize', 'spark');
        const own = ownPictures.has(src) ? src : name && picture({ id: name });
        const next = own || src;
        const station = el.favorite.dataset.id || '';
        const tuned = station !== pictured;
        pictured = station;
        if (next === onScreen) { clearTimeout(holdTimer); held = ''; setPicture(next); return; }
        if (!own || !onScreen || tuned || player.dataset.kind !== 'station') { showPicture(next); return; }
        setPicture(onScreen);
        if (held === own) return;
        clearTimeout(holdTimer);
        held = own;
        holdTimer = setTimeout(() => showPicture(own), PICTURE_WAIT_MS);
    };
    const pictures = new MutationObserver(samePicture);
    pictures.observe(el.artImg, { attributes: true, attributeFilter: ['src'] });
    samePicture();

    // On air, but missing from the API's list. Once the API has it, its own entry is the one that counts.
    const EXTRA = [{ id: 'radiotedu-situation', title: 'Situation', streams: { default: 'https://stream.radiotedu.com/situation' } }];
    let all = [];
    let request = null;
    const load = () => {
        if (all.length) return Promise.resolve(all);
        request ||= (async () => {
            try {
                const url = new URL('stations', new URL(typeof config.restBase === 'string' ? config.restBase : '/wp-json/radiotedu/v1/', location.href));
                if (url.origin !== location.origin) return all; // never ask another site
                const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout?.(10000) });
                const body = await response.json();
                const items = Array.isArray(body) ? body : body?.data;
                const known = Array.isArray(items) ? items : [];
                const missing = known.length ? EXTRA.filter((extra) => !known.some((item) => item?.id === extra.id || item?.streams?.default === extra.streams.default)) : [];
                all = [...known, ...missing]
                    .filter((item) => item?.id && /^[\w-]+$/.test(item.id) && /^https:\/\//i.test(String(item.streams?.default || '')))
                    .map((item) => ({ id: String(item.id), title: String(item.title || item.id), src: String(item.streams.default), artwork: picture(item) }));
            } catch { /* all stays empty: asked again next time */ }
            request = null;
            return all;
        })();
        return request;
    };

    const short = (item) => window.RadioTEDUSong?.shortName?.(item.title, item.id) || item.title;
    const currentId = () => (player.dataset.kind === 'station' ? el.favorite.dataset.id || '' : '');
    // Same data attributes as the theme's own station buttons: its click handler starts the station.
    let standIn = null;
    const play = (item) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.hidden = true;
        Object.assign(button.dataset, { rtPlay: 'station', id: item.id, src: item.src, title: item.title, subtitle: L().live, artwork: item.artwork });
        document.body.append(button);
        standIn = button;
        button.click();
        standIn = null;
        button.remove();
    };
    const neighbour = (step) => {
        const index = Math.max(0, all.findIndex((item) => item.id === (currentId() || MAIN)));
        return all[(index + step + all.length) % all.length];
    };
    const change = async (step) => {
        await load();
        const target = all.length ? neighbour(step) : null;
        if (target) play(target);
        return Boolean(target);
    };
    // Without stations the list says what went wrong.
    prev.addEventListener('click', async () => { if (!await change(-1)) openList(true); });
    next.addEventListener('click', async () => { if (!await change(1)) openList(true); });

    // ---- Station list ----

    const rows = list.querySelector('ul');
    const note = list.querySelector('p');
    const markCurrent = () => {
        rows.querySelectorAll('button').forEach((row) => {
            const value = String(row.dataset.station === currentId());
            if (row.getAttribute('aria-current') !== value) row.setAttribute('aria-current', value);
        });
    };
    const renderList = () => {
        note.hidden = all.length > 0;
        if (rows.children.length === all.length) { markCurrent(); return; }
        rows.replaceChildren(...all.map((item) => {
            const row = make('button', '', '<img alt="" width="44" height="44" decoding="async" fetchpriority="high" referrerpolicy="no-referrer"><span></span><b class="rt-ab-eq" aria-hidden="true"><i></i><i></i><i></i></b>');
            row.dataset.station = item.id;
            row.querySelector('span').textContent = short(item);
            row.querySelector('img').src = item.artwork;
            row.addEventListener('click', () => { if (item.id !== currentId() || el.audio.paused) play(item); });
            const entry = document.createElement('li');
            entry.append(row);
            return entry;
        }));
        markCurrent();
    };
    const openList = async (open, restoreFocus = false) => {
        list.hidden = !open;
        listButton.setAttribute('aria-expanded', String(open));
        if (!open) { if (restoreFocus) listButton.focus({ preventScroll: true }); return; }
        showVolume(false);
        if (!all.length) {
            note.textContent = L().loading;
            renderList();
            await load();
            note.textContent = L().failed;
        }
        renderList();
        const row = rows.querySelector('[aria-current="true"]');
        if (row) rows.scrollTop += row.getBoundingClientRect().top - rows.getBoundingClientRect().top - row.offsetHeight; // in the middle, with its neighbours
    };
    listButton.addEventListener('click', () => openList(list.hidden));
    // Filled as soon as the mouse is on the button, so that it rises at its full height.
    listButton.addEventListener('pointerenter', () => { if (!all.length) load().then(renderList); });
    stations.addEventListener('keydown', (event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step || list.hidden) return;
        const items = [...rows.querySelectorAll('button')];
        const at = items.indexOf(document.activeElement);
        // from the button that opened the list: first to the station that is on
        (at < 0 ? items.find((row) => row.getAttribute('aria-current') === 'true') || items[0] : items[(at + step + items.length) % items.length])?.focus();
        event.preventDefault();
    });

    // ---- The three dots ----
    // Every entry presses the theme's own button, which stays in the page unseen: the theme decides what is on offer.

    const proxy = (source, text) => {
        const button = make('button', '');
        button.textContent = text;
        button.addEventListener('click', () => { source.click(); if (source.matches('a')) openMenu(false); });
        return button;
    };
    const tiers = [...player.querySelectorAll('[data-quality]')].map((source) => ({ source, button: proxy(source, { flac: 'FLAC', high: 'HQ', low: 'LOW' }[source.dataset.quality] || source.dataset.quality) }));
    const shops = [...player.querySelectorAll('[data-rt-buy-apple], [data-rt-buy-amazon]')].map((source) => ({ source, button: proxy(source, source.textContent.trim()) }));
    menu.querySelector('.rt-ab-tiers').append(...tiers.map((entry) => entry.button));
    menu.querySelector('.rt-ab-buy').append(...shops.map((entry) => entry.button));
    const hasShop = () => !el.store.hidden && !window.RadioTEDUSong?.isStationName?.(el.title.textContent.trim()); // a jingle is not for sale
    const renderMenu = () => {
        const [tierBox, shopBox] = [menu.querySelector('.rt-ab-tiers'), menu.querySelector('.rt-ab-buy')];
        const [tierNote, shopNote] = menu.querySelectorAll('p');
        const show = (node, on) => { if (node.hidden === on) node.hidden = !on; };
        tiers.forEach(({ source, button }) => {
            show(button, !source.hidden);
            const value = String(source.classList.contains('is-active'));
            if (button.getAttribute('aria-pressed') !== value) button.setAttribute('aria-pressed', value);
        });
        shops.forEach(({ source, button }) => show(button, !source.hidden));
        show(tierBox, !el.quality.hidden);
        show(tierNote, el.quality.hidden);
        show(shopBox, hasShop());
        show(shopNote, !hasShop());
    };
    const openMenu = (open, restoreFocus = false) => {
        menu.hidden = !open;
        moreButton.setAttribute('aria-expanded', String(open));
        if (open) { showVolume(false); renderMenu(); } else if (restoreFocus) moreButton.focus({ preventScroll: true });
    };
    moreButton.addEventListener('click', () => openMenu(menu.hidden));

    // Tabbing out of a panel closes it.
    stations.addEventListener('focusout', (event) => { if (event.relatedTarget && !stations.contains(event.relatedTarget)) openList(false); });
    more.addEventListener('focusout', (event) => { if (event.relatedTarget && !more.contains(event.relatedTarget)) openMenu(false); });

    // Capture phase: some of the bar's other buttons stop their clicks from travelling on.
    document.addEventListener('click', (event) => {
        if (event.target === standIn) return; // a station chosen in the list: it stays open
        if (!list.hidden && !stations.contains(event.target)) openList(false);
        if (!menu.hidden && !more.contains(event.target) && !event.target.closest('[data-quality]')) openMenu(false);
    }, true);
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || (list.hidden && menu.hidden && !vol.classList.contains('is-open'))) return;
        if (!list.hidden) openList(false, true);
        if (!menu.hidden) openMenu(false, true);
        showVolume(false);
        event.preventDefault(); // one Escape closes the panel, not the now playing view behind it as well
    }, true);

    // ---- Volume: a click mutes, resting the mouse on it brings up the slider ----

    const LINGER_MS = 220; // so that a slightly crooked way up to the slider does not close it
    let audible = el.audio.volume || 0.5; // where to come back to when the slider was dragged down to zero
    let holding = false;
    let closing = null;
    function showVolume(open) {
        clearTimeout(closing);
        vol.classList.toggle('is-open', open);
        volButton.setAttribute('aria-expanded', String(open));
    }
    const leaveVolume = () => { clearTimeout(closing); if (!holding) closing = setTimeout(showVolume, LINGER_MS, false); };
    const setVolume = (value) => {
        el.slider.value = String(Math.min(1, Math.max(0, value)));
        el.slider.dispatchEvent(new Event('input', { bubbles: true })); // the theme sets and remembers it
    };
    const showLevel = () => {
        const level = el.audio.muted ? 0 : el.audio.volume;
        if (!holding) el.slider.value = String(level);
        fill.style.width = `calc(3.5px + (100% - 7px) * ${level})`; // up to the middle of the 7px thumb
        volText.textContent = `${Math.round(level * 100)}%`;
        vol.dataset.level = level === 0 ? 'off' : level < 0.5 ? 'low' : 'high';
        name(volButton, level === 0 ? L().unmute : L().mute);
        volButton.removeAttribute('title'); // the slider opens there
    };
    const toggleMute = () => {
        if (el.audio.muted) el.audio.muted = false;
        else if (el.audio.volume > 0) { el.audio.muted = true; return; }
        if (el.audio.volume === 0) setVolume(audible);
    };
    el.slider.addEventListener('input', () => { if (Number(el.slider.value) > 0) el.audio.muted = false; });
    el.slider.addEventListener('change', () => { if (el.audio.volume > 0) audible = el.audio.volume; });
    el.audio.addEventListener('volumechange', showLevel);

    let touched = false;
    volButton.addEventListener('pointerdown', (event) => { touched = event.pointerType === 'touch'; });
    volButton.addEventListener('click', () => {
        if (touched && !vol.classList.contains('is-open')) { showVolume(true); return; } // no hovering with a finger: the first tap brings the slider
        toggleMute();
    });
    vol.addEventListener('pointerenter', (event) => { if (event.pointerType !== 'touch' && list.hidden && menu.hidden) showVolume(true); });
    vol.addEventListener('pointerleave', (event) => { if (event.pointerType !== 'touch') leaveVolume(); });
    vol.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) showVolume(true); });
    vol.addEventListener('focusout', (event) => { if (!vol.contains(event.relatedTarget) && !vol.matches(':hover')) leaveVolume(); });
    document.addEventListener('pointerdown', (event) => { if (!vol.contains(event.target)) showVolume(false); }, true);
    // While the slider is held the mouse may wander anywhere.
    el.slider.addEventListener('pointerdown', () => { holding = true; });
    ['pointerup', 'pointercancel'].forEach((type) => addEventListener(type, () => {
        if (!holding) return;
        holding = false;
        if (!vol.matches(':hover')) leaveVolume();
    }));
    const nudge = (step) => setVolume((el.audio.muted ? 0 : el.audio.volume) + step);
    vol.addEventListener('wheel', (event) => { event.preventDefault(); if (event.deltaY) nudge(event.deltaY < 0 ? 0.05 : -0.05); }, { passive: false });
    volButton.addEventListener('keydown', (event) => {
        const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[event.key];
        if (step) { nudge(step); event.preventDefault(); }
    });

    // ---- Waiting for the stream ----

    const buffering = (on) => player.classList.toggle('is-buffering', on);
    ['loadstart', 'waiting', 'play'].forEach((type) => el.audio.addEventListener(type, () => buffering(!el.audio.paused && el.audio.readyState < 3)));
    ['playing', 'pause', 'error'].forEach((type) => el.audio.addEventListener(type, () => buffering(false)));

    // ---- Pausing a station ----
    // Radio does not wait. Pausing only silences it: for ten seconds it plays on unheard, so that a second press is back at once,
    // then the connection is let go (no data, no memory) and the next press tunes in anew. Either way one is back at what is on air now.
    // To the theme, the now playing view and the mini player it is an ordinary pause: they all ask this element, which answers for itself here.
    // data-ab-off on the player: the address of a stream let go, so that the songs' clocks run on without a sound to go by.

    const HOLD_MS = 10000;
    const audio = el.audio;
    const own = (key) => Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, key);
    const real = { paused: own('paused'), muted: own('muted'), play: audio.play, pause: audio.pause };
    // The new site design hands over a stand-in that is no media element; there its own player does the pausing.
    if (audio instanceof HTMLMediaElement && real.paused?.get && real.muted?.set) {
        let hold = null;  // the timer while it plays on unheard
        let off = '';     // the address of the stream let go
        let muted = false; // what the listener has chosen, while it is held
        const isPaused = () => real.paused.get.call(audio);
        const setMuted = (value) => real.muted.set.call(audio, value);
        const setOff = (address) => {
            off = address;
            if (address) player.dataset.abOff = address; else delete player.dataset.abOff;
        };
        const release = () => {
            if (hold === null) return;
            clearTimeout(hold);
            hold = null;
            setMuted(muted);
        };
        const letGo = () => {
            setOff(audio.src || off);
            real.pause.call(audio);
            release();
            audio.removeAttribute('src'); // with an address load() would tune in again, whatever preload says
            audio.load();
        };
        // A broadcast has no end: when the server closes the line, the browser takes it for one and stops. Then we tune in again,
        // at once the first time, and give up when it keeps happening: the server drops a listener when another one at the same address
        // tunes in to the same station, and two of them must not go on pushing each other out.
        let relink = null; // the timer until then
        let ends = [];
        const stopRelink = () => { clearTimeout(relink); relink = null; };
        const tuneIn = () => {
            const now = performance.now();
            ends = ends.filter((time) => now - time < 60000);
            if (ends.length >= 3) { ends = []; return false; }
            stopRelink();
            relink = setTimeout(() => {
                relink = null;
                audio.src = audio.src; // the same address, a new connection
                real.play.call(audio).catch(() => {});
            }, ends.length ? 1500 : 0);
            ends.push(now);
            return true;
        };
        Object.defineProperties(audio, {
            paused: { configurable: true, get: () => hold !== null || (relink === null && isPaused()) },
            muted: {
                configurable: true,
                get: () => (hold !== null ? muted : real.muted.get.call(audio)),
                set: (value) => {
                    if (hold === null) { setMuted(value); return; }
                    muted = Boolean(value);
                    audio.dispatchEvent(new Event('volumechange'));
                },
            },
            pause: {
                configurable: true, writable: true,
                value: () => {
                    if (hold !== null) return;
                    if (relink !== null) { stopRelink(); letGo(); audio.dispatchEvent(new Event('pause')); return; }
                    if (player.dataset.kind !== 'station' || isPaused()) { real.pause.call(audio); return; }
                    if (audio.readyState < 3) { letGo(); audio.dispatchEvent(new Event('pause')); return; } // still connecting: nothing to play on
                    muted = real.muted.get.call(audio);
                    hold = setTimeout(letGo, HOLD_MS);
                    setMuted(true);
                    audio.dispatchEvent(new Event('pause'));
                },
            },
            play: {
                configurable: true, writable: true,
                value: () => {
                    const held = hold !== null && !isPaused();
                    release();
                    stopRelink();
                    if (off && !audio.hasAttribute('src')) audio.src = off;
                    const started = real.play.call(audio);
                    if (held) ['play', 'playing'].forEach((type) => audio.dispatchEvent(new Event(type)));
                    return started;
                },
            },
        });
        // Meanwhile the theme must not hear of trouble on the line: it would tune in again by itself.
        ['pause', 'waiting', 'stalled', 'error', 'ended'].forEach((type) => player.addEventListener(type, (event) => {
            if (event.target !== audio || !event.isTrusted) return;
            if (hold !== null || (off && isPaused())) {
                event.stopImmediatePropagation();
                if ((type === 'error' || type === 'ended') && hold !== null) letGo();
            } else if (player.dataset.kind === 'station' && (relink !== null || (type === 'pause' && audio.ended && tuneIn()))) {
                event.stopImmediatePropagation();
            } else if (type === 'pause' && isPaused() && player.dataset.kind === 'station') letGo(); // paused by the device, for a call say
        }, true));
        audio.addEventListener('emptied', () => { if (hold !== null && isPaused()) letGo(); }); // another quality was chosen meanwhile
        audio.addEventListener('loadstart', () => {
            stopRelink(); // tuned in to something else by now
            if (!off) return;
            if (player.dataset.kind === 'station' && isPaused()) letGo(); // the same, after it was let go
            else if (audio.src !== off) setOff(''); // something else plays now
        });
        audio.addEventListener('loadedmetadata', () => setOff('')); // the clocks go by the sound again
    }

    // ---- How far the song is: a hairline along the top edge, only there while it is really known ----

    const progress = make('div', 'rt-ab-progress', '<i></i>');
    progress.setAttribute('aria-hidden', 'true');
    progress.hidden = true;
    card.append(progress);
    let shown = { song: '', at: 0 };
    const showProgress = () => {
        if (document.hidden || (el.audio.paused && player.dataset.kind !== 'station')) return; // a paused podcast stays where it is, the radio goes on
        const id = currentId();
        const song = `${player.dataset.kind}\n${id}\n${el.title.textContent}`;
        const time = window.RadioTEDUSong?.getTime?.({ kind: player.dataset.kind, stationId: id, title: el.title.textContent.trim(), stationName: all.find((item) => item.id === id)?.title });
        const known = Boolean(time) && time.now != null && time.total > 0;
        progress.hidden = !known;
        if (!known) { shown = { song: '', at: 0 }; return; }
        const at = Math.min(1, time.now / time.total);
        // Glides from second to second, but jumps to its place in another song or after seeking.
        progress.classList.toggle('is-gliding', shown.song === song && at >= shown.at && (at - shown.at) * time.total < 3);
        progress.firstChild.style.transform = `scaleX(${at})`;
        shown = { song, at };
    };
    setInterval(showProgress, 1000);
    document.addEventListener('visibilitychange', showProgress);
    el.audio.addEventListener('seeked', showProgress);

    // ---- A podcast's timeline: the volume's line and handle, with the time under the mouse ----

    const seek = el.timeline.querySelector('[data-rt-seek], [data-ux-seek]');
    if (seek) {
        const line = make('div', 'rt-ab-track rt-ab-seek', '<i></i><output aria-hidden="true"></output>');
        const [fill, tip] = line.children;
        seek.before(line);
        line.append(seek);
        const length = () => (Number.isFinite(el.audio.duration) ? el.audio.duration : 0);
        const clock = (seconds) => {
            const s = Math.floor(seconds), hours = Math.floor(s / 3600), pad = (n) => String(n).padStart(2, '0');
            return hours ? `${hours}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
        };
        const showPlace = () => {
            if (player.dataset.kind !== 'podcast') return;
            const total = length();
            if (!total) seek.value = '0'; // the next one is still loading: not the last one's place
            fill.style.width = `${total ? (el.audio.currentTime / total) * 100 : 0}%`;
            seek.setAttribute('aria-valuetext', `${clock(el.audio.currentTime)} / ${clock(total)}`);
        };
        ['timeupdate', 'seeking', 'loadedmetadata', 'durationchange', 'emptied'].forEach((type) => el.audio.addEventListener(type, showPlace));
        seek.addEventListener('input', showPlace);
        const HANDLE = document.body.classList.contains('ux-body') ? 14 : 7; // its width: the middle of it runs from half of that to half of that before the end
        line.addEventListener('pointermove', (event) => {
            const box = line.getBoundingClientRect();
            const at = Math.min(1, Math.max(0, (event.clientX - box.left - HANDLE / 2) / (box.width - HANDLE)));
            tip.textContent = length() ? clock(at * length()) : '';
            peek();
        });
        const peek = () => el.timeline.classList.toggle('is-peeking', Boolean(tip.textContent) && line.matches(':hover, :active'));
        line.addEventListener('pointerleave', peek);
        addEventListener('pointerup', () => setTimeout(peek));
        showPlace();
    }

    // ---- Media keys, headset buttons and the browser's own media panel ----

    let keysFor = null;
    const setKeys = () => {
        const kind = player.dataset.kind || '';
        if (!('mediaSession' in navigator) || keysFor === kind) return;
        keysFor = kind;
        // Podcasts have no neighbours; there the theme's -15 / +30 are on offer.
        [['previoustrack', -1], ['nexttrack', 1]].forEach(([key, step]) => {
            try { navigator.mediaSession.setActionHandler(key, kind === 'podcast' ? null : () => change(step)); } catch { /* unknown to this browser */ }
        });
    };

    // ---- Following the theme ----

    const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    // The theme's title and artist stay as they are, for whoever reads them; where one is a station's name, a short copy stands in its place.
    const lines = [el.title, pick('[data-rt-player-subtitle]')].filter(Boolean).map((node) => {
        const copy = document.createElement(node.tagName);
        copy.className = `${node.className} rt-ab-short`.trim();
        copy.hidden = true;
        node.before(copy);
        return { node, copy };
    });
    const showShort = ({ node, copy }, i, both) => {
        const full = node.textContent.trim();
        const text = player.dataset.kind === 'podcast' ? full : window.RadioTEDUSong?.twoLines?.(...[0, 1].map((k) => both[k]?.node.textContent.trim() || ''), currentId())[i] ?? full;
        const differs = text !== full;
        if (differs) setText(copy, text);
        if (copy.hidden === differs) copy.hidden = !differs;
        if (node.hidden !== differs) node.hidden = differs;
    };
    let tinted = '';
    const sync = () => {
        const station = all.find((item) => item.id === currentId());
        lines.forEach(showShort);
        const title = (lines[0]?.copy.hidden === false ? lines[0].copy : el.title).textContent.trim();
        setText(chip, station && title !== short(station) ? short(station) : '');
        el.storeToggle.disabled = !hasShop();
        el.qualityToggle.disabled = el.quality.hidden;
        renderMenu();
        const src = el.artImg.src;
        if (src !== tinted) {
            tinted = src;
            tint.firstChild.style.backgroundImage = src ? `url(${JSON.stringify(src)})` : '';
        }
        const l = L();
        [[prev, l.prev, -1], [next, l.next, 1]].forEach(([button, text, step]) => {
            const full = all.length ? `${text}: ${short(neighbour(step))}` : text;
            if (button.title !== full) name(button, full);
        });
        if (player.dataset.kind === 'podcast' && !hadPodcast) {
            hadPodcast = true;
            lateChapters.get().catch(() => { hadPodcast = false; });
        }
        markCurrent();
        if (player.dataset.abStation !== currentId()) player.dataset.abStation = currentId(); // for its colour
        setKeys();
        const song = `${player.dataset.kind}\n${currentId()}\n${el.title.textContent}`;
        if (shown.song && shown.song !== song) { progress.hidden = true; shown = { song: '', at: 0 }; } // never the last song's line under a new name
    };
    // Texts the theme writes in Turkish on the English pages too. Anything it words differently one day is left alone.
    const TURKISH_ONLY = { 'Kayıpsız / Lossless': 'Lossless', 'Yüksek Kalite (320k)': 'High quality (320k)', 'Veri Tasarrufu': 'Data saver', 'Yayın kalitesi': 'Stream quality', 'Şarkı sözleri': 'Lyrics', 'Şarkı sözleri (Canlı)': 'Lyrics (live)' };
    const leftovers = [
        ...[...player.querySelectorAll('.rt-quality-desc')].map((node) => [node.textContent.trim(), (text) => setText(node, text)]),
        ...[el.qualityToggle, pick('[data-rt-player-lyrics-toggle]')].filter(Boolean).flatMap((node) => ['aria-label', 'title'].map((key) => [node.getAttribute(key), (text) => node.setAttribute(key, text)])),
    ].filter(([text]) => Object.hasOwn(TURKISH_ONLY, text || ''));
    const relabel = () => {
        const l = L();
        leftovers.forEach(([text, write]) => write(l === LABELS.tr ? text : TURKISH_ONLY[text]));
        name(listButton, l.stations);
        name(moreButton, l.more);
        lateLabels();
        [l.quality, l.buy].forEach((text, i) => setText(menu.querySelectorAll('h2')[i], text));
        [l.oneQuality, l.noBuy].forEach((text, i) => setText(menu.querySelectorAll('p')[i], text));
        el.slider.setAttribute('aria-label', l.volume);
        setText(list.querySelector('h2'), l.stations);
        showLevel();
        sync();
    };
    // For the now playing view, which has buttons of its own while this bar is away.
    Object.defineProperty(window, 'RadioTEDUBar', { value: Object.freeze({ stations: load, currentId, play, change, setVolume, toggleMute, playSign }) });

    // ---- The now playing view and the mini player ----
    // Two thirds of this plugin's code, and most visitors open neither. So only their buttons are here from the start; the code is fetched
    // when somebody is about to use it: the mouse, a finger or the keyboard reaches the bar. A press that comes before the code is made again.
    const late = (file, isHere) => {
        let coming = null;
        const get = () => (coming ||= new Promise((done, failed) => {
            if (isHere()) { done(); return; } // a page or another plugin has brought it
            const script = document.createElement('script');
            script.src = new URL(file + new URL(SCRIPT).search, SCRIPT).href;
            script.fetchPriority = 'high'; // somebody is waiting for it: not behind the page's pictures
            script.onload = done;
            script.onerror = () => { script.remove(); coming = null; failed(new Error(file)); }; // the next press tries again
            document.head.append(script);
        }));
        return { get, isHere };
    };
    const lateView = late('nowplaying/radiotedu-nowplaying-view.js', () => window.__radioteduNowPlaying === true);
    const lateMini = late('miniplayer/radiotedu-miniplayer-window.js', () => window.__radioteduMiniPlayer === true);
    const lateChapters = late('radiotedu-altbar-chapters.js', () => Boolean(window.RadioTEDUChapters));
    let hadPodcast = false;
    const lateSign = (body, width) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
    const viewButton = make('button', 'rt-icon-button rt-np-launch', lateSign('<path d="m6 15 6-6 6 6"/>', 2));
    viewButton.setAttribute('aria-expanded', 'false');
    const miniButton = make('button', 'rt-icon-button rt-miniplayer-open', lateSign('<path d="M20.5 10V5.5h-17v13H10M13 13h7.500v5.500H13z"/>', 1.8));
    miniButton.setAttribute('data-rt-miniplayer-open', '');
    miniButton.setAttribute('aria-pressed', 'false');
    miniButton.hidden = !('documentPictureInPicture' in window);
    if (!lateMini.isHere()) el.actions.append(miniButton);
    if (!lateView.isHere()) el.actions.append(viewButton);
    // The separate now playing plugin, should it still be active, brings its own button.
    addEventListener('load', () => { if (player.querySelectorAll('.rt-np-launch').length > 1) viewButton.remove(); }, { once: true });
    function lateLabels() { // once the code is here it names its button itself
        if (!lateView.isHere()) name(viewButton, L().view);
        if (!lateMini.isHere()) name(miniButton, L().mini);
    }
    const again = async (part, target, sign) => {
        if (sign.getAttribute('aria-busy') === 'true') return;
        sign.setAttribute('aria-busy', 'true');
        try {
            await part.get();
            // The view slides up from a place it must have been drawn in first. The mini player's window opens only right after a press: no waiting there.
            if (part === lateView) await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); setTimeout(done, 200); });
            target.click();
        } catch (error) { console.warn('[RadioTEDU Altbar]', error); } finally { sign.removeAttribute('aria-busy'); }
    };
    // Capture phase, as in the view itself: on phones the theme opens its own expanded bar from these same taps.
    player.addEventListener('click', (event) => {
        const target = event.target;
        const onMini = target.closest('.rt-miniplayer-open');
        const onView = target.closest('.rt-np-launch, .rt-player__art') || (innerWidth <= 820 && target.closest('.rt-player__identity, [data-rt-player-expand]'));
        const part = onMini ? lateMini : onView ? lateView : null;
        if (!part || part.isHere()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        again(part, onMini || onView, onMini || viewButton);
    }, true);
    const thrifty = () => navigator.connection?.saveData === true; // then nothing before the press
    const near = () => {
        ['pointerover', 'pointerdown', 'focusin'].forEach((type) => player.removeEventListener(type, near));
        load().then(renderList);
        if (thrifty()) return;
        lateView.get().catch(() => {});
        if (!miniButton.hidden && innerWidth > 820) lateMini.get().catch(() => {});
    };
    ['pointerover', 'pointerdown', 'focusin'].forEach((type) => player.addEventListener(type, near, { passive: true }));
    // Where no mouse announces a press, and for those who read the lyrics (the view then watches for the next song), it comes in a quiet moment once the radio plays.
    const usesLyrics = () => { try { return localStorage.getItem('rt_np_lyrics') === '1'; } catch { return false; } };
    const onPlaying = () => {
        if (thrifty() || !(usesLyrics() || matchMedia('(hover: none)').matches)) return;
        el.audio.removeEventListener('playing', onPlaying);
        (window.requestIdleCallback || setTimeout)(() => lateView.get().catch(() => {}), { timeout: 4000 });
    };
    el.audio.addEventListener('playing', onPlaying);
    if (!el.audio.paused) onPlaying();

    let queued = false;
    new MutationObserver(() => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => { queued = false; sync(); });
    }).observe(player, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'hidden', 'class', 'data-kind', 'data-id'] });
    // On a screen scaled to 125% the middle often falls between two pixels: the buttons would shift by a hair whenever the bar comes to rest.
    const middle = player.querySelector('.rt-player__controls');
    const settle = () => [[card, card], [middle, player.querySelector('.rt-player__main')]].forEach(([node, edge]) => {
        node.style.translate = '';
        const { left } = edge.getBoundingClientRect();
        const off = Math.round(left * devicePixelRatio) / devicePixelRatio - left;
        if (Math.abs(off) > 0.01) node.style.translate = `${off}px`;
    });
    const settling = new ResizeObserver(settle);
    [card, middle].forEach((node) => settling.observe(node));
    addEventListener('resize', settle);
    settle();
    // An open panel lifts the bar above the page's notices (see the style sheet).
    const showLift = () => player.classList.toggle('has-panel', Boolean(player.querySelector('[aria-expanded="true"]:not(.rt-np-launch)')));
    new MutationObserver(showLift).observe(player, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
    new MutationObserver(relabel).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

    relabel();
    load().then(sync); // the names for previous and next; the list and its pictures are drawn when somebody comes near
})();
