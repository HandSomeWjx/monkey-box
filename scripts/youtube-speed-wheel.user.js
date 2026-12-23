// ==UserScript==
// @name         Sudo YouTube Speed Wheel - Native Glass Slider
// @namespace    sudo.youtube.arrow.speed
// @version      2.8.8
// @description  Native-like horizontal speed slider, translucent glass and original temporary wheel.
// @match        https://www.youtube.com/*
// @match        https://youtube.com/*
// @run-at       document-start
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/youtube-speed-wheel.user.js
// @downloadURL  https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/youtube-speed-wheel.user.js
// @homepageURL  https://github.com/HandSomeWjx/monkey-box
// ==/UserScript==

(function (initialize) {
    'use strict';
    if (!['www.youtube.com', 'youtube.com'].includes(location.hostname)) return;
    if (window.__sudoYTWheelHomeEndV288 || window.__sudoYTWheelV285) return;
    window.__sudoYTWheelHomeEndV288 = true;

    // Register before the player installs its own keyboard shortcuts.
    function pageNavigation(event) {
        if (event.key !== 'Home' && event.key !== 'End') return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            event.isComposing) return;
        if (location.pathname !== '/watch' && !location.pathname.startsWith('/live/')) return;
        if (document.fullscreenElement || document.webkitFullscreenElement ||
            document.querySelector('video.html5-main-video')?.webkitDisplayingFullscreen) return;
        if (event.composedPath().some(node => node instanceof Element &&
            node.closest('input,textarea,select,[contenteditable],[role="textbox"]'))) return;

        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === 'keydown') {
            const root = document.scrollingElement || document.documentElement;
            if (root) window.scrollTo({
                top: event.key === 'Home' ? 0 : root.scrollHeight,
                left: window.scrollX, behavior: 'instant'
            });
        }
    }
    window.addEventListener('keydown', pageNavigation, true);
    window.addEventListener('keyup', pageNavigation, true);

    // Keep the existing player UI initialization after the DOM is ready.
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
})(function () {
    'use strict';
    const SCRIPT_VERSION = '2.8.8';

    if (!['www.youtube.com', 'youtube.com'].includes(location.hostname)) return;
    if (window.__sudoYTWheelV285) return;

    const state = window.__sudoYTWheelV285 = {
        version: SCRIPT_VERSION, status: 'starting', layout: null, error: null
    };
    document.documentElement.dataset.sudoYtWheel = SCRIPT_VERSION;

    const ID_BUTTON = 'sudo-yt-speed-mini-v285';
    const ID_MENU = 'sudo-yt-speed-menu-v285';
    const ID_WHEEL = 'sudo-yt-speed-wheel-v285';
    const FIXED_RATES = [0.25, 0.5, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    // Keep 0.25x and 0.5x available on the slider, but not in the preset button row.
    const PRESET_RATES = FIXED_RATES.filter(rate => rate >= 1);
    const WHEEL_RATES = [1, 1.5, 2, 2.5, 3];
    // Reuse v2.3 storage so saved rates remain available after upgrading.
    const FIXED_KEY = 'sudo-youtube-wheel-permanent-speed';
    const WHEEL_KEY = 'sudo-youtube-wheel-hold-speed-v2';
    const HOLD_DELAY = 300;
    const WHEEL_IDLE_HIDE_MS = 500; // Fade the wheel after 0.5 seconds without a speed change.
    const WHEEL_FADE_MS = 145; // Fast, smooth fade-out; the playback rate is not changed.
    const EPS = 0.015;
    const boundVideos = new WeakSet();

    function saved(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value === null ? fallback : JSON.parse(value);
        } catch (_) { return fallback; }
    }
    function save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
    }
    function normalizeFixed(value) {
        if (value === null || value === undefined || value === '') return null;
        return FIXED_RATES.includes(Number(value)) ? Number(value) : null;
    }
    function normalizeWheel(value) {
        return WHEEL_RATES.includes(Number(value)) ? Number(value) : 2;
    }
    function textRate(value) {
        return String(Number(value || 1)) + '\u00d7';
    }
    function putText(node, value) {
        if (node && node.textContent !== value) node.textContent = value;
    }
    function css(node, values) {
        Object.entries(values).forEach(([property, value]) => {
            if (node.style.getPropertyValue(property) !== String(value)) {
                node.style.setProperty(property, String(value), 'important');
            }
        });
    }

    let fixedRate = normalizeFixed(saved(FIXED_KEY, null));
    let wheelRate = normalizeWheel(saved(WHEEL_KEY, 2));
    let rightDown = false;
    let holdActive = false;
    let heldVideo = null;
    let rateBeforeHold = 1;
    let holdTimer = null;
    let feedbackTimer = null;
    let wheelIdleTimer = null;
    let wheelFadeTimer = null;
    let repairTimer = null;
    let refreshTimer = null;
    let wheelMode = null;
    let menuOpen = false;
    let layout = '';

    function videoPage() {
        return location.pathname === '/watch' || location.pathname.startsWith('/live/') ||
            location.pathname.startsWith('/shorts/');
    }
    function player() {
        return document.querySelector('#movie_player') ||
            document.querySelector('.html5-video-player');
    }
    function video() {
        if (!videoPage()) return null;
        if (location.pathname.startsWith('/shorts/')) {
            const active = document.querySelector(
                'ytd-reel-video-renderer[is-active] video, ytd-reel-video-renderer[active] video'
            );
            if (active) return active;
        }
        return document.querySelector('#movie_player video.html5-main-video') ||
            document.querySelector('#movie_player video') ||
            document.querySelector('video.html5-main-video') ||
            document.querySelector('video');
    }
    function isAd(v) {
        const p = v?.closest('.html5-video-player, #movie_player') || player();
        return !!p && (p.classList.contains('ad-showing') ||
            p.classList.contains('ad-interrupting'));
    }
    function setRate(v, rate) {
        if (!v || !Number.isFinite(rate) || rate <= 0) return;
        try {
            if (Math.abs(v.playbackRate - rate) > EPS) v.playbackRate = rate;
        } catch (e) { console.warn(`[SudoYT ${SCRIPT_VERSION}] Unable to set rate:`, e); }
    }
    function desiredRate(v) {
        if (!v || isAd(v)) return null;
        if (holdActive && v === heldVideo) return wheelRate;
        return fixedRate;
    }
    function bindVideo(v) {
        if (!v || boundVideos.has(v)) return;
        boundVideos.add(v);
        v.addEventListener('ratechange', () => {
            const desired = desiredRate(v);
            if (desired !== null && Math.abs(v.playbackRate - desired) > EPS) {
                clearTimeout(repairTimer);
                repairTimer = setTimeout(syncVideo, 110);
            }
            updateLabel();
        });
        v.addEventListener('loadedmetadata', syncVideo);
        v.addEventListener('playing', syncVideo);
    }
    function syncVideo() {
        const v = video();
        if (v) {
            bindVideo(v);
            const wanted = desiredRate(v);
            if (wanted !== null) setRate(v, wanted);
        }
        updateLabel();
    }
    function overlayHost() {
        return document.fullscreenElement || document.webkitFullscreenElement ||
            document.body || document.documentElement;
    }

    function getButton() { return document.getElementById(ID_BUTTON); }
    function getMenu() { return document.getElementById(ID_MENU); }
    function getWheel() { return document.getElementById(ID_WHEEL); }

    function createButton() {
        const button = document.createElement('button');
        button.id = ID_BUTTON;
        button.type = 'button';
        button.className = 'sudo-yt-minimal-speed-button';
        button.setAttribute('aria-label', '\u9009\u62e9\u56fa\u5b9a\u64ad\u653e\u500d\u901f');
        button.setAttribute('aria-haspopup', 'true');
        button.setAttribute('aria-expanded', 'false');
        button.title = '\u56fa\u5b9a\u64ad\u653e\u500d\u901f';
        const label = document.createElement('span');
        label.className = 'sudo-yt-rate-text-v285';
        label.textContent = '1\u00d7';
        label.style.pointerEvents = 'none';
        button.appendChild(label);

        button.addEventListener('pointerenter', () => {
            button.dataset.hovered = '1';
            syncButtonVisibility();
        });
        button.addEventListener('pointerleave', () => {
            button.dataset.hovered = '0';
            syncButtonVisibility();
        });
        button.addEventListener('pointerdown', e => e.stopPropagation(), true);
        button.addEventListener('click', e => {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (menuOpen) hideMenu();
            else showMenu();
        }, true);
        return button;
    }
    // Never insert inside .ytp-right-controls: YouTube can rebuild it and drop our node.
    // Instead, pin a subtle 38x30 button beside that bar using viewport coordinates.
    function styleButton(button) {
        css(button, {
            'position': 'fixed', 'left': '8px', 'top': '8px', 'right': 'auto', 'bottom': 'auto',
            'display': 'inline-flex', 'align-items': 'center', 'justify-content': 'center',
            'width': '38px', 'min-width': '38px', 'max-width': '38px', 'height': '30px',
            'padding': '0', 'margin': '0',
            'border': '1px solid rgba(255,255,255,.28)', 'border-radius': '9px',
            'background': 'rgba(255,255,255,.06)',
            'backdrop-filter': 'blur(9px) saturate(135%)',
            '-webkit-backdrop-filter': 'blur(9px) saturate(135%)',
            'box-shadow': '0 3px 12px rgba(0,0,0,.12), inset 0 1px 0 rgba(255,255,255,.22)',
            'color': '#fff', 'font': '600 11px/1 Arial,sans-serif',
            'text-shadow': '0 1px 3px rgba(0,0,0,.48)',
            'cursor': 'pointer', 'opacity': '.88', 'pointer-events': 'auto',
            'visibility': 'visible', 'z-index': '2147483646', 'box-sizing': 'border-box',
            'white-space': 'nowrap', 'user-select': 'none',
            '-webkit-appearance': 'none', 'appearance': 'none',
            'transition': 'opacity 130ms ease, background-color 130ms ease, border-color 130ms ease'
        });
        button.dataset.sudoStyled = '1';
    }
    // Reserve one unobtrusive slot after YouTube's existing fullscreen control.
    // We never insert into YouTube's toolbar DOM, so its rebuilds won't delete our button.
    const TOOLBAR_SLOT = 54; // 38px control, with 8px on either side.
    let reservedControls = null;
    let originalMarginRight = null;
    function releaseToolbarSlot() {
        if (!reservedControls) return;
        if (originalMarginRight) {
            const { value, priority } = originalMarginRight;
            if (value) reservedControls.style.setProperty('margin-right', value, priority);
            else reservedControls.style.removeProperty('margin-right');
        }
        reservedControls = null;
        originalMarginRight = null;
    }
    function reserveToolbarSlot(controls) {
        if (reservedControls !== controls) {
            releaseToolbarSlot();
            reservedControls = controls;
            originalMarginRight = {
                value: controls.style.getPropertyValue('margin-right'),
                priority: controls.style.getPropertyPriority('margin-right')
            };
        }
        const slot = TOOLBAR_SLOT + 'px';
        if (controls.style.getPropertyValue('margin-right') !== slot ||
            controls.style.getPropertyPriority('margin-right') !== 'important') {
            controls.style.setProperty('margin-right', slot, 'important');
        }
    }
    function positionButton() {
        const button = getButton(), p = player();
        if (!button || !p) { releaseToolbarSlot(); return; }
        const bounds = p.getBoundingClientRect();
        if (bounds.width < 100 || bounds.height < 70) return;
        const controls = p.querySelector('.ytp-right-controls');
        const right = controls?.getBoundingClientRect();
        let x = bounds.right - 46; // last 38px, leaving 8px to the player's right edge
        let y;
        if (right && right.width > 24 && right.height > 15 && bounds.width >= 590) {
            reserveToolbarSlot(controls);
            const moved = controls.getBoundingClientRect();
            y = moved.top + (moved.height - 30) / 2;
            layout = 'far-right-control-slot';
        } else {
            releaseToolbarSlot();
            // For narrow or unusual layouts, put the button in the bottom-right
            // corner, one row above the native buttons to prevent covering fullscreen.
            y = bounds.bottom - 83;
            layout = 'bottom-right-fallback';
        }
        x = Math.min(window.innerWidth - 43, Math.max(6, x));
        y = Math.min(window.innerHeight - 34, Math.max(6, y));
        css(button, { 'left': Math.round(x) + 'px', 'top': Math.round(y) + 'px' });
        state.layout = layout;
    }
    function syncButtonVisibility() {
        const button = getButton(), p = player();
        if (!button) return;
        const chrome = p?.querySelector('.ytp-chrome-bottom');
        // YouTube hides controls by toggling ytp-autohide (and sometimes ytp-hide-controls).
        const controlsHidden = !!p && (
            p.classList.contains('ytp-autohide') ||
            p.classList.contains('ytp-hide-controls') ||
            p.classList.contains('ytp-player-minimized')
        );
        const showing = !!p && (menuOpen || !controlsHidden);
        const active = button.dataset.hovered === '1' || menuOpen;
        css(button, {
            'opacity': showing ? (active ? '1' : '.87') : '0',
            'pointer-events': showing ? 'auto' : 'none',
            'visibility': showing ? 'visible' : 'hidden',
            'background': active ? 'rgba(255,255,255,.11)' : 'rgba(255,255,255,.06)',
            'border-color': active ? 'rgba(255,255,255,.38)' : 'rgba(255,255,255,.28)'
        });
    }
    let watchedPlayer = null;
    let visibilityObserver = null;
    function watchPlayer(p) {
        if (watchedPlayer === p) return;
        visibilityObserver?.disconnect();
        watchedPlayer = p;
        visibilityObserver = new MutationObserver(syncButtonVisibility);
        visibilityObserver.observe(p, { attributes: true, attributeFilter: ['class'] });
    }

    // The click menu (fixed speed) is a HORIZONTAL slider, like YouTube's native panel.
    // The separate arrow-key HOLD wheel below remains circular and unchanged.
    function createMenu() {
        const menu = document.createElement('section');
        menu.id = ID_MENU;
        menu.setAttribute('role', 'dialog');
        menu.setAttribute('aria-label', '播放速度');
        css(menu, {
            'position': 'fixed', 'left': '0', 'top': '0',
            'width': '430px', 'max-width': 'calc(100vw - 16px)',
            'box-sizing': 'border-box', 'padding': '18px 20px 14px', 'margin': '0',
            'border': '1px solid rgba(255,255,255,.36)', 'border-radius': '22px',
            // 2.5% pale tint, gentle blur, and bright glass edges retain video transparency.
            'background': 'rgba(245,248,255,.025)',
            'backdrop-filter': 'blur(6px) saturate(145%)',
            '-webkit-backdrop-filter': 'blur(6px) saturate(145%)',
            'box-shadow': '0 14px 34px rgba(0,0,0,.13), inset 0 1px 0 rgba(255,255,255,.32), inset 0 -1px 0 rgba(255,255,255,.08)',
            'color': '#fff', 'text-shadow': '0 1px 3px rgba(0,0,0,.44)',
            'font': '14px/1.3 Arial,sans-serif', 'z-index': '2147483647',
            'visibility': 'hidden', 'display': 'none', 'pointer-events': 'none',
            'overflow': 'hidden', 'isolation': 'isolate'
        });

        // Custom thumb styling: real, keyboard-accessible native range input.
        const style = document.createElement('style');
        style.textContent = `
            #${ID_MENU} input[type="range"]::-webkit-slider-thumb {
                -webkit-appearance: none;
                appearance: none;
                width: 19px; height: 19px; border-radius: 50%;
                background: rgba(25,29,34,.80);
                border: 1px solid rgba(255,255,255,.54);
                box-shadow: 0 2px 8px rgba(0,0,0,.25), inset 0 1px 0 rgba(255,255,255,.26);
                cursor: grab;
            }
            #${ID_MENU} input[type="range"]::-moz-range-thumb {
                width: 18px; height: 18px; border-radius: 50%;
                background: rgba(25,29,34,.80);
                border: 1px solid rgba(255,255,255,.54);
                box-shadow: 0 2px 8px rgba(0,0,0,.25); cursor: grab;
            }
            #${ID_MENU} input[type="range"]:focus-visible { outline: 2px solid #fff; outline-offset: 5px; }
            #${ID_MENU} button:focus-visible { outline: 2px solid rgba(255,255,255,.85); outline-offset: 1px; }
            #${ID_MENU} .sudo-yt-glass-presets::-webkit-scrollbar { height: 0; }
        `;
        menu.appendChild(style);

        const header = document.createElement('div');
        css(header, { 'display': 'flex', 'align-items': 'center', 'gap': '8px',
            'height': '25px', 'margin-bottom': '17px' });
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = '‹';
        back.setAttribute('aria-label', '关闭播放速度菜单');
        css(back, { 'width': '28px', 'height': '28px', 'padding': '0', 'border': '0',
            'border-radius': '8px', 'background': 'transparent', 'color': '#fff',
            'text-shadow': '0 1px 3px rgba(0,0,0,.45)',
            'font': '400 30px/22px Arial,sans-serif', 'cursor': 'pointer' });
        back.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); hideMenu(); });
        const title = document.createElement('span');
        title.textContent = '播放速度';
        css(title, { 'font': '600 15px/1.25 Arial,sans-serif', 'color': '#fff' });
        header.append(back, title);
        menu.appendChild(header);

        const value = document.createElement('div');
        value.className = 'sudo-yt-glass-value';
        value.textContent = '1.00×';
        css(value, { 'text-align': 'center', 'font': '700 32px/1.1 Arial,sans-serif',
            'letter-spacing': '.2px', 'padding': '0 0 17px', 'color': '#fff' });
        menu.appendChild(value);

        const controller = document.createElement('div');
        css(controller, { 'display': 'flex', 'align-items': 'center', 'gap': '14px',
            'height': '36px', 'margin': '0 0 20px' });
        function controlButton(symbol, label) {
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = symbol;
            b.setAttribute('aria-label', label);
            css(b, { 'flex': '0 0 34px', 'height': '34px', 'padding': '0',
                'border': '1px solid rgba(255,255,255,.14)', 'border-radius': '50%',
                'background': 'rgba(255,255,255,.08)', 'color': '#fff',
                'text-shadow': '0 1px 3px rgba(0,0,0,.35)',
                'font': '600 24px/1 Arial,sans-serif', 'cursor': 'pointer' });
            return b;
        }
        const minus = controlButton('−', '降低播放倍速');
        minus.className = 'sudo-yt-glass-minus';
        const plus = controlButton('+', '提高播放倍速');
        plus.className = 'sudo-yt-glass-plus';
        const range = document.createElement('input');
        range.className = 'sudo-yt-glass-range';
        range.type = 'range';
        range.min = '0'; range.max = String(FIXED_RATES.length - 1);
        range.step = '1'; range.value = '0';
        range.setAttribute('aria-label', '固定播放倍速滑杆');
        css(range, { 'flex': '1 1 auto', 'min-width': '0', 'height': '7px',
            'margin': '0', 'padding': '0', 'border': '0', 'border-radius': '100px',
            '-webkit-appearance': 'none', 'appearance': 'none',
            'cursor': 'pointer', 'outline': 'none' });
        range.addEventListener('input', e => {
            e.stopPropagation();
            const i = Math.max(0, Math.min(FIXED_RATES.length-1, Number(range.value)));
            setFixed(FIXED_RATES[i], true);
        });
        function nudge(dir) {
            const idx = Math.max(0, Math.min(FIXED_RATES.length - 1, Number(range.value) + dir));
            setFixed(FIXED_RATES[idx], true);
        }
        minus.addEventListener('click', e => { e.stopPropagation(); nudge(-1); });
        plus.addEventListener('click', e => { e.stopPropagation(); nudge(1); });
        controller.append(minus, range, plus);
        menu.appendChild(controller);

        const presets = document.createElement('div');
        presets.className = 'sudo-yt-glass-presets';
        css(presets, { 'display': 'flex', 'align-items': 'center', 'justify-content': 'space-between',
            'gap': '2px', 'overflow-x': 'auto', 'scrollbar-width': 'none',
            'padding': '1px 0 8px', 'white-space': 'nowrap' });
        PRESET_RATES.forEach(rate => {
            const b = document.createElement('button');
            b.className = 'sudo-yt-glass-preset';
            b.dataset.rate = String(rate);
            b.type = 'button';
            b.textContent = rate === 1 ? '1.0' : String(rate);
            b.setAttribute('aria-label', textRate(rate));
            b.setAttribute('aria-pressed', 'false');
            css(b, { 'flex': '0 0 auto', 'min-width': '37px', 'height': '31px',
                'padding': '0 4px', 'border': '1px solid transparent',
                'border-radius': '9px', 'background': 'transparent', 'color': '#fff',
                'text-shadow': '0 1px 3px rgba(0,0,0,.45)',
                'font': '600 13px/1 Arial,sans-serif', 'cursor': 'pointer' });
            b.addEventListener('click', e => {
                e.stopPropagation();
                setFixed(rate, true);
            });
            presets.appendChild(b);
        });
        menu.appendChild(presets);

        const footer = document.createElement('button');
        footer.className = 'sudo-yt-glass-native';
        footer.type = 'button';
        footer.textContent = '使用 YouTube 原生倍速';
        css(footer, { 'width': '100%', 'height': '34px', 'margin-top': '5px',
            'padding': '0', 'border': '0', 'border-top': '1px solid rgba(255,255,255,.24)',
            'border-radius': '0', 'background': 'transparent', 'color': 'rgba(255,255,255,.94)',
            'text-shadow': '0 1px 3px rgba(0,0,0,.45)',
            'font': '500 12px/1 Arial,sans-serif', 'cursor': 'pointer' });
        footer.addEventListener('click', e => { e.stopPropagation(); setFixed(null); });
        menu.appendChild(footer);
        return menu;
    }
    function updateMenu() {
        const menu = getMenu();
        if (!menu) return;
        const current = fixedRate ?? video()?.playbackRate ?? 1;
        let index = FIXED_RATES.indexOf(current);
        if (index < 0) {
            index = FIXED_RATES.reduce((best, value, i) =>
                Math.abs(value-current) < Math.abs(FIXED_RATES[best]-current) ? i : best, 0);
        }
        const range = menu.querySelector('.sudo-yt-glass-range');
        if (range) {
            range.value = String(index);
            const pct = (index * 100) / (FIXED_RATES.length - 1);
            css(range, { 'background': `linear-gradient(to right, rgba(255,255,255,.95) 0%, rgba(255,255,255,.95) ${pct}%, rgba(255,255,255,.28) ${pct}%, rgba(255,255,255,.28) 100%)` });
            range.setAttribute('aria-valuetext', Number(current).toFixed(2) + '倍');
        }
        putText(menu.querySelector('.sudo-yt-glass-value'), Number(current).toFixed(2) + '×');
        menu.querySelectorAll('.sudo-yt-glass-preset').forEach(item => {
            const active = Number(item.dataset.rate) === current;
            item.setAttribute('aria-pressed', String(active));
            css(item, {
                'background': active ? 'rgba(255,255,255,.20)' : 'transparent',
                'border-color': active ? 'rgba(255,255,255,.32)' : 'transparent'
            });
        });
    }
    function placeMenu() {
        if (!menuOpen) return;
        const button = getButton(), menu = getMenu();
        if (!button || !menu) return;
        const buttonRect = button.getBoundingClientRect();
        const width = menu.offsetWidth || 430;
        const height = menu.offsetHeight || 270;
        const left = Math.max(8, Math.min(window.innerWidth - width - 8,
            buttonRect.right - width + 6));
        const before = buttonRect.top - height - 8;
        const top = before >= 8 ? before : Math.min(window.innerHeight - height - 8,
            buttonRect.bottom + 8);
        css(menu, { 'left': left + 'px', 'top': Math.max(8, top) + 'px' });
    }
    function showMenu() {
        ensureUI();
        const menu = getMenu();
        if (!menu) return;
        hideWheel();
        menuOpen = true;
        updateMenu();
        css(menu, { 'display': 'block', 'visibility': 'visible', 'pointer-events': 'auto' });
        getButton()?.setAttribute('aria-expanded', 'true');
        placeMenu();
        syncButtonVisibility();
    }
    function hideMenu() {
        menuOpen = false;
        const menu = getMenu();
        if (menu) css(menu, { 'display': 'none', 'visibility': 'hidden', 'pointer-events': 'none' });
        getButton()?.setAttribute('aria-expanded', 'false');
        syncButtonVisibility();
    }
    function setFixed(rate, keepOpen = false) {
        fixedRate = normalizeFixed(rate);
        save(FIXED_KEY, fixedRate);
        if (!holdActive) {
            if (fixedRate !== null) setRate(video(), fixedRate);
            else setRate(video(), 1);
        }
        if (!keepOpen) hideMenu();
        else updateMenu();
        updateLabel();
    }

    function createWheel() {
        const wheel = document.createElement('div');
        wheel.id = ID_WHEEL;
        wheel.setAttribute('aria-hidden', 'true');
        css(wheel, {
            'position': 'fixed', 'left': '50%', 'top': '28%',
            'width': '196px', 'height': '196px',
            'transform': 'translate(-50%,-50%) scale(.74)',
            'opacity': '0', 'visibility': 'hidden', 'pointer-events': 'none',
            'user-select': 'none', 'z-index': '2147483647',
            'transition': 'opacity 145ms ease-out, transform 145ms ease-out',
            'font-family': 'Arial, sans-serif', 'box-sizing': 'border-box'
        });
        const ring = document.createElement('div');
        css(ring, {
            'position': 'absolute', 'inset': '16px', 'border-radius': '50%',
            'background': 'linear-gradient(145deg, rgba(255,255,255,.095) 0%, rgba(255,255,255,.018) 48%, rgba(255,255,255,.055) 100%), rgba(255,255,255,.018)',
            'border': '1px solid rgba(255,255,255,.30)',
            'box-shadow': '0 14px 30px rgba(0,0,0,.12), inset 0 1px 0 rgba(255,255,255,.32), inset -1px -1px 0 rgba(255,255,255,.06)',
            'backdrop-filter': 'blur(9px) saturate(150%)',
            '-webkit-backdrop-filter': 'blur(9px) saturate(150%)'
        });
        wheel.appendChild(ring);
        const center = document.createElement('div');
        center.className = 'sudo-wheel-center-v285';
        center.textContent = '2×';
        css(center, {
            'position': 'absolute', 'left': '50%', 'top': '50%',
            'transform': 'translate(-50%,-50%)', 'width': '70px', 'height': '70px',
            'border-radius': '50%',
            'background': 'linear-gradient(145deg, rgba(255,255,255,.13), rgba(255,255,255,.022)), rgba(255,255,255,.02)',
            'border': '1px solid rgba(255,255,255,.22)',
            'backdrop-filter': 'blur(9px) saturate(145%)',
            '-webkit-backdrop-filter': 'blur(9px) saturate(145%)',
            'box-shadow': 'inset 0 1px 0 rgba(255,255,255,.16)',
            'color': '#fff', 'font': '700 22px/1 Arial, sans-serif',
            'display': 'flex', 'align-items': 'center', 'justify-content': 'center'
        });
        wheel.appendChild(center);
        const spots = [
            ['50%', '15%'], ['84%', '40%'], ['71%', '81%'],
            ['29%', '81%'], ['16%', '40%']
        ];
        WHEEL_RATES.forEach((rate, i) => {
            const badge = document.createElement('div');
            badge.className = 'sudo-wheel-step-v285';
            badge.dataset.rate = String(rate);
            badge.textContent = textRate(rate);
            css(badge, {
                'position': 'absolute', 'left': spots[i][0], 'top': spots[i][1],
                'transform': 'translate(-50%,-50%)', 'width': '50px', 'height': '31px',
                'border-radius': '18px', 'border': '1px solid rgba(255,255,255,.25)',
                'background': 'rgba(255,255,255,.025)', 'color': 'rgba(255,255,255,.94)',
                'backdrop-filter': 'blur(7px) saturate(145%)',
                '-webkit-backdrop-filter': 'blur(7px) saturate(145%)',
                'font': '600 14px/1 Arial, sans-serif',
                'display': 'flex', 'align-items': 'center', 'justify-content': 'center',
                'box-sizing': 'border-box',
                'box-shadow': 'inset 0 1px 0 rgba(255,255,255,.10)',
                'transition': 'background-color .12s ease, border-color .12s ease, box-shadow .12s ease, color .12s ease'
            });
            wheel.appendChild(badge);
        });
        const hint = document.createElement('div');
        hint.className = 'sudo-wheel-hint-v285';
        hint.textContent = '↑ / ↓ 切换，松开恢复';
        css(hint, {
            'position': 'absolute', 'top': '110%', 'left': '50%',
            'transform': 'translateX(-50%)', 'white-space': 'nowrap',
            'background': 'linear-gradient(135deg, rgba(255,255,255,.09), rgba(255,255,255,.015)), rgba(255,255,255,.015)',
            'border': '1px solid rgba(255,255,255,.16)',
            'border-radius': '8px',
            'backdrop-filter': 'blur(7px) saturate(145%)',
            '-webkit-backdrop-filter': 'blur(7px) saturate(145%)',
            'box-shadow': '0 10px 20px rgba(0,0,0,.10), inset 0 1px 0 rgba(255,255,255,.10)',
            'color': 'rgba(255,255,255,.92)', 'font': '13px/1 Arial, sans-serif',
            'padding': '6px 9px'
        });
        wheel.appendChild(hint);
        return wheel;
    }
    function placeWheel() {
        const wheel = getWheel();
        if (!wheel) return;
        const rect = player()?.getBoundingClientRect();
        if (!rect || rect.width < 150 || rect.height < 100) return;
        const left = Math.max(112, Math.min(window.innerWidth - 112, rect.left + rect.width / 2));
        // Move the wheel about 60px upward on a large player, within the viewport.
        const top = Math.max(108, Math.min(window.innerHeight - 120,
            rect.top + Math.min(rect.height * .22, 145)));
        css(wheel, { 'left': left + 'px', 'top': top + 'px' });
    }
    function paintWheel(mode, rate) {
        const wheel = getWheel();
        if (!wheel) return;
        putText(wheel.querySelector('.sudo-wheel-center-v285'),
            mode === 'feedback' ? '+5s' : textRate(rate));
        putText(wheel.querySelector('.sudo-wheel-hint-v285'),
            mode === 'feedback' ? '快进 5 秒' :
                '↑ / ↓ 切换，松开恢复');
        wheel.querySelectorAll('.sudo-wheel-step-v285').forEach(item => {
            const active = mode !== 'feedback' && Number(item.dataset.rate) === rate;
            css(item, {
                'background': active ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.025)',
                'border-color': active ? 'rgba(255,255,255,.34)' : 'rgba(255,255,255,.18)',
                'color': active ? '#fff' : 'rgba(255,255,255,.86)',
                'box-shadow': active ? '0 4px 14px rgba(0,0,0,.12), inset 0 1px 0 rgba(255,255,255,.16)' : 'inset 0 1px 0 rgba(255,255,255,.10)'
            });
        });
    }
    function showWheel(mode, rate) {
        ensureUI();
        const wheel = getWheel();
        if (!wheel) return;
        wheelMode = mode;
        clearTimeout(feedbackTimer);
        clearTimeout(wheelIdleTimer);
        clearTimeout(wheelFadeTimer); // A new speed change interrupts any fade in progress.
        wheelIdleTimer = null;
        wheelFadeTimer = null;
        paintWheel(mode, rate);
        css(wheel, {
            'opacity': '1', 'visibility': 'visible',
            'transform': 'translate(-50%,-50%) scale(.78)'
        });
        wheel.setAttribute('aria-hidden', 'false');
        if (mode === 'hold') {
            // Hide only the overlay after 500ms; keep temporary speed until Right is released.
            // An Up/Down speed change shows the wheel again and resets this timer.
            wheelIdleTimer = setTimeout(() => {
                wheelIdleTimer = null;
                if (rightDown && holdActive && wheelMode === 'hold') hideWheel();
            }, WHEEL_IDLE_HIDE_MS);
        }
    }
    function hideWheel() {
        wheelMode = null;
        clearTimeout(feedbackTimer);
        clearTimeout(wheelIdleTimer);
        clearTimeout(wheelFadeTimer);
        wheelIdleTimer = null;
        wheelFadeTimer = null;
        const wheel = getWheel();
        if (!wheel) return;
        // Keep visibility 'visible' throughout opacity animation. Setting it to
        // 'hidden' immediately would suppress the fade in some browsers.
        const wasVisible = wheel.style.getPropertyValue('visibility') === 'visible';
        css(wheel, {
            'opacity': '0',
            'transform': 'translate(-50%,-50%) scale(.74)'
        });
        wheel.setAttribute('aria-hidden', 'true');
        if (wasVisible) {
            wheelFadeTimer = setTimeout(() => {
                wheelFadeTimer = null;
                if (wheel.getAttribute('aria-hidden') === 'true') {
                    css(wheel, { 'visibility': 'hidden' });
                }
            }, WHEEL_FADE_MS + 25);
        }
    }

    function updateLabel() {
        const button = getButton();
        if (!button) return;
        const v = video();
        const value = holdActive && v === heldVideo ? wheelRate :
            (fixedRate ?? v?.playbackRate ?? 1);
        putText(button.querySelector('.sudo-yt-rate-text-v285'), textRate(value));
        button.title = '\u56fa\u5b9a\u64ad\u653e\u500d\u901f\uff1a' +
            (fixedRate === null ? '\u8ddf\u968f YouTube' : textRate(fixedRate));
    }
    function ensureUI() {
        if (!videoPage()) {
            releaseToolbarSlot();
            getButton()?.remove();
            getMenu()?.remove();
            getWheel()?.remove();
            layout = '';
            state.status = 'waiting-for-video';
            return;
        }
        const p = player();
        if (!p) {
            releaseToolbarSlot();
            getButton()?.remove();
            state.status = 'waiting-for-player';
            return;
        }
        // All our nodes live outside YouTube's managed toolbar DOM.
        // This retains the already-working v2.3 insertion model.
        const h = overlayHost();
        let button = getButton();
        if (!button) button = createButton();
        if (!button.dataset.sudoStyled) styleButton(button);
        if (button.parentNode !== h) h.appendChild(button);
        let menu = getMenu();
        if (!menu) menu = createMenu();
        if (menu.parentNode !== h) h.appendChild(menu);
        let wheel = getWheel();
        if (!wheel) wheel = createWheel();
        if (wheel.parentNode !== h) h.appendChild(wheel);
        watchPlayer(p);
        positionButton();
        placeWheel();
        if (menuOpen) placeMenu();
        updateLabel();
        syncButtonVisibility();
        state.status = 'button-installed';
    }

    function typing(target) {
        return target instanceof Element && !!target.closest(
            'input,textarea,select,[contenteditable],[role="textbox"]'
        );
    }
    function stopKey(event) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }
    function startHold() {
        if (!rightDown || holdActive) return;
        const v = video();
        if (!v || isAd(v)) return;
        hideMenu();
        heldVideo = v;
        rateBeforeHold = v.playbackRate;
        holdActive = true;
        setRate(v, wheelRate);
        showWheel('hold', wheelRate);
    }
    function cycleHold(direction) {
        if (!holdActive) startHold();
        if (!holdActive) return;
        const idx = WHEEL_RATES.indexOf(wheelRate);
        wheelRate = WHEEL_RATES[(idx + direction + WHEEL_RATES.length) % WHEEL_RATES.length];
        save(WHEEL_KEY, wheelRate);
        setRate(heldVideo, wheelRate);
        showWheel('hold', wheelRate);
        updateLabel();
    }
    function releaseHold() {
        clearTimeout(holdTimer);
        rightDown = false;
        if (holdActive) {
            const v = heldVideo;
            holdActive = false;
            heldVideo = null;
            if (v) setRate(v, fixedRate ?? rateBeforeHold);
            hideWheel();
            syncVideo();
            return;
        }
        const v = video();
        if (!v) return;
        try {
            v.currentTime = Math.min(v.currentTime + 5,
                Number.isFinite(v.duration) ? v.duration : Infinity);
        } catch (_) {}
        showWheel('feedback', 0);
        feedbackTimer = setTimeout(hideWheel, 500);
    }
    function resetHold() {
        clearTimeout(holdTimer);
        rightDown = false;
        if (holdActive) {
            const v = heldVideo;
            holdActive = false;
            heldVideo = null;
            if (v) setRate(v, fixedRate ?? rateBeforeHold);
        }
        hideWheel();
        syncVideo();
    }

    window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && menuOpen) {
            hideMenu();
            e.stopImmediatePropagation();
            return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey || typing(e.target)) return;
        if (e.key === 'ArrowRight' && video()) {
            stopKey(e);
            if (rightDown || e.repeat) return;
            hideMenu();
            rightDown = true;
            clearTimeout(holdTimer);
            holdTimer = setTimeout(startHold, HOLD_DELAY);
            return;
        }
        if (rightDown && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            stopKey(e);
            if (!e.repeat) cycleHold(e.key === 'ArrowUp' ? 1 : -1);
        }
    }, true);
    window.addEventListener('keyup', e => {
        if (e.key !== 'ArrowRight' || !rightDown) return;
        stopKey(e);
        releaseHold();
    }, true);
    window.addEventListener('blur', resetHold);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) resetHold();
    });
    document.addEventListener('pointerdown', e => {
        if (menuOpen && !getMenu()?.contains(e.target) &&
            !getButton()?.contains(e.target)) hideMenu();
    }, true);

    let lastError = '';
    function refresh() {
        try {
            ensureUI();
            syncVideo();
            state.error = null;
            lastError = '';
        } catch (error) {
            const details = String(error?.stack || error);
            state.status = 'error';
            state.error = details;
            if (lastError !== details) {
                console.error(`[SudoYT ${SCRIPT_VERSION}] UI error:`, error);
                lastError = details;
            }
        }
    }
    function scheduleRefresh() {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(refresh, 85);
    }
    document.addEventListener('yt-navigate-finish', () => {
        resetHold();
        hideMenu();
        scheduleRefresh();
    });
    document.addEventListener('fullscreenchange', refresh);
    document.addEventListener('webkitfullscreenchange', refresh);
    window.addEventListener('resize', () => {
        positionButton();
        placeWheel();
        placeMenu();
    }, { passive: true });

    state.getState = () => ({
        version: state.version,
        status: state.status,
        layout: state.layout,
        buttonInDom: !!getButton(),
        fixedRate,
        wheelRate,
        actualRate: video()?.playbackRate ?? null,
        menuOpen,
        error: state.error
    });

    refresh();
    new MutationObserver(scheduleRefresh).observe(document.documentElement, {
        childList: true, subtree: true
    });
    setInterval(refresh, 1100);
});
