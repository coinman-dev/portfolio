# End-to-end checks (Electron)

Stand-in pages that load the built bundles from `frontend/` with a fake
Tauri, OneKey or Dash Core, and drive Best Rate and the wallet windows.

    cd scripts/e2e
    npm ci
    ./node_modules/.bin/electron nets-e2e.js     # OneKey networks
    ./node_modules/.bin/electron br-e2e.js       # AVNU swap through OneKey
    ./node_modules/.bin/electron fib-e2e.js      # Fibrous / Ekubo
    ./node_modules/.bin/electron ton-e2e.js      # TON quotes
    ./node_modules/.bin/electron dash-e2e.js     # Dash Core chooser
    ./node_modules/.bin/electron saved-e2e.js    # My addresses
    ./node_modules/.bin/electron btn-e2e.js      # wallet button layout
    ./node_modules/.bin/electron via-e2e.js      # long route descriptions
    ./node_modules/.bin/electron nearcom-e2e.js  # near.com link
    ./node_modules/.bin/electron modal-e2e.js    # OneKey window scrolls

Each prints `=== RESULTS ===` with PASS/FAIL lines; screenshots go to
`shots/` (git-ignored). Build the bundles first (`npm run build` in
`modules/widgets`). Some checks ask live services (LI.FI, Relay, NEAR,
Starknet RPC), so a FAIL can be a service being down; CoinGecko rate limits
show up as console errors.

`app-e2e.js` drives a real CoinMan exe copied to `app/coinman-portfolio.exe`
(never the running one). `../app-cdp/` drives a running test copy over the
DevTools port 9222 (`cdp.mjs`) and its window (`ui.ps1`).
