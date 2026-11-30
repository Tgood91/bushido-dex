// Bushido router configuration (Base mainnet).
// The Bushido router is the single on-chain entry point: it holds the allowlist of
// aggregators, charges the virtue-discounted protocol fee, and enforces minAmountOut.

export const CHAIN_ID = 8453;
export const RPC_URL = (import.meta.env?.VITE_BASE_RPC_URL as string | undefined) || 'https://mainnet.base.org';
export const EXPLORER = 'https://basescan.org';

/** BushidoUpgradeableRouter proxy on Base mainnet (owner 0xBA39…b111). */
export const BUSHIDO_ROUTER = '0x7779991a19691653ea8AF57DCF8a5A5e96315844' as const;

export type AggregatorId = '1inch' | 'lifi' | 'openocean' | '0x';

/** Aggregators the interface knows how to quote. Execution is only offered when the
 *  Bushido router reports `isRouterApproved(address) == true` on-chain. */
export const AGGREGATORS: Record<AggregatorId, { name: string; address: `0x${string}`; detail: string }> = {
  '1inch': { name: '1inch v6', address: '0x111111125421cA6dc452d289314280a0f8842A65', detail: 'Pathfinder routing' },
  lifi: { name: 'LI.FI Diamond', address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', detail: 'Meta-aggregator' },
  openocean: { name: 'OpenOcean V2', address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', detail: 'Multi-DEX fallback' },
  '0x': { name: '0x v1 (legacy)', address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF', detail: 'Deprecated API' },
};

export type Token = {
  symbol: string;
  name: string;
  address: `0x${string}`;
  decimals: number;
  icon: string;
  price: number;
  /** Native ETH is wrapped to WETH before routing (the Base router is ERC-20 only). */
  native?: boolean;
};

export const WETH = '0x4200000000000000000000000000000000000006' as const;

export const TOKENS: Token[] = [
  { symbol: 'USDC', name: 'USD Coin', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, icon: '◉', price: 1 },
  { symbol: 'ETH', name: 'Ether (auto-wrapped)', address: WETH, decimals: 18, icon: '◆', price: 3451.32, native: true },
  { symbol: 'WETH', name: 'Wrapped Ether', address: WETH, decimals: 18, icon: '◇', price: 3451.32 },
  { symbol: 'AERO', name: 'Aerodrome', address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', decimals: 18, icon: '✦', price: 1.23 },
  { symbol: 'VIRTUAL', name: 'Virtual Protocol', address: '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', decimals: 18, icon: '◒', price: 2.18 },
];

export const ROUTER_ABI = [
  {
    type: 'function', name: 'executeExternalSwap', stateMutability: 'nonpayable',
    inputs: [
      { name: 'targetRouter', type: 'address' }, { name: 'tokenIn', type: 'address' },
      { name: 'tokenOut', type: 'address' }, { name: 'amountIn', type: 'uint256' },
      { name: 'minAmountOut', type: 'uint256' }, { name: 'recipient', type: 'address' },
      { name: 'deadline', type: 'uint256' }, { name: 'swapCalldata', type: 'bytes' },
    ],
    outputs: [{ name: 'amountOut', type: 'uint256' }],
  },
  { type: 'function', name: 'isRouterApproved', stateMutability: 'view', inputs: [{ name: 'router', type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'baseFeeBps', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'virtueRegistry', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'treasury', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  {
    type: 'event', name: 'ExternalSwapExecuted',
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
  { type: 'error', name: 'Expired', inputs: [] },
  { type: 'error', name: 'EnforcedPause', inputs: [] },
] as const;

export const ERC20_ABI = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'allowance', stateMutability: 'view', inputs: [{ name: 'o', type: 'address' }, { name: 's', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 's', type: 'address' }, { name: 'v', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'deposit', stateMutability: 'payable', inputs: [], outputs: [] },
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
