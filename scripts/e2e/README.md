# End-to-end checks (Electron)

Stand-in pages that load the built bundles from `frontend/` with a fake
Tauri, OneKey or Dash Core, and drive Best Rate and the wallet windows.

    cd scripts/e2e
    npm ci
    ./node_modules/.bin/electron nets-e2e.js     # OneKey networks
    ./node_modules/.bin/electron br-e2e.js       # AVNU swap through OneKey
    ./node_modules/.bin/electron fib-e2e.js      # Fibrous / Ekubo
    ./node_modules/.bin/electron ton-e2e.js      # TON routes, links, Relay key
    ./node_modules/.bin/electron tonsign-e2e.js  # TON swaps signed in OneKey, tampered answers
    ./node_modules/.bin/electron algosign-e2e.js # Algorand swaps (Haystack) signed in OneKey, tampered groups
    ./node_modules/.bin/electron tronsign-e2e.js # Tron swaps (SunSwap) signed in OneKey, tampered answers
    ./node_modules/.bin/electron tenet-e2e.js    # USDT between networks (Tenet, USDT0)
    ./node_modules/.bin/electron twostep-e2e.js  # large USDT → GRAM in two steps, both wallets
    ./node_modules/.bin/electron dash-e2e.js     # Dash Core chooser
    ./node_modules/.bin/electron saved-e2e.js    # My addresses
    ./node_modules/.bin/electron btn-e2e.js      # wallet button layout
    ./node_modules/.bin/electron via-e2e.js      # long route descriptions
    ./node_modules/.bin/electron nearcom-e2e.js  # near.com link
    ./node_modules/.bin/electron private-e2e.js  # private swap
    ./node_modules/.bin/electron newnets-e2e.js  # Cardano, Aptos, Stellar, Cosmos: live quotes, deposit addresses
    ./node_modules/.bin/electron relay-e2e.js    # Relay's quote/v3 (own and built-in key) and the old one
    ./node_modules/.bin/electron chainflip-e2e.js # Chainflip deposits (CF_LIVE=1 also opens a real address)
    ./node_modules/.bin/electron core-e2e.js     # ranking, prices, receivers, searches that end
    ./node_modules/.bin/electron evmsend-e2e.js  # EVM swaps after signing: silent nodes, cancel, speed-up, revert
    ./node_modules/.bin/electron deposit-e2e.js  # deposits by hand: deadlines, fees, Electrum, history
    ./node_modules/.bin/electron zcash-e2e.js   # private swap through a shielded Zcash address, both steps
    ./node_modules/.bin/electron history-e2e.js  # real finished transfers of every service, Excel and CSV export
    ./node_modules/.bin/electron follow-e2e.js   # outcomes of OneKey swaps in the history, the second of two swaps
    ./node_modules/.bin/electron modal-e2e.js    # every window fits at every size

Each test has a port of its own, so two or three can run at once.

Each prints `=== RESULTS ===` with PASS/FAIL lines; screenshots go to
`shots/` (git-ignored). Build the bundles first (`npm run build` in
`modules/widgets`). Some checks ask live services (LI.FI, Relay, NEAR,
Starknet RPC), so a FAIL can be a service being down; CoinGecko rate limits
show up as console errors.

`app-e2e.js` drives a real CoinMan exe copied to `app/coinman-portfolio.exe`
(never the running one). `../app-cdp/` drives a running test copy over the
DevTools port 9222 (`cdp.mjs`) and its window (`ui.ps1`).
