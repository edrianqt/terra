"""Independent reference for landing-page field statistics (eccodes + numpy) on a GFS fixture.
Area-weighted global mean 2 m temperature (cos(lat) weights) and max 10 m wind speed with its grid location."""
import json, sys
import numpy as np, eccodes
path = sys.argv[1]
f = {}
with open(path, 'rb') as fh:
    while (h := eccodes.codes_grib_new_from_file(fh)) is not None:
        f[eccodes.codes_get(h, 'shortName')] = eccodes.codes_get_values(h).reshape(181, 360); eccodes.codes_release(h)
lat = np.linspace(90, -90, 181); w = np.cos(np.radians(lat))[:, None] * np.ones((1, 360))
tmean = float(((f['2t'] - 273.15) * w).sum() / w.sum())
spd = np.hypot(f['10u'], f['10v']); j, i = np.unravel_index(int(spd.argmax()), spd.shape)
zonal = [float((f['2t'][k] - 273.15).mean()) for k in range(0, 181, 10)]
out = {'source': path.split('/')[-1], 'globalMeanT2mC': tmean, 'maxWind': {'ms': float(spd[j, i]), 'lat': float(lat[j]), 'lon': float(i if i <= 180 else i - 360)}, 'zonalMeanT2mC_every10deg': zonal}
json.dump(out, open(path + '.stats.json', 'w'), indent=1); print(json.dumps(out)[:300])
