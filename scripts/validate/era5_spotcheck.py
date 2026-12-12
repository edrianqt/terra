"""Spot-check fetch_era5 monthly aggregation against a fresh, independent one-month request per sample.
Usage: python3 -I scripts/validate/era5_spotcheck.py   (weight ≈ 0.5 Open-Meteo call per sample)"""
import json, os, urllib.request, calendar
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SAMPLES = [('ph-cities', 'manila', '2024-04'), ('ph-cities', 'davao', '1998-02'), ('ph-cities', 'baguio', '2026-11'), ('ph-grid', 'gn12.5_125.0', '2013-11'), ('ph-grid', 'gn20.0_117.5', '1991-01')]
worst_t = worst_p = 0.0
for s, pid, ym in SAMPLES:
    rec = json.load(open(os.path.join(ROOT, 'data/climate/points', s, pid + '.json')))
    y, m = int(ym[:4]), int(ym[5:])
    end = f'{ym}-{calendar.monthrange(y, m)[1]:02d}'
    url = (f"https://archive-api.open-meteo.com/v1/archive?latitude={rec['lat']}&longitude={rec['lon']}&start_date={ym}-01&end_date={end}"
           "&daily=temperature_2m_mean,precipitation_sum&models=era5&timezone=GMT")
    d = json.load(urllib.request.urlopen(url, timeout=60))['daily']
    t = sum(d['temperature_2m_mean']) / len(d['time'])
    p = sum(d['precipitation_sum'])
    st, sp = rec['monthly']['temperature_2m_mean'][ym], rec['monthly']['precipitation_sum'][ym]
    worst_t, worst_p = max(worst_t, abs(t - st)), max(worst_p, abs(p - sp))
    print(f'{pid:14} {ym}  T fresh {t:7.3f} stored {st:7.3f}   P fresh {p:8.2f} stored {sp:8.2f}')
print(f'max |ΔT| = {worst_t:.4f} °C, max |ΔP| = {worst_p:.3f} mm')
