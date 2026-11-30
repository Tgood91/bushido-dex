# Bushido DEX

Swap interface for Base mainnet where **every trade executes through the Bushido router**
[`0x99977791B2634b669967CeDe05D213fe555b3546`](https://basescan.org/address/0x99977791B2634b669967CeDe05D213fe555b3546#code).
The router controls which aggregators may be used (`setRouterApproval`), charges the
virtue-discounted protocol fee, and enforces the user's minimum output on-chain.

> ⚠️ The Bushido contracts are **unaudited**. Use small amounts.

## How a swap works

1. **Quote** – the browser posts `{tokenIn, tokenOut, amountIn, user, slippagePct}` to `/api/router/quotes`.
2. **Router state** – the relay (`server/app.js`) reads the Bushido router on-chain: approved aggregators,
   `baseFeeBps`, treasury, pause state, and the user's score from the virtue registry. It computes the fee
   exactly like the contract and quotes only the **net** amount.
3. **Aggregator quotes** – only aggregators the router has approved are asked, with the Bushido router as
   sender and receiver. A quote is rejected unless it targets the approved aggregator itself, needs no native
   value, and has a minimum output.
4. **Execute** – the wallet approves **the Bushido router** (never the aggregator) for the exact amount, the
   swap is simulated, then `executeExternalSwap(aggregator, tokenIn, tokenOut, amountIn, minOut, user, deadline, calldata)`
   is sent. The router takes the fee, calls the aggregator, checks `minOut`, and pays the user.

Native ETH input is wrapped to WETH first (the Base router is ERC-20 only); output can't be native ETH.

## Aggregators

All 7 are baked into the router and approved on-chain; the relay quotes whichever respond.

| Aggregator | Quote API | Key needed |
|---|---|---|
| Velora (ParaSwap) | api.paraswap.io | no |
| KyberSwap | aggregator-api.kyberswap.com | no |
| LI.FI | li.quest | no (LIFI_API_KEY optional) |
| Odos | api.odos.xyz | no (blocked from some hosts) |
| OpenOcean | open-api.openocean.finance | no (blocked from some hosts) |
| 1inch | api.1inch.dev | ONEINCH_API_KEY |
| 0x (AllowanceHolder) | api.0x.org | ZEROX_API_KEY |

Native ETH can be sold directly (sent as msg.value); ETH output is not enabled yet (use WETH).

## Local setup

```bash
npm install
npm run api   # quote relay on http://localhost:8787
npm run dev   # Vite on http://localhost:5173 (proxies /api to the relay)
```

See `.env.example` for optional keys.

## Deploy (Vercel)

`vercel.json` builds the Vite app and serves `api/index.js` (the same Express app) for `/api/*`.
Set `ONEINCH_API_KEY` / `LIFI_API_KEY` in the Vercel project if you have them.

## Project structure

```
src/lib/bushido.ts   router address, aggregators, tokens (verified addresses + decimals), ABIs
src/lib/wallet.ts    viem wallet helpers: wrap, approve router, simulate + executeExternalSwap
src/lib/router.ts    quote client
server/app.js        quote relay (reads router state, queries approved aggregators)
server/dev.js        local runner for the relay
api/index.js         Vercel serverless entrypoint
contracts/           Bushido V2/V3 DEX Foundry project (unaudited)
```
