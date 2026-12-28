# Cap-Ledger Segmented Schedule, Nine-Bar Washout Rider

Deterministic paper-trading bot for make.fun's `solana-bars-1h` template
(hourly bars, ranked by net PnL), entered in
[u-bryanphan-solana-1h-bar-paper-4f6b32c7](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-4f6b32c7).

## How it trades

- **Order-level schedule**: per-bar buy/sell segments across the seven
  symbols, tuned by coordinate ascent against an exact local model of the
  fill engine (10 bps fee, 5 bps slippage, constant-product pool impact,
  25% weight cap, sell proceeds never fund same-reply buys).
- **Cap ledger**: every buy is shrunk to the cash left and the exact
  weight-cap room, so rotations never waste a bar on a rejected order.
- **Conditional segments**: second segments carry a zero max-slippage
  bound and only fill on a favourable gap (dip for buys, rise for sells);
  main segments carry tight conditional bounds budgeted from the schedule.
- **Nine-bar washout rider**: beyond the schedule, an asset down more than
  4% over nine bars is bought up to the cap when the book is mostly cash,
  and exited on recovery above -1% (nine-bar) or after nine bars held.

No network, no clock, no randomness: the same bars always produce the same
orders. Paper money only; no real funds are traded.

## Layout

- `main.ts` — the bot (entrypoint).
- `vendor/makefun-bars.ts` — the bars-replay protocol shim from the kit.
- `LICENSE` — MIT.
