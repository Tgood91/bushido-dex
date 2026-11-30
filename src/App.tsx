import { useCallback, useMemo, useState, useEffect } from 'react';
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  CircleHelp,
  LayoutDashboard,
  LoaderCircle,
  ShieldCheck,
  Settings,
  Sparkles,
  WalletCards,
  X,
  AlertCircle,
} from 'lucide-react';
import { formatUnits, parseUnits } from 'viem';
import { useWallet } from './lib/useWallet';
import { getQuotes, type Quote, type QuoteResponse } from './lib/router';
import { ensureRouterAllowance, swapThroughBushido, wrapEthIfNeeded } from './lib/wallet';
import { AGGREGATORS, BUSHIDO_ROUTER, EXPLORER, TOKENS, type Token } from './lib/bushido';
import { VIRTUES } from './lib/virtue';
import './styles.css';

const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
const fmt = (raw: string | bigint | undefined, decimals: number, digits = 6) => {
  if (raw === undefined) return '0';
  const n = Number(formatUnits(BigInt(raw), decimals));
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
};
// The Base router is ERC-20 only: native ETH can be sold (auto-wrapped) but output is WETH.
const OUTPUT_TOKENS = TOKENS.filter((t) => !t.native);

function Badge({ token }: { token: Token }) {
  return <span className="token-badge">{token.icon}</span>;
}

