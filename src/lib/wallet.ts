import {
  createPublicClient,
  createWalletClient,
  custom,
  formatUnits,
  http,
  parseEventLogs,
  BaseError,
  ContractFunctionRevertedError,
  type EIP1193Provider,
} from 'viem';
import { base } from 'viem/chains';
import { BUSHIDO_ROUTER, ERC20_ABI, ROUTER_ABI, RPC_URL, WETH, type Token } from './bushido';

declare global {
  interface Window {
    ethereum?: EIP1193Provider & {
      isRabby?: boolean;
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

export const BASE_CHAIN_ID = '0x2105';
const BASE_PARAMS = {
  chainId: BASE_CHAIN_ID,
  chainName: 'Base',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: ['https://mainnet.base.org'],
  blockExplorerUrls: ['https://basescan.org'],
};

export const publicClient = createPublicClient({ chain: base, transport: http(RPC_URL) });

export function getProvider() {
  return window.ethereum;
}

function walletClient() {
  const p = getProvider();
  if (!p) throw new Error('No wallet detected. Install Rabby or another EIP-1193 wallet.');
  return createWalletClient({ chain: base, transport: custom(p) });
}

export async function connectRabby() {
  const provider = getProvider();
  if (!provider) throw new Error('Rabby was not detected. Install Rabby or another EIP-1193 wallet.');
  const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  const chainId = (await provider.request({ method: 'eth_chainId' })) as string;
  if (chainId !== BASE_CHAIN_ID) {
    try {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: BASE_CHAIN_ID }] });
    } catch (error) {
      if ((error as { code?: number }).code === 4902) {
        await provider.request({ method: 'wallet_addEthereumChain', params: [BASE_PARAMS] });
      } else throw error;
    }
  }
  return accounts[0];
}

/** Human-readable balance with the token's real decimals (native ETH for `native` tokens). */
export async function getBalance(owner: `0x${string}`, token: Token): Promise<string> {
  const raw = token.native
    ? await publicClient.getBalance({ address: owner })
    : await publicClient.readContract({ address: token.address, abi: ERC20_ABI, functionName: 'balanceOf', args: [owner] });
  return formatUnits(raw, token.decimals);
}

/** Wraps native ETH into WETH if the user's WETH balance is short of `amount`. */
export async function wrapEthIfNeeded(owner: `0x${string}`, amount: bigint): Promise<`0x${string}` | undefined> {
  const have = await publicClient.readContract({ address: WETH, abi: ERC20_ABI, functionName: 'balanceOf', args: [owner] });
  if (have >= amount) return undefined;
  const hash = await walletClient().writeContract({
    account: owner, address: WETH, abi: ERC20_ABI, functionName: 'deposit', value: amount - have, chain: base,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

/** Approves the Bushido router (never the aggregator) for exactly `amount` if needed. */
export async function ensureRouterAllowance(owner: `0x${string}`, token: `0x${string}`, amount: bigint) {
  const current = await publicClient.readContract({
    address: token, abi: ERC20_ABI, functionName: 'allowance', args: [owner, BUSHIDO_ROUTER],
  });
  if (current >= amount) return undefined;
  const hash = await walletClient().writeContract({
    account: owner, address: token, abi: ERC20_ABI, functionName: 'approve', args: [BUSHIDO_ROUTER, amount], chain: base,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

function explain(e: unknown): string {
  if (e instanceof BaseError) {
    const revert = e.walk((err) => err instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name === 'InsufficientOutputAmount') return 'Price moved beyond your slippage. Refresh the quote and try again.';
      if (name === 'RouterNotApproved') return 'This aggregator is not approved on the Bushido router.';
      if (name === 'Expired') return 'Quote expired. Refresh and try again.';
      if (name === 'EnforcedPause') return 'The Bushido router is paused.';
      if (name === 'ExternalSwapFailed') return 'The aggregator rejected the route (quote likely stale). Refresh and retry.';
      if (name) return `Router reverted: ${name}`;
    }
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : 'Swap failed';
}

export type SwapResult = { hash: `0x${string}`; amountOut: bigint; feePaid: bigint };

/** Simulates, then sends BushidoRouter.executeExternalSwap and decodes the result event. */
export async function swapThroughBushido(p: {
  owner: `0x${string}`;
  aggregator: `0x${string}`;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: bigint;
  minAmountOut: bigint;
  calldata: `0x${string}`;
}): Promise<SwapResult> {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const args = [p.aggregator, p.tokenIn, p.tokenOut, p.amountIn, p.minAmountOut, p.owner, deadline, p.calldata] as const;
  try {
    const { request } = await publicClient.simulateContract({
      account: p.owner, address: BUSHIDO_ROUTER, abi: ROUTER_ABI, functionName: 'executeExternalSwap', args,
    });
    const hash = await walletClient().writeContract(request);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`Swap transaction reverted (${hash})`);
    const [ev] = parseEventLogs({ abi: ROUTER_ABI, logs: receipt.logs, eventName: 'ExternalSwapExecuted' });
    return { hash, amountOut: ev?.args.amountOut ?? 0n, feePaid: ev?.args.feePaid ?? 0n };
  } catch (e) {
    throw new Error(explain(e));
  }
}
