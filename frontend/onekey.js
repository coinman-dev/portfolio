/**
 * Exchange → Connect wallet → OneKey.
 *
 * Networks that OneKey does not offer through WalletConnect (Starknet first)
 * go through the CoinMan page opened in the browser inside OneKey. CoinMan
 * pairs with that page over WalletConnect as with any wallet, and the page
 * passes each request to OneKey (modules/widgets/src/onekey). The link lives
 * in the modules bundle (window.CoinmanOneKey); before it loads, the menu
 * mark comes from the account saved in data/wallets.json.
 *
 * Status changes are announced with the `coinman-onekey` window event:
 * detail = { connected, online, starknet }.
 */
var AppOneKey = (function () {
    var SUMMARY_KEY = 'coinman.onekey';
    var status = null;      // window.CoinmanOneKey status once the bundle is loaded
    var saved = null;       // { starknet } from data/wallets.json
    var unsubscribe = null;
    var modalOpen = false;
    var busy = false;
    var notice = null;      // { text, bad }
    var timer = null;

    function esc(s) {
        return window.Utils && window.Utils.escapeHtml
            ? window.Utils.escapeHtml(String(s == null ? '' : s))
            : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
            });
    }

    function short(address) {
        var a = String(address || '');
        return a.length > 16 ? a.slice(0, 8) + '…' + a.slice(-6) : a;
    }

    function invoke(cmd, args) {
        var tauri = window.__TAURI__;
        if (!tauri || !tauri.core) return Promise.reject(new Error('OneKey needs the desktop app'));
        return tauri.core.invoke(cmd, args || {});
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (e) {
            var area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (err) { /* no clipboard at all */ }
            document.body.removeChild(area);
            return ok;
        }
    }

    function starknet() {
        if (status && status.state !== 'starting') return status.state === 'connected' ? status.starknet : null;
        return saved && saved.starknet;
    }

    function announce() {
        var address = starknet();
        var live = !!(status && status.state === 'connected' && status.online === true);
        var mark = document.getElementById('menu-onekey-status');
        if (mark) {
            // ◉: connected, but the CoinMan tab in OneKey did not answer (or was not asked yet).
            mark.innerHTML = live
                ? '<span class="wallet-check-green" title="Starknet ' + esc(address) + '">✓</span>'
                : address
                    ? '<span class="wallet-check-view" title="Starknet ' + esc(address) +
                        ' — the CoinMan tab in OneKey is not answering">◉</span>'
                    : '';
        }
        var item = document.getElementById('menu-exchange-onekey');
        if (item) item.classList.toggle('connected', live);
        var forget = document.getElementById('onekey-forget-btn');
        if (forget) forget.style.display = address ? '' : 'none';
        window.dispatchEvent(new CustomEvent('coinman-onekey', {
            detail: { connected: !!address, online: live, starknet: address || null },
        }));
        if (modalOpen) render();
    }

    function say(text, bad) {
        notice = text ? { text: text, bad: !!bad } : null;
        if (modalOpen) render();
    }

    function check(ok, required, label, hint) {
        var mark = ok ? '✓' : (required ? '✗' : '–');
        var cls = ok ? 'is-ok' : (required ? 'is-bad' : 'is-info');
        return '<li><span class="' + cls + '">' + mark + '</span><span>' + esc(label) +
            '</span><span class="dashcore-hint">' + hint + '</span></li>';
    }

    function timeLeft(ms) {
        var s = Math.max(0, Math.round(ms / 1000));
        return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
    }

    function renderIdle() {
        return '<p class="wallet-modal-intro wallet-modal-note">You need the OneKey desktop app 6.8 or newer. ' +
            'Nothing has to be switched on in OneKey.</p>' +
            '<button class="btn btn-orange" onclick="AppOneKey.connect()"' + (busy ? ' disabled' : '') + '>CONNECT</button>';
    }

    function renderPairing() {
        return '<ol class="onekey-steps-list">' +
            '<li>Copy the link and open it in the <strong>Browser</strong> tab inside OneKey (paste it into the address bar).</li>' +
            '<li>The page shows a code. Press <strong>Connect</strong> there only if it is <span class="onekey-code">' +
            esc(status.code) + '</span>.</li>' +
            '<li>Approve the connection in OneKey\'s own window.</li>' +
            '</ol>' +
            '<div class="dashcore-folder">' +
            '<input type="text" class="form-input" readonly spellcheck="false" value="' + esc(status.link) + '" onclick="this.select()"/>' +
            '<button class="btn btn-orange" onclick="AppOneKey.copyAndOpen()">COPY LINK &amp; OPEN ONEKEY</button>' +
            '</div>' +
            '<p class="dashcore-summary">Waiting for OneKey… the link works for <span id="onekey-left">' +
            timeLeft(status.linkExpiresAt - Date.now()) + '</span>. ' +
            '<a href="#" onclick="AppOneKey.cancel(); return false;">Cancel</a></p>';
    }

    function renderConnected() {
        var online = status.online;
        var pageHint = online === true
            ? 'answers'
            : online === false
                ? 'not answering — open the CoinMan tab in OneKey\'s Browser (OneKey restores it at start), then ' +
                    '<a href="#" onclick="AppOneKey.ping(); return false;">check again</a>'
                : 'checking…';
        var rows = check(true, true, 'Starknet', '<code>' + esc(status.starknet) + '</code>');
        var nets = (window.CoinmanOneKey && window.CoinmanOneKey.networks) || [];
        nets.forEach(function (n) {
            var address = status.accounts && status.accounts[n.id];
            if (address) rows += check(true, false, n.name, '<code>' + esc(address) + '</code>');
        });
        rows += check(online === true, online === false, 'CoinMan tab in OneKey', pageHint);
        var days = status.sessionExpiresAt ? Math.max(0, Math.round((status.sessionExpiresAt - Date.now()) / 86400000)) : null;
        return '<ul class="dashcore-checks">' + rows + '</ul>' +
            '<p class="wallet-modal-intro wallet-modal-note">The connection renews itself whenever the CoinMan tab is open in OneKey' +
            (days != null ? ' (now ' + days + ' d left)' : '') + '. ' +
            '<a href="#" onclick="AppOneKey.openOneKey(); return false;">Bring OneKey to the front</a></p>' +
            '<p class="wallet-modal-intro wallet-modal-note">Solana, Tron, Bitcoin and the other networks are connected one by one in ' +
            '<a href="#" onclick="AppOneKey.close(); AppExchange.handleWalletClick(event); return false;">Exchange → Wallet Connect</a> (OneKey Connect).</p>';
    }

    function render() {
        var box = document.getElementById('onekey-body');
        if (!box) return;
        var html;
        if (!status || status.state === 'starting') {
            html = '<p class="wallet-modal-intro">Loading…</p>';
        } else if (status.state === 'pairing') {
            html = renderPairing();
        } else if (status.state === 'connected') {
            html = renderConnected();
        } else {
            html = renderIdle();
        }
        if (status && status.error) html += '<p class="dashcore-summary is-bad">' + esc(status.error) + '</p>';
        if (notice) html += '<p class="dashcore-summary' + (notice.bad ? ' is-bad' : '') + '">' + esc(notice.text) + '</p>';
        box.innerHTML = html;
    }

    function apply(next) {
        var before = status && status.state;
        status = next;
        if (status && status.state === 'connected' && before === 'pairing') notice = null;
        if (status && status.state !== 'starting') {
            saved = status.state === 'connected' && status.starknet ? { starknet: status.starknet } : null;
        }
        announce();
        schedule();
    }

    function follow() {
        if (window.CoinmanOneKey && !unsubscribe) unsubscribe = window.CoinmanOneKey.subscribe(apply);
    }

    /** The modules bundle carries the WalletConnect side; it loads with the Exchange tab or here. */
    async function link() {
        if (!window.CoinmanOneKey && window.AppExchange && typeof window.AppExchange.ensureBundleLoaded === 'function') {
            await window.AppExchange.ensureBundleLoaded();
        }
        if (!window.CoinmanOneKey) throw new Error('The wallet module is not loaded yet. Try again in a moment.');
        follow();
        return window.CoinmanOneKey;
    }

    /** While the window is open: the countdown, and a check of the page every 30 s. */
    function schedule() {
        if (timer) clearInterval(timer);
        timer = null;
        if (!modalOpen || !status) return;
        var ticks = 0;
        timer = setInterval(function () {
            ticks += 1;
            var modal = document.getElementById('modal-onekey');
            if (modal && !modal.classList.contains('open')) {
                // Closed with Esc or a click outside, not through close().
                modalOpen = false;
                schedule();
                return;
            }
            if (status.state === 'pairing') {
                var left = document.getElementById('onekey-left');
                if (left) left.textContent = timeLeft(status.linkExpiresAt - Date.now());
            } else if (status.state === 'connected' && ticks % 30 === 0 && window.CoinmanOneKey) {
                void window.CoinmanOneKey.ping();
            }
        }, 1000);
    }

    async function connect() {
        if (busy) return;
        busy = true;
        say(null);
        try {
            var api = await link();
            await api.connect();
        } catch (err) {
            say(String(err && err.message || err), true);
        } finally {
            busy = false;
            render();
        }
    }

    function cancel() {
        if (window.CoinmanOneKey) window.CoinmanOneKey.cancelPairing();
        say(null);
    }

    function openOneKey() {
        // Brings the OneKey window to the front; OneKey has no command to open a page by itself.
        invoke('open_url', { url: 'onekey-wallet://' }).catch(function () { /* OneKey is not installed */ });
    }

    async function copyAndOpen() {
        if (!status || !status.link) return;
        var copied = await copyText(status.link);
        say(copied
            ? 'The link is copied. In OneKey open the Browser tab, paste it into the address bar and press Enter.'
            : 'Could not copy — select the link above and copy it by hand.', !copied);
        openOneKey();
    }

    async function ping() {
        try {
            var api = await link();
            var ok = await api.ping();
            say(ok ? null : 'The CoinMan tab in OneKey did not answer.', !ok);
        } catch (err) {
            say(String(err && err.message || err), true);
        }
    }

    async function forget() {
        try {
            var api = await link();
            await api.disconnect();
            say('Disconnected. The CoinMan tab in OneKey can be closed; OneKey may still list the page among its connected sites.');
        } catch (err) {
            say(String(err && err.message || err), true);
        }
    }

    async function open(e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        if (typeof window.closeAllDropdowns === 'function') window.closeAllDropdowns();
        modalOpen = true;
        notice = null;
        render();
        if (window.UI && typeof window.UI.openModal === 'function') {
            window.UI.openModal('modal-onekey');
        } else {
            var modal = document.getElementById('modal-onekey');
            if (modal) modal.classList.add('open');
        }
        try {
            var api = await link();
            apply(api.getStatus());
            if (status.state === 'connected') void api.ping();
        } catch (err) {
            say(String(err && err.message || err), true);
        }
    }

    function close() {
        modalOpen = false;
        schedule();
        if (window.UI && typeof window.UI.closeModal === 'function') {
            window.UI.closeModal('modal-onekey');
        }
        var modal = document.getElementById('modal-onekey');
        if (modal) modal.classList.remove('open');
    }

    async function init() {
        // The account saved at an earlier run, for the menu mark; the bundle is not loaded yet.
        try {
            if (window.AppModuleKit && typeof window.AppModuleKit.loadWalletStore === 'function') {
                await window.AppModuleKit.loadWalletStore();
            }
            var raw = window.__COINMAN_WALLET_STORE__ && window.__COINMAN_WALLET_STORE__[SUMMARY_KEY];
            var parsed = raw ? JSON.parse(raw) : null;
            if (parsed && typeof parsed.starknet === 'string') saved = { starknet: parsed.starknet };
        } catch (e) { /* no saved account */ }
        follow();
        announce();
        // The bundle loads later, with the Exchange tab: follow it from then on.
        window.addEventListener('coinman-onekey-ready', follow);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        void init();
    }

    return {
        open: open,
        close: close,
        connect: connect,
        cancel: cancel,
        copyAndOpen: copyAndOpen,
        openOneKey: openOneKey,
        ping: ping,
        forget: forget,
        getStatus: function () {
            return {
                connected: !!starknet(),
                online: !!(status && status.state === 'connected' && status.online === true),
                starknet: starknet() || null,
                short: short(starknet()),
            };
        },
    };
})();

window.AppOneKey = AppOneKey;
