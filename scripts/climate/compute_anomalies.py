"""Monthly/annual ERA5 anomalies vs a 1991–2020 climatology, area-weighted by cos(latitude).

Input : data/climate/points/<set>/*.json (written by fetch_era5.py; monthly means/totals per ERA5 cell)
Output: apps/web/public/data/climate/<out>.json

Rules (documented in docs/DATA_VERIFICATION.md):
- A month is used only if every day was present (fetch_era5 stores incomplete months as null).
- Point climatology for a calendar month needs >= 25 of the 30 baseline years, else the point is
  excluded for that calendar month.
- Regional monthly value needs >= 90 % of the region's total cos(lat) weight; otherwise null (no infill).
- Temperature anomaly = value - climatology (°C). Precipitation: area-weighted mean monthly total (mm),
  anomaly in mm and as % of the area-weighted climatological total.
- Annual anomaly = mean of the 12 monthly anomalies; null unless all 12 months exist. The current
  year is reported separately as year-to-date with its month count.
- Trend = ordinary least squares slope of annual temperature anomalies over complete years
  (descriptive only; no attribution).
Usage: python3 -I compute_anomalies.py <set> <out-name> [<region description>]
"""
import json, math, os, sys, glob, datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
T, P = 'temperature_2m_mean', 'precipitation_sum'
BASE = (1991, 2020)
MIN_BASE_YEARS = 25
MIN_WEIGHT = 0.9


def load(set_name):
    pts = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(ROOT, 'data/climate/points', set_name, '*.json')))]
    if not pts:
        raise SystemExit(f'no points for {set_name}')
    return pts


def climatology(series):
    """series: {'YYYY-MM': value|None} -> {month(1..12): mean|None}"""
    out = {}
    for m in range(1, 13):
        vals = [series.get(f'{y}-{m:02d}') for y in range(BASE[0], BASE[1] + 1)]
        vals = [v for v in vals if v is not None]
        out[m] = sum(vals) / len(vals) if len(vals) >= MIN_BASE_YEARS else None
    return out


def months(pts):
    keys = set()
    for p in pts:
        keys |= set(p['monthly'][T].keys())
    return sorted(keys)


def r(x, d=3):
    return None if x is None else round(x, d)


def ols(xs, ys):
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    resid = [y - (my + slope * (x - mx)) for x, y in zip(xs, ys)]
    se = math.sqrt(sum(e * e for e in resid) / (n - 2) / sxx) if n > 2 else None
    return slope, se


def compute(pts):
    w = {p['id']: math.cos(math.radians(p['grid_lat'])) for p in pts}
    wsum = sum(w.values())
    clim = {p['id']: {v: climatology(p['monthly'][v]) for v in (T, P) if v in p['monthly']} for p in pts}
    region_monthly = []
    for ym in months(pts):
        m = int(ym[5:])
        row = {'ym': ym}
        for v, key in ((T, 't'), (P, 'p')):
            num_val = num_clim = num_anom = wt = 0.0
            for p in pts:
                val = p['monthly'].get(v, {}).get(ym)
                c = clim[p['id']].get(v, {}).get(m)
                if val is None or c is None:
                    continue
                num_val += w[p['id']] * val
                num_clim += w[p['id']] * c
                num_anom += w[p['id']] * (val - c)
                wt += w[p['id']]
            if wt >= MIN_WEIGHT * wsum:
                row[key] = r(num_val / wt, 3 if key == 't' else 2)
                row[key + 'Clim'] = r(num_clim / wt, 3 if key == 't' else 2)
                row[key + 'Anom'] = r(num_anom / wt, 3 if key == 't' else 2)
                if key == 'p':
                    row['pPct'] = r(100 * num_val / num_clim, 1) if num_clim > 0 else None
            else:
                row[key] = row[key + 'Clim'] = row[key + 'Anom'] = None
                if key == 'p':
                    row['pPct'] = None
            row[key + 'Weight'] = r(wt / wsum, 3)
        region_monthly.append(row)

    by_year = {}
    for row in region_monthly:
        by_year.setdefault(int(row['ym'][:4]), []).append(row)
    annual, ytd = [], None
    last_full = None
    for y, rows in sorted(by_year.items()):
        ta = [x['tAnom'] for x in rows if x.get('tAnom') is not None]
        pv = [x['p'] for x in rows if x.get('p') is not None]
        pc = [x['pClim'] for x in rows if x.get('pClim') is not None]
        entry = {'year': y, 'months': len(ta),
                 'tAnom': r(sum(ta) / len(ta)) if ta else None,
                 'pTotal': r(sum(pv), 1) if len(pv) == len(rows) else None,
                 'pPct': r(100 * sum(pv) / sum(pc), 1) if pv and len(pv) == len(pc) == len(rows) and sum(pc) > 0 else None}
        if len(rows) == 12 and len(ta) == 12:
            annual.append(entry)
            last_full = y
        else:
            ytd = entry
    yrs = [a['year'] for a in annual if a['tAnom'] is not None]
    vals = [a['tAnom'] for a in annual if a['tAnom'] is not None]
    slope, se = ols(yrs, vals)
    ranked = sorted(annual, key=lambda a: -a['tAnom'])
    return {
        'monthly': region_monthly,
        'annual': annual,
        'yearToDate': ytd,
        'trend': {'perDecadeC': r(slope * 10), 'stdErrPerDecadeC': r(se * 10) if se is not None else None, 'from': yrs[0], 'to': yrs[-1], 'years': len(yrs),
                  'method': 'OLS slope of annual mean temperature anomaly; descriptive, not attribution'},
        'warmestYears': [{'year': a['year'], 'tAnom': a['tAnom']} for a in ranked[:5]],
        'climatology': {'t': [r(sum(w[p['id']] * clim[p['id']][T][m] for p in pts) / wsum) for m in range(1, 13)],
                        'p': [r(sum(w[p['id']] * clim[p['id']][P][m] for p in pts) / wsum, 1) for m in range(1, 13)] if all(P in clim[p['id']] for p in pts) else None},
        'lastFullYear': last_full,
    }


