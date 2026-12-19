// ==UserScript==
// @name         Gamer520 百度网盘二维码电脑直开（修复版）
// @namespace    sudo.gamer520.baidu-direct
// @version      1.4.2
// @description  兼容 Gamer520 新子域名和二维码格式，点击百度网盘二维码或悬浮按钮直接在电脑打开。
// @match        *://gamer520.com/*
// @match        *://*.gamer520.com/*
// @match        *://gamers520.com/*
// @match        *://*.gamers520.com/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/HandSomeWjx/userscripts/main/scripts/gamer520-baidu-direct.user.js
// @downloadURL  https://raw.githubusercontent.com/HandSomeWjx/userscripts/main/scripts/gamer520-baidu-direct.user.js
// @homepageURL  https://github.com/HandSomeWjx/userscripts
// ==/UserScript==

(function () {
    'use strict';

    const WRAP = 'g520-baidu-direct-wrap';
    const BTN = 'g520-baidu-direct-btn';
    const URL_KEY = 'g520BaiduDirectUrl';
    const lastDecode = new WeakMap();
    let detector = null;

    function decodePart(value) {
        let text = String(value || '').replace(/&amp;/gi, '&');
        for (let i = 0; i < 3; i++) {
            try {
                const next = decodeURIComponent(text);
                if (next === text) break;
                text = next;
            } catch (_) {
                break;
            }
        }
        return text;
    }

    function parseBaiduUrl(raw) {
        if (!raw) return '';
        const values = [];
        try {
            const u = new URL(String(raw), location.href);
            for (const key of ['data', 'text', 'url', 'link', 'content', 'value', 'q', 'qr']) {
                const value = u.searchParams.get(key);
                if (value) values.push(value, decodePart(value));
            }
        } catch (_) {}
        values.push(String(raw), decodePart(raw));

        for (const item of values) {
            const match = item.match(/https?:\/\/(?:pan|yun)\.baidu\.com\/[^\s"'<>，。；、）】]+/i);
            if (!match) continue;
            try {
                const link = new URL(match[0].replace(/[),;]+$/, ''));
                if (['pan.baidu.com', 'yun.baidu.com'].includes(link.hostname.toLowerCase())) {
                    return link.href;
                }
            } catch (_) {}
        }
        return '';
    }

    function getImgSrc(el) {
        if (!(el instanceof HTMLImageElement)) return '';
        return [
            el.currentSrc,
            el.getAttribute('src'),
            el.getAttribute('data-src'),
            el.getAttribute('data-original'),
            el.getAttribute('data-lazy-src')
        ].filter(Boolean).join(' ');
    }

    function findPwdNear(el) {
        for (let node = el, i = 0; node && i < 8; node = node.parentElement, i++) {
            const text = (node.innerText || node.textContent || '').slice(0, 4000);
            const match = text.match(/(?:提取码|提取密码|访问码|访问密码|网盘密码)\s*[：:\s]*([a-zA-Z0-9]{4})/i);
            if (match) return match[1];
        }
        return '';
    }

    function addPassword(rawUrl, el) {
        try {
            const url = new URL(rawUrl);
            if (!url.searchParams.has('pwd')) {
                const pwd = findPwdNear(el);
                if (pwd) url.searchParams.set('pwd', pwd);
            }
            return url.href;
        } catch (_) {
            return '';
        }
    }

    function findLinkNear(el) {
        for (let node = el.parentElement, i = 0; node && i < 6; node = node.parentElement, i++) {
            const text = (node.innerText || node.textContent || '').slice(0, 1300);
            if (!/百度网盘|百度链接|提取码/.test(text)) continue;
            for (const anchor of node.querySelectorAll('a[href], [data-url], [data-link], [data-href]')) {
                const direct = parseBaiduUrl(
                    anchor.getAttribute('href') || anchor.getAttribute('data-url') ||
                    anchor.getAttribute('data-link') || anchor.getAttribute('data-href') || ''
                );
                if (direct) return direct;
            }
        }
        return '';
    }

    function isBaiduQRCode(el) {
        const src = getImgSrc(el).toLowerCase();
        if (/qrserver|qr-code|qrcode|pan\.baidu\.com/.test(src)) {
            // Do not affect QR images in the Quark or other cloud disk column.
            for (let p = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
                const text = (p.innerText || '').slice(0, 600);
                if (/夸克网盘扫码|迅雷云盘/.test(text) && !/百度网盘/.test(text)) return false;
            }
            if (parseBaiduUrl(src)) return true;
        }

        const rect = el.getBoundingClientRect();
        const w = rect.width || el.naturalWidth || el.width || 0;
        const h = rect.height || el.naturalHeight || el.height || 0;
        if (w < 80 || h < 80 || w > 600 || h > 600 || w / h < 0.65 || w / h > 1.5) return false;

        for (let p = el.parentElement, i = 0; p && i < 6; p = p.parentElement, i++) {
            const text = (p.innerText || p.textContent || '').slice(0, 1500);
            if (/百度网盘扫码|百度网盘|百度链接/.test(text)) return true;
            if (/夸克网盘扫码|迅雷云盘/.test(text) && !/百度网盘/.test(text)) return false;
        }
        return false;
    }

    function makeButton() {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = BTN;
        button.textContent = '电脑打开';
        button.title = '直接在电脑打开百度网盘';
        button.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopImmediatePropagation();
            const url = button.parentElement?.dataset[URL_KEY];
            if (url) window.open(url, '_blank', 'noopener,noreferrer');
        }, true);
        return button;
    }

    function install(el, url) {
        const finalUrl = addPassword(url, el);
        if (!finalUrl) return;
        let wrap = el.parentElement;
        if (!wrap?.classList.contains(WRAP)) {
            if (!el.parentNode) return;
            wrap = document.createElement('span');
            wrap.className = WRAP;
            el.parentNode.insertBefore(wrap, el);
            wrap.appendChild(el);
            wrap.appendChild(makeButton());
            el.style.cursor = 'pointer';
            el.title = '点击直接在电脑打开百度网盘';
            el.addEventListener('click', function (event) {
                const currentUrl = el.parentElement?.dataset[URL_KEY];
                if (!currentUrl) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                window.open(currentUrl, '_blank', 'noopener,noreferrer');
            }, true);
        }
        wrap.dataset[URL_KEY] = finalUrl;
    }

    async function tryNativeDecode(el, identifier) {
        if (typeof BarcodeDetector === 'undefined') return;
        try {
            if (!detector) detector = new BarcodeDetector({ formats: ['qr_code'] });
            const results = await detector.detect(el);
            for (const found of results) {
                const url = parseBaiduUrl(found.rawValue);
                if (url && el.isConnected && lastDecode.get(el) === identifier) {
                    install(el, url);
                    return;
                }
            }
        } catch (_) {
            // Unsupported browser or cross-origin image: keep the original QR working.
        }
    }

    function enhance(el) {
        if (!(el instanceof HTMLImageElement) && !(el instanceof HTMLCanvasElement)) return;
        if (!isBaiduQRCode(el)) return;

        const src = getImgSrc(el);
        const direct = parseBaiduUrl(src) || findLinkNear(el);
        if (direct) {
            install(el, direct);
            return;
        }

        // New sites may render the QR as a base64 image or canvas.
        const identifier = src || (el instanceof HTMLCanvasElement ? `canvas:${el.width}x${el.height}` : 'image');
        if (lastDecode.get(el) === identifier) return;
        lastDecode.set(el, identifier);

        if (el instanceof HTMLImageElement && !el.complete) {
            el.addEventListener('load', () => tryNativeDecode(el, identifier), { once: true });
        } else {
            tryNativeDecode(el, identifier);
        }
    }

    function scan(root = document) {
        if (root instanceof HTMLImageElement || root instanceof HTMLCanvasElement) {
            enhance(root);
            return;
        }
        root.querySelectorAll?.('img,canvas').forEach(enhance);
    }

    function injectStyle() {
        const style = document.createElement('style');
        style.id = 'g520-baidu-direct-style';
        style.textContent = `
            .${WRAP} {
                position: relative !important;
                display: inline-block !important;
                max-width: 100% !important;
                vertical-align: top !important;
                line-height: 0 !important;
            }
            .${WRAP} > img, .${WRAP} > canvas {
                display: block !important;
                max-width: 100% !important;
                height: auto !important;
                cursor: pointer !important;
            }
            .${BTN} {
                position: absolute !important;
                right: 7px !important;
                bottom: 7px !important;
                z-index: 999 !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                width: auto !important;
                padding: 8px 10px !important;
                border: 1px solid rgba(255,255,255,.3) !important;
                border-radius: 8px !important;
                background: rgba(15,23,42,.9) !important;
                color: white !important;
                font: 600 12px/1 sans-serif !important;
                white-space: nowrap !important;
                cursor: pointer !important;
                box-shadow: 0 4px 12px rgba(0,0,0,.25) !important;
            }
            .${BTN}:hover {
                background: rgb(22,119,255) !important;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    injectStyle();
    scan();

    // Handle lazy-loaded QR images, AJAX navigation, and changing image sources.
    let queued = false;
    const observer = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        setTimeout(() => {
            queued = false;
            scan();
        }, 120);
    });
    observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'data-src', 'data-original', 'data-lazy-src']
    });
})();
