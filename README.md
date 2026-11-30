# Bushido DEX

Swap interface for Base mainnet where **every trade executes through the Bushido router**
[`0x7779991a19691653ea8AF57DCF8a5A5e96315844`](https://basescan.org/address/0x7779991a19691653ea8AF57DCF8a5A5e96315844#code).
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

| Aggregator | Approved on router | Quote source | Notes |
|---|---|---|---|
| LI.FI Diamond | ✅ | `li.quest` public API | Works without a key |
| OpenOcean V2 | ✅ | `open-api.openocean.finance` | May be geo/bot-blocked from some hosts |
| 1inch v6 | ✅ | `api.1inch.dev` | Requires `ONEINCH_API_KEY` |
| 0x v1 | ✅ | — | Deprecated API, not quoted |

To add or remove an aggregator, the router owner calls `setRouterApproval(address, bool)`; the interface
picks up the change automatically on the next quote.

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
