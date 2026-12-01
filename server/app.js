// Bushido quote relay.
// Reads the live BushidoBaseAggregatorRouter (allowlist, effective fee, pause) and asks ONLY the
// aggregators the router has approved for a quote whose sender and receiver are the router itself.
// The browser then calls BushidoRouter.executeSwap with the returned calldata.
import express from 'express';
import { createPublicClient, fallback, http, getAddress, isAddress } from 'viem';
import { base } from 'viem/chains';

// Base RPCs tried in order; BASE_RPC_URL, if set, goes first.
const RPC_URLS = [
  ...(process.env.BASE_RPC_URL ? [process.env.BASE_RPC_URL] : []),
  'https://mainnet.base.org',
  'https://base-rpc.publicnode.com',
  'https://base.drpc.org',
  'https://base-mainnet.public.blastapi.io',
  'https://base-pokt.nodies.app',
];
const BUSHIDO_ROUTER = '0x99977791B2634b669967CeDe05D213fe555b3546';
const NATIVE = '0x0000000000000000000000000000000000000000';
const EEEE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const AGGREGATORS = {
  lifi: { name: 'LI.FI', address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  kyberswap: { name: 'KyberSwap', address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5' },
  velora: { name: 'Velora (ParaSwap)', address: '0x6A000F20005980200259B80c5102003040001068' },
  odos: { name: 'Odos', address: '0x19cEeAd7105607Cd444F5ad10dd51356436095a1' },
  openocean: { name: 'OpenOcean', address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64' },
  '1inch': { name: '1inch', address: '0x111111125421cA6dc452d289314280a0f8842A65' },
  '0x': { name: '0x', address: '0x0000000000001fF3684f28c67538d4D072C22734' },
};
const ROUTER_ABI = [
  { type: 'function', name: 'isRouterApproved', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'effectiveFeeBps', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'treasury', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
];
const ERC20_DECIMALS = [{ type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] }];

const client = createPublicClient({ chain: base, transport: fallback(RPC_URLS.map((u) => http(u))) });
const read = (functionName, args = []) => client.readContract({ address: BUSHIDO_ROUTER, abi: ROUTER_ABI, functionName, args });
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
const isNative = (t) => same(t, NATIVE);
const decimalsOf = async (t) => (isNative(t) ? 18 : Number(await client.readContract({ address: t, abi: ERC20_DECIMALS, functionName: 'decimals' })));

async function routerState(user) {
  const [feeBps, treasury, paused] = await Promise.all([read('effectiveFeeBps', [user]), read('treasury'), read('paused')]);
  const approved = {};
  await Promise.all(Object.entries(AGGREGATORS).map(async ([id, a]) => { approved[id] = await read('isRouterApproved', [a.address]); }));
  return { feeBps, treasury, paused, approved };
}

async function http_(url, { method = 'GET', headers = {}, body } = {}) {
  const r = await fetch(url, {
    method, headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 140)}`);
  return JSON.parse(text);
}
const applySlippage = (amount, pct) => (BigInt(amount) * BigInt(Math.round((100 - pct) * 100))) / 10000n;

// Each quoter returns { expectedOutput, minOutput, to, data, value, gasUsd?, via?, spender? } for `net` input.
const QUOTERS = {
  async lifi({ tokenIn, tokenOut, net, slippagePct }) {
    const q = new URLSearchParams({
      fromChain: '8453', toChain: '8453', fromToken: tokenIn, toToken: tokenOut, fromAmount: net.toString(),
      fromAddress: BUSHIDO_ROUTER, toAddress: BUSHIDO_ROUTER, slippage: String(slippagePct / 100), integrator: 'bushido',
    });
    const headers = process.env.LIFI_API_KEY ? { 'x-lifi-api-key': process.env.LIFI_API_KEY } : {};
    const j = await http_(`https://li.quest/v1/quote?${q}`, { headers });
    const gasUsd = (j.estimate?.gasCosts || []).reduce((s, g) => s + Number(g.amountUSD || 0), 0);
    return {
      expectedOutput: j.estimate.toAmount, minOutput: j.estimate.toAmountMin, to: j.transactionRequest.to,
      data: j.transactionRequest.data, value: j.transactionRequest.value, gasUsd, via: j.toolDetails?.name || j.tool,
      spender: isNative(tokenIn) ? undefined : j.estimate.approvalAddress,
    };
  },
  async kyberswap({ tokenIn, tokenOut, net, slippagePct }) {
    const base_ = 'https://aggregator-api.kyberswap.com/base/api/v1';
    const h = { 'x-client-id': 'bushido-dex' };
    const ti = isNative(tokenIn) ? EEEE : tokenIn, to = isNative(tokenOut) ? EEEE : tokenOut;
    const r = await http_(`${base_}/routes?${new URLSearchParams({ tokenIn: ti, tokenOut: to, amountIn: net.toString() })}`, { headers: h });
    if (r.code !== 0) throw new Error(r.message || `code ${r.code}`);
    const b = await http_(`${base_}/route/build`, {
      method: 'POST', headers: h,
      body: { routeSummary: r.data.routeSummary, sender: BUSHIDO_ROUTER, recipient: BUSHIDO_ROUTER, slippageTolerance: Math.round(slippagePct * 100), source: 'bushido-dex' },
    });
    if (b.code !== 0) throw new Error(b.message || `code ${b.code}`);
    return {
      expectedOutput: b.data.amountOut, minOutput: applySlippage(b.data.amountOut, slippagePct).toString(),
      to: b.data.routerAddress, data: b.data.data, value: b.data.transactionValue ?? (isNative(tokenIn) ? net.toString() : '0'),
      gasUsd: Number(b.data.gasUsd || 0) || undefined, via: 'KyberSwap',
    };
  },
  async velora({ tokenIn, tokenOut, net, slippagePct }) {
    const [di, dout] = await Promise.all([decimalsOf(tokenIn), decimalsOf(tokenOut)]);
    const ti = isNative(tokenIn) ? EEEE : tokenIn, to = isNative(tokenOut) ? EEEE : tokenOut;
    const p = await http_(`https://api.paraswap.io/prices?${new URLSearchParams({
      srcToken: ti, destToken: to, amount: net.toString(), srcDecimals: String(di), destDecimals: String(dout),
      side: 'SELL', network: '8453', userAddress: BUSHIDO_ROUTER, version: '6.2', partner: 'bushido',
    })}`);
    const pr = p.priceRoute;
    const tx = await http_('https://api.paraswap.io/transactions/8453?ignoreChecks=true', {
      method: 'POST',
      body: {
        srcToken: ti, destToken: to, srcAmount: pr.srcAmount, slippage: Math.round(slippagePct * 100), priceRoute: pr,
        userAddress: BUSHIDO_ROUTER, receiver: BUSHIDO_ROUTER, srcDecimals: di, destDecimals: dout, partner: 'bushido',
      },
    });
    return {
      expectedOutput: pr.destAmount, minOutput: applySlippage(pr.destAmount, slippagePct).toString(), to: tx.to,
      data: tx.data, value: tx.value, gasUsd: Number(pr.gasCostUSD || 0) || undefined, via: 'Velora',
      spender: isNative(tokenIn) ? undefined : pr.tokenTransferProxy,
    };
  },
  async odos({ tokenIn, tokenOut, net, slippagePct }) {
    const q = await http_('https://api.odos.xyz/sor/quote/v2', {
      method: 'POST',
      body: {
        chainId: 8453, inputTokens: [{ tokenAddress: tokenIn, amount: net.toString() }],
        outputTokens: [{ tokenAddress: tokenOut, proportion: 1 }], userAddr: BUSHIDO_ROUTER, slippageLimitPercent: slippagePct,
        disableRFQs: true, compact: true,
      },
    });
    const a = await http_('https://api.odos.xyz/sor/assemble', { method: 'POST', body: { userAddr: BUSHIDO_ROUTER, pathId: q.pathId, simulate: false } });
    const out = a.outputTokens?.[0]?.amount || q.outAmounts[0];
    return {
      expectedOutput: out, minOutput: applySlippage(out, slippagePct).toString(), to: a.transaction.to,
      data: a.transaction.data, value: a.transaction.value, gasUsd: Number(q.gasEstimateValue || 0) || undefined, via: 'Odos',
    };
  },
  async openocean({ tokenIn, tokenOut, net, slippagePct }) {
    const gasPrice = await client.getGasPrice();
    const ti = isNative(tokenIn) ? EEEE : tokenIn, to = isNative(tokenOut) ? EEEE : tokenOut;
    const j = await http_(`https://open-api.openocean.finance/v4/8453/swap?${new URLSearchParams({
      inTokenAddress: ti, outTokenAddress: to, amountDecimals: net.toString(), gasPriceDecimals: gasPrice.toString(),
      slippage: String(slippagePct), account: BUSHIDO_ROUTER,
    })}`);
    if (j.code !== 200) throw new Error(j.error || j.message || `code ${j.code}`);
    const d = j.data;
    return { expectedOutput: d.outAmount, minOutput: d.minOutAmount, to: d.to, data: d.data, value: d.value, via: 'OpenOcean' };
  },
  async '1inch'({ tokenIn, tokenOut, net, slippagePct }) {
    if (!process.env.ONEINCH_API_KEY) throw new Error('ONEINCH_API_KEY not set on the server');
    const ti = isNative(tokenIn) ? EEEE : tokenIn, to = isNative(tokenOut) ? EEEE : tokenOut;
    const j = await http_(`https://api.1inch.dev/swap/v6.0/8453/swap?${new URLSearchParams({
      src: ti, dst: to, amount: net.toString(), from: BUSHIDO_ROUTER, origin: BUSHIDO_ROUTER,
      receiver: BUSHIDO_ROUTER, slippage: String(slippagePct), disableEstimate: 'true',
    })}`, { headers: { Authorization: `Bearer ${process.env.ONEINCH_API_KEY}` } });
    return { expectedOutput: j.dstAmount, minOutput: applySlippage(j.dstAmount, slippagePct).toString(), to: j.tx.to, data: j.tx.data, value: j.tx.value, via: '1inch' };
  },
  async '0x'({ tokenIn, tokenOut, net, slippagePct }) {
    if (!process.env.ZEROX_API_KEY) throw new Error('ZEROX_API_KEY not set on the server');
    const ti = isNative(tokenIn) ? EEEE : tokenIn, to = isNative(tokenOut) ? EEEE : tokenOut;
    const j = await http_(`https://api.0x.org/swap/allowance-holder/quote?${new URLSearchParams({
      chainId: '8453', sellToken: ti, buyToken: to, sellAmount: net.toString(), taker: BUSHIDO_ROUTER,
      slippageBps: String(Math.round(slippagePct * 100)),
    })}`, { headers: { '0x-api-key': process.env.ZEROX_API_KEY, '0x-version': 'v2' } });
    return {
      expectedOutput: j.buyAmount, minOutput: j.minBuyAmount, to: j.transaction.to, data: j.transaction.data,
      value: j.transaction.value, via: '0x', spender: isNative(tokenIn) ? undefined : j.issues?.allowance?.spender || j.transaction.to,
    };
  },
};

const app = express();
app.use(express.json());

app.get('/api/health', (_req, res) => res.json({ status: 'ok', network: 'Base', chainId: 8453, router: BUSHIDO_ROUTER }));

app.post('/api/router/quotes', async (req, res) => {
  try {
    const { tokenIn, tokenOut, amountIn, user, slippagePct } = req.body || {};
    if (!isAddress(tokenIn || '', { strict: false }) || !isAddress(tokenOut || '', { strict: false }) || !/^\d+$/.test(String(amountIn || ''))) {
      return res.status(400).json({ error: 'tokenIn, tokenOut (addresses) and amountIn (base units) are required' });
    }
    if (same(tokenIn, tokenOut)) return res.status(400).json({ error: 'tokenIn and tokenOut must differ' });
    if (isNative(tokenOut)) return res.status(400).json({ error: 'Native ETH output is not enabled yet; choose WETH' });
    const amount = BigInt(amountIn);
    if (amount === 0n) return res.status(400).json({ error: 'amountIn must be > 0' });
    const slip = Math.min(Math.max(Number(slippagePct) || 0.5, 0.05), 5);
    const who = isAddress(user || '', { strict: false }) ? getAddress(user) : NATIVE;

    const st = await routerState(who);
    // Mirrors BushidoBaseAggregatorRouter._executeSwap: fee = amountIn * effectiveFeeBps / 10_000.
    const fee = (amount * st.feeBps) / 10000n;
    const net = amount - fee;
    const args = { tokenIn: getAddress(tokenIn), tokenOut: getAddress(tokenOut), net, slippagePct: slip };

    const quotes = [];
    const errors = {};
    await Promise.all(Object.entries(QUOTERS).map(async ([id, fn]) => {
      if (!st.approved[id]) { errors[id] = 'not approved on the Bushido router'; return; }
      try {
        const q = await fn(args);
        // Safety: the router only approves and calls the allowlisted aggregator itself.
        if (!same(q.to, AGGREGATORS[id].address)) throw new Error(`quote targets ${q.to}, not the approved aggregator`);
        if (q.spender && !same(q.spender, AGGREGATORS[id].address)) throw new Error(`quote needs allowance for ${q.spender}`);
        const value = BigInt(q.value || 0);
        if (isNative(tokenIn) ? value !== net : value !== 0n) throw new Error(`unexpected native value ${value}`);
        if (!q.minOutput || BigInt(q.minOutput) === 0n) throw new Error('quote has no minimum output');
        quotes.push({
          routerId: id, routerName: AGGREGATORS[id].name, aggregator: AGGREGATORS[id].address,
          expectedOutput: String(q.expectedOutput), minOutput: String(q.minOutput), calldata: q.data,
          gasUsd: q.gasUsd, via: q.via, isBestRate: false,
        });
      } catch (e) {
        errors[id] = e instanceof Error ? e.message : String(e);
      }
    }));
    quotes.sort((a, b) => (BigInt(b.expectedOutput) > BigInt(a.expectedOutput) ? 1 : -1));
    if (quotes[0]) quotes[0].isBestRate = true;

    res.json({
      router: BUSHIDO_ROUTER, treasury: st.treasury, paused: st.paused, feeBps: Number(st.feeBps),
      feeAmount: fee.toString(), netAmount: net.toString(), approved: st.approved, quotes, errors,
    });
  } catch (error) {
    console.error('Quote error:', error);
    res.status(500).json({ error: 'Failed to fetch quotes' });
  }
});

export default app;
