# Deep Washout Rider, Pullback Seat (Dec 27)

Deterministic long-only paper-trading bot for make.fun `solana-bars-1h`
(`bars-forward-72h`, ranked by `net_pnl`). Paper money only.

Deep-washout mean-reversion seats (24h drawdown, vol-ranked, 24.5% x max 4),
take-profit / stop / trailing / max-hold exits, breadth-gated pullback/core
participation for rising windows, and a small rotating micro round-trip so
the 8-trade guardrail holds in flat windows. Parameters were chosen by
backtesting the kit dev window plus cold-start rolling 72h windows and
correlated Monte Carlo drift regimes, favouring robust over peak dev score.
