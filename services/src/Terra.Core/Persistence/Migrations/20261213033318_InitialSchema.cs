using System;
using Microsoft.EntityFrameworkCore.Migrations;
using NetTopologySuite.Geometries;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace Terra.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:PostgresExtension:postgis", ",,");

            migrationBuilder.CreateTable(
                name: "events",
                columns: table => new
                {
                    id = table.Column<string>(type: "character varying(96)", maxLength: 96, nullable: false),
                    provider = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    provider_id = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    category = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    title = table.Column<string>(type: "text", nullable: false),
                    geometry = table.Column<Geometry>(type: "geometry(Geometry,4326)", nullable: false),
                    anchor = table.Column<Point>(type: "geometry(Point,4326)", nullable: false),
                    observed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    fetched_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    valid_from = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    valid_to = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    magnitude = table.Column<double>(type: "double precision", nullable: true),
                    unit = table.Column<string>(type: "text", nullable: true),
                    depth_km = table.Column<double>(type: "double precision", nullable: true),
                    source_url = table.Column<string>(type: "text", nullable: true),
                    quality = table.Column<string>(type: "text", nullable: true),
                    sources = table.Column<string>(type: "jsonb", nullable: false),
                    raw_metadata = table.Column<string>(type: "jsonb", nullable: false),
                    content_hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    revision = table.Column<int>(type: "integer", nullable: false, defaultValue: 1),
                    first_seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    last_seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    changed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_events", x => x.id);
                    table.CheckConstraint("ck_events_id", "id = provider || ':' || provider_id");
                });

            migrationBuilder.CreateTable(
                name: "ingestion_runs",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    provider = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    feed = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    started_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    finished_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    source_updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    attempts = table.Column<int>(type: "integer", nullable: false),
                    fetched = table.Column<int>(type: "integer", nullable: false),
                    inserted = table.Column<int>(type: "integer", nullable: false),
                    updated = table.Column<int>(type: "integer", nullable: false),
                    unchanged = table.Column<int>(type: "integer", nullable: false),
                    rejected = table.Column<int>(type: "integer", nullable: false),
                    excluded = table.Column<int>(type: "integer", nullable: false),
                    observations_added = table.Column<int>(type: "integer", nullable: false),
                    error = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ingestion_runs", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "layer_catalog",
                columns: table => new
                {
                    id = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    provider = table.Column<string>(type: "text", nullable: false),
                    units = table.Column<string>(type: "text", nullable: true),
                    attribution = table.Column<string>(type: "text", nullable: false),
                    license = table.Column<string>(type: "text", nullable: false),
                    refresh_policy = table.Column<string>(type: "text", nullable: false),
                    coverage = table.Column<string>(type: "text", nullable: false),
                    source_url = table.Column<string>(type: "text", nullable: false),
                    storage = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_layer_catalog", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "event_observations",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    event_id = table.Column<string>(type: "character varying(96)", maxLength: 96, nullable: false),
                    observed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    geometry = table.Column<Geometry>(type: "geometry(Geometry,4326)", nullable: false),
                    magnitude = table.Column<double>(type: "double precision", nullable: true),
                    unit = table.Column<string>(type: "text", nullable: true),
                    attributes = table.Column<string>(type: "jsonb", nullable: false),
                    observation_key = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_event_observations", x => x.id);
                    table.ForeignKey(
                        name: "fk_event_observations_events_event_id",
                        column: x => x.event_id,
                        principalTable: "events",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.InsertData(
                table: "layer_catalog",
                columns: new[] { "id", "attribution", "coverage", "license", "name", "provider", "refresh_policy", "source_url", "storage", "units" },
                values: new object[,]
                {
                    { "climate", "Contains modified Copernicus Climate Change Service information; Open-Meteo", "Philippine region only", "CC BY 4.0", "Climate anomalies", "open-meteo-archive", "precomputed monthly offline", "https://open-meteo.com/en/docs/historical-weather-api", "streamed", "°C anomaly; % of normal rainfall" },
                    { "cyclones", "NASA EONET and listed upstream sources", "global, curated events", "NASA open data", "Severe storms", "eonet", "ingest every 15 min", "https://eonet.gsfc.nasa.gov/docs/v3", "persisted", "kts (provider unit)" },
                    { "earthquakes", "U.S. Geological Survey", "global; completeness varies by region", "U.S. Public Domain", "Earthquakes", "usgs", "ingest every 60 s (all_day); hourly (all_week); 6 h (2.5_month)", "https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php", "persisted", "magnitude (provider magType); depth km" },
                    { "imagery", "NASA GIBS / EOSDIS", "global", "NASA open data", "Satellite imagery", "gibs", "daily UTC mosaics; tiles streamed, never stored", "https://www.earthdata.nasa.gov/data/tools/gibs", "streamed", "reflectance / product legend" },
                    { "seaLakeIce", "NASA EONET (U.S. National Ice Center and others)", "global, curated events", "NASA open data", "Sea & lake ice", "eonet", "ingest every 15 min", "https://eonet.gsfc.nasa.gov/docs/v3", "persisted", "NM² (provider unit)" },
                    { "volcanoes", "NASA EONET (Smithsonian GVP and others)", "global, curated events", "NASA open data", "Volcanoes", "eonet", "ingest every 15 min", "https://eonet.gsfc.nasa.gov/docs/v3", "persisted", "none" },
                    { "weather", "NOAA NCEP GFS", "global 1.0°", "U.S. Government public domain", "Wind and temperature", "nomads", "latest run, cached 1 h (Next.js route)", "https://nomads.ncep.noaa.gov/", "streamed", "m/s; °C" },
                    { "wildfires", "NASA EONET and listed upstream sources", "global, curated events", "NASA open data", "Wildfires", "eonet", "ingest every 15 min (open) and hourly (closed, 30 days)", "https://eonet.gsfc.nasa.gov/docs/v3", "persisted", "acres / hectares (provider unit)" }
                });

            migrationBuilder.CreateIndex(
                name: "ix_event_observations_event_id_observation_key",
                table: "event_observations",
                columns: new[] { "event_id", "observation_key" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_event_observations_event_id_observed_at",
                table: "event_observations",
                columns: new[] { "event_id", "observed_at" });

            migrationBuilder.CreateIndex(
                name: "ix_event_observations_geometry",
                table: "event_observations",
                column: "geometry")
                .Annotation("Npgsql:IndexMethod", "gist");

            migrationBuilder.CreateIndex(
                name: "ix_events_anchor",
                table: "events",
                column: "anchor")
                .Annotation("Npgsql:IndexMethod", "gist");

            migrationBuilder.CreateIndex(
                name: "ix_events_category_observed_at",
                table: "events",
                columns: new[] { "category", "observed_at" });

            migrationBuilder.CreateIndex(
                name: "ix_events_geometry",
                table: "events",
                column: "geometry")
                .Annotation("Npgsql:IndexMethod", "gist");

            migrationBuilder.CreateIndex(
                name: "ix_events_last_seen_at",
                table: "events",
                column: "last_seen_at");

            migrationBuilder.CreateIndex(
                name: "ix_events_observed_at",
                table: "events",
                column: "observed_at");

            migrationBuilder.CreateIndex(
                name: "ix_events_provider_provider_id",
                table: "events",
                columns: new[] { "provider", "provider_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_ingestion_runs_provider_started_at",
                table: "ingestion_runs",
                columns: new[] { "provider", "started_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "event_observations");

            migrationBuilder.DropTable(
                name: "ingestion_runs");

            migrationBuilder.DropTable(
                name: "layer_catalog");

            migrationBuilder.DropTable(
                name: "events");
        }
    }
}
