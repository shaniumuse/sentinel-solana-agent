#!/usr/bin/env python3
"""Render dashboard snapshots from the live Sentinel API (used because headless
Chrome is unavailable in the build sandbox). Data is real API output."""
import json, urllib.request
from PIL import Image, ImageDraw, ImageFont

BASE = 'http://localhost:4173'
state = json.load(urllib.request.urlopen(BASE + '/api/state'))
req = urllib.request.Request(BASE + '/api/backtest', method='POST')
bt = json.load(urllib.request.urlopen(req))

BG, PANEL, LINE, TXT, MUT, ACC, ACC2, BAD = (11,16,32),(20,26,46),(35,44,71),(232,236,246),(147,160,189),(20,241,149),(153,69,255),(255,107,107)
def font(sz, bold=False):
    for p in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']:
        try: return ImageFont.truetype(p, sz)
        except Exception: pass
    return ImageFont.load_default()

def panel(d, xy, title=None):
    d.rounded_rectangle(xy, 10, fill=PANEL, outline=LINE)
    if title: d.text((xy[0]+14, xy[1]+10), title, fill=TXT, font=font(15, True))

def line_chart(d, xy, pts, color):
    x0,y0,x1,y1 = xy
    if len(pts) < 2: pts = pts + pts
    lo, hi = min(pts), max(pts); hi = hi if hi>lo else lo+1
    coords = [(x0 + i*(x1-x0)/(len(pts)-1), y1 - (p-lo)/(hi-lo)*(y1-y0)) for i,p in enumerate(pts)]
    d.line(coords, fill=color, width=2)
    d.text((x0, y0-16), f'{hi:,.0f}', fill=MUT, font=font(11)); d.text((x0, y1+2), f'{lo:,.0f}', fill=MUT, font=font(11))

# ---- Shot 1: overview ----
img = Image.new('RGB', (1400, 900), BG); d = ImageDraw.Draw(img)
d.text((24,18), 'Sentinel — Autonomous Solana Market Agent', fill=TXT, font=font(24, True))
mode = state.get('sourceLabel') or ('DEMO MODE - sample data' if state['demoMode'] else 'LIVE')
d.text((24,52), f"plan -> execute -> reflect - paper trading only - {mode}", fill=MUT, font=font(13))
pf = state['portfolio']
cards = [('Paper equity', f"${pf['equity']:,.2f}"), ('Cash', f"${pf['cash']:,.2f}"),
         ('Open positions', str(len(pf['positions']))), ('Agent cycle', f"#{state['cycle']}"),
         ('Guardrail', 'HALTED' if pf['halted'] else 'TRADING')]
for i,(k,v) in enumerate(cards):
    x = 24 + i*272; panel(d, (x,84,x+258,156)); d.text((x+14,94), k, fill=MUT, font=font(12)); d.text((x+14,116), v, fill=TXT, font=font(22, True))
panel(d, (24,170,880,470), 'Equity curve (paper portfolio)')
line_chart(d, (44,220,860,440), [c['equity'] for c in pf['equityCurve']], ACC)
panel(d, (894,170,1376,470), 'Agent decisions')
y = 204
for e in reversed(state["log"][-11:]):
    d.text((908,y), e['kind'].upper(), fill=ACC2, font=font(10, True))
    msg = e['msg']; d.text((908,y+13), msg[:64], fill=TXT, font=font(11))
    if len(msg) > 64: d.text((908,y+26), msg[64:128], fill=MUT, font=font(11)); y += 14
    y += 30
panel(d, (24,484,880,856), 'Solana ecosystem markets & agent scores')
scores = {s['id']: s for s in state['scores']}
y = 522
for m in state['markets'][:11]:
    sc = scores.get(m['id'])
    d.text((38,y), m['symbol'].upper(), fill=TXT, font=font(13, True))
    d.text((140,y), f"${m['current_price']:,.4g}", fill=TXT, font=font(12))
    c24 = m.get('price_change_percentage_24h_in_currency') or 0
    d.text((300,y), f"{c24:+.1f}%", fill=ACC if c24>=0 else BAD, font=font(12))
    d.text((400,y), f"vol ${m['total_volume']/1e6:.0f}M", fill=MUT, font=font(12))
    if sc: d.text((540,y), f"score {sc['score']}", fill=ACC, font=font(12, True)); d.text((640,y), sc['reasons'][0][:40], fill=MUT, font=font(11))
    y += 29
d.text((38,826), 'Market data by CoinGecko / GeckoTerminal', fill=ACC, font=font(12))
panel(d, (894,484,1376,856), 'Backtest - 90d history (CoinGecko / GeckoTerminal)')
d.text((908,522), f"Return {bt['returnPct']}%  -  trades {bt['trades']}  -  win rate {bt['winRate']}%", fill=TXT, font=font(13, True))
line_chart(d, (908,570,1360,700), [c['equity'] for c in bt['equityCurve']], ACC2)
y = 730
for t in bt['tradeLog'][-5:]:
    d.text((908,y), f"{t['side']} {t['symbol'].upper()} ${t['usd']:,.0f} - {t['reason'][:38]}", fill=MUT, font=font(11)); y += 20
img.save('docs/dashboard-1.png')

# ---- Shot 2: mandate & positions ----
img2 = Image.new('RGB', (1400, 700), BG); d = ImageDraw.Draw(img2)
d.text((24,18), 'Sentinel - Mandate, Guardrails & Positions', fill=TXT, font=font(24, True))
panel(d, (24,70,690,640), 'Mandate (enforced by the engine, not the agent)')
y = 110
for k,v in state['mandate'].items():
    d.text((44,y), k, fill=MUT, font=font(13)); d.text((420,y), str(v), fill=TXT, font=font(13, True)); y += 28
d.text((44,y+10), 'Reflection tunes entry threshold bias within bounds:', fill=MUT, font=font(12))
d.text((44,y+32), f"current bias {state['thresholdBias']}", fill=ACC, font=font(13, True))
panel(d, (706,70,1376,640), 'Open positions & on-chain enrichment')
y = 110
for p in pf['positions']:
    d.text((726,y), f"{p['symbol'].upper()}  qty {p['qty']:.4f} @ ${p['entryPrice']:,.4g}  P&L {p['pnlPct']}%", fill=TXT, font=font(13)); y += 28
y += 10
for cid, e in state['enrichment'].items():
    d.text((726,y), f"{cid}: mint {str(e.get('mint',''))[:16]}... supply {e.get('supply')}", fill=MUT, font=font(12)); y += 24
d.text((726,y+16), 'On-chain reads via Solana RPC (getTokenSupply / getAccountInfo).', fill=MUT, font=font(12))
d.text((726,y+38), 'Wallet connect in the web UI is read-only (balance view).', fill=MUT, font=font(12))
img2.save('docs/dashboard-2.png')
print('screenshots written')
