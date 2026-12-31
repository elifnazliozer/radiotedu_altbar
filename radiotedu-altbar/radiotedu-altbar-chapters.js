/*!
 * RadioTEDU Altbar: a podcast's chapters
 * Where an episode's description lists its times ("02:25 Title"), the timeline is cut at them, the chapter that is on is named beside
 * "Podcast", and a list jumps to each. Episodes without such a list look as they always did. radiotedu-altbar.js fetches this file with the first podcast.
 */
(() => {
    'use strict';

    if (window.RadioTEDUChapters) return;

    // ---- Reading the description ----

    const toText = (html) => new DOMParser().parseFromString(html, 'text/html').body.textContent;
    const TIME = '(?:\\d{1,2}:)?\\d{1,2}:[0-5]\\d';
    const MARK = new RegExp(`([(\\[]?)(?<!\\d:?)(${TIME})(?![\\d:])(?:\\s*[-–—]\\s*(${TIME})(?![\\d:]))?[)\\]]?`, 'g');
    const seconds = (time) => time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
    const tidy = (text) => text.replace(/\s+/g, ' ').replace(/^[\s\-–—:.,|•*]+|[\s\-–—|•*]+$/g, '');

    // [{ start, title }], or null when there is no list to rely on.
    const parse = (html, duration) => {
        // A time and its title are neighbours; every other piece of the page is a line of its own.
        const text = toText(String(html).replace(/<\/span>\s*<span/gi, '</span> <span').replace(/<(?:br|\/?(?:p|li|ul|ol|div|h\d))\b[^>]*>/gi, '\n'))
            .replace(/(\d\s*[-–—])\s*\n\s*(?=\d{1,2}:\d)/g, '$1 '); // "00:00 –" and, a line further, "00:08 Title"
        const lists = [];
        text.split('\n').forEach((line) => {
            const marks = [...line.matchAll(MARK)];
            marks.forEach((mark, i) => {
                const end = mark.index + mark[0].length;
                const start = seconds(mark[2]);
                let title = tidy(line.slice(end, marks[i + 1]?.index));
                if (!title && mark[1]) title = tidy(line.slice(i ? marks[i - 1].index + marks[i - 1][0].length : 0, mark.index)); // "Title (0:00 – 4:00)"
                if (!title) return;
                if (title.length > 110) title = title.match(/^.{0,99}?\p{Ll}(?=\p{Lu}\p{Ll})/u)?.[0] || `${title.slice(0, 100).replace(/[\s,]+\S*$/, '')}…`; // the rest of the description has run into it
                const list = lists[lists.length - 1];
                if (list && start > list[list.length - 1].start) list.push({ start, title });
                else lists.push([{ start, title }]); // the times begin anew: another list
            });
        });
        if (!(duration > 0)) return null;
        // Some lists were written for a longer cut of the recording. They are shown all the same (the team's wish), but for what lies beyond the end.
        const best = lists.map((list) => list.filter(({ start }) => start < duration)).filter((list) => list.length > 1 && list[0].start === 0).sort((a, b) => b.length - a.length)[0];
        return best || null;
    };

    // ---- Finding it ----
    // The player knows an episode's title, not its page. So it is searched for by the words of the title, and has to have exactly that one.

    const plain = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const texts = new Map();
    const find = async (title) => {
        if (texts.has(title)) return texts.get(title);
        const words = (title.match(/[\p{L}\p{N}]+/gu) || []).filter((word) => word.length > 1).slice(0, 8); // WordPress takes ten or more for one sentence
        const url = new URL('/wp-json/wp/v2/rt_podcast_episode', location.origin);
        url.search = new URLSearchParams({ search: words.join(' ') || title, search_columns: 'post_title', per_page: '20', _fields: 'title,content' });
        const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout?.(10000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const found = (await response.json()).filter((post) => plain(toText(post.title?.rendered || '')) === plain(title)).map((post) => post.content?.rendered || '');
        texts.set(title, found);
        return found;
    };
    const chaptersOf = async (title, duration) => {
        const lists = (await find(title)).map((html) => parse(html, duration)).filter(Boolean);
        // Two episodes of one name with different lists: better none than the other one's.
        return new Set(lists.map((list) => JSON.stringify(list))).size === 1 ? lists[0] : null;
    };
    Object.defineProperty(window, 'RadioTEDUChapters', { value: Object.freeze({ parse, chaptersOf }) });

    // ---- In the bar ----

    const player = document.querySelector('.rt-player.rt-ab');
    const audio = player?.querySelector('[data-rt-player-audio]');
    const titleNode = player?.querySelector('[data-rt-player-title]:not(.rt-ab-short)');
    const card = player?.querySelector('.rt-ab-card');
    const line = player?.querySelector('.rt-ab-seek');
    const actions = player?.querySelector('.rt-player__actions');
    if (!audio || !titleNode || !card || !line || !actions) return;

    const L = () => (/^tr/i.test(document.documentElement.lang || 'tr') ? 'Bölümler' : 'Chapters');
    const make = (tag, className, html = '') => {
        const node = document.createElement(tag);
        node.className = className;
        if (tag === 'button') node.type = 'button';
        node.innerHTML = html;
        return node;
    };
    const clock = (time) => {
        const pad = (n) => String(n).padStart(2, '0');
        const hours = Math.floor(time / 3600);
        return `${hours ? `${hours}:${pad(Math.floor(time / 60) % 60)}` : Math.floor(time / 60)}:${pad(time % 60)}`;
    };

    const box = make('div', 'rt-ab-chapters');
    const button = make('button', 'rt-icon-button', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h9M4 12h9M4 18h9M17.5 8.5v7l4-3.5z"/></svg>');
    const panel = make('div', 'rt-ab-list rt-ab-panel', '<h2></h2><ul></ul>');
    const rows = panel.querySelector('ul');
    panel.id = 'rt-ab-chapters';
    panel.hidden = true;
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-expanded', 'false');
    box.append(button, panel);
    box.hidden = true;
    actions.append(box);
    const cuts = make('span', 'rt-ab-cuts');
    line.querySelector('input').before(cuts);
    const now = make('span', 'rt-ab-chip rt-ab-chapter');
    player.querySelector('.rt-ab-line').append(now);
    const tip = make('div', 'rt-ab-chapter-tip');
    tip.setAttribute('aria-hidden', 'true');
    card.append(tip);

    let chapters = [];
    let current = -1;
    const indexAt = (time) => chapters.findLastIndex((chapter) => chapter.start <= time);

    const reveal = () => { // the chapter that is on, with the one before it
        const row = rows.children[current];
        if (row) rows.scrollTop += row.getBoundingClientRect().top - rows.getBoundingClientRect().top - (rows.children[current - 1]?.offsetHeight || 0);
    };
    const follow = () => {
        const index = chapters.length ? indexAt(audio.currentTime + 0.05) : -1; // a jump may land a hair early
        if (index === current) return;
        current = index;
        now.textContent = chapters[index]?.title || '';
        now.title = now.textContent;
        [...rows.children].forEach((row, i) => row.firstChild.setAttribute('aria-current', String(i === index)));
        if (!panel.hidden && !panel.matches(':hover, :focus-within')) reveal();
    };
    const open = (on, restoreFocus = false) => {
        panel.hidden = !on;
        button.setAttribute('aria-expanded', String(on));
        if (on) reveal();
        else if (restoreFocus) button.focus({ preventScroll: true });
    };
    const jump = (chapter) => {
        audio.currentTime = chapter.start;
        follow();
        if (audio.paused) audio.play()?.catch?.(() => {});
    };
    const show = (list) => {
        chapters = list || [];
        current = -1;
        now.textContent = '';
        tip.classList.remove('is-on');
        if (!chapters.length) open(false);
        rows.replaceChildren(...chapters.map((chapter) => {
            const row = make('button', '', '<time></time><span></span><b class="rt-ab-eq" aria-hidden="true"><i></i><i></i><i></i></b>');
            row.querySelector('time').textContent = clock(chapter.start);
            row.querySelector('span').textContent = chapter.title;
            row.addEventListener('click', () => jump(chapter));
            const entry = document.createElement('li');
            entry.append(row);
            return entry;
        }));
        // Cuts nearer to each other than this would run into one.
        let before = 0;
        cuts.replaceChildren(...chapters.map((chapter) => chapter.start / audio.duration).filter((at) => at - before > 0.015 && (before = at)).map((at) => {
            const cut = document.createElement('i');
            cut.style.setProperty('--at', at);
            return cut;
        }));
        box.hidden = !chapters.length;
        player.classList.toggle('has-chapters', chapters.length > 0);
        follow();
    };

    let shown = '';
    const update = async () => {
        const title = titleNode.textContent.trim();
        const duration = player.dataset.kind === 'podcast' && Number.isFinite(audio.duration) ? audio.duration : 0;
        const key = duration ? `${title}\n${duration}` : '';
        if (key === shown) return;
        shown = key;
        if (chapters.length) show(null); // never the last episode's under a new name
        if (!key) return;
        try {
            const list = await chaptersOf(title, duration);
            if (shown === key) show(list);
        } catch (error) {
            if (shown === key) shown = ''; // asked again with the next sign of life
            console.warn('[RadioTEDU Altbar]', error);
        }
    };
    ['loadstart', 'loadedmetadata', 'durationchange', 'playing', 'emptied'].forEach((type) => audio.addEventListener(type, update));
    new MutationObserver(update).observe(player, { attributes: true, attributeFilter: ['data-kind'] });
    new MutationObserver(update).observe(titleNode, { childList: true, characterData: true, subtree: true });
    ['timeupdate', 'seeked'].forEach((type) => audio.addEventListener(type, follow));
    player.addEventListener('seeking', follow, true); // at once, before the sound is there; the new design's stand-in does not pass this one on

    // The name of the chapter under the mouse, above the card
    line.addEventListener('pointermove', (event) => {
        if (!chapters.length || event.pointerType === 'touch') return;
        const input = line.querySelector('input').getBoundingClientRect();
        const handle = document.body.classList.contains('ux-body') ? 14 : 7;
        const at = Math.min(1, Math.max(0, (event.clientX - input.left - handle / 2) / (input.width - handle)));
        tip.textContent = chapters[indexAt(at * audio.duration)]?.title || '';
        tip.style.left = `${event.clientX - card.getBoundingClientRect().left}px`;
        tip.classList.toggle('is-on', Boolean(tip.textContent));
    });
    line.addEventListener('pointerleave', () => tip.classList.remove('is-on'));

    button.addEventListener('click', () => open(panel.hidden));
    box.addEventListener('focusout', (event) => { if (event.relatedTarget && !box.contains(event.relatedTarget)) open(false); });
    box.addEventListener('keydown', (event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step || panel.hidden) return;
        const items = [...rows.querySelectorAll('button')];
        const at = items.indexOf(document.activeElement);
        items[at < 0 ? Math.max(0, current) : (at + step + items.length) % items.length]?.focus();
        event.preventDefault();
    });
    document.addEventListener('click', (event) => { if (!panel.hidden && !box.contains(event.target)) open(false); }, true);
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || panel.hidden) return;
        open(false, true);
        event.preventDefault();
    }, true);

    const relabel = () => {
        button.setAttribute('aria-label', L());
        button.title = L();
        panel.querySelector('h2').textContent = L();
    };
    new MutationObserver(relabel).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    relabel();
    update();
})();
