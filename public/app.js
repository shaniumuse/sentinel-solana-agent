const $ = id => document.getElementById(id);
const fmt$ = v => '$' + Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
const pct = v => v == null ? '—' : `<span class="${v >= 0 ? 'pos' : 'neg'}">${v >= 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
let eqChart, btChart;

async function refresh() {
  const s = await (await fetch('/api/state')).json();
  $('mode').textContent = s.demoMode ? 'DEMO MODE · sample data (add COINGECKO_API_KEY for live)' : 'LIVE · CoinGecko API';
  $('mode').className = 'badge' + (s.demoMode ? '' : ' live');
  $('equity').textContent = fmt$(s.portfolio.equity);
  $('cash').textContent = fmt$(s.portfolio.cash);
  $('npos').textContent = s.portfolio.positions.length;
  $('cycle').textContent = '#' + s.cycle;
  $('halt').textContent = s.portfolio.halted ? '⛔ HALTED (breaker)' : '✅ trading';
  $('halt').style.color = s.portfolio.halted ? 'var(--bad)' : 'var(--acc)';
  const scores = Object.fromEntries(s.scores.map(x => [x.id, x]));
  $('mkt').querySelector('tbody').innerHTML = s.markets.map(m => {
    const sc = scores[m.id];
    return `<tr><td><b>${m.symbol.toUpperCase()}</b> ${m.name}</td><td>${fmt$(m.current_price)}</td><td>${pct(m.price_change_percentage_24h_in_currency)}</td><td>${pct(m.price_change_percentage_7d_in_currency)}</td><td>${fmt$(m.total_volume)}</td><td class="score">${sc ? sc.score : '—'}</td><td class="why">${sc ? sc.reasons.join(' · ') : ''}</td></tr>`;
  }).join('');
  $('log').innerHTML = [...s.log].reverse().map(e => `<li><span class="k">${e.kind}</span> ${e.msg}</li>`).join('');
  $('positions').innerHTML = s.portfolio.positions.length ? s.portfolio.positions.map(p =>
    `<div>${p.symbol.toUpperCase()} · ${p.qty} @ ${fmt$(p.entryPrice)} · P&amp;L ${pct(p.pnlPct)}</div>`).join('') : '<div style="color:var(--mut)">No open positions</div>';
  $('mandate').textContent = JSON.stringify(s.mandate, null, 1);
  const curve = s.portfolio.equityCurve;
  const data = { labels: curve.map(c => c.tick), datasets: [{ label: 'Equity (USD)', data: curve.map(c => c.equity), borderColor: '#14f195', tension: .25, fill: false }] };
  if (eqChart) { eqChart.data = data; eqChart.update(); } else eqChart = new Chart($('eqChart'), { type: 'line', data, options: { plugins: { legend: { labels: { color: '#e8ecf6' } } }, scales: { x: { ticks: { color: '#93a0bd' } }, y: { ticks: { color: '#93a0bd' } } } } });
}
$('runCycle').onclick = async () => { await fetch('/api/cycle', { method: 'POST' }); refresh(); };
$('runBt').onclick = async () => {
  $('btOut').textContent = 'Running…';
  const r = await (await fetch('/api/backtest', { method: 'POST' })).json();
  $('btOut').innerHTML = `Return <b>${r.returnPct}%</b> · trades ${r.trades} · win rate ${r.winRate ?? '—'}% · end equity ${fmt$(r.endEquity)}`;
  const data = { labels: r.equityCurve.map(c => c.tick), datasets: [{ label: 'Backtest equity', data: r.equityCurve.map(c => c.equity), borderColor: '#9945ff', tension: .25 }] };
  if (btChart) { btChart.data = data; btChart.update(); } else btChart = new Chart($('btChart'), { type: 'line', data, options: { plugins: { legend: { labels: { color: '#e8ecf6' } } }, scales: { x: { ticks: { color: '#93a0bd' } }, y: { ticks: { color: '#93a0bd' } } } } });
};
$('walletBtn').onclick = async () => {
  const provider = window.solana;
  if (!provider?.isPhantom) { $('walletInfo').textContent = 'Phantom not detected — install phantom.app'; return; }
  const resp = await provider.connect();
  const addr = resp.publicKey.toString();
  const bal = await (await fetch('/api/wallet?address=' + addr)).json();
  $('walletInfo').textContent = `${addr.slice(0, 4)}…${addr.slice(-4)} · ${bal.sol?.toFixed(4)} SOL (read-only)`;
};
refresh(); setInterval(refresh, 15000);
