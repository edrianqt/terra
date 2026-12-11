"""Reference SGP4 propagation (Vallado's sgp4, `pip install sgp4`) from CelesTrak OMM JSON fixtures.
Writes data/fixtures/celestrak/<date>_sgp4_reference.json used by tests/unit/satellites.test.ts."""
import json, sys
from datetime import datetime, timezone
from sgp4.api import Satrec, jday
from sgp4 import omm

date = sys.argv[1]
times = ['2026-12-11T12:00:00Z', '2026-12-12T00:00:00Z', '2026-12-13T06:30:00Z']
out = {'generator': 'python sgp4 (Vallado) via sgp4.omm.initialize, WGS72, opsmode i', 'times': times, 'sats': []}
for group, take in (('stations', 3), ('weather', 3), ('resource', 3)):
    recs = json.load(open(f'data/fixtures/celestrak/{date}_{group}_gp.json'))
    pick = [r for r in recs if r['NORAD_CAT_ID'] == 25544][:1] if group == 'stations' else []
    pick += [r for r in recs if r not in pick][: take - len(pick)]
    for r in pick:
        sat = Satrec()
        omm.initialize(sat, {k: str(v) for k, v in r.items()})
        res = []
        for t in times:
            d = datetime.fromisoformat(t.replace('Z', '+00:00'))
            jd, fr = jday(d.year, d.month, d.day, d.hour, d.minute, d.second)
            e, p, v = sat.sgp4(jd, fr)
            res.append({'t': t, 'err': e, 'r': p, 'v': v})
        out['sats'].append({'group': group, 'norad': r['NORAD_CAT_ID'], 'name': r['OBJECT_NAME'], 'results': res})
json.dump(out, open(f'data/fixtures/celestrak/{date}_sgp4_reference.json', 'w'), indent=1)
print([(s['name'], [round(x['r'][0], 3) for x in s['results']]) for s in out['sats']])
