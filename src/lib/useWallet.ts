import { useCallback, useEffect, useState } from 'react';
import { connectRabby, getProvider, BASE_CHAIN_ID, getBalance } from './wallet';
import { TOKENS } from './bushido';

export function useWallet() {
  const [address, setAddress] = useState<`0x${string}`>();
  const [chainId, setChainId] = useState<string>();
  const [error, setError] = useState('');
  const [balances, setBalances] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    const p = getProvider();
    if (!p) return;
    const accounts = (await p.request({ method: 'eth_accounts' })) as `0x${string}`[];
    const chain = (await p.request({ method: 'eth_chainId' })) as string;
    setAddress(accounts[0]);
    setChainId(chain);
    if (accounts[0]) {
      const entries = await Promise.all(
        TOKENS.map(async (t) => [t.symbol, await getBalance(accounts[0], t).catch(() => '0')] as const),
      );
      setBalances(Object.fromEntries(entries));
    }
  }, []);

  const connect = useCallback(async () => {
    try {
      setError('');
      const addr = (await connectRabby()) as `0x${string}`;
      setAddress(addr);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Wallet connection failed');
    }
  }, [refresh]);

  useEffect(() => {
    refresh();
    const p = getProvider();
    if (!p?.on) return;
    const onChange = () => refresh();
    p.on('accountsChanged', onChange);
    p.on('chainChanged', onChange);
    return () => {
      p.removeListener?.('accountsChanged', onChange);
      p.removeListener?.('chainChanged', onChange);
    };
  }, [refresh]);

  return {
    address,
    chainId,
    isBase: chainId === BASE_CHAIN_ID,
    error,
    connect,
    disconnect: () => setAddress(undefined),
    balances,
    refreshBalances: refresh,
  };
}
