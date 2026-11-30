// Bushido quote relay.
// Reads the live Bushido router (allowlist, fee, virtue score) and asks ONLY the aggregators the
// router has approved for a quote whose sender and receiver are the Bushido router itself.
// The browser then calls BushidoRouter.executeExternalSwap with the returned calldata.
import express from 'express';
import { createPublicClient, http, getAddress, isAddress } from 'viem';
import { base } from 'viem/chains';

const RPC_URL = process.env.BASE_RPC_URL || 'https://mainnet.base.org';
const BUSHIDO_ROUTER = '0x7779991a19691653ea8AF57DCF8a5A5e96315844';
const AGGREGATORS = {
  '1inch': { name: '1inch v6', address: '0x111111125421cA6dc452d289314280a0f8842A65' },
  lifi: { name: 'LI.FI Diamond', address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  openocean: { name: 'OpenOcean V2', address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64' },
  '0x': { name: '0x v1 (legacy)', address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF' },
};
const ROUTER_ABI = [
  { type: 'function', name: 'isRouterApproved', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'baseFeeBps', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'virtueRegistry', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'treasury', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
];
const REGISTRY_ABI = [
  { type: 'function', name: 'getVirtueScore', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
];
const ZERO = '0x0000000000000000000000000000000000000000';

const client = createPublicClient({ chain: base, transport: http(RPC_URL) });
const read = (functionName, args = []) => client.readContract({ address: BUSHIDO_ROUTER, abi: ROUTER_ABI, functionName, args });
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

/** Mirrors BushidoUpgradeableRouter._calculateVirtueFee exactly. */
async function routerState(user) {
  const [baseFee, registry, treasury, paused] = await Promise.all([read('baseFeeBps'), read('virtueRegistry'), read('treasury'), read('paused')]);
  let effBps = baseFee;
  if (baseFee > 0n && registry !== ZERO && user !== ZERO) {
    const code = await client.getCode({ address: registry });
    if (code && code !== '0x') {
      const score = await client.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'getVirtueScore', args: [user] });
      const discount = score > 100n ? 100n : score;
      effBps = baseFee - (baseFee * discount) / 100n;
    }
  }
  const approved = {};
  await Promise.all(Object.entries(AGGREGATORS).map(async ([id, a]) => { approved[id] = await read('isRouterApproved', [a.address]); }));
  return { effBps, treasury, paused, approved };
}

async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers: { accept: 'application/json', ...headers } });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 160)}`);
  return JSON.parse(text);
}

// Each quoter returns { expectedOutput, minOutput, to, data, value, gasUsd?, via?, spender? }.
const QUOTERS = {
  async lifi({ tokenIn, tokenOut, net, slippagePct }) {
    const q = new URLSearchParams({
      fromChain: '8453', toChain: '8453', fromToken: tokenIn, toToken: tokenOut, fromAmount: net.toString(),
      fromAddress: BUSHIDO_ROUTER, toAddress: BUSHIDO_ROUTER, slippage: String(slippagePct / 100),
    });
    const headers = process.env.LIFI_API_KEY ? { 'x-lifi-api-key': process.env.LIFI_API_KEY } : {};
    const j = await getJson(`https://li.quest/v1/quote?${q}`, headers);
    const gasUsd = (j.estimate?.gasCosts || []).reduce((s, g) => s + Number(g.amountUSD || 0), 0);
    return {
      expectedOutput: j.estimate.toAmount, minOutput: j.estimate.toAmountMin, to: j.transactionRequest.to,
      data: j.transactionRequest.data, value: j.transactionRequest.value, gasUsd, via: j.toolDetails?.name || j.tool,
      spender: j.estimate.approvalAddress,
    };
  },
  async openocean({ tokenIn, tokenOut, net, slippagePct }) {
    const gasPrice = await client.getGasPrice();
    const q = new URLSearchParams({
      inTokenAddress: tokenIn, outTokenAddress: tokenOut, amountDecimals: net.toString(),
      gasPriceDecimals: gasPrice.toString(), slippage: String(slippagePct), account: BUSHIDO_ROUTER,
    });
    const j = await getJson(`https://open-api.openocean.finance/v4/8453/swap?${q}`);
    if (j.code !== 200) throw new Error(j.error || j.message || `code ${j.code}`);
    const d = j.data;
    return { expectedOutput: d.outAmount, minOutput: d.minOutAmount, to: d.to, data: d.data, value: d.value, via: 'OpenOcean' };
  },
  async '1inch'({ tokenIn, tokenOut, net, slippagePct }) {
    if (!process.env.ONEINCH_API_KEY) throw new Error('ONEINCH_API_KEY not set on the server');
    const q = new URLSearchParams({
      src: tokenIn, dst: tokenOut, amount: net.toString(), from: BUSHIDO_ROUTER, origin: BUSHIDO_ROUTER,
      receiver: BUSHIDO_ROUTER, slippage: String(slippagePct), disableEstimate: 'true',
    });
    const j = await getJson(`https://api.1inch.dev/swap/v6.0/8453/swap?${q}`, { Authorization: `Bearer ${process.env.ONEINCH_API_KEY}` });
    const exp = BigInt(j.dstAmount);
    const min = (exp * BigInt(Math.round((100 - slippagePct) * 100))) / 10000n;
    return { expectedOutput: j.dstAmount, minOutput: min.toString(), to: j.tx.to, data: j.tx.data, value: j.tx.value, via: '1inch' };
  },
};

const app = express();
app.use(express.json());

app.get('/api/health', (_req, res) => res.json({ status: 'ok', network: 'Base', chainId: 8453, router: BUSHIDO_ROUTER }));

app.post('/api/router/quotes', async (req, res) => {
  try {
    const { tokenIn, tokenOut, amountIn, user, slippagePct } = req.body || {};
    if (!isAddress(tokenIn || '') || !isAddress(tokenOut || '') || !/^\d+$/.test(String(amountIn || ''))) {
      return res.status(400).json({ error: 'tokenIn, tokenOut (addresses) and amountIn (base units) are required' });
    }
    if (same(tokenIn, tokenOut)) return res.status(400).json({ error: 'tokenIn and tokenOut must differ' });
    const amount = BigInt(amountIn);
    if (amount === 0n) return res.status(400).json({ error: 'amountIn must be > 0' });
    const slip = Math.min(Math.max(Number(slippagePct) || 0.5, 0.05), 5);
    const who = isAddress(user || '') ? getAddress(user) : ZERO;

    const st = await routerState(who);
    const fee = (amount * st.effBps) / 10000n;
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
        if (q.value && BigInt(q.value) !== 0n) throw new Error('quote requires native value; router is ERC-20 only');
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
      router: BUSHIDO_ROUTER, treasury: st.treasury, paused: st.paused, feeBps: Number(st.effBps),
      feeAmount: fee.toString(), netAmount: net.toString(), approved: st.approved, quotes, errors,
    });
  } catch (error) {
    console.error('Quote error:', error);
    res.status(500).json({ error: 'Failed to fetch quotes' });
  }
});

export default app;
