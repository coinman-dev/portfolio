# Best Rate

**Exchange → Best Rate** asks 27 exchange and bridge services at once and
shows their offers side by side, best first.

![Best Rate](../images/en/best-rate.png)

Services: LI.FI, Bungee/Socket, Relay, KyberSwap, CoW Protocol, deBridge,
NEAR Intents, Maya Protocol, THORChain, Chainflip, SunSwap, Haystack, Across,
SushiSwap, Velora, Jupiter, Cetus, Mayan, Layerswap, Rhino.fi, AVNU, Fibrous, Ekubo, STON.fi,
swap.coffee, DeDust and Tenet (USDT0), plus a LlamaSwap link for swaps within
one EVM network.

Networks and coins: EVM networks, Solana, Tron, Sui, Starknet, TON, Cardano,
Aptos, Stellar, Cosmos Hub (ATOM) and Algorand, and native BTC, DASH, ZEC, LTC, DOGE, BCH
and XRP.

The **RU / EN** switch at the top changes the module's language.

## Getting quotes

1. **You send** — choose the coin and the network, and type the amount.
2. **You receive** — choose the coin and the network you want to get.
   The **⇅** button swaps the two.
3. Quotes appear on the right and refresh every few seconds; **Refresh**
   asks again at once.

Without a connected wallet the quotes use a stand-in address — prices are
real, but to swap you need a wallet (or, for coins sent by hand, a receiving
address).

**Send to another address** — the coins are sent to an address you type
instead of your wallet, on any network. Swaps within TON and Starknet are paid
to the signing account only. On a service's own site enter the receiver again.

**GRAM and TON.** The coin of the TON network was called Toncoin (TON) until
June 2026; now it is Gram (GRAM), and the network is still TON. A search for
"ton" or "gram" finds it. Swaps within TON go through STON.fi, swap.coffee and
DeDust; to and from other networks through STON.fi, Relay and, for USDT,
Rhino.fi. TONCOIN on Ethereum and BNB Chain is a wrapped token with a
price of its own — for the coin itself choose the **TON** network.

**USDT between networks.** Tenet (called USDT0 until December 2026) is Tether's
own network: USDT goes from Ethereum or Arbitrum to TON, Tron, Celo or each
other through Tether's pools, for 0.03% and a delivery fee in the source coin.
It is signed from your EVM wallet; TON takes about 4 minutes from Ethereum. A
pool pays out only what it holds, so the limit changes. Send to your own wallet:
exchanges on TON need a memo, and a swap cannot add one.

**Large amounts.** When no service takes the whole amount, Best Rate looks for a
smaller one that has a route and offers to set it. For USDT from Ethereum or
Arbitrum to a coin on TON it also offers **In two steps**: first USDT to TON
through Tenet, signed in your EVM wallet, then the coin inside TON, signed in
OneKey. The card shows the total loss and, when the second step moves the price,
what it gives in parts. The TON account needs about 2 GRAM for gas and must have
sent something before. Between the steps you hold USDT on TON; the second step
waits above the routes until you make it or put it away.

**The wallet button** at the top picks the addresses to use: WalletConnect
wallets, OneKey networks, Dash Core addresses, and **My addresses** — your
saved Litecoin, Dogecoin, Bitcoin Cash and XRP addresses. To save one, type it
in the address field and click **Save to My addresses**.

## Reading a route

Each route card shows:

