// Bushido router configuration (Base mainnet).
// The Bushido router is the single on-chain entry point: it holds the allowlist of
// aggregators, charges the virtue-discounted protocol fee, and enforces minAmountOut.

export const CHAIN_ID = 8453;
/** Base RPCs tried in order (viem fallback); VITE_BASE_RPC_URL, if set, goes first. Checked live 2026-11-30. */
export const RPC_URLS: string[] = [
  ...((import.meta.env?.VITE_BASE_RPC_URL as string | undefined) ? [import.meta.env.VITE_BASE_RPC_URL as string] : []),
  'https://mainnet.base.org',
  'https://base-rpc.publicnode.com',
  'https://base.drpc.org',
  'https://base-mainnet.public.blastapi.io',
  'https://base-pokt.nodies.app',
];
export const EXPLORER = 'https://basescan.org';

/** BushidoBaseAggregatorRouter proxy on Base mainnet (owner 0xBA39…b111, 7 aggregators baked in). */
export const BUSHIDO_ROUTER = '0x99977791B2634b669967CeDe05D213fe555b3546' as const;

/** Sentinel the router uses for native ETH. */
export const NATIVE = '0x0000000000000000000000000000000000000000' as const;

export type AggregatorId = 'lifi' | 'kyberswap' | 'velora' | 'odos' | 'openocean' | '1inch' | '0x';

/** Aggregators baked into BushidoBaseAggregatorRouter. Execution is only offered when the
 *  router reports `isRouterApproved(address) == true` on-chain. */
export const AGGREGATORS: Record<AggregatorId, { name: string; address: `0x${string}` }> = {
  lifi: { name: 'LI.FI', address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  kyberswap: { name: 'KyberSwap', address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5' },
  velora: { name: 'Velora (ParaSwap)', address: '0x6A000F20005980200259B80c5102003040001068' },
  odos: { name: 'Odos', address: '0x19cEeAd7105607Cd444F5ad10dd51356436095a1' },
  openocean: { name: 'OpenOcean', address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64' },
  '1inch': { name: '1inch', address: '0x111111125421cA6dc452d289314280a0f8842A65' },
  '0x': { name: '0x', address: '0x0000000000001fF3684f28c67538d4D072C22734' },
};

export type Token = {
  symbol: string;
  name: string;
  address: `0x${string}`;
  decimals: number;
  icon: string;
  native?: boolean;
};

export const WETH = '0x4200000000000000000000000000000000000006' as const;

export const TOKENS: Token[] = [
  { symbol: 'ETH', name: 'Ether', address: NATIVE, decimals: 18, icon: '◆', native: true },
  { symbol: 'USDC', name: 'USD Coin', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, icon: '◉' },
  { symbol: 'WETH', name: 'Wrapped Ether', address: WETH, decimals: 18, icon: '◇' },
  { symbol: 'AERO', name: 'Aerodrome', address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', decimals: 18, icon: '✦' },
  { symbol: 'VIRTUAL', name: 'Virtuals Protocol', address: '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', decimals: 18, icon: '◒' },
];

const SWAP_INPUTS = [
  { name: 'targetRouter', type: 'address' }, { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' }, { name: 'amountIn', type: 'uint256' },
  { name: 'minAmountOut', type: 'uint256' }, { name: 'recipient', type: 'address' },
  { name: 'deadline', type: 'uint256' }, { name: 'swapCalldata', type: 'bytes' },
] as const;

export const ROUTER_ABI = [
  { type: 'function', name: 'executeSwap', stateMutability: 'payable', inputs: SWAP_INPUTS, outputs: [{ name: 'amountOut', type: 'uint256' }] },
  { type: 'function', name: 'isRouterApproved', stateMutability: 'view', inputs: [{ name: 'router', type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'effectiveFeeBps', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'treasury', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  {
    type: 'event', name: 'AggregatorSwapExecuted',
    inputs: [
      { name: 'user', type: 'address', indexed: true }, { name: 'router', type: 'address', indexed: true },
      { name: 'tokenIn', type: 'address', indexed: true }, { name: 'tokenOut', type: 'address', indexed: false },
      { name: 'amountInNet', type: 'uint256', indexed: false }, { name: 'amountOut', type: 'uint256', indexed: false },
      { name: 'feePaid', type: 'uint256', indexed: false },
    ],
  },
  { type: 'error', name: 'RouterNotApproved', inputs: [{ name: 'router', type: 'address' }] },
  { type: 'error', name: 'InsufficientOutputAmount', inputs: [{ name: 'received', type: 'uint256' }, { name: 'minRequired', type: 'uint256' }] },
  { type: 'error', name: 'ExternalSwapFailed', inputs: [{ name: 'returnData', type: 'bytes' }] },
  { type: 'error', name: 'InvalidMsgValue', inputs: [] },
  { type: 'error', name: 'Expired', inputs: [] },
  { type: 'error', name: 'EnforcedPause', inputs: [] },
] as const;

export const ERC20_ABI = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'allowance', stateMutability: 'view', inputs: [{ name: 'o', type: 'address' }, { name: 's', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 's', type: 'address' }, { name: 'v', type: 'uint256' }], outputs: [{ type: 'bool' }] },
] as const;

export type Quote = {
  routerId: AggregatorId;
  routerName: string;
  aggregator: `0x${string}`;
  expectedOutput: string; // base units of tokenOut
  minOutput: string; // base units of tokenOut
  calldata: `0x${string}`;
  gasUsd?: number;
  via?: string;
  isBestRate: boolean;
};

export type QuoteResponse = {
  router: `0x${string}`;
  treasury: `0x${string}`;
  paused: boolean;
  feeBps: number;
  feeAmount: string;
  netAmount: string;
  approved: Record<string, boolean>;
  quotes: Quote[];
  errors: Record<string, string>;
};
