/**
 * CoinMan Exchange Module Integration
 * Handles view switching, unified wallet connection (OneKey HD / WalletConnect),
 * multi-DEX modules (Li-Fi, CoW Swap), lazy bundle loading, and data/settings.json synchronization.
 */
var AppExchange = (function () {
    var kit = window.AppModuleKit;
    var settingsStore = kit.createSettingsStore('exchange', 'Exchange');

    var bundlePromise = null;
    var activeModule = 'lifi'; // 'bestrate' | 'lifi' | 'cowswap' | 'jumper' | 'approvals'
    var exchangeSettings = null;
    var bestRateInstance = null;
    var approvalsInstance = null;
    var lifiInstance = null;
    var cowswapInstance = null;
    var cowswapMountPromise = null;
    var walletSubscription = null;

    var pendingJumperUrl = null;
    var pendingCowTrade = null;
    var latestBestRatePair = { cowTrade: null, jumperUrl: null };
    var bestRateVersion = 0;
    var appliedCowVersion = 0;
    var appliedJumperVersion = 0;

    function sameCowTrade(a, b) {
        if (!a && !b) return true;
        if (!a || !b) return false;
        return a.chainId === b.chainId &&
            a.sell === b.sell &&
            a.buy === b.buy &&
            (a.sellAmount || '') === (b.sellAmount || '');
    }

    /** Records the pair currently chosen in Best Rate so menu/tab switches can apply it. */
    function setBestRatePair(pair) {
        var cowTrade = (pair && pair.cowTrade) || null;
        var jumperUrl = (pair && pair.jumperUrl) || null;
        if (sameCowTrade(latestBestRatePair.cowTrade, cowTrade) &&
            latestBestRatePair.jumperUrl === jumperUrl) {
            return;
        }
        latestBestRatePair = { cowTrade: cowTrade, jumperUrl: jumperUrl };
        bestRateVersion += 1;
    }

    function ensureBundleLoaded() {
        if (window.CoinmanExchangeLiFi && window.CoinmanExchangeCowSwap && window.CoinmanWallet) {
            setupWalletSubscription();
            return Promise.resolve();
        }
        if (bundlePromise) {
            return bundlePromise;
        }

        bundlePromise = (async function () {
            try {
                kit.loadCss('modules/modules.bundle.css');
                await kit.loadWalletStore();
                if (!window.CoinmanWallet || !window.CoinmanExchangeLiFi ||
                    !window.CoinmanExchangeCowSwap) {
                    await kit.loadScript('modules/modules.bundle.js');
                }
                setupWalletSubscription();
            } catch (err) {
                console.warn('[Exchange] Falling back to exchange bundle:', err);
                try {
                    kit.loadCss('exchange/exchange.bundle.css');
                    if (!window.CoinmanWallet || !window.CoinmanExchangeLiFi ||
                        !window.CoinmanExchangeCowSwap) {
                        await kit.loadScript('exchange/exchange.bundle.js');
                    }
                    setupWalletSubscription();
                } catch (e) {
                    console.error('[Exchange] Failed to load exchange bundle:', e);
                    // Drop the cached promise so a later attempt can retry;
                    // otherwise one transient failure breaks the module for
                    // the rest of the session.
                    bundlePromise = null;
                    throw e;
                }
            }
        })();

        return bundlePromise;
    }

    function setupWalletSubscription() {
        if (!walletSubscription) {
            walletSubscription = kit.watchWallet(updateWalletUI);
        }
    }

    function updateWalletUI(status, isExplicitDisconnect) {
        kit.updateWalletBadges(status, isExplicitDisconnect);
        if (isWalletModalOpen()) renderWalletModal();
    }

    async function handleWalletClick(e) {
        if (e && typeof e.stopPropagation === 'function') {
            e.stopPropagation();
        }

        if (typeof window.closeAllDropdowns === 'function') {
            window.closeAllDropdowns();
        }

        await ensureBundleLoaded();

        if (!window.CoinmanWallet) {
            alert('Wallet connection module is initializing, please try again in a moment.');
            return;
        }
        // The first wallet goes straight to the QR code; after that, the list
        // (also when only OneKey Connect is in use).
        var oneKey = window.CoinmanOneKey && window.CoinmanOneKey.getStatus();
        var dash = window.CoinmanDash && window.CoinmanDash.getStatus();
        if (window.CoinmanWallet.listWallets().length || (oneKey && oneKey.state === 'connected') || (dash && dash.configured)) {
            openWalletModal();
            return;
        }
        try {
            await window.CoinmanWallet.addWallet();
        } catch (err) {
            console.warn('[Exchange] Connect aborted or failed:', err);
        }
    }

    /* ── wallet list modal ──────────────────────────────────────────────── */

    var walletActionBusy = false;

    function isWalletModalOpen() {
        var modal = document.getElementById('modal-wallet-connect');
        return !!(modal && modal.classList.contains('open'));
    }

    // A row selects its wallet at once; an offline one is then shown to view
    // only (balances, Earn, approvals) and "Reconnect" pairs it to sign again.
    function renderWalletRow(w) {
        var esc = window.Utils.escapeHtml;
        var network = w.chainName || (w.chainId ? 'Chain ' + w.chainId : '');
        var state = w.connected ? 'Connected' : (w.selected ? 'View only' : 'Offline — view only');
        // "Connected" stays on the right; a view-only state follows the name.
        var nameState = w.connected ? '' :
            ' <span class="wallet-row-state wallet-row-state-inline">' + esc(state) + '</span>';
        var metaState = w.connected ? '<div class="wallet-row-state">' + esc(state) + '</div>' : '';
        var reconnect = w.connected ? '' :
            '<button type="button" class="wallet-row-reconnect" data-wallet-id="' + esc(w.id) + '"' +
            (walletActionBusy ? ' disabled' : '') +
            ' onclick="event.stopPropagation(); AppExchange.handleReconnectWallet(this.dataset.walletId)"' +
            ' title="Connect this wallet again to sign transactions">Reconnect</button>';
        return '<div class="wallet-row' + (w.selected ? ' selected' : '') +
            (walletActionBusy ? ' busy' : '') + '" data-wallet-id="' + esc(w.id) + '"' +
            ' onclick="AppExchange.handleSelectWallet(this.dataset.walletId)">' +
            '<span class="wallet-row-dot' + (w.connected ? ' connected' : '') + '"></span>' +
            '<div class="wallet-row-main">' +
            '<div class="wallet-row-name">' + esc(w.name) + nameState + '</div>' +
            '<div class="wallet-row-address">' + esc(w.address || '—') + '</div>' +
            '</div>' +
            '<div class="wallet-row-meta">' +
            '<div>' + esc(network) + '</div>' +
            metaState +
            reconnect +
            '</div>' +
            '</div>';
    }

    /* ── OneKey Connect: the networks OneKey gives through its CoinMan page ── */

    var oneKeyBusy = {};
    var oneKeySubscribed = false;

    function oneKeyRow(net, status) {
        var esc = window.Utils.escapeHtml;
        var address = net.id === 'starknet' ? status.starknet : status.accounts[net.id];
        var used = !!address && status.use[net.id] !== false;
        var meta;
        if (address) {
            meta = '<div>' + esc(net.symbol) + '</div><div class="wallet-row-state">' +
                (used ? 'Used in the app' : 'Not used — click to use') + '</div>';
        } else if (net.id === 'starknet') {
            meta = '<div class="wallet-row-state">—</div>';
        } else {
            var busy = !!oneKeyBusy[net.id];
            var blocked = !status.networksReady || busy;
            meta = '<button type="button" class="wallet-row-connect" data-network="' + esc(net.id) + '"' +
                (blocked ? ' disabled' : '') +
                (status.networksReady ? '' : ' title="Reload the CoinMan tab in OneKey first"') +
                ' onclick="event.stopPropagation(); AppExchange.handleOneKeyNetwork(this.dataset.network)">' +
                (busy ? 'Confirm in OneKey…' : 'Connect') + '</button>';
        }
        return '<div class="wallet-row' + (used ? ' selected' : '') + (address && !used ? ' is-off' : '') + '"' +
            (address ? ' data-network="' + esc(net.id) + '" onclick="AppExchange.handleOneKeyUse(this.dataset.network)"' : '') +
            ' title="' + (address ? (used ? 'Click to stop using this address in the app' : 'Click to use this address in the app') : '') + '">' +
            '<span class="wallet-row-dot' + (used ? ' connected' : '') + '"></span>' +
            '<div class="wallet-row-main">' +
            '<div class="wallet-row-name">' + esc(net.name) + '</div>' +
            '<div class="wallet-row-address">' + esc(address || 'not connected') + '</div>' +
            '</div>' +
            '<div class="wallet-row-meta">' + meta + '</div>' +
            '</div>';
    }

    function renderOneKeySection() {
        var box = document.getElementById('wallet-modal-onekey');
        if (!box) return;
        var api = window.CoinmanOneKey;
        var status = api && api.getStatus();
        if (!status || status.state !== 'connected') {
            box.innerHTML = '<div class="wallet-row" onclick="AppExchange.closeWalletModal(); AppOneKey.open()">' +
                '<span class="wallet-row-dot"></span>' +
                '<div class="wallet-row-main"><div class="wallet-row-name">OneKey desktop app</div>' +
                '<div class="wallet-row-address">' + (status && status.state === 'pairing' ? 'pairing…' : 'not connected') + '</div></div>' +
                '<div class="wallet-row-meta"><button type="button" class="wallet-row-connect">Connect OneKey</button></div>' +
                '</div>';
            return;
        }
        var nets = [{ id: 'starknet', name: 'Starknet', symbol: 'STRK' }].concat(
            (api.networks || []).filter(function (n) {
                return !status.available || status.available.indexOf(n.id) >= 0 || status.accounts[n.id];
            })
        );
        // Above the list: below ten rows it scrolls out of sight.
        var note = status.networksReady ? '' :
            '<div class="wallet-onekey-note">Connect is off until OneKey has the new CoinMan page: reload the CoinMan tab in OneKey.</div>';
        box.innerHTML = note + nets.map(function (n) { return oneKeyRow(n, status); }).join('');
    }

    /* ── Dash Core: the addresses of the wallets open in Dash-Qt ── */

    var dashSubscribed = false;
    /** Rows shown at most; the addresses with coins come first. */
    var DASH_ROWS = 25;

    function dashRow(a, used) {
        var esc = window.Utils.escapeHtml;
        var name = a.label || a.wallet || 'default wallet';
        return '<div class="wallet-row' + (used ? ' selected' : '') + '" data-wallet="' + esc(a.wallet) + '" data-address="' + esc(a.address) + '"' +
            ' onclick="AppExchange.handleDashPick(this.dataset.wallet, this.dataset.address)"' +
            ' title="' + (used ? 'Click to stop using this address in the app' : 'Click to use this address for DASH in the app') + '">' +
            '<span class="wallet-row-dot' + (used ? ' connected' : '') + '"></span>' +
            '<div class="wallet-row-main">' +
            '<div class="wallet-row-name">' + esc(name) + (a.label && a.wallet ? ' <span class="wallet-row-sub">' + esc(a.wallet) + '</span>' : '') + '</div>' +
            '<div class="wallet-row-address">' + esc(a.address) + '</div>' +
            '</div>' +
            '<div class="wallet-row-meta"><div>' + (a.balance && a.balance !== '0' ? esc(a.balance) + ' DASH' : 'DASH') + '</div>' +
            '<div class="wallet-row-state">' + (used ? 'Used in the app' : '') + '</div></div>' +
            '</div>';
    }

    function renderDashSection() {
        var box = document.getElementById('wallet-modal-dash');
        if (!box) return;
        var esc = window.Utils.escapeHtml;
        var api = window.CoinmanDash;
        var status = api && api.getStatus();
        if (!status || !status.configured) {
            box.innerHTML = '<div class="wallet-row" onclick="AppExchange.closeWalletModal(); AppDashCore.open()">' +
                '<span class="wallet-row-dot"></span>' +
                '<div class="wallet-row-main"><div class="wallet-row-name">Dash Core (Dash-Qt)</div>' +
                '<div class="wallet-row-address">not connected</div></div>' +
                '<div class="wallet-row-meta"><button type="button" class="wallet-row-connect">Connect Dash Core</button></div>' +
                '</div>';
            return;
        }
        var pick = status.pick;
        var list = status.addresses || [];
        var html = '';
        if (status.error) html += '<div class="wallet-onekey-note">' + esc(status.error) + '</div>';
        if (status.loading && !status.addresses) html += '<div class="wallet-list-empty">Reading the wallets…</div>';
        // The chosen address stays visible while Dash-Qt is closed.
        if (pick && !list.some(function (a) { return a.address === pick.address; })) {
            html += dashRow({ wallet: pick.wallet, address: pick.address, label: '', balance: '' }, true);
        }
        html += list.slice(0, DASH_ROWS).map(function (a) {
            return dashRow(a, !!pick && pick.address === a.address && pick.wallet === a.wallet);
        }).join('');
        if (list.length > DASH_ROWS) {
            html += '<div class="wallet-list-empty">' + (list.length - DASH_ROWS) + ' more addresses (fewer coins) are not listed.</div>';
        }
        if (status.addresses && !list.length) {
            html += '<div class="wallet-list-empty">No ordinary (X…) addresses in the open wallets.</div>';
        }
        box.innerHTML = html;
    }

    function handleDashPick(wallet, address) {
        var api = window.CoinmanDash;
        if (!api) return;
        var pick = api.getStatus().pick;
        var same = pick && pick.address === address && pick.wallet === wallet;
        api.setPick(same ? null : { wallet: wallet, address: address });
    }

    function handleOneKeyUse(network) {
        var api = window.CoinmanOneKey;
        if (!api) return;
        var status = api.getStatus();
        api.setUse(network, status.use[network] === false);
    }

    function handleOneKeyNetwork(network) {
        var api = window.CoinmanOneKey;
        if (!api || oneKeyBusy[network]) return;
        showWalletModalError('');
        oneKeyBusy[network] = true;
        renderOneKeySection();
        if (window.AppOneKey) window.AppOneKey.openOneKey();
        api.connectNetwork(network).catch(function (err) {
            if (!isUserRejection(err)) {
                showWalletModalError('OneKey: ' + ((err && err.message) || err));
            }
        }).then(function () {
            delete oneKeyBusy[network];
            renderOneKeySection();
        });
    }

    function renderWalletModal() {
        renderOneKeySection();
        renderDashSection();
        var list = document.getElementById('wallet-modal-list');
        if (!list || !window.CoinmanWallet) return;

        var wallets = window.CoinmanWallet.listWallets();
        list.innerHTML = wallets.length
            ? wallets.map(renderWalletRow).join('')
            : '<div class="wallet-list-empty">No wallets connected yet.</div>';

        var addBtn = document.getElementById('wallet-modal-add-btn');
        if (addBtn) {
            addBtn.textContent = wallets.length ? 'CONNECT ANOTHER WALLET' : 'CONNECT WALLET';
            addBtn.disabled = walletActionBusy;
        }
        var removeBtn = document.getElementById('wallet-modal-remove-btn');
        if (removeBtn) {
            removeBtn.disabled = walletActionBusy || !wallets.some(function (w) { return w.selected; });
        }
    }

    function showWalletModalError(message) {
        var el = document.getElementById('wallet-modal-error');
        if (!el) return;
        el.textContent = message || '';
        el.classList.toggle('hidden', !message);
    }

    // Closing the QR code or declining in the wallet app is the user's choice,
    // not something to report.
    function isUserRejection(err) {
        var text = String((err && (err.shortMessage || err.message)) || err);
        return !!(err && err.code === 4001) || /reject|request reset|cancel/i.test(text);
    }

    /** Runs one wallet action at a time, with the list locked while it runs. */
    async function runWalletAction(action) {
        if (walletActionBusy) return;
        walletActionBusy = true;
        showWalletModalError('');
        renderWalletModal();
        try {
            await action();
        } catch (err) {
            if (!isUserRejection(err)) {
                console.warn('[Exchange] Wallet action failed:', err);
                showWalletModalError((err && (err.shortMessage || err.message)) || String(err));
            }
        } finally {
            walletActionBusy = false;
            renderWalletModal();
        }
    }

    function openWalletModal() {
        showWalletModalError('');
        if (!oneKeySubscribed && window.CoinmanOneKey) {
            oneKeySubscribed = true;
            window.CoinmanOneKey.subscribe(function () {
                if (isWalletModalOpen()) renderOneKeySection();
            });
        }
        if (window.CoinmanOneKey && window.CoinmanOneKey.getStatus().state === 'connected') {
            window.CoinmanOneKey.refreshNetworks();
        }
        if (!dashSubscribed && window.CoinmanDash) {
            dashSubscribed = true;
            window.CoinmanDash.subscribe(function () {
                if (isWalletModalOpen()) renderDashSection();
            });
        }
        if (window.CoinmanDash && window.CoinmanDash.getStatus().configured) {
            window.CoinmanDash.refresh().catch(function () { /* shown in the list */ });
        }
        renderWalletModal();
        if (window.UI && typeof window.UI.openModal === 'function') {
            window.UI.openModal('modal-wallet-connect');
        } else {
            var modal = document.getElementById('modal-wallet-connect');
            if (modal) modal.classList.add('open');
        }
    }

    function closeWalletModal() {
        if (window.UI && typeof window.UI.closeModal === 'function') {
            window.UI.closeModal('modal-wallet-connect');
        } else if (typeof window.closeModal === 'function') {
            window.closeModal('modal-wallet-connect');
        }
        var modal = document.getElementById('modal-wallet-connect');
        if (modal) modal.classList.remove('open');
    }

    function handleAddWallet() {
        runWalletAction(function () {
            return window.CoinmanWallet.addWallet();
        });
    }

    function handleSelectWallet(id) {
        var wallet = window.CoinmanWallet.listWallets().filter(function (w) {
            return w.id === id;
        })[0];
        if (!wallet || wallet.selected) return;
        runWalletAction(function () {
            return window.CoinmanWallet.selectWallet(id);
        });
    }

    function handleReconnectWallet(id) {
        runWalletAction(function () {
            return window.CoinmanWallet.reconnectWallet(id);
        });
    }

    function handleRemoveSelectedWallet() {
        var wallet = window.CoinmanWallet.listWallets().filter(function (w) {
            return w.selected;
        })[0];
        if (!wallet || walletActionBusy) return;
        var label = wallet.name + (wallet.shortAddress ? ' ' + wallet.shortAddress : '');
        window.Utils.confirm(
            'Remove ' + label + '?\n\nThe WalletConnect session is ended in the wallet app too. ' +
            'To use this wallet again you will have to scan the QR code.',
        ).then(function (ok) {
            if (!ok) return;
            runWalletAction(function () {
                return window.CoinmanWallet.removeWallet(wallet.id);
            });
        });
    }

    function selectExchangeModule(moduleName) {
        activeModule = moduleName || 'lifi';

        // If Best Rate has a newer pair than the one last applied to CoW Swap or
        // Jumper, pre-fill it when opening via menu/tab as well as via route buttons.
        if (activeModule === 'cowswap' && !pendingCowTrade &&
            latestBestRatePair.cowTrade && appliedCowVersion !== bestRateVersion) {
            pendingCowTrade = latestBestRatePair.cowTrade;
            appliedCowVersion = bestRateVersion;
        }
        if (activeModule === 'jumper' && !pendingJumperUrl &&
            latestBestRatePair.jumperUrl && appliedJumperVersion !== bestRateVersion) {
            pendingJumperUrl = latestBestRatePair.jumperUrl;
            appliedJumperVersion = bestRateVersion;
        }

        if (typeof window.closeAllDropdowns === 'function') {
            window.closeAllDropdowns();
        }

        markActiveModuleItem();

        if (exchangeSettings) {
            exchangeSettings.lastSelectedModule = activeModule;
            saveExchangeSettings(exchangeSettings);
        }

        kit.switchView('exchange');
    }

    function markActiveModuleItem() {
        ['bestrate', 'lifi', 'cowswap', 'jumper', 'approvals'].forEach(function (name) {
            var item = document.getElementById('menu-exchange-' + name);
            if (item) item.classList.toggle('active', activeModule === name);
        });
    }

    var MODULE_TITLES = {
        bestrate: 'CoinMan Best Rate • compare exchanges',
        cowswap: 'CoinMan DEX Exchange • CoW Swap',
        jumper: 'CoinMan Jumper Exchange • jumper.xyz',
        lifi: 'CoinMan Cross-Chain Exchange • LI.FI',
        approvals: 'CoinMan Approvals • revoke token access',
    };

    function updateExchangeViews() {
        var module = MODULE_TITLES[activeModule] ? activeModule : 'lifi';
        var containers = {
            bestrate: document.getElementById('exchange-bestrate-container'),
            lifi: document.getElementById('exchange-lifi-container'),
            cowswap: document.getElementById('exchange-cowswap-container'),
            jumper: document.getElementById('exchange-jumper-container'),
            approvals: document.getElementById('exchange-approvals-container'),
        };
        Object.keys(containers).forEach(function (name) {
            if (containers[name]) containers[name].style.display = name === module ? 'block' : 'none';
        });
        var titleEl = document.getElementById('exchange-header-title');
        if (titleEl) titleEl.textContent = MODULE_TITLES[module];

        // jumper.xyz (and swap.cow.fi on Linux/macOS) are native views over
        // their box; they leave with their tab.
        if (module !== 'jumper' && window.CoinmanJumper) window.CoinmanJumper.hide();
        if (module !== 'cowswap' && window.CoinmanCowView) window.CoinmanCowView.hide();

        ensureBundleLoaded().then(function () {
            if (module === 'bestrate') mountBestRateIfNeeded();
            else if (module === 'approvals') mountApprovalsIfNeeded();
            else if (module === 'cowswap') mountCowSwapIfNeeded();
            else if (module === 'jumper') showJumper();
            else mountLiFiIfNeeded();
        }).catch(function (err) {
            console.error('[Exchange] Failed to mount ' + module + ':', err);
        });
    }

    /**
     * Opens the CoW Swap tab on a pair (Best Rate routes):
     * { chainId, sell, buy, sellAmount } with token addresses.
     */
    function openCowSwap(trade) {
        pendingCowTrade = trade || null;
        if (trade) appliedCowVersion = bestRateVersion;
        selectExchangeModule('cowswap');
    }

    function showJumper() {
        var container = document.getElementById('exchange-jumper-container');
        if (!container || !window.CoinmanJumper) return;
        var url = pendingJumperUrl;
        pendingJumperUrl = null;
        window.CoinmanJumper.show(container, url || undefined).catch(function (err) {
            if (url && !pendingJumperUrl) pendingJumperUrl = url;
            console.error('[Exchange] Failed to show Jumper:', err);
        });
    }

    /** Opens the Jumper Exchange tab, at a jumper.xyz address if given (Best Rate links). */
    function openJumper(url) {
        pendingJumperUrl = url || null;
        if (url) appliedJumperVersion = bestRateVersion;
        selectExchangeModule('jumper');
    }

    function mountBestRateIfNeeded() {
        var container = document.getElementById('exchange-bestrate-container');
        if (!container || bestRateInstance) return;

        try {
            if (window.CoinmanExchangeBestRate && typeof window.CoinmanExchangeBestRate.mount === 'function') {
                bestRateInstance = window.CoinmanExchangeBestRate.mount({
                    container: container,
                    initialSettings: exchangeSettings || {},
                    onSettingsChange: function (updated) {
                        exchangeSettings = Object.assign({}, exchangeSettings || {}, updated);
                        saveExchangeSettings(exchangeSettings);
                    },
                });
            } else {
                console.warn('[Exchange] CoinmanExchangeBestRate.mount is not available');
            }
        } catch (err) {
            console.error('[Exchange] Error mounting Best Rate:', err);
        }
    }

    function mountApprovalsIfNeeded() {
        var container = document.getElementById('exchange-approvals-container');
        if (!container || approvalsInstance) return;

        try {
            if (window.CoinmanApprovals && typeof window.CoinmanApprovals.mount === 'function') {
                approvalsInstance = window.CoinmanApprovals.mount({
                    container: container,
                    initialSettings: exchangeSettings || {},
                    onSettingsChange: function (updated) {
                        exchangeSettings = Object.assign({}, exchangeSettings || {}, updated);
                        saveExchangeSettings(exchangeSettings);
                    },
                });
            } else {
                console.warn('[Exchange] CoinmanApprovals.mount is not available');
            }
        } catch (err) {
            console.error('[Exchange] Error mounting Approvals:', err);
        }
    }

    function mountLiFiIfNeeded() {
        var lifiContainer = document.getElementById('exchange-lifi-container');
        if (!lifiContainer) return;

        if (lifiInstance) {
            return;
        }

        try {
            if (window.CoinmanExchangeLiFi && typeof window.CoinmanExchangeLiFi.mount === 'function') {
                lifiInstance = window.CoinmanExchangeLiFi.mount({
                    container: lifiContainer,
                    initialSettings: exchangeSettings || {},
                    onSettingsChange: function (updated) {
                        exchangeSettings = Object.assign({}, exchangeSettings || {}, updated);
                        saveExchangeSettings(exchangeSettings);
                    },
                    onWalletConnect: function (wallet) {
                        exchangeSettings = Object.assign({}, exchangeSettings || {}, {
                            connectedWallet: wallet,
                        });
                        saveExchangeSettings(exchangeSettings);
                    },
                    onWalletDisconnect: function () {
                        if (exchangeSettings) {
                            delete exchangeSettings.connectedWallet;
                            saveExchangeSettings(exchangeSettings);
                        }
                    },
                });
            } else {
                console.warn('[Exchange] CoinmanExchangeLiFi.mount is not available');
            }
        } catch (err) {
            console.error('[Exchange] Error mounting LiFi:', err);
        }
    }

    /**
     * Linux and macOS: WebKit refuses the CoW widget's iframe (swap.cow.fi only
     * allows web origins as its parent, not tauri://localhost), so swap.cow.fi
     * opens in a native view over the tab instead, as Jumper does.
     */
    function useCowView() {
        return !!(window.CoinmanCowView && window.CoinmanCowView.needed());
    }

    async function mountCowSwapIfNeeded() {
        var cowswapContainer = document.getElementById('exchange-cowswap-container');
        if (!cowswapContainer) return;

        if (useCowView()) {
            var cowTrade = pendingCowTrade;
            pendingCowTrade = null;
            var url = window.CoinmanCowView.url(cowTrade || undefined);
            window.CoinmanCowView.show(cowswapContainer, url).catch(function (err) {
                if (cowTrade && !pendingCowTrade) pendingCowTrade = cowTrade;
                console.error('[Exchange] Failed to show CoW Swap:', err);
            });
            return;
        }

        if (cowswapInstance) {
            var nextTrade = pendingCowTrade;
            pendingCowTrade = null;
            if (nextTrade && typeof cowswapInstance.setTrade === 'function') {
                cowswapInstance.setTrade(nextTrade);
            }
            return;
        }

        if (cowswapMountPromise) {
            return cowswapMountPromise;
        }

        var initialTrade = pendingCowTrade;
        pendingCowTrade = null;
        cowswapMountPromise = (async function () {
            try {
                if (window.CoinmanExchangeCowSwap && typeof window.CoinmanExchangeCowSwap.mount === 'function') {
                    cowswapInstance = await window.CoinmanExchangeCowSwap.mount({
                        container: cowswapContainer,
                        initialSettings: exchangeSettings || {},
                        trade: initialTrade || undefined,
                        onSettingsChange: function (updated) {
                            exchangeSettings = Object.assign({}, exchangeSettings || {}, updated);
                            saveExchangeSettings(exchangeSettings);
                        },
                    });
                    if (pendingCowTrade && cowswapInstance && typeof cowswapInstance.setTrade === 'function') {
                        var queuedTrade = pendingCowTrade;
                        pendingCowTrade = null;
                        cowswapInstance.setTrade(queuedTrade);
                    }
                } else {
                    console.warn('[Exchange] CoinmanExchangeCowSwap.mount is not available');
                }
            } catch (err) {
                if (initialTrade && !pendingCowTrade) pendingCowTrade = initialTrade;
                console.error('[Exchange] Error mounting CoW Swap:', err);
            } finally {
                cowswapMountPromise = null;
            }
        })();

        return cowswapMountPromise;
    }

    async function loadExchangeSettings() {
        exchangeSettings = await settingsStore.load();
        return exchangeSettings;
    }

    function saveExchangeSettings(settings) {
        if (!settings) return;
        exchangeSettings = settings;
        settingsStore.save(settings);
    }

    async function initExchangeSettings() {
        await loadExchangeSettings();

        if (exchangeSettings && exchangeSettings.lastSelectedModule) {
            activeModule = exchangeSettings.lastSelectedModule;
        }

        markActiveModuleItem();

        ensureBundleLoaded().then(function () {
            setupWalletSubscription();
        }).catch(function (e) {
            console.warn('[Exchange] Preload bundle:', e);
        });
    }

    // Auto-return to portfolio when portfolio-specific modals are opened
    window.addEventListener('DOMContentLoaded', function () {
        var portfolioActions = [
            'openCreatePortfolioModal',
            'openEditPortfolioModal',
            'openAddCoinModal',
            'handleMenuOpenDatabase',
            'handleMenuSaveDbAs',
            'openClearDatabaseModal',
        ];
        portfolioActions.forEach(function (fnName) {
            if (typeof window[fnName] === 'function') {
                var orig = window[fnName];
                window[fnName] = function () {
                    var view = kit.getCurrentView();
                    if (view === 'exchange' || view === 'earn') {
                        kit.switchView('portfolio');
                    }
                    return orig.apply(this, arguments);
                };
            }
        });

        initExchangeSettings();
    });

    return {
        switchView: kit.switchView,
        getCurrentView: kit.getCurrentView,
        getActiveModule: function () { return activeModule; },
        saveExchangeSettings: saveExchangeSettings,
        handleWalletClick: handleWalletClick,
        handleOneKeyUse: handleOneKeyUse,
        handleDashPick: handleDashPick,
        handleOneKeyNetwork: handleOneKeyNetwork,
        openWalletModal: openWalletModal,
        closeWalletModal: closeWalletModal,
        handleAddWallet: handleAddWallet,
        handleSelectWallet: handleSelectWallet,
        handleReconnectWallet: handleReconnectWallet,
        handleRemoveSelectedWallet: handleRemoveSelectedWallet,
        selectExchangeModule: selectExchangeModule,
        updateExchangeViews: updateExchangeViews,
        openJumper: openJumper,
        openCowSwap: openCowSwap,
        setBestRatePair: setBestRatePair,
        ensureBundleLoaded: ensureBundleLoaded,
    };
})();

window.AppExchange = AppExchange;
window.AppNavigation = AppExchange;