- the amount you receive and its value in dollars;
- the service and the way it goes (for example "Maya Protocol · stream via
  Maya Protocol pools, 3 sub-swaps");
- **Net** — the amount received minus gas and the fees paid on top; the red
  number beside it is how much less that is than what you give, in dollars
  (point at it for the percent and the distance to the best route);
- **Service fee**, **Gas** and **Time**;
- labels: **Recommended**, **Most received**, **0% fee**, **Estimate · site
  only** and others; **Thin liquidity** warns that the pool is small for this
  amount and names the pool and the swap's share of it; **Loses N%** appears
  when more than 3% of the value is lost;
- **Details** — the full breakdown.

When routes are within 0.1% of each other, the more reliable service is
recommended.

The routes are grouped:

- **Swap here** — the route is signed from your wallet in CoinMan, after the
  contract is checked and the transaction simulated. Button **Swap**. Swaps
  within Starknet (AVNU, Fibrous), within Tron (SunSwap), within
  Algorand (Haystack) and from TON
  (swap.coffee, DeDust, Relay) are signed in OneKey — see [Wallets → OneKey](08-wallets.md#onekey).
- **Send from your own wallet** — for coins without a wallet connection (BTC,
  DASH, ZEC, LTC, DOGE, BCH, XRP, ADA, APT, XLM, ATOM) and for NEAR Intents and
  Chainflip: you send them to the address shown, with the memo when there is
  one. Button **Deposit** — see below.
- **On the service's site** — the service opens with the pair filled in: in
  its tab in CoinMan (CoW Swap, Jumper — marked →) or on its website in the
  browser (marked ↗).
- **No route from N services** — click it to see which services have nothing
  for this pair and why.

![DASH → ETH via Maya Protocol](../images/en/best-rate-dash.png)

## Swapping in the app

**Swap** prepares the transaction, checks it (the contract, the recipient,
the tokens and the amounts against the quote) and simulates it, then sends it
to your wallet for signing. If an approval is needed, the program asks for
exactly the amount being swapped, not an unlimited one. Confirm in the wallet.

A swap from TON is also run for trial from your account before you sign. If the
service's best route would not go through, CoinMan builds one through the pair's
own pools and says so. A few tenths of a GRAM go along for gas; most of it comes
back.

A swap within Tron (SunSwap) takes one signature when you sell TRX. When you sell
a token it takes three, one after another: two permissions for exactly the
amount, then the swap itself, quoted and dry-run again right before its
signature. If the price has become worse meanwhile, CoinMan asks you again. Keep
some TRX for the network fee: about 1.5 TRX for TRX, up to about 17 TRX for a
token on an account without energy. The coins come to the signing account only.

A swap within Algorand (Haystack Router) takes one signature: the payment to the
router, in a group of transactions that goes through whole or not at all. The
router keeps 0.10%. A token new to the account is added in the same signature,
and 0.1 ALGO stays locked for it. ALGO is swapped within Algorand only: no
service here takes it to other networks.

Maya Protocol and THORChain swaps from ETH, Arbitrum, Base, Avalanche and BSC
are also signed here; they are refused while the source or the payout network
is halted.

## Deposits from BTC, DASH and other coins

For coins that cannot be connected as a wallet, **Deposit** opens a deposit
panel. Type the **receiving address** first — without it the button stays
inactive.

The panel takes a fresh quote, checks the network's vault and the memo and
shows:

- the vault address, the amount and the memo;
- commands for the Core wallet's console;
- text for Electrum's "Pay to" field (Electrum, Electrum-LTC, Dash Electrum).
  Electrum for Bitcoin counts in mBTC at first: choose BTC as its base unit
  before pasting.

Important:

- If the swap fails, the coins are refunded to the address of the **first
  input** of your transaction. On the Coins tab of Electrum, choose the
  address you pay from.
- Multisig inputs are refused by Maya and THORChain.

After sending, type the transaction id (txid) and click **I sent it — follow
the swap**: the deposit is added to History and followed there.

### NEAR Intents

**Deposit** on a NEAR Intents route asks for a refund address, then gives an
address for this swap. It works for every coin NEAR Intents swaps and is the way
to swap ADA, APT and XLM. Without a key the service keeps 0.25%.

- **Stellar**: send with the memo shown, of type **text** — without it the
  deposit is lost. To receive USDC on Stellar, add USDC in your wallet first;
  a new account needs at least 1 XLM. CoinMan checks both before it gives an
  address. Exchange accounts are not accepted.
- **Cardano**: only addresses that start with `addr1`.
- Send within half an hour. The address stays open longer, so that the deposit
  has time to be confirmed: six hours for Bitcoin, Litecoin, Dogecoin and the
  like, an hour for others. Coins confirmed after it closes may be lost.

**ATOM** goes through THORChain: put the memo in the memo field of your Cosmos
wallet exactly as shown.

### Chainflip

Chainflip swaps BTC, SOL, TRX, USDT on Tron and a few coins of Ethereum,
Arbitrum and BNB Chain. The quote takes 0.15%: 0.10% of the network and 0.05% of
the broker that opens the deposit address.

1. Click **Deposit**, check the refund address and choose how far the price may
   fall before the coins are returned.
2. Click **Get the deposit address**. It is shown only after the Chainflip
   network itself confirms the address, the receiver, the refund address and the
   minimum price (usually half a minute). If anything differs, CoinMan refuses
   and shows nothing to send to.
3. Send exactly the amount shown, once, within the time shown, with a normal
   network fee: coins confirmed after the address closes are lost. No memo is
   needed.
4. Click **I sent it — follow the swap**.

Large amounts also get a route **in parts**: a few minutes longer, usually a
slightly better price.

### Sending from Dash Core

If Dash Core is connected ([Wallets → Dash Core](08-wallets.md#dash-core)),
the DASH deposit panel offers **Send from Dash Core**. CoinMan builds the
transaction (the vault, the memo and the change back to the same address;
masternode collateral is never spent), shows it, checks it before and after
signing and sends it only after you confirm.

## Private swap

**Private swap** under the addresses keeps only routes that hide which deposit
paid for which payout. There are two: through Zcash and NEAR Confidential Intents.

### Through Zcash

No key is needed. You need a Zcash wallet of your own that shows a shielded
address (it starts with `u1`) and can send from its shielded balance.

1. Choose the coins and the amount. The same coin can be on both sides: that
   moves it to a fresh address. The **Private through Zcash** card shows the
   loss of both swaps together, usually 1–1.5%.
2. **Two steps** → paste the `u1` address → **Start with step 1**. Send the
   coins to the address shown and press **I sent it — follow the swap**. The ZEC
   arrive on your shielded address.
3. Wait a day or longer. The second step stays above the routes, also after a
   restart.
4. **Step 2** → the amount (a part is fine), a **fresh** address for the coins
   and a `u1` address for a refund, better not the one of step 1. Send the ZEC
   from the shielded balance.

- What is hidden is that the swaps belong together. Each one by itself is seen:
  its amount, addresses and time. Close amounts, a short pause or an address you
  have used before give the link away.
- During the pause only you hold the coins. For the minutes of each swap they are
  with NEAR Intents, and a delay there cannot be ruled out.
- NEAR Intents can tie the swaps together by the same `u1` address and by your IP
  address; Tor helps against the latter. Your API key is not sent with them.
- The price of ZEC can move during the pause.
- `data/exchange-history.json` keeps both swaps and the link between them.

### NEAR Confidential

- It needs a NEAR Intents API key: get one at partners.near-intents.org and
  paste it in the settings (**⚙**).
- Hidden: the link between your deposit and the payout. Still public: the
  deposit, the payout, its amount and the receiving address. Similar amounts
  and times can still give the link away, so receive to a new address.
- **Deposit** opens a panel. Type a refund address of your own wallet and
  click **Get the deposit address**, then send exactly the amount shown,
  before the time runs out and with the memo if there is one. The address is
  for one swap: do not send to it twice.
- A payout to the address you send from is refused: it would hide nothing.

## History

**History** lists the swaps signed in CoinMan and the deposits you follow,
with their status and links to the explorers. It is stored on your computer
in `data/exchange-history.json`. Once a swap is sent you can close its window:
the history goes on following it, also after a restart.

While a swap is on its way the amount to receive is the quote's, marked "≈".
Once it ends, CoinMan asks the service or the chain what really came and shows
the exact amount, the payout's transaction, the network fee and, for a refund,
what was returned. What nobody tells stays empty: nodes no longer remember the
balance for old swaps into a chain's own coin (ETH, BNB). GRAM received within
TON is counted less the gas.

**Export** at the top of the window saves the whole history to a file:

- **Excel (.xlsx)** — a table with dates, numbers, a filter and links to the
  transactions.
- **CSV** — the same without links, for other programs.

The table holds the date and the time it ended, status, service, networks, coins,
the amounts sent, received and expected, their value in dollars by the quote, the
rate, the network fee, addresses, every TX, the deposit address and the coins'
contracts. The dollar value is there for swaps made since this version. The file
contains your addresses: be careful whom you give it to.

![Swap history](../images/en/best-rate-history.png)

## Settings

The **⚙** button opens the settings:

![Best Rate settings](../images/en/best-rate-settings.png)

- **Slippage** — how far the price may move before the swap is cancelled:
  0.1%, 0.25%, 0.5% or 1%.
- **Max service fee** — routes with a higher service fee are moved to a
  separate list, **Over your N% fee limit**, below the others.
- **The list of services** with their fees — untick a service to stop asking
  it.
- **NEAR Intents API key** — a key from partners.near-intents.org lowers its
  fee and is required for private swaps.
- **Relay API key** — not required: CoinMan has one built in, but all users
  share its limit of 50 quotes a minute. With your own key the limit is yours
  alone. To get a free one: sign in at
  dashboard.relay.link, open **Apps**, click **Create an App**, name it and copy
  the key from **API keys**. The key is like a password: it stays on your
  computer, do not share it.
- **Chainflip broker API key** — not required: CoinMan has one built in. Your
  own free key from chainflip-broker.io is used instead when you paste it here.

## Also check on their own sites

At the bottom left there are links to services worth checking by hand, for
example Rango and Jumper (LI.FI without the 0.25% fee).
