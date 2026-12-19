// ==UserScript==
// @name         B站播放器 2.5x / 3.0x 倍速
// @namespace    sudo.bilibili.speed
// @version      1.1.11
// @description  按 W 切换网页全屏，按 E 切换宽屏，覆盖原生投币和收藏快捷键，保留看图、长按变速和清透玻璃界面。
// @author       sudo
// @match        https://www.bilibili.com/*
// @icon         https://www.bilibili.com/favicon.ico
// @grant        none
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/bilibili-speed.user.js
// @downloadURL  https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/bilibili-speed.user.js
// @homepageURL  https://github.com/HandSomeWjx/monkey-box
// ==/UserScript==

(function () {
    'use strict';
    const instanceKey = '__sudoBiliSpeedInitialized';
    if (window[instanceKey]) return;
    window[instanceKey] = true;

    const CUSTOM_RATES = [3, 2.5];
    const MENU_SELECTOR = '.bpx-player-ctrl-playbackrate-menu';
    const ITEM_SELECTOR = '.bpx-player-ctrl-playbackrate-menu-item';
    const LABEL_SELECTOR = '.bpx-player-ctrl-playbackrate-result';
    const CUSTOM_ATTR = 'data-sudo-custom-rate';
    const watchedVideos = new WeakSet();
    let injectScheduled = false;

    function formatRate(rate) {
        return Number.isInteger(rate) ? `${rate.toFixed(1)}x` : `${rate}x`;
    }

    function findVideo(fromElement) {
        const player = fromElement && fromElement.closest
            ? fromElement.closest('.bpx-player-container, .bpx-player-primary-area, .bpx-player-video-area')
            : null;

        return (player && player.querySelector('video')) || document.querySelector('video');
    }

    // v1.1.3: fix video color flash; keep Bilibili A/B-tested hold-to-speed wheel replacement.
    // All v1.0.9 menu/glass/optical rendering code remains unchanged.
    // Smart is an independent subtitle-aware fallback, NOT Bilibili's private algorithm.
    function installHoldSpeedV110() {
        const HOLD_OPTIONS = Object.freeze([
            { id: '1.5', label: '1.5×', rate: 1.5 },
            { id: '2', label: '2×', rate: 2 },
            { id: '3', label: '3×', rate: 3 },
            { id: 'smart', label: '智能', rate: null }
        ]);
        const KEY = 'sudo-bili-hold-mode-v110';
        const CSS_ID = 'sudo-bili-hold-skin-v110';
        const HUD_ID = 'sudo-bili-hold-wheel-v110';
        const LONG_PRESS_MS = 300;
        const SMART_INTERVAL_MS = 350;
        const HUD_IDLE_MS = 420; // Hide after inactivity, even if ArrowRight remains pressed.
        let selected = '2';
        try {
            const saved = localStorage.getItem(KEY);
            if (HOLD_OPTIONS.some(option => option.id === saved)) selected = saved;
        } catch (_) { /* private browsing may disable storage */ }

        let keyIsDown = false;
        let holdActive = false;
        let holdTimer = null;
        let smartTimer = null;
        let hudIdleTimer = null;
        let heldVideo = null;
        let rateBeforeHold = 1;
        let menuLabelBeforeHold = null;
        let smartSubtitleSeen = false;
        let lastSubtitleTime = 0;
        let actualHoldRate = 2;

        function playerVideo() {
            // Restrict shortcut handling to Bilibili's real player, not video previews.
            const player = document.querySelector('.bpx-player-container');
            const video = player && player.querySelector('video');
            return video && video.isConnected ? video : null;
        }

        function editable(target) {
            return target instanceof Element && !!target.closest(
                'input,textarea,select,[contenteditable],[role="textbox"],[role="searchbox"]'
            );
        }

        function stopKey(event) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }

        // v1.1.6: Bilibili comment/dynamic image viewers own the arrow keys.
        // The old capture listener swallowed ArrowRight before the viewer could
        // switch images; keyup then sought the background video forward 5 s.
        const IMAGE_VIEWER_SELECTOR = [
            'bili-image-viewer', 'bili-picture-viewer', 'bili-photo-viewer',
            '[class*="image-viewer" i]', '[class*="img-viewer" i]',
            '[class*="picture-viewer" i]', '[class*="photo-viewer" i]',
            '[class*="album-viewer" i]', '[class*="lightbox" i]',
            '[class*="viewer-overlay" i]', '[class*="viewer-mask" i]',
            '.pswp', 'dialog[open][aria-modal="true"]',
            '[role="dialog"][aria-modal="true"]'
        ].join(',');
        const IMAGE_VIEWER_HINT = /(?:image|img|picture|photo|pic|album)[-_]?(?:viewer|lightbox)|(?:viewer|lightbox)[-_]?(?:image|img|picture|photo|pic)|(?:viewer[-_]?(?:overlay|mask))|(?:lightbox|pswp)/i;

        function visibleImageOverlay(element) {
            if (!(element instanceof Element) || !element.isConnected) return false;
            // A seekbar thumbnail, for example, must never disable the shortcuts.
            if (element.closest('.bpx-player-container')) return false;
            const style = getComputedStyle(element);
            if (style.display === 'none' || style.visibility === 'hidden' ||
                Number(style.opacity) === 0) return false;
            const bounds = element.getBoundingClientRect();
            // Require a genuinely open large viewer, not a hidden mounted node
            // or an inline thumbnail in a comment.
            return bounds.width >= Math.min(innerWidth * 0.45, 360) &&
                bounds.height >= Math.min(innerHeight * 0.4, 280);
        }

        function imageViewerOpen() {
            if (!document.body) return false;
            for (const element of document.querySelectorAll(IMAGE_VIEWER_SELECTOR)) {
                if (visibleImageOverlay(element)) return true;
            }

            // Bilibili's newer comments use nested open Shadow DOM, so a
            // document.querySelectorAll search alone cannot find every overlay.
            // Hit-test the displayed front layer and walk its composed ancestors
            // without scanning every comment / every nested shadow tree.
            let element = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
            for (let depth = 0; element && depth < 40; depth++) {
                if (element.shadowRoot) {
                    const inner = element.shadowRoot.elementFromPoint(innerWidth / 2, innerHeight / 2);
                    if (inner && inner !== element) { element = inner; continue; }
                }
                if (IMAGE_VIEWER_HINT.test(
                    `${element.localName || ''} ${element.id || ''} ${typeof element.className === 'string' ? element.className : ''}`
                ) && visibleImageOverlay(element)) return true;
                element = element.parentElement || element.getRootNode()?.host || null;
            }
            return false;
        }

        function ensureHudStyle() {
            if (document.getElementById(CSS_ID)) return;
            const style = document.createElement('style');
            style.id = CSS_ID;
            style.textContent = `
#${HUD_ID} {
    position: absolute !important;
    z-index: 2147483000 !important;
    top: 7.5% !important; /* Up from 16%: remain close to the upper edge of video. */
    left: 50% !important;
    transform: translateX(-50%) !important;
    box-sizing: border-box !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: max-content !important;
    min-width: 52px !important;
    max-width: 150px !important;
    height: 29px !important;
    padding: 0 11px !important;
    border: 1px solid rgba(255,255,255,.16) !important;
    border-radius: 999px !important;
    /* Almost colorless, clear liquid glass: the video must stay sharp. */
    background-color: rgba(255,255,255,.008) !important;
    background-image: linear-gradient(145deg,
        rgba(255,255,255,.034) 0%,
        rgba(255,255,255,.004) 48%,
        rgba(255,255,255,.012) 100%) !important;
    color: rgba(255,255,255,.99) !important;
    font: 650 16px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif !important;
    letter-spacing: .01em !important;
    text-shadow: 0 1px 3px rgba(0,0,0,.65), 0 0 8px rgba(0,0,0,.15) !important;
    box-shadow: inset 0 1px 0 rgba(255,255,255,.18),
                inset 0 -1px 0 rgba(255,255,255,.035),
                0 2px 7px rgba(0,0,0,.075) !important;
    /* Absolutely no filtering on the temporary HUD: retain original video colors. */
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    filter: none !important;
    mix-blend-mode: normal !important;
    pointer-events: none !important;
    user-select: none !important;
    opacity: 0 !important;
    visibility: hidden !important;
    transition: opacity 100ms ease-out, visibility 0s linear 100ms !important;
    white-space: nowrap !important;
}
#${HUD_ID}::before {
    content: '' !important;
    position: absolute !important;
    inset: 0 !important;
    box-sizing: border-box !important;
    border-radius: inherit !important;
    border: 1px solid transparent !important;
    background: linear-gradient(145deg,
        rgba(255,255,255,.36),
        rgba(255,255,255,.025) 43%,
        rgba(255,255,255,.06) 72%,
        rgba(255,255,255,.22)) border-box !important;
    -webkit-mask: linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0) !important;
    -webkit-mask-composite: xor !important;
    mask-composite: exclude !important;
    pointer-events: none !important;
}
#${HUD_ID}[data-visible="true"] {
    opacity: 1 !important;
    visibility: visible !important;
    transition: opacity 100ms ease-out, visibility 0s linear 0s !important;
}
#${HUD_ID} .sudo-hold-line {
    display: inline-flex !important;
    align-items: baseline !important;
    gap: 4px !important;
    position: relative !important;
    z-index: 1 !important;
}
#${HUD_ID} .sudo-hold-mode {
    font: 600 12px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif !important;
    opacity: .92 !important;
}
#${HUD_ID} .sudo-hold-value {
    font-size: 16px !important;
    font-weight: 700 !important;
}
@media (prefers-reduced-motion: reduce) {
    #${HUD_ID}, #${HUD_ID}[data-visible="true"] { transition: none !important; }
}
.bpx-player-container.sudo-bili-v110-holding .bpx-player-three-playrate-hint {display:none !important;}
`;
            (document.head || document.documentElement).appendChild(style);
        }

        function ensureHud(video) {
            const player = video.closest('.bpx-player-container');
            if (!player) return null;
            ensureHudStyle();
            let hud = document.getElementById(HUD_ID);
            if (hud && hud.parentElement !== player) { hud.remove(); hud = null; }
            if (!hud) {
                hud = document.createElement('div');
                hud.id = HUD_ID;
                hud.setAttribute('aria-hidden', 'true');
                hud.innerHTML = '<div class="sudo-hold-line"><span class="sudo-hold-mode"></span><span class="sudo-hold-value"></span></div>';
                if (getComputedStyle(player).position === 'static') player.style.position = 'relative';
                player.appendChild(hud);
            }
            player.classList.add('sudo-bili-v110-holding');
            return hud;
        }

        function drawHud() {
            if (!heldVideo || !heldVideo.isConnected || !holdActive) return;
            const hud = ensureHud(heldVideo);
            if (!hud) return;
            const mode = hud.querySelector('.sudo-hold-mode');
            const value = hud.querySelector('.sudo-hold-value');
            const rateText = `${Number(actualHoldRate).toFixed(1)}×`;
            if (mode) mode.textContent = selected === 'smart' ? '智能' : '';
            if (value) value.textContent = rateText;

            // The HUD is only feedback to a user action, not a held-down overlay.
            // Smart-speed sampling and site ratechange events never re-show it.
            if (hudIdleTimer !== null) clearTimeout(hudIdleTimer);
            hud.dataset.visible = 'true';
            // Keep this HUD free of SVG/backdrop filters. Attaching a backdrop lens
            // can force Chromium to composite the accelerated video differently,
            // causing a visible color/brightness flash outside the tiny overlay.
            // Rim highlights are drawn with CSS borders only; never filter video.
            hudIdleTimer = setTimeout(() => {
                hudIdleTimer = null;
                hud.dataset.visible = 'false';
            }, HUD_IDLE_MS);
        }

        function hideHud() {
            if (hudIdleTimer !== null) clearTimeout(hudIdleTimer);
            hudIdleTimer = null;
            const hud = document.getElementById(HUD_ID);
            if (hud) hud.remove();
            document.querySelectorAll('.sudo-bili-v110-holding').forEach(node => {
                node.classList.remove('sudo-bili-v110-holding');
            });
        }

        function subtitleIsActive(video) {
            // Prefer the browser's own showing text tracks when present.
            try {
                for (const track of Array.from(video.textTracks || [])) {
                    if (track.mode !== 'showing' || !['subtitles', 'captions'].includes(track.kind)) continue;
                    if (track.activeCues && track.activeCues.length > 0) return true;
                }
            } catch (_) { /* site-specific track objects may differ */ }

            // Bilibili usually renders its subtitles in the player DOM instead.
            const player = video.closest('.bpx-player-container');
            if (!player) return false;
            for (const element of player.querySelectorAll(
                '.bpx-player-subtitle-item, .bpx-player-subtitle-wrap .bpx-player-subtitle-text,' +
                ' .bpx-player-subtitle-wrap .bpx-player-subtitle-item'
            )) {
                if (!element.textContent.trim() || !element.getClientRects().length) continue;
                const style = getComputedStyle(element);
                if (style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0) {
                    return true;
                }
            }
            return false;
        }

        function smartRate(video) {
            // Local lightweight approximation. This does NOT call or imitate
            // an undocumented Bilibili private smart-speed service.
            if (subtitleIsActive(video)) {
                smartSubtitleSeen = true;
                lastSubtitleTime = Date.now();
                return 1.5; // speaking/dialogue with subtitles: easier to follow
            }
            if (!smartSubtitleSeen) return 2; // no reliable subtitles: stable fallback
            return Date.now() - lastSubtitleTime > 1200 ? 3 : 2;
        }

        function activeOptionRate(video) {
            const option = HOLD_OPTIONS.find(item => item.id === selected);
            return option && option.rate !== null ? option.rate : smartRate(video);
        }

        function applyTemporaryRate(showFeedback = false) {
            if (!holdActive || !heldVideo || !heldVideo.isConnected) return;
            const rate = activeOptionRate(heldVideo);
            actualHoldRate = rate;
            if (Math.abs(heldVideo.playbackRate - rate) > 0.001) {
                try { heldVideo.playbackRate = rate; } catch (_) { /* unsupported media */ }
            }
            if (showFeedback) drawHud();
        }

        function stopSmartTimer() {
            if (smartTimer !== null) clearInterval(smartTimer);
            smartTimer = null;
        }

        function updateSmartTimer() {
            stopSmartTimer();
            if (holdActive && selected === 'smart') {
                smartTimer = setInterval(applyTemporaryRate, SMART_INTERVAL_MS);
            }
        }

        function onHeldRateChange() {
            // Some site scripts reset playbackRate during a hold. Keep the
            // temporary selection without touching defaultPlaybackRate.
            if (holdActive && heldVideo && heldVideo.isConnected) {
                const expected = actualHoldRate;
                if (Math.abs(heldVideo.playbackRate - expected) > 0.001) {
                    queueMicrotask(() => {
                        if (holdActive) applyTemporaryRate();
                    });
                }
            }
        }

        function beginHold() {
            holdTimer = null;
            if (!keyIsDown || holdActive) return;
            const video = playerVideo();
            if (!video) return;
            heldVideo = video;
            rateBeforeHold = video.playbackRate;
            const label = video.closest('.bpx-player-container')?.querySelector(LABEL_SELECTOR);
            menuLabelBeforeHold = label ? label.textContent : null;
            smartSubtitleSeen = false;
            lastSubtitleTime = 0;
            holdActive = true;
            video.addEventListener('ratechange', onHeldRateChange);
            applyTemporaryRate(true);
            updateSmartTimer();
        }

        function cycleSpeed(step) {
            if (!holdActive) beginHold();
            if (!holdActive) return;
            const index = HOLD_OPTIONS.findIndex(item => item.id === selected);
            selected = HOLD_OPTIONS[(index + step + HOLD_OPTIONS.length) % HOLD_OPTIONS.length].id;
            try { localStorage.setItem(KEY, selected); } catch (_) {}
            if (selected === 'smart') {
                smartSubtitleSeen = false;
                lastSubtitleTime = 0;
            }
            applyTemporaryRate(true);
            updateSmartTimer();
        }

        function finishHold(seekOnTap) {
            if (holdTimer !== null) clearTimeout(holdTimer);
            holdTimer = null;
            stopSmartTimer();
            const wasPressed = keyIsDown;
            keyIsDown = false;
            const video = heldVideo;
            const wasActive = holdActive;
            holdActive = false; // clear before playbackRate emits ratechange
            heldVideo = null;
            if (wasActive && video) {
                video.removeEventListener('ratechange', onHeldRateChange);
                if (video.isConnected) {
                    try { video.playbackRate = rateBeforeHold; } catch (_) {}
                    // The v1.0.9 custom-rate menu synchronizer only updates
                    // labels for custom speeds. Explicitly restore the old label.
                    const label = video.closest('.bpx-player-container')?.querySelector(LABEL_SELECTOR);
                    if (label && menuLabelBeforeHold !== null) label.textContent = menuLabelBeforeHold;
                }
            } else if (seekOnTap && wasPressed) {
                const current = playerVideo();
                if (current && !current.ended) {
                    try {
                        const limit = Number.isFinite(current.duration) ? current.duration : Infinity;
                        current.currentTime = Math.min(current.currentTime + 5, limit);
                    } catch (_) { /* live / nonseekable videos */ }
                }
            }
            menuLabelBeforeHold = null;
            hideHud();
        }

        function handleScreenShortcut(event, activate) {
            const key = event.key.toLowerCase();
            if (key !== 'w' && key !== 'e') return false;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
                event.isComposing || event.keyCode === 229) return false;
            if (event.composedPath().some(node => node instanceof Element &&
                (editable(node) || node.isContentEditable || node.closest('[role="textbox"]')))) return false;
            const player = document.querySelector('.bpx-player-container');
            if (!player) return false;

            // W/E replace native coin/favorite shortcuts. Consume both phases
            // even when a screen switch is unavailable, so neither action leaks.
            stopKey(event);
            if (!activate || event.repeat || imageViewerOpen() || !playerVideo() ||
                document.fullscreenElement || document.webkitFullscreenElement) return true;
            const screen = player.dataset.screen;
            if (screen === 'full' || (key === 'e' && screen === 'web')) return true;
            const button = player.querySelector(key === 'e' ? '.bpx-player-ctrl-wide' : '.bpx-player-ctrl-web');
            if (button && button.getClientRects().length) button.click();
            return true;
        }

        window.addEventListener('keydown', event => {
            if (handleScreenShortcut(event, true)) return;
            // Let an open image viewer receive its own left/right navigation.
            // Never convert a photo-navigation keyup into a video seek.
            if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft' ||
                 event.key === 'ArrowUp' || event.key === 'ArrowDown') && imageViewerOpen()) {
                if (keyIsDown || holdActive) finishHold(false);
                return;
            }
            if (event.altKey || event.ctrlKey || event.metaKey || editable(event.target)) return;
            if (event.key === 'ArrowRight') {
                if (!keyIsDown && !playerVideo()) return;
                stopKey(event); // suppress native seeking during hold + auto-repeat
                if (keyIsDown || event.repeat) return;
                keyIsDown = true;
                holdTimer = setTimeout(beginHold, LONG_PRESS_MS);
                return;
            }
            if (keyIsDown && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                stopKey(event); // prevent native volume change while selecting
                if (!event.repeat) cycleSpeed(event.key === 'ArrowUp' ? 1 : -1);
            }
        }, true);
        window.addEventListener('keyup', event => {
            if (handleScreenShortcut(event, false)) return;
            if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft' ||
                 event.key === 'ArrowUp' || event.key === 'ArrowDown') && imageViewerOpen()) {
                if (keyIsDown || holdActive) finishHold(false);
                return;
            }
            if (event.key === 'ArrowRight' && keyIsDown) {
                stopKey(event);
                finishHold(true);
            } else if (keyIsDown && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                stopKey(event);
            }
        }, true);
        window.addEventListener('blur', () => finishHold(false));
        window.addEventListener('pagehide', () => finishHold(false));
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) finishHold(false);
        });
    }

    installHoldSpeedV110();

    function syncCustomState(video) {
        if (!video) return;

        const currentRate = Number(video.playbackRate);
        const isCustomRate = CUSTOM_RATES.some(rate => Math.abs(rate - currentRate) < 0.001);

        document.querySelectorAll(`${ITEM_SELECTOR}[${CUSTOM_ATTR}]`).forEach(item => {
            const itemRate = Number(item.dataset.value);
            item.classList.toggle('bpx-state-active', Math.abs(itemRate - currentRate) < 0.001);
        });

        if (isCustomRate) {
            document.querySelectorAll(MENU_SELECTOR).forEach(menu => {
                menu.querySelectorAll(`${ITEM_SELECTOR}:not([${CUSTOM_ATTR}])`).forEach(item => {
                    item.classList.remove('bpx-state-active');
                });

                const rateControl = menu.closest('.bpx-player-ctrl-playbackrate');
                const label = rateControl ? rateControl.querySelector(LABEL_SELECTOR) : null;
                if (label) label.textContent = formatRate(currentRate);
            });
        }
    }

    function applyRate(rate, clickedItem) {
        const video = findVideo(clickedItem);
        if (!video) return;

        video.defaultPlaybackRate = rate;
        video.playbackRate = rate;
        syncCustomState(video);

        const menu = clickedItem.closest(MENU_SELECTOR);
        const rateControl = menu ? menu.closest('.bpx-player-ctrl-playbackrate') : null;
        if (rateControl) rateControl.classList.remove('bpx-state-show');
    }

    function createRateItem(rate, templateItem) {
        const item = templateItem ? templateItem.cloneNode(false) : document.createElement('li');

        item.removeAttribute('id');
        item.className = ITEM_SELECTOR.slice(1);
        item.classList.remove('bpx-state-active');
        item.dataset.value = String(rate);
        item.setAttribute(CUSTOM_ATTR, String(rate));
        item.textContent = formatRate(rate);
        item.setAttribute('role', 'menuitem');

        item.addEventListener('click', () => applyRate(rate, item));
        item.addEventListener('pointerup', event => {
            if (event.pointerType === 'touch') applyRate(rate, item);
        });

        return item;
    }

    function injectMenu(menu) {
        const nativeItems = Array.from(menu.querySelectorAll(`${ITEM_SELECTOR}:not([${CUSTOM_ATTR}])`));
        if (!nativeItems.length) return;

        const firstNativeItem = nativeItems[0];

        CUSTOM_RATES.forEach(rate => {
            if (menu.querySelector(`${ITEM_SELECTOR}[${CUSTOM_ATTR}="${rate}"]`)) return;
            const item = createRateItem(rate, firstNativeItem);
            menu.insertBefore(item, firstNativeItem);
        });

        syncCustomState(findVideo(menu));
    }

    function watchVideos() {
        document.querySelectorAll('video').forEach(video => {
            if (watchedVideos.has(video)) return;
            watchedVideos.add(video);
            video.addEventListener('ratechange', () => syncCustomState(video));
        });
    }

    function injectAll() {
        injectScheduled = false;
        document.querySelectorAll(MENU_SELECTOR).forEach(injectMenu);
        watchVideos();
        refreshGlassPanels();
    }

    function scheduleInject() {
        if (injectScheduled) return;
        injectScheduled = true;
        requestAnimationFrame(injectAll);
    }

    const observer = new MutationObserver(scheduleInject);
    // document-start can run before <html> exists: observe as soon as it appears.
    function startObserving() {
        if (document.documentElement) {
            observer.observe(document.documentElement, { childList: true, subtree: true });
            scheduleInject();
        }
    }
    if (document.documentElement) startObserving();
    else document.addEventListener('readystatechange', startObserving, { once: true });

    window.addEventListener('pageshow', scheduleInject);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) scheduleInject();
    });

    // Liquid-glass optical adaptation from Meapri/liquid-glass-web (MIT), 2026.
    // References: src/core/{SurfaceField,MapRaster,FilterChain}.ts
    // This self-contained userscript keeps all native Bilibili controls and DOM
    // positions; it only changes their paint and supplies an SVG backdrop filter.
    // Original project: https://github.com/Meapri/liquid-glass-web
    // Copyright (c) 2026 Meapri. MIT license:
    // Permission is hereby granted, free of charge, to any person obtaining a copy
    // of this software and associated documentation files (the "Software"), to deal
    // in the Software without restriction, including without limitation the rights
    // to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    // copies of the Software, and to permit persons to whom the Software is
    // furnished to do so, subject to the following conditions:
    // The above copyright notice and this permission notice shall be included
    // in all copies or substantial portions of the Software.
    // THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    // IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    // FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
    // THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    // LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
    // FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
    // IN THE SOFTWARE.

    const GLASS_ID = 'sudo-bili-meapri-liquid-v109';
    const GLASS_CLASS = 'sudo-bili-liquid-panel-v109';
    // Explicitly include quality's actual outer menu-wrap. The page may put
    // the dark background on that wrapper instead of the <ul> itself.
    const GLASS_SURFACES = [
        '.bpx-player-ctrl-playbackrate-menu-wrap',
        '.bpx-player-ctrl-playbackrate-menu',
        '.bpx-player-ctrl-quality-menu-wrap',
        '.bpx-player-ctrl-quality-menu',
        '.bpx-player-ctrl-subtitle-box',
        '.bpx-player-ctrl-subtitle-menu',
        '.bpx-player-ctrl-subtitle-panel',
        '.bpx-player-ctrl-setting-box',
        '.bpx-player-ctrl-setting-menu',
        '.bpx-player-ctrl-setting-panel',
        '.bpx-player-ctrl-volume-box'
    ].join(', ');
    // Plain CSS applies before first hover, even when a native popup is hidden.
    // JS only upgrades an already transparent panel to optical refraction.
    const EARLY_GLASS_SELECTORS = GLASS_SURFACES
        .split(', ')
        .map(selector => `.bpx-player-container ${selector}, ${selector}`)
        .join(',\n');
    const NS = 'http://www.w3.org/2000/svg';
    const GLASS_CONFIG = Object.freeze({
        background: 'rgba(255, 255, 255, 0.025)', // 97.5% transparent
        radius: 12,
        blur: 0,
        refraction: 3.2,
        rimWidth: 14,
        saturation: 100,
        mapPixelRatio: 0.85
    });

    // v1.1.5: compositor-safe mode. The old SVG backdrop optical path can
    // trigger a video-surface re-composition when Bilibili mounts the seekbar
    // thumbnail DOM. That can look like a color flash or a brief black frame.
    // Keep the clear glass border/paint, but never create GPU backdrop layers.
    // The old filter helper remains below for compatibility but is unreachable.
    const chromiumGlass = false;

    let glassDefs = null;
    let filterSeq = 0;
    const glassState = new WeakMap();
    const glassMapCache = new Map();
    const trackedGlassPanels = new Set();
    let glassResizeObserver = null;

    function installLiquidStyles() {
        if (document.getElementById(GLASS_ID)) return;
        const style = document.createElement('style');
        style.id = GLASS_ID;
        style.textContent = `
/* Bilibili native bottom controls: still fully clear (no horizontal frost). */
.bpx-player-container .bpx-player-control-mask,
.bpx-player-container .bpx-player-control-wrap,
.bpx-player-container .bpx-player-control-bottom,
.bpx-player-container .bpx-player-control-mask::before,
.bpx-player-container .bpx-player-control-mask::after,
.bpx-player-container .bpx-player-control-wrap::before,
.bpx-player-container .bpx-player-control-wrap::after,
.bpx-player-container .bpx-player-control-bottom::before,
.bpx-player-container .bpx-player-control-bottom::after {
    background: transparent !important;
    background-image: none !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    box-shadow: none !important;
    filter: none !important;
    mix-blend-mode: normal !important;
}

/* v1.1.4: isolate seekbar hover previews from the video compositor.
   Bilibili inserts / shows the preview thumbnail, time and PBP panels on hover.
   These elements must not run CSS/SVG backdrop filters, color filters or blending.
   Keep native thumbnail images, timing labels, positions and pointer events. */
.bpx-player-container :is(
    .bpx-player-progress-area,
    .bpx-player-progress-wrap,
    .bpx-player-progress-popup,
    .bpx-player-progress-preview,
    .bpx-player-progress-preview-image,
    .bpx-player-progress-preview-time,
    .bpx-player-progress-tooltip,
    .bpx-player-progress-hotspot,
    .bpx-player-pbp,
    .bpx-player-shadow-progress-area
),
.bpx-player-container :is(
    .bpx-player-progress-popup,
    .bpx-player-progress-preview,
    .bpx-player-progress-tooltip,
    .bpx-player-pbp
) :not(video),
.bpx-player-container :is(
    .bpx-player-progress-popup,
    .bpx-player-progress-preview,
    .bpx-player-progress-tooltip,
    .bpx-player-pbp
)::before,
.bpx-player-container :is(
    .bpx-player-progress-popup,
    .bpx-player-progress-preview,
    .bpx-player-progress-tooltip,
    .bpx-player-pbp
)::after {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    filter: none !important;
    mix-blend-mode: normal !important;
}

/* Apply glass to native popup selectors BEFORE the observer or SVG map runs.
   A popup must never paint its old opaque black layer even on its first frame. */
${EARLY_GLASS_SELECTORS},
.${GLASS_CLASS} {
    background: linear-gradient(142deg,
        rgba(255,255,255,0.072) 0%,
        rgba(255,255,255,0.023) 32%,
        rgba(255,255,255,0.016) 72%,
        rgba(255,255,255,0.046) 100%) !important;
    background-color: rgba(255,255,255,0.025) !important;
    border-radius: 12px !important;
    outline: 1px solid rgba(255,255,255,0.17) !important;
    outline-offset: -1px !important;
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.07),
                inset 0 1px 0 rgba(255,255,255,0.14),
                0 8px 23px rgba(0,0,0,0.12) !important;
    /* v1.1.5: never process video pixels behind any glass menu. */
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    filter: none !important;
    mix-blend-mode: normal !important;
    text-shadow: 0 1px 2px rgba(0,0,0,0.37);
}

/* When the page uses an outer menu-wrap AND inner menu, only the outer layer
   gets glass. Do this in static CSS: never wait for a JS-added class to strip
   an inner black background. If no outer wrap exists, the inner menu itself
   still receives the transparent glass appearance. */
.bpx-player-ctrl-quality-menu-wrap .bpx-player-ctrl-quality-menu,
.bpx-player-ctrl-playbackrate-menu-wrap .bpx-player-ctrl-playbackrate-menu,
.bpx-player-ctrl-subtitle-box .bpx-player-ctrl-subtitle-menu,
.bpx-player-ctrl-setting-box .bpx-player-ctrl-setting-menu,
.bpx-player-ctrl-subtitle-panel .bpx-player-ctrl-subtitle-menu,
.bpx-player-ctrl-setting-panel .bpx-player-ctrl-setting-menu,
.bpx-player-ctrl-quality-menu-wrap .bpx-player-ctrl-quality-menu-list,
.bpx-player-ctrl-quality-menu-wrap .bpx-player-ctrl-quality-menu-content,
.bpx-player-ctrl-quality-menu-wrap .bpx-player-ctrl-quality-menu-inner {
    background: transparent !important;
    background-image: none !important;
    box-shadow: none !important;
    outline: none !important;
    border-color: transparent !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
}

/* Some Bpx themes paint a dark pseudo-layer rather than a CSS background. */
.bpx-player-container .bpx-player-ctrl-quality-menu-wrap::before,
.bpx-player-container .bpx-player-ctrl-quality-menu-wrap::after,
.bpx-player-container .bpx-player-ctrl-quality-menu::before,
.bpx-player-container .bpx-player-ctrl-quality-menu::after {
    background: transparent !important;
    background-image: none !important;
    box-shadow: none !important;
}

.${GLASS_CLASS} > div:not([class*='badge']):not([class*='item']):not([class*='switch']):not([class*='button']),
.${GLASS_CLASS} > ul,
.${GLASS_CLASS} > section,
.${GLASS_CLASS} .bpx-player-ctrl-quality-menu,
.${GLASS_CLASS} .bpx-player-ctrl-quality-menu-list,
.${GLASS_CLASS} .bpx-player-ctrl-quality-menu-content,
.${GLASS_CLASS} .bpx-player-ctrl-quality-menu-inner,
.${GLASS_CLASS} .bpx-player-ctrl-subtitle-content,
.${GLASS_CLASS} .bpx-player-ctrl-subtitle-language,
.${GLASS_CLASS} .bpx-player-ctrl-subtitle-major,
.${GLASS_CLASS} .bpx-player-ctrl-subtitle-minor,
.${GLASS_CLASS} .bpx-player-ctrl-setting-content,
.${GLASS_CLASS} .bpx-player-ctrl-setting-menu,
.${GLASS_CLASS} .bpx-player-ctrl-playbackrate-menu {
    background: transparent !important;
    background-image: none !important;
    box-shadow: none !important;
}

/* Nested quality wrappers sometimes carry the whole opaque fill. Excluding
   interactive items preserves the active selection, VIP tag and switches. */
.${GLASS_CLASS} .bpx-player-ctrl-quality-menu :is(div, ul, ol, section):not([class*='badge']):not([class*='switch']):not([class*='item']):not([class*='button']):not([class*='tag']),
.${GLASS_CLASS} .bpx-player-ctrl-subtitle-box :is(div, ul, ol, section):not([class*='badge']):not([class*='switch']):not([class*='item']):not([class*='button']):not([class*='tag']),
.${GLASS_CLASS} .bpx-player-ctrl-setting-box :is(div, ul, ol, section):not([class*='badge']):not([class*='switch']):not([class*='item']):not([class*='button']):not([class*='tag']) {
    background: transparent !important;
    background-image: none !important;
    box-shadow: none !important;
}

/* On some player builds the menu root itself is a list item container. */
.${GLASS_CLASS} .bpx-player-ctrl-quality-menu-item:not(.bpx-state-active),
.${GLASS_CLASS} .bpx-player-ctrl-playbackrate-menu-item:not(.bpx-state-active) {
    background-color: transparent !important;
}
.${GLASS_CLASS} .bpx-player-ctrl-quality-menu-item:hover,
.${GLASS_CLASS} .bpx-player-ctrl-playbackrate-menu-item:hover {
    background-color: rgba(255,255,255,0.10) !important;
}

/* Subtitle/AI-translation panel: visible INNER hairline even when the parent
   has an overflow boundary. This does not add width/height or change position. */
.bpx-player-container .bpx-player-ctrl-subtitle-box.${GLASS_CLASS},
.bpx-player-container .bpx-player-ctrl-subtitle-menu.${GLASS_CLASS},
.bpx-player-container .bpx-player-ctrl-subtitle-panel.${GLASS_CLASS} {
    outline-color: rgba(255,255,255,0.24) !important;
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.12),
                inset 0 1px 0 rgba(255,255,255,0.16),
                0 10px 24px rgba(0,0,0,0.12) !important;
}
`;
        const host = document.head || document.documentElement;
        if (!host) {
            document.addEventListener('readystatechange', installLiquidStyles, { once: true });
            return;
        }
        host.appendChild(style);
    }

    function svgNode(name, attributes = {}) {
        const node = document.createElementNS(NS, name);
        for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v));
        return node;
    }

    function ensureGlassDefs() {
        if (glassDefs && glassDefs.isConnected) return glassDefs;
        const svg = svgNode('svg', {width: 0, height: 0, 'aria-hidden': 'true'});
        svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
        glassDefs = svgNode('defs');
        svg.appendChild(glassDefs);
        (document.body || document.documentElement).appendChild(svg);
        return glassDefs;
    }

    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    // A safe, edge-local optical adapter inspired by the Meapri glass model.
    // Unlike a broad lens, the displacement is identically neutral throughout
    // the panel interior. Both the outer lip and the inner rim fade to neutral,
    // so subtitles and moving video remain undistorted away from the border.
    function createLensMap(w, h, radius, refraction, rimWidth = GLASS_CONFIG.rimWidth) {
        const key = `${w}:${h}:${radius}:${refraction}:${rimWidth}`;
        if (glassMapCache.has(key)) return glassMapCache.get(key);
        const ratio = GLASS_CONFIG.mapPixelRatio;
        const padding = Math.max(8, Math.ceil(refraction));
        const pw = Math.max(1, Math.round(w * ratio));
        const ph = Math.max(1, Math.round(h * ratio));
        const pad = Math.ceil(padding * ratio);
        const mw = pw + pad * 2;
        const mh = ph + pad * 2;
        const halfW = pw / 2, halfH = ph / 2;
        const r = clamp(radius * ratio, 0, Math.min(halfW, halfH));
        const innerW = Math.max(0, halfW - r);
        const innerH = Math.max(0, halfH - r);
        const cx = pad + halfW, cy = pad + halfH;
        const rim = Math.max(3, rimWidth * ratio);

        const canvas = document.createElement('canvas');
        canvas.width = mw;
        canvas.height = mh;
        const ctx = canvas.getContext('2d', {willReadFrequently: false});
        if (!ctx) return null;
        const img = ctx.createImageData(mw, mh);
        const pixels = img.data;

        // Distance INSIDE a rounded rectangle, zero outside.
        function sdf(x, y) {
            const ax = Math.abs(x - cx), ay = Math.abs(y - cy);
            const dx = halfW - ax, dy = halfH - ay;
            if (dx <= 0 || dy <= 0) return 0;
            const qx = ax - innerW, qy = ay - innerH;
            if (qx > 0 && qy > 0) {
                const dist = Math.hypot(qx, qy);
                return dist > r ? 0 : r - dist;
            }
            return Math.min(dx, dy);
        }
        function smoothstep(a, b, value) {
            const t = clamp((value - a) / (b - a), 0, 1);
            return t * t * (3 - 2 * t);
        }

        // Source map channel 128 is practically zero displacement (<0.02 px
        // at this 3.2 px refraction). We explicitly use it for the entire
        // interior, not a global lens-height field.
        for (let y = 0; y < mh; y++) {
            for (let x = 0; x < mw; x++) {
                const i = (y * mw + x) * 4;
                pixels[i] = pixels[i + 1] = pixels[i + 2] = 128;
                pixels[i + 3] = 255;
                const px = x + 0.5, py = y + 0.5;
                const d = sdf(px, py);
                if (d <= 0 || d >= rim) continue;

                const t = d / rim;
                // The outside edge and the interior both approach exact zero.
                // Only the small rounded-glass shoulder bends the backdrop.
                const strength = smoothstep(0, 0.18, t) *
                                 (1 - smoothstep(0.25, 1, t));
                if (strength <= 0.001) continue;

                // The signed-distance gradient points inward at each edge.
                const gx = sdf(px + 0.5, py) - sdf(px - 0.5, py);
                const gy = sdf(px, py + 0.5) - sdf(px, py - 0.5);
                const len = Math.hypot(gx, gy);
                if (len < 0.001) continue;
                // Limit the actual sampled background shift to about 2 px.
                const amplitude = 0.62 * strength;
                pixels[i] = clamp(Math.round(128 + (gx / len) * 127 * amplitude), 1, 255);
                pixels[i + 1] = clamp(Math.round(128 + (gy / len) * 127 * amplitude), 1, 255);
            }
        }
        ctx.putImageData(img, 0, 0);
        const result = {url: canvas.toDataURL('image/png'), padding};
        if (glassMapCache.size >= 28) glassMapCache.delete(glassMapCache.keys().next().value);
        glassMapCache.set(key, result);
        return result;
    }

    function buildGlassFilter(element,w,h) {
        const isHoldHud = element.id === 'sudo-bili-hold-wheel-v110';
        const radius = isHoldHud ? h/2 : Math.min(GLASS_CONFIG.radius, Math.max(4,h/5));
        const rimWidth = isHoldHud ? 5 : GLASS_CONFIG.rimWidth;
        const map = createLensMap(w,h,radius,GLASS_CONFIG.refraction,rimWidth);
        if (!map) return null;
        const pad=map.padding;
        const id=`${GLASS_ID}-f${++filterSeq}`;
        const px=(pad/w)*100,py=(pad/h)*100;
        const filter = svgNode('filter',{
            id,x:`${-px}%`,y:`${-py}%`,width:`${100+2*px}%`,height:`${100+2*py}%`,
            filterUnits:'objectBoundingBox',primitiveUnits:'userSpaceOnUse',
            'color-interpolation-filters':'sRGB'
        });
        filter.appendChild(svgNode('feGaussianBlur',{
            'in':'SourceGraphic',stdDeviation:GLASS_CONFIG.blur,
            edgeMode:'duplicate',result:'blurred'
        }));
        const img = svgNode('feImage',{
            href:map.url,x:-pad,y:-pad,width:w+2*pad,height:h+2*pad,
            preserveAspectRatio:'none',result:'dispMap'
        });
        filter.appendChild(img);
        filter.appendChild(svgNode('feDisplacementMap',{
            'in':'blurred',in2:'dispMap',scale:2*GLASS_CONFIG.refraction,
            xChannelSelector:'R',yChannelSelector:'G',result:'refracted'
        }));
        filter.appendChild(svgNode('feColorMatrix',{
            'in':'refracted',type:'saturate',values:GLASS_CONFIG.saturation/100
        }));
        ensureGlassDefs().appendChild(filter);
        return filter;
    }

    function maybeGlass(element) {
        // Never send the temporary speed HUD through the SVG compositor.
        // Native popup menus keep their original v1.0.9 liquid-glass logic.
        if (element && element.id === 'sudo-bili-hold-wheel-v110') return;
        // Do not inadvertently attach the SVG refraction filter to native seekbar
        // preview elements, even if a future player theme reuses popup classes.
        if (element && element.closest && element.closest(
            '.bpx-player-progress-area, .bpx-player-progress-popup, .bpx-player-pbp'
        )) return;
        if (!(element instanceof HTMLElement)) return;
        if (element.parentElement && element.parentElement.closest('.'+GLASS_CLASS)) return;
        const previous=glassState.get(element);
        if (!previous) {
            element.classList.add(GLASS_CLASS);
            glassState.set(element,{w:0,h:0,filter:null});
            trackedGlassPanels.add(element);
            if(glassResizeObserver) glassResizeObserver.observe(element);
        }
        // In safe mode do not measure/rebuild optical filters on each
        // seekbar DOM mutation. Also remove a stale inline backdrop filter if
        // a userscript manager upgraded without a full page reload.
        if (!chromiumGlass) {
            element.style.removeProperty('backdrop-filter');
            element.style.removeProperty('-webkit-backdrop-filter');
            return;
        }
        const box=element.getBoundingClientRect();
        const w=Math.round(box.width), h=Math.round(box.height);
        if (w<50 || h<(element.id === 'sudo-bili-hold-wheel-v110' ? 24 : 30) || !element.getClientRects().length) return;
        if (!chromiumGlass) return; // Safari fallback CSS, no fake video clone.
        const state=glassState.get(element);
        if (state.w===w && state.h===h && state.filter) return;
        // Limit costly map generation for non-menu layouts.
        if (w>900 || h>1200) return;
        try {
            const newFilter=buildGlassFilter(element,w,h);
            if(!newFilter) return;
            if(state.filter) state.filter.remove();
            state.filter=newFilter;state.w=w;state.h=h;
            // Apply ONLY backdrop paint; no position, display, transform or overflow.
            element.style.setProperty('backdrop-filter',`url("#${newFilter.id}")`,'important');
            element.style.setProperty('-webkit-backdrop-filter',`url("#${newFilter.id}")`,'important');
        } catch(err) {
            // Browser blocked SVG filter: keep transparent CSS-glass fallback.
            console.debug('[Sudo Bili Liquid Glass] fallback:',err);
        }
    }

    // The original v1.0.2 MutationObserver still handles native menu injection.
    // A second, throttled pass discovers newly mounted player popups; it never
    // adds click/pointer handlers or moves popup elements.
    let glassRefreshPending=false;
    function refreshGlassPanels() {
        if(glassRefreshPending) return;
        glassRefreshPending=true;
        requestAnimationFrame(()=>{
            glassRefreshPending=false;
            for (const element of trackedGlassPanels) {
                if (!element.isConnected) {
                    const state = glassState.get(element);
                    if (state && state.filter) state.filter.remove();
                    if (glassResizeObserver) glassResizeObserver.unobserve(element);
                    trackedGlassPanels.delete(element);
                }
            }
            document.querySelectorAll(GLASS_SURFACES).forEach(maybeGlass);
        });
    }

    installLiquidStyles();
    // No optical filters in safe mode, so no resize-driven repaints.
    if (chromiumGlass && typeof ResizeObserver !== 'undefined') {
        glassResizeObserver = new ResizeObserver(refreshGlassPanels);
    }
    // Volume panels can be pre-mounted with display:none and become visible
    // only through :hover; in that case no childList mutation ever fires.
    // Refresh after the native hover/focus state has been applied. We do not
    // change the panel's position, slider, size or event handlers.
    function refreshVolumeGlassFromInput(event) {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('.bpx-player-ctrl-volume')) refreshGlassPanels();
    }
    document.addEventListener('pointerover', refreshVolumeGlassFromInput, true);
    document.addEventListener('focusin', refreshVolumeGlassFromInput, true);
    window.addEventListener('pageshow',refreshGlassPanels);
    window.addEventListener('resize',refreshGlassPanels);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden) refreshGlassPanels();});
    refreshGlassPanels();
    scheduleInject();
})();