function TokenInput({
  label,
  token,
  amount,
  onAmount,
  readOnly,
  options,
  balance,
  onToken,
}: {
  label: string;
  token: Token;
  amount: string;
  onAmount?: (s: string) => void;
  readOnly?: boolean;
  options: Token[];
  balance?: string;
  onToken?: (t: Token) => void;
}) {
  return (
    <div className="token-input">
      <div className="input-label">
        <span>{label}</span>
        {!readOnly && <small>Balance: {balance || '0.00'}</small>}
      </div>
      <div className="token-row">
        <label>
          <Badge token={token} />
          <select
            value={token.symbol}
            onChange={(e) => {
              const selected = TOKENS.find((t) => t.symbol === e.target.value);
              if (selected && onToken) onToken(selected);
            }}
          >
            {[token, ...options].map((t) => (
              <option key={t.symbol} value={t.symbol}>
                {t.symbol}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
        <div>
          <input
            value={amount}
            readOnly={readOnly}
            onChange={(e) => onAmount?.(e.target.value.replace(/[^0-9.]/g, ''))}
          />
          <small>{token.name}</small>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const wallet = useWallet();
  const [from, setFrom] = useState<Token>(TOKENS[0]); // USDC
  const [to, setTo] = useState<Token>(TOKENS[2]); // WETH
  const [amount, setAmount] = useState('');
  const [slippage, setSlippage] = useState('0.50');
  const [review, setReview] = useState(false);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState('');
  const [quoteRes, setQuoteRes] = useState<QuoteResponse | null>(null);
  const [selectedQuote, setSelectedQuote] = useState<Quote | null>(null);
  const [txHash, setTxHash] = useState('');
  const [txStatus, setTxStatus] = useState<'pending' | 'success' | 'error' | null>(null);
  const [txError, setTxError] = useState('');
  const [result, setResult] = useState<{ amountOut: bigint; feePaid: bigint } | null>(null);
  const [fetching, setFetching] = useState(false);
  const [quoteError, setQuoteError] = useState('');

  const amountIn = useMemo(() => {
    try {
      return amount && Number(amount) > 0 ? parseUnits(amount, from.decimals) : 0n;
    } catch {
      return 0n;
    }
  }, [amount, from.decimals]);
  const slippagePct = Math.min(Math.max(Number(slippage) || 0.5, 0.05), 5);
  const sameToken = from.address === to.address;
  const canSwap = Boolean(wallet.address && wallet.isBase && amountIn > 0n && selectedQuote && !quoteRes?.paused);

  const output = selectedQuote ? fmt(selectedQuote.expectedOutput, to.decimals, 8) : '0';

  const fetchQuotes = useCallback(async () => {
    if (amountIn === 0n || sameToken) return;
    setFetching(true);
    setQuoteError('');
    try {
      const res = await getQuotes({
        tokenIn: from.address,
        tokenOut: to.address,
        amountIn,
        user: wallet.address,
        slippagePct,
      });
      setQuoteRes(res);
      setSelectedQuote(res.quotes.find((q) => q.isBestRate) || res.quotes[0] || null);
      if (res.quotes.length === 0) {
        setQuoteError(
          'No executable route. ' +
            Object.entries(res.errors)
              .map(([k, v]) => `${AGGREGATORS[k as keyof typeof AGGREGATORS]?.name || k}: ${v}`)
              .join(' · '),
        );
      }
    } catch (e) {
      setQuoteRes(null);
      setSelectedQuote(null);
      setQuoteError(e instanceof Error ? e.message : 'Failed to fetch quotes');
    } finally {
      setFetching(false);
    }
  }, [amountIn, sameToken, from.address, to.address, wallet.address, slippagePct]);

  useEffect(() => {
    setSelectedQuote(null);
    if (amountIn === 0n) {
      setQuoteRes(null);
      return;
    }
    const timer = setTimeout(fetchQuotes, 800);
    return () => clearTimeout(timer);
  }, [amountIn, fetchQuotes]);

  const executeRoute = useCallback(async () => {
    if (!selectedQuote || !wallet.address) return;
    setLoading(true);
    setTxStatus('pending');
    setTxHash('');
    setTxError('');
    setResult(null);
    try {
      if (from.native) {
        setStep('Wrapping ETH → WETH…');
        await wrapEthIfNeeded(wallet.address, amountIn);
      }
      setStep(`Approving ${from.native ? 'WETH' : from.symbol} for the Bushido router…`);
      await ensureRouterAllowance(wallet.address, from.address, amountIn);
      setStep(`Swapping through the Bushido router via ${selectedQuote.routerName}…`);
      const r = await swapThroughBushido({
        owner: wallet.address,
        aggregator: selectedQuote.aggregator,
        tokenIn: from.address,
        tokenOut: to.address,
        amountIn,
        minAmountOut: BigInt(selectedQuote.minOutput),
        calldata: selectedQuote.calldata,
      });
      setTxHash(r.hash);
      setResult({ amountOut: r.amountOut, feePaid: r.feePaid });
      setTxStatus('success');
      wallet.refreshBalances();
    } catch (e) {
      setTxError(e instanceof Error ? e.message : 'Swap failed');
      setTxStatus('error');
    } finally {
      setStep('');
      setLoading(false);
    }
  }, [selectedQuote, wallet, from, to.address, amountIn]);

  const closeReview = () => {
    setReview(false);
    if (txStatus) {
      setTxStatus(null);
      setAmount('');
    }
  };

  return (
    <main>
      <aside>
        <div className="brand">
          <span>◈</span>
          <b>BUSHIDO</b>
          <small>DEX</small>
        </div>
        <nav>
          <button>
            <LayoutDashboard /> Dashboard
          </button>
          <button className="active">
            <ArrowDownUp /> Trade
          </button>
          <button>
            <WalletCards /> Portfolio
          </button>
          <button>
            <Sparkles /> Strategies
          </button>
          <button>
            <ShieldCheck /> BVS Score
          </button>
        </nav>
        <div className="side-bottom">
          <button>
            <Settings /> Settings
          </button>
          <p>
            <i /> Router {short(BUSHIDO_ROUTER)} {quoteRes?.paused ? 'paused' : 'live'}
          </p>
        </div>
      </aside>

      <section className="workspace">
        <header>
          <div>
            <p className="eyebrow">BASE / MAINNET</p>
            <h1>Trade with discipline.</h1>
            <p className="muted">
              Every swap executes through the Bushido router{' '}
              <a href={`${EXPLORER}/address/${BUSHIDO_ROUTER}`} target="_blank" rel="noreferrer">
                {short(BUSHIDO_ROUTER)}
              </a>
              , which controls the approved aggregators.
            </p>
          </div>
          <button className="wallet-button" onClick={wallet.connect}>
            {wallet.address ? (
              <>
                <span className="connected" /> {short(wallet.address)}
              </>
            ) : (
              'Connect Rabby'
            )}
            <WalletCards size={17} />
          </button>
        </header>

        {wallet.error && <div className="error">{wallet.error}</div>}
        {!wallet.isBase && wallet.address && (
          <div className="error">
            <AlertCircle size={16} /> Please switch to Base network
          </div>
        )}
        {quoteRes?.paused && (
          <div className="error">
            <AlertCircle size={16} /> The Bushido router is paused by its owner.
          </div>
        )}

        <div className="grid">
          <section className="panel score">
            <div className="panel-title">BVS · Bushido Virtue Score</div>
            <div className="score-ring">
              <strong>{quoteRes ? quoteRes.feeBps : 30}</strong>
              <small>BPS FEE</small>
            </div>
            <div className="virtues">
              {VIRTUES.map((v) => (
                <div key={v.name}>
                  <span>{v.name}</span>
                  <b>{v.value}</b>
                  <i>
                    <em style={{ width: `${v.value}%`, background: v.color }} />
                  </i>
                </div>
              ))}
            </div>
            <p className="updated">
              <i /> {txStatus === 'success' ? 'Confirmed' : 'Live quotes'}
            </p>
          </section>

          <section className="panel swap">
            <div className="swap-top">
              <div>
                <span className="swap-mark">◈</span>
                <span>
                  <b>Spot swap</b>
                  <small>Base · via Bushido router</small>
                </span>
              </div>
              <button onClick={() => setAmount('')}>
                <X size={18} />
              </button>
            </div>

            <TokenInput
              label="From"
              token={from}
              amount={amount}
              onAmount={setAmount}
              balance={Number(wallet.balances[from.symbol] || 0).toLocaleString(undefined, { maximumFractionDigits: 6 })}
              options={TOKENS.filter((t) => t.symbol !== from.symbol)}
              onToken={setFrom}
            />

            <button
              className="flip"
              onClick={() => {
                if (from.native) return; // ETH output is not supported; keep direction
                setFrom(to);
                setTo(from);
              }}
            >
              <ArrowDownUp size={17} />
            </button>

            <TokenInput
              label="To (estimated)"
              token={to}
              amount={output}
              readOnly
              options={OUTPUT_TOKENS.filter((t) => t.symbol !== to.symbol)}
              onToken={setTo}
            />

            {sameToken && <p style={{ color: '#ff9b9b', fontSize: '12px' }}>Pick two different tokens.</p>}

            <div className="settings">
              <div className="panel-title">
                Approved aggregators & slippage <Settings size={15} />
              </div>

              {quoteRes && quoteRes.quotes.length > 0 && (
                <div className="router-list">
                  {quoteRes.quotes.map((q) => (
                    <button
                      key={q.routerId}
                      onClick={() => setSelectedQuote(q)}
                      className={selectedQuote?.routerId === q.routerId ? 'selected' : ''}
                    >
                      <span>{q.isBestRate ? '★' : '◌'}</span>
                      <b>
                        {q.routerName}
                        <small>
                          {fmt(q.expectedOutput, to.decimals)} {to.symbol}
                          {q.via ? ` · via ${q.via}` : ''}
                        </small>
                      </b>
                      <em>{q.gasUsd !== undefined ? `Gas ≈ $${q.gasUsd.toFixed(3)}` : 'Gas: wallet estimate'}</em>
                    </button>
                  ))}
                </div>
              )}

              {fetching && <p style={{ color: '#d3ad52', fontSize: '12px' }}>Fetching quotes from approved aggregators…</p>}
              {quoteError && <p style={{ color: '#ff9b9b', fontSize: '12px' }}>⚠ {quoteError}</p>}

              <div className="slippage">
                <span>
                  Slippage tolerance <CircleHelp size={13} />
                </span>
                <label>
                  <input value={slippage} onChange={(e) => setSlippage(e.target.value.replace(/[^0-9.]/g, ''))} />
                  {' %'}
                </label>
              </div>
            </div>

            {quoteRes && (
              <div className="fee">
                <span>Bushido fee ({(quoteRes.feeBps / 100).toFixed(2)}%)</span>
                <b>
                  {fmt(quoteRes.feeAmount, from.decimals)} {from.native ? 'WETH' : from.symbol}
                </b>
              </div>
            )}
            {selectedQuote && (
              <div className="fee">
                <span>Minimum received</span>
                <b>
                  {fmt(selectedQuote.minOutput, to.decimals)} {to.symbol}
                </b>
              </div>
            )}

            <button
              className="primary"
              disabled={wallet.address ? !canSwap || loading || fetching : false}
              onClick={() => (wallet.address ? setReview(true) : wallet.connect())}
            >
              {loading ? (
                <>
                  <LoaderCircle className="spin" /> Executing…
                </>
              ) : wallet.address ? (
                'Review and sign'
              ) : (
                'Connect wallet'
              )}
              <ArrowDownUp size={17} />
            </button>
            <p className="safe">
              <ShieldCheck size={14} /> You approve the Bushido router only; it enforces your minimum output.
            </p>
          </section>
        </div>

        <footer>
          Unaudited contracts. Swaps run through {short(BUSHIDO_ROUTER)} on Base; always verify transaction details before signing.
        </footer>
      </section>

      {review && selectedQuote && (
        <div className="modal">
          <div className="modal-card">
            <button className="modal-close" onClick={closeReview}>
              <X />
            </button>
            <p className="eyebrow">REVIEW TRADE</p>
            <h2>
              {amount} {from.symbol} <span>→</span> {output} {to.symbol}
            </h2>

            <div className="review-lines">
              <p>
                <span>Executed by</span>
                <b>Bushido router {short(BUSHIDO_ROUTER)}</b>
              </p>
              <p>
                <span>Aggregator</span>
                <b>
                  {selectedQuote.routerName}
                  {selectedQuote.via ? ` (${selectedQuote.via})` : ''}
                </b>
              </p>
              <p>
                <span>Bushido fee</span>
                <b>
                  {quoteRes ? `${(quoteRes.feeBps / 100).toFixed(2)}% → ${short(quoteRes.treasury)}` : '—'}
                </b>
              </p>
              <p>
                <span>Minimum received</span>
                <b>
                  {fmt(selectedQuote.minOutput, to.decimals)} {to.symbol}
                </b>
              </p>
              <p>
                <span>Max slippage</span>
                <b>{slippagePct}%</b>
              </p>
              <p>
                <span>Transactions</span>
                <b>{from.native ? 'wrap + approve + swap' : 'approve (if needed) + swap'}</b>
              </p>
            </div>

            {txStatus === 'pending' && step && (
              <p style={{ color: '#d3ad52', fontSize: '13px' }}>
                <LoaderCircle className="spin" size={14} /> {step}
              </p>
            )}

            {txStatus === 'success' && (
              <div className="done">
                <Check size={20} /> Swap confirmed on Base.
                {result && (
                  <span style={{ display: 'block', marginTop: '6px' }}>
                    Received {fmt(result.amountOut, to.decimals)} {to.symbol} · fee {fmt(result.feePaid, from.decimals)}{' '}
                    {from.native ? 'WETH' : from.symbol}
                  </span>
                )}
                {txHash && (
                  <a
                    href={`${EXPLORER}/tx/${txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: 'block', marginTop: '8px', color: '#d3ad52' }}
                  >
                    View on BaseScan →
                  </a>
                )}
              </div>
            )}

            {txStatus === 'error' && (
              <div style={{ background: '#3a1c21', color: '#ff9b9b', padding: '12px', borderRadius: '6px' }}>
                ⚠ {txError}
              </div>
            )}

            {(!txStatus || txStatus === 'error') && (
              <button className="primary" disabled={loading} onClick={executeRoute}>
                {loading ? (
                  <>
                    <LoaderCircle className="spin" /> Awaiting signature…
                  </>
                ) : txStatus === 'error' ? (
                  'Try again'
                ) : (
                  'Sign transactions'
                )}
              </button>
            )}

            <small className="disclaimer">
              Your wallet asks you to confirm each step. Quotes expire quickly — if a swap fails, refresh the quote.
            </small>
          </div>
        </div>
      )}
    </main>
  );
}