def point_summary(p):
    """Per-point (city) view: last 12 complete months and latest month vs that point's own climatology."""
    c = {v: climatology(p['monthly'][v]) for v in (T, P) if v in p['monthly']}
    ms = [ym for ym, v in sorted(p['monthly'][T].items()) if v is not None]
    last12 = ms[-12:]
    def anom(ym, v):
        val, cl = p['monthly'][v].get(ym), c[v][int(ym[5:])]
        return None if val is None or cl is None else val - cl
    ta = [anom(ym, T) for ym in last12]
    pv = [p['monthly'][P].get(ym) for ym in last12] if P in c else []
    pc = [c[P][int(ym[5:])] for ym in last12] if P in c else []
    annual = []
    for y in range(int(ms[0][:4]), int(ms[-1][:4]) + 1):
        a = [anom(f'{y}-{m:02d}', T) for m in range(1, 13)]
        if all(x is not None for x in a):
            annual.append({'year': y, 'tAnom': r(sum(a) / 12)})
    latest = last12[-1]
    return {
        'id': p['id'], 'name': p.get('name'), 'lat': p['lat'], 'lon': p['lon'], 'gridLat': p['grid_lat'], 'gridLon': p['grid_lon'], 'elevationM': p.get('elevation_m'),
        'last12': {'from': last12[0], 'to': latest, 'tAnom': r(sum(ta) / 12) if all(x is not None for x in ta) else None,
                   'pPct': r(100 * sum(pv) / sum(pc), 1) if pv and all(x is not None for x in pv + pc) and sum(pc) > 0 else None},
        'latest': {'ym': latest, 't': p['monthly'][T][latest], 'tAnom': r(anom(latest, T)),
                   'p': p['monthly'][P].get(latest) if P in c else None,
                   'pPct': r(100 * p['monthly'][P][latest] / c[P][int(latest[5:])], 1) if P in c and p['monthly'][P].get(latest) is not None and c[P][int(latest[5:])] else None},
        'annual': annual,
    }


def main():
    set_name, out_name = sys.argv[1], sys.argv[2]
    desc = sys.argv[3] if len(sys.argv) > 3 else set_name
    sets = json.load(open(os.path.join(ROOT, 'scripts/climate/point_sets.json')))
    pts = load(set_name)
    expected = len(sets[set_name]['points'])
    if len(pts) != expected:
        raise SystemExit(f'{set_name}: {len(pts)}/{expected} points fetched; refusing to publish a partial region')
    region = compute(pts)
    out = {
        'meta': {
            'title': desc,
            'dataset': 'ERA5 hourly reanalysis aggregated to daily (ECMWF / Copernicus Climate Change Service)',
            'access': 'Open-Meteo Historical Weather API, models=era5, timezone=GMT',
            'accessUrl': 'https://open-meteo.com/en/docs/historical-weather-api',
            'licence': 'CC BY 4.0. Contains modified Copernicus Climate Change Service information; data via Open-Meteo.com',
            'resolution': '0.25° ERA5 grid cell nearest each sample point',
            'samplePoints': len(pts),
            'pointSpacing': sets[set_name]['description'],
            'baseline': f'{BASE[0]}–{BASE[1]}',
            'units': {'t': '°C (monthly mean of daily mean 2 m air temperature)', 'p': 'mm per month (sum of daily precipitation)'},
            'period': {'from': region['monthly'][0]['ym'], 'to': region['monthly'][-1]['ym']},
            'weighting': 'cos(latitude) of each ERA5 cell',
            'rules': {'minBaselineYears': MIN_BASE_YEARS, 'minRegionWeight': MIN_WEIGHT, 'incompleteMonths': 'excluded, never infilled'},
            'generated': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'caveats': [
                'Reanalysis, not station observations. Values are grid-cell averages and can differ from PAGASA station records.',
                'A sparse point sample of the ERA5 grid, not every cell.',
                'ERA5 rainfall is modelled and least reliable for convective tropical rain.',
            ],
        },
        'region': region,
    }
    cities = sys.argv[4] if len(sys.argv) > 4 else None
    if cities:
        cp = load(cities)
        if len(cp) != len(sets[cities]['points']):
            raise SystemExit(f'{cities}: partial set; refusing')
        order = [p['id'] for p in sets[cities]['points']]
        out['cities'] = sorted((point_summary(p) for p in cp), key=lambda c: order.index(c['id']))
    dest = os.path.join(ROOT, 'apps/web/public/data/climate'); os.makedirs(dest, exist_ok=True)
    json.dump(out, open(os.path.join(dest, f'{out_name}.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
    print(json.dumps({'trend': region['trend'], 'warmest': region['warmestYears'], 'ytd': region['yearToDate'], 'last': region['monthly'][-1]}, indent=1))


if __name__ == '__main__':
    main()
