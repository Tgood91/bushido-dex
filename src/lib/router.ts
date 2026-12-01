import type { QuoteResponse } from './bushido';

export type { Quote, QuoteResponse } from './bushido';

/** Asks the quote relay for routes executable through the Bushido router. */
export async function getQuotes(params: {
  tokenIn: string;
  tokenOut: string;
  amountIn: bigint;
  user?: string;
  slippagePct: number;
}): Promise<QuoteResponse> {
  const res = await fetch('/api/router/quotes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, amountIn: params.amountIn.toString() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Quote API error ${res.status}`);
  return data as QuoteResponse;
}
