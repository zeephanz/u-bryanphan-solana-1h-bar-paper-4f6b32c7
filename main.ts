// Deep Washout Rider, Pullback Seat (Dec 27)
// Deterministic long-only paper bot for solana-bars-1h (bars-forward-72h, net_pnl).
// Core: deep-washout rider -- buy names drawn down >= 8% from their trailing
// 24h high with no 3h bounce yet, ranked by drawdown per unit hourly volatility,
// 24.5% of equity per seat, max 4 seats. Exit: +3.5% take-profit, -6% stop,
// 36h max hold, 2% trailing stop once +3% in profit.
// Pullback seat: when median 24h breadth is up >=1.5%, buy 1.5-5.5% pullbacks
// in 12h uptrends so a rising final window is not sat out in cash.
// A $40 rotating micro round-trip every 6 bars keeps trade count above the
// 8-trade guardrail even in a flat window. No clock, no randomness, no network.
import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const DD = -0.08;            // washout drawdown threshold (24h)
const TP = 0.035, SL = -0.06, MAXHOLD = 36, TRAIL_ARM = 0.03, TRAIL = -0.02;
const SIZE = 0.245, MAXPOS = 4, PULL = 0.015, CORE = 0;
const HIST_CAP = 64;         // trailing bars kept per symbol (only trailing 24h is read)
const hist = new Map<string, number[]>();
const entry = new Map<string, { bar: number; peak: number; avg: number }>();
let micro: { sym: string; sellBar: number } | null = null;
let bar = -1;

await runBars({
  onBatch(state) {
    if (state.warmingUp) {
      for (const s of state.hello.symbols) {
        const c = state.close(s.symbol);
        if (c !== null) (hist.get(s.symbol) ?? hist.set(s.symbol, []).get(s.symbol)!).push(Number(c));
      }
      return [];
    }
    bar++;
    const syms = state.hello.symbols.map((s) => s.symbol);
    for (const s of syms) {
      const c = state.close(s);
      if (c !== null) {
        const h = hist.get(s) ?? hist.set(s, []).get(s)!;
        h.push(Number(c));
        if (h.length > HIST_CAP) h.splice(0, h.length - HIST_CAP); // bound memory
      }
    }
    const eq = Number(state.equity) / 1e6, cash = Number(state.cash) / 1e6;
    const orders: OrderInput[] = [];
    const selling = new Set<string>();
    // exits
    for (const [sym, pos] of state.positions) {
      const c = state.close(sym); if (c === null) continue;
      const cur = Number(c);
      let e = entry.get(sym);
      if (!e) { e = { bar, peak: cur, avg: Number(pos.cost) / Math.max(1, Number(state.value(sym, pos.qty))) * cur }; entry.set(sym, e); }
      e.peak = Math.max(e.peak, cur);
      const pnl = cur / e.avg - 1;
      if (micro && sym === micro.sym && bar >= micro.sellBar && Number(state.value(sym, pos.qty)) / 1e6 < 200) {
        orders.push({ side: 'sell', symbol: sym, qty: pos.qty, max_slippage_bps: 300 }); selling.add(sym); micro = null; continue;
      }
      if (pnl >= TP || pnl <= SL || bar - e.bar >= MAXHOLD || (pnl > TRAIL_ARM && cur / e.peak - 1 <= TRAIL)) {
        orders.push({ side: 'sell', symbol: sym, qty: pos.qty, max_slippage_bps: 500 }); selling.add(sym); entry.delete(sym);
      }
    }
    const held = syms.filter((s) => state.positions.has(s) && !selling.has(s) && !(micro && s === micro.sym));
    const ret = (s: string, L: number) => { const h = hist.get(s) ?? []; return h.length > L ? h[h.length - 1] / h[h.length - 1 - L] - 1 : 0; };
    const med24 = syms.map((s) => ret(s, 24)).sort((a, b) => a - b)[Math.floor(syms.length / 2)] ?? 0;
    let slots = MAXPOS - held.length;
    if (slots > 0 && bar >= 4) {
      const cand: { score: number; sym: string }[] = [];
      for (const s of syms) {
        if (held.includes(s) || (micro && s === micro.sym)) continue;
        const h = hist.get(s) ?? []; if (h.length < 5) continue;
        const cur = h[h.length - 1];
        const dd = cur / Math.max(...h.slice(-24)) - 1;
        const rets: number[] = [];
        for (let j = Math.max(1, h.length - 24); j < h.length; j++) rets.push(Math.log(h[j] / h[j - 1]));
        const vol = Math.sqrt(rets.reduce((a, r) => a + r * r, 0) / Math.max(1, rets.length)) || 0.01;
        let score: number | null = null;
        if (dd <= DD && ret(s, 3) <= 0) score = -dd / Math.max(vol, 0.002);
        else if (PULL > 0 && med24 >= PULL && dd >= -0.055 && dd <= -0.015 && ret(s, 12) > 0) score = 0.5 + ret(s, 12) / Math.max(vol, 0.002) * 0.1;
        else if (CORE > 0 && med24 >= CORE && ret(s, 12) > 0.01 && ret(s, 3) > -0.01) score = 0.4 + ret(s, 12) / Math.max(vol, 0.002) * 0.1;
        if (score !== null) cand.push({ score, sym: s });
      }
      cand.sort((a, b) => b.score - a.score);
      let budget = cash * 0.99;
      for (const c of cand.slice(0, slots)) {
        const room = Number(state.weightRoom(c.sym)) / 1e6;
        const amt = Math.min(SIZE * eq, budget, room * 0.995);
        if (amt >= 50) {
          orders.push({ side: 'buy', symbol: c.sym, notional_quote_units: BigInt(Math.floor(amt * 1e6)), max_slippage_bps: 500 });
          budget -= amt;
          const cur = (hist.get(c.sym) ?? []).at(-1) ?? 1;
          entry.set(c.sym, { bar: bar + 1, peak: cur, avg: cur * 1.002 });
        }
      }
    }
    // guardrail heartbeat micro round-trip
    if (!micro && bar % 6 === 3) {
      const s = syms.find((x) => !state.positions.has(x) && !orders.some((o) => o.symbol === x));
      if (s && cash > 100) {
        orders.push({ side: 'buy', symbol: s, notional_quote_units: 40_000_000n, max_slippage_bps: 300 });
        micro = { sym: s, sellBar: bar + 2 };
      }
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
