namespace Terra.Core.Persistence;

/// <summary>Layer metadata (units, attribution, licence, refresh, coverage). Mirrors docs/SOURCE_REGISTRY.md and
/// apps/web/lib/layers.ts; only USGS and EONET are persisted, imagery and fields stay streamed (Build Guide §07).</summary>
public static class LayerCatalogSeed
{
    public static readonly LayerCatalogEntry[] Entries =
    [
        new() { Id = "earthquakes", Name = "Earthquakes", Provider = "usgs", Units = "magnitude (provider magType); depth km", Attribution = "U.S. Geological Survey", License = "U.S. Public Domain", RefreshPolicy = "ingest every 60 s (all_day); hourly (all_week); 6 h (2.5_month)", Coverage = "global; completeness varies by region", SourceUrl = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php", Storage = "persisted" },
        new() { Id = "wildfires", Name = "Wildfires", Provider = "eonet", Units = "acres / hectares (provider unit)", Attribution = "NASA EONET and listed upstream sources", License = "NASA open data", RefreshPolicy = "ingest every 15 min (open) and hourly (closed, 30 days)", Coverage = "global, curated events", SourceUrl = "https://eonet.gsfc.nasa.gov/docs/v3", Storage = "persisted" },
        new() { Id = "cyclones", Name = "Severe storms", Provider = "eonet", Units = "kts (provider unit)", Attribution = "NASA EONET and listed upstream sources", License = "NASA open data", RefreshPolicy = "ingest every 15 min", Coverage = "global, curated events", SourceUrl = "https://eonet.gsfc.nasa.gov/docs/v3", Storage = "persisted" },
        new() { Id = "volcanoes", Name = "Volcanoes", Provider = "eonet", Units = "none", Attribution = "NASA EONET (Smithsonian GVP and others)", License = "NASA open data", RefreshPolicy = "ingest every 15 min", Coverage = "global, curated events", SourceUrl = "https://eonet.gsfc.nasa.gov/docs/v3", Storage = "persisted" },
        new() { Id = "seaLakeIce", Name = "Sea & lake ice", Provider = "eonet", Units = "NM² (provider unit)", Attribution = "NASA EONET (U.S. National Ice Center and others)", License = "NASA open data", RefreshPolicy = "ingest every 15 min", Coverage = "global, curated events", SourceUrl = "https://eonet.gsfc.nasa.gov/docs/v3", Storage = "persisted" },
        new() { Id = "weather", Name = "Wind and temperature", Provider = "nomads", Units = "m/s; °C", Attribution = "NOAA NCEP GFS", License = "U.S. Government public domain", RefreshPolicy = "latest run, cached 1 h (Next.js route)", Coverage = "global 1.0°", SourceUrl = "https://nomads.ncep.noaa.gov/", Storage = "streamed" },
        new() { Id = "imagery", Name = "Satellite imagery", Provider = "gibs", Units = "reflectance / product legend", Attribution = "NASA GIBS / EOSDIS", License = "NASA open data", RefreshPolicy = "daily UTC mosaics; tiles streamed, never stored", Coverage = "global", SourceUrl = "https://www.earthdata.nasa.gov/data/tools/gibs", Storage = "streamed" },
        new() { Id = "climate", Name = "Climate anomalies", Provider = "open-meteo-archive", Units = "°C anomaly; % of normal rainfall", Attribution = "Contains modified Copernicus Climate Change Service information; Open-Meteo", License = "CC BY 4.0", RefreshPolicy = "precomputed monthly offline", Coverage = "Philippine region only", SourceUrl = "https://open-meteo.com/en/docs/historical-weather-api", Storage = "streamed" },
    ];
}
