"""Fetch daily ERA5 (Open-Meteo archive, models=era5) for a fixed point set and reduce to monthly.

Resumable: each point's monthly series is written to data/climate/points/<set>/<id>.json and skipped
on rerun. Raw daily JSON is kept outside the repo (/tmp/era5-raw) for spot checks.
Budget: Open-Meteo free tier weight = locations * days/14 * variables/10; < 10k/day, 5k/h, 600/min.
Usage: python3 -I fetch_era5.py <set> <end_date YYYY-MM-DD>
"""
import json, os, sys, time, urllib.request, urllib.error, math
from collections import defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SETS = json.load(open(os.path.join(ROOT, 'scripts/climate/point_sets.json')))
START = '1991-01-01'
VARS = {'temperature_2m_mean': 'mean', 'precipitation_sum': 'sum'}

def monthly(daily):
    out = {}
    for var, how in VARS.items():
        if var not in daily: continue
        acc = defaultdict(list)
        for t, v in zip(daily['time'], daily[var]):
            acc[t[:7]].append(v)
        series = {}
        for ym, vals in sorted(acc.items()):
            y, m = int(ym[:4]), int(ym[5:])
            ndays = (date_days(y, m))
            ok = [v for v in vals if v is not None]
            if len(vals) != ndays or len(ok) != ndays:
                series[ym] = None  # incomplete month -> missing, never filled
                continue
            series[ym] = round(sum(ok) / ndays, 3) if how == 'mean' else round(sum(ok), 2)
        out[var] = series
    return out

def date_days(y, m):
    import calendar
    return calendar.monthrange(y, m)[1]

def main():
    set_name, end = sys.argv[1], sys.argv[2]
    pts = SETS[set_name]['points']
    variables = SETS[set_name]['variables']
    outdir = os.path.join(ROOT, 'data/climate/points', set_name); os.makedirs(outdir, exist_ok=True)
    rawdir = f'/tmp/era5-raw/{set_name}'; os.makedirs(rawdir, exist_ok=True)
    for p in pts:
        path = os.path.join(outdir, f"{p['id']}.json")
        if os.path.exists(path): continue
        url = ('https://archive-api.open-meteo.com/v1/archive?'
               f"latitude={p['lat']}&longitude={p['lon']}&start_date={START}&end_date={end}"
               f"&daily={','.join(variables)}&models=era5&timezone=GMT")
        for attempt in range(8):
            try:
                with urllib.request.urlopen(url, timeout=120) as r:
                    d = json.load(r); break
            except urllib.error.HTTPError as e:
                body = e.read().decode('utf8', 'replace')
                print('HTTP', e.code, p['id'], body[:200], flush=True)
                if e.code == 429:
                    if 'Daily' in body: print('daily limit reached; stop', flush=True); return 2
                    time.sleep(600 if 'Hourly' in body else 65); continue
                time.sleep(10 * (attempt + 1))
            except Exception as e:
                print('ERR', p['id'], e, flush=True); time.sleep(10 * (attempt + 1))
        else:
            print('giving up', p['id']); return 1
        json.dump(d, open(os.path.join(rawdir, f"{p['id']}.json"), 'w'))
        rec = {'id': p['id'], 'name': p.get('name'), 'lat': p['lat'], 'lon': p['lon'],
               'grid_lat': d.get('latitude'), 'grid_lon': d.get('longitude'), 'elevation_m': d.get('elevation'),
               'model': 'era5', 'start': START, 'end': end, 'units': d.get('daily_units'),
               'monthly': monthly(d['daily'])}
        json.dump(rec, open(path, 'w'), separators=(',', ':'))
        print('ok', p['id'], d.get('latitude'), d.get('longitude'), flush=True)
        time.sleep(2)
    return 0

if __name__ == '__main__':
    sys.exit(main())
