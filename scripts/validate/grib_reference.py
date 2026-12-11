"""Reference decode of a GRIB2 fixture with ECMWF eccodes (pip install eccodes).
Writes <fixture>.eccodes.json: per message metadata, summary stats and sampled values,
used by tests/unit/grib2.test.ts to verify the TypeScript decoder."""
import json, sys, hashlib
import eccodes

path = sys.argv[1]
out = []
with open(path, 'rb') as f:
    while True:
        h = eccodes.codes_grib_new_from_file(f)
        if h is None:
            break
        g = lambda k: eccodes.codes_get(h, k)
        v = eccodes.codes_get_values(h)
        idx = list(range(0, len(v), 997)) + [len(v) - 1]
        out.append({
            'shortName': g('shortName'), 'discipline': g('discipline'), 'parameterCategory': g('parameterCategory'),
            'parameterNumber': g('parameterNumber'), 'typeOfFirstFixedSurface': g('typeOfFirstFixedSurface'), 'level': g('level'),
            'dataDate': g('dataDate'), 'dataTime': g('dataTime'), 'forecastTime': g('forecastTime'), 'packingType': g('packingType'),
            'Ni': g('Ni'), 'Nj': g('Nj'), 'lat1': g('latitudeOfFirstGridPointInDegrees'), 'lon1': g('longitudeOfFirstGridPointInDegrees'),
            'units': g('units'), 'min': float(v.min()), 'max': float(v.max()), 'mean': float(v.mean()),
            'samples': {str(i): float(v[i]) for i in idx},
        })
        eccodes.codes_release(h)
json.dump({'source': path.split('/')[-1], 'eccodes': eccodes.codes_get_api_version(), 'messages': out}, open(path + '.eccodes.json', 'w'), indent=1)
print(json.dumps([{k: m[k] for k in ('shortName', 'level', 'forecastTime', 'packingType', 'min', 'max')} for m in out]))
