"use client";

import { useEffect, useRef, useState } from "react";
import { getActiveCity } from "@/config/city.config";
import type { IncidentSummary } from "@/lib/incidents";
import type { SelectedRiskHex } from "@/lib/risk";

export interface OptionalGeoJson {
  type: "FeatureCollection";
  features: unknown[];
}

interface IndoreMapCanvasProps {
  interactive?: boolean;
  className?: string;
  incidents?: IncidentSummary[];
  selectedIncidentId?: string | null;
  showIncidentsLayer?: boolean;
  showBoundaryLayer?: boolean;
  showWaterwaysLayer?: boolean;
  showLowLyingLayer?: boolean;
  showHotspotsLayer?: boolean;
  showWardsLayer?: boolean;
  showRiskLayer?: boolean;
  waterwaysGeoJson?: OptionalGeoJson;
  lowLyingGeoJson?: OptionalGeoJson;
  hotspotsGeoJson?: OptionalGeoJson;
  wardsGeoJson?: OptionalGeoJson;
  riskGeoJson?: OptionalGeoJson;
  onSelectIncident?: (incidentId: string) => void;
  onSelectRiskHex?: (hex: SelectedRiskHex) => void;
  onCursorMove?: (coords: { lat: number; lon: number }) => void;
}

const EMPTY_FC: OptionalGeoJson = { type: "FeatureCollection", features: [] };

interface MapSourceLike {
  setData: (data: unknown) => void;
}

interface MapLike {
  getSource: (id: string) => MapSourceLike | undefined;
  getLayer: (id: string) => unknown;
  setLayoutProperty: (layerId: string, name: string, value: string) => void;
  setFilter: (layerId: string, filter: unknown) => void;
  flyTo: (opts: { center: [number, number]; zoom?: number; duration?: number }) => void;
  remove: () => void;
}

function buildIncidentsGeoJson(incidents: IncidentSummary[]) {
  return {
    type: "FeatureCollection" as const,
    features: incidents.map((inc) => ({
      type: "Feature" as const,
      id: inc.id,
      properties: {
        id: inc.id,
        short_code: inc.short_code,
        category: inc.category,
        status: inc.status,
        reporter_count: inc.reporter_count,
      },
      geometry: {
        type: "Point" as const,
        coordinates: [inc.lon, inc.lat],
      },
    })),
  };
}

/**
 * Renders the real Indore basemap bounded to the configured bounding box,
 * plus live clustered incident markers and optional OSM/DEM/GeoPulse/Ward layers.
 */
export function IndoreMapCanvas({
  interactive = true,
  className = "",
  incidents = [],
  selectedIncidentId = null,
  showIncidentsLayer = true,
  showBoundaryLayer = true,
  showWaterwaysLayer = false,
  showLowLyingLayer = false,
  showHotspotsLayer = false,
  showWardsLayer = false,
  showRiskLayer = false,
  waterwaysGeoJson = EMPTY_FC,
  lowLyingGeoJson = EMPTY_FC,
  hotspotsGeoJson = EMPTY_FC,
  wardsGeoJson = EMPTY_FC,
  riskGeoJson = EMPTY_FC,
  onSelectIncident,
  onSelectRiskHex,
  onCursorMove,
}: IndoreMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLike | null>(null);
  const loadedRef = useRef(false);

  const incidentsRef = useRef(incidents);
  incidentsRef.current = incidents;
  const waterwaysRef = useRef(waterwaysGeoJson);
  waterwaysRef.current = waterwaysGeoJson;
  const lowLyingRef = useRef(lowLyingGeoJson);
  lowLyingRef.current = lowLyingGeoJson;
  const hotspotsRef = useRef(hotspotsGeoJson);
  hotspotsRef.current = hotspotsGeoJson;
  const wardsRef = useRef(wardsGeoJson);
  wardsRef.current = wardsGeoJson;
  const riskRef = useRef(riskGeoJson);
  riskRef.current = riskGeoJson;
  const selectedRef = useRef(selectedIncidentId);
  selectedRef.current = selectedIncidentId;
  const onSelectRef = useRef(onSelectIncident);
  onSelectRef.current = onSelectIncident;
  const onSelectRiskRef = useRef(onSelectRiskHex);
  onSelectRiskRef.current = onSelectRiskHex;

  const [engineLabel, setEngineLabel] = useState<"mapbox" | "osm" | "fallback">("osm");
  const city = getActiveCity();
  const mapboxToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim() || "";

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;
    loadedRef.current = false;

    const bboxGeoJson = {
      type: "Feature" as const,
      properties: { name: `${city.name} operational boundary` },
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [city.bbox.west, city.bbox.south],
            [city.bbox.east, city.bbox.south],
            [city.bbox.east, city.bbox.north],
            [city.bbox.west, city.bbox.north],
            [city.bbox.west, city.bbox.south],
          ],
        ],
      },
    };

    const maxBounds: [[number, number], [number, number]] = [
      [city.bbox.west - 0.08, city.bbox.south - 0.06],
      [city.bbox.east + 0.08, city.bbox.north + 0.06],
    ];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    function attachOperationalLayers(map: any) {
      // 1. Low-lying DEM H3 cells (bottom overlay)
      map.addSource("low-lying-dem", { type: "geojson", data: lowLyingRef.current });
      map.addLayer({
        id: "low-lying-fill",
        type: "fill",
        source: "low-lying-dem",
        layout: { visibility: showLowLyingLayer ? "visible" : "none" },
        paint: {
          "fill-color": "#3d7a94",
          "fill-opacity": 0.25,
        },
      });
      map.addLayer({
        id: "low-lying-outline",
        type: "line",
        source: "low-lying-dem",
        layout: { visibility: showLowLyingLayer ? "visible" : "none" },
        paint: {
          "line-color": "#4f97b5",
          "line-width": 0.7,
          "line-opacity": 0.5,
        },
      });

      // 2. Imported Indore ward polygons
      map.addSource("indore-wards", { type: "geojson", data: wardsRef.current });
      map.addLayer({
        id: "wards-outline",
        type: "line",
        source: "indore-wards",
        layout: { visibility: showWardsLayer ? "visible" : "none" },
        paint: {
          "line-color": "#a7b0aa",
          "line-width": 1.2,
          "line-opacity": 0.75,
        },
      });

      // 3. OSM Waterways & Khan/Saraswati nullahs
      map.addSource("osm-waterways", { type: "geojson", data: waterwaysRef.current });
      map.addLayer({
        id: "waterways-line",
        type: "line",
        source: "osm-waterways",
        layout: { visibility: showWaterwaysLayer ? "visible" : "none" },
        paint: {
          "line-color": [
            "case",
            ["==", ["get", "is_priority_waterway"], true],
            "#5eb3d1",
            "#2d6b80",
          ],
          "line-width": ["case", ["==", ["get", "is_priority_waterway"], true], 2.5, 1.3],
          "line-opacity": 0.85,
        },
      });

      // 4. GeoPulse H3 incident hotspots
      map.addSource("geopulse-hotspots", { type: "geojson", data: hotspotsRef.current });
      map.addLayer({
        id: "hotspots-fill",
        type: "fill",
        source: "geopulse-hotspots",
        layout: { visibility: showHotspotsLayer ? "visible" : "none" },
        paint: {
          "fill-color": "#B86F50",
          "fill-opacity": 0.32,
        },
      });
      map.addLayer({
        id: "hotspots-outline",
        type: "line",
        source: "geopulse-hotspots",
        layout: { visibility: showHotspotsLayer ? "visible" : "none" },
        paint: {
          "line-color": "#D8C6AA",
          "line-width": 1.2,
          "line-opacity": 0.85,
        },
      });

      // 4b. RiskCast 48h / 7d H3 risk heatmap
      map.addSource("riskcast-hexes", { type: "geojson", data: riskRef.current });
      map.addLayer({
        id: "riskcast-fill",
        type: "fill",
        source: "riskcast-hexes",
        layout: { visibility: showRiskLayer ? "visible" : "none" },
        paint: {
          "fill-color": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "probability"], 0],
            0.0,
            "#1E6B52",
            0.25,
            "#A68A55",
            0.5,
            "#B86F50",
            0.75,
            "#A63D33",
          ],
          "fill-opacity": 0.44,
        },
      });
      map.addLayer({
        id: "riskcast-outline",
        type: "line",
        source: "riskcast-hexes",
        layout: { visibility: showRiskLayer ? "visible" : "none" },
        paint: {
          "line-color": "#F5F0E7",
          "line-width": 0.65,
          "line-opacity": 0.35,
        },
      });

      // 5. Clustered incidents
      map.addSource("incidents", {
        type: "geojson",
        data: buildIncidentsGeoJson(incidentsRef.current),
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 42,
      });

      map.addLayer({
        id: "incident-clusters",
        type: "circle",
        source: "incidents",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#B86F50",
          "circle-radius": ["step", ["get", "point_count"], 15, 10, 20, 30, 26],
          "circle-opacity": 0.92,
          "circle-stroke-width": 1.8,
          "circle-stroke-color": "#F5F0E7",
        },
      });

      map.addLayer({
        id: "incident-cluster-count",
        type: "symbol",
        source: "incidents",
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-size": 11,
        },
        paint: {
          "text-color": "#FAF7F1",
        },
      });

      map.addLayer({
        id: "incident-points",
        type: "circle",
        source: "incidents",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-radius": 7.5,
          "circle-color": [
            "match",
            ["get", "status"],
            "reported",
            "#B86F50",
            "verified",
            "#A68A55",
            "assigned",
            "#2D6E5C",
            "in_progress",
            "#A63D33",
            "resolved",
            "#1E6B52",
            "#B86F50",
          ],
          "circle-stroke-width": 1.8,
          "circle-stroke-color": "#F5F0E7",
        },
      });

      map.addLayer({
        id: "incident-selected-ring",
        type: "circle",
        source: "incidents",
        filter: ["==", ["get", "id"], selectedRef.current ?? ""],
        paint: {
          "circle-radius": 13,
          "circle-color": "transparent",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#F5F0E7",
        },
      });

      if (interactive) {
        map.on(
          "click",
          "incident-points",
          (e: { features?: Array<{ properties?: { id?: string } }> }) => {
            const id = e.features?.[0]?.properties?.id;
            if (id && onSelectRef.current) {
              onSelectRef.current(id);
            }
          },
        );

        map.on(
          "click",
          "incident-clusters",
          (e: {
            point: unknown;
            features?: Array<{
              properties?: { cluster_id?: number };
              geometry?: { coordinates?: [number, number] };
            }>;
          }) => {
            const feature = e.features?.[0];
            const clusterId = feature?.properties?.cluster_id;
            const coords = feature?.geometry?.coordinates;
            const src = map.getSource("incidents");
            if (
              clusterId !== undefined &&
              coords &&
              src &&
              typeof src.getClusterExpansionZoom === "function"
            ) {
              src.getClusterExpansionZoom(clusterId, (err: unknown, zoom: number) => {
                if (err || typeof zoom !== "number") return;
                map.flyTo({ center: coords, zoom, duration: 300 });
              });
            }
          },
        );

        map.on(
          "click",
          "riskcast-fill",
          (e: { features?: Array<{ properties?: Record<string, unknown> }> }) => {
            const props = e.features?.[0]?.properties;
            if (!props || !onSelectRiskRef.current) return;
            let parsedFactors = props.top_factors;
            if (typeof parsedFactors === "string") {
              try {
                parsedFactors = JSON.parse(parsedFactors);
              } catch {
                parsedFactors = [];
              }
            }
            onSelectRiskRef.current({
              h3_index: String(props.h3_index ?? ""),
              category: String(props.category ?? "WTR") as SelectedRiskHex["category"],
              horizon_hours: Number(props.horizon_hours ?? 48),
              probability: Number(props.probability ?? 0),
              risk_band: String(props.risk_band ?? "low"),
              is_baseline: Boolean(props.is_baseline),
              model_version: String(props.model_version ?? ""),
              top_factors: Array.isArray(parsedFactors) ? parsedFactors : [],
            });
          },
        );

        for (const layer of ["incident-points", "incident-clusters", "riskcast-fill"]) {
          map.on("mouseenter", layer, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layer, () => {
            map.getCanvas().style.cursor = "";
          });
        }
      }
    }

    async function mount() {
      try {
        if (mapboxToken) {
          const mapboxgl = (await import("mapbox-gl")).default;
          await import("mapbox-gl/dist/mapbox-gl.css");
          if (disposed || !containerRef.current) return;
          mapboxgl.accessToken = mapboxToken;
          const map = new mapboxgl.Map({
            container: containerRef.current,
            style: "mapbox://styles/mapbox/dark-v11",
            center: [city.centerLon, city.centerLat],
            zoom: interactive ? city.defaultZoom : 11.4,
            maxBounds,
            interactive,
            attributionControl: interactive,
          });
          setEngineLabel("mapbox");
          if (interactive) {
            map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "bottom-left");
            map.addControl(new mapboxgl.ScaleControl({ unit: "metric" }), "bottom-left");
          }
          map.on("load", () => {
            if (disposed) return;
            map.addSource("city-bbox", { type: "geojson", data: bboxGeoJson });
            map.addLayer({
              id: "city-bbox-outline",
              type: "line",
              source: "city-bbox",
              paint: {
                "line-color": "#A68A55",
                "line-width": 1.4,
                "line-dasharray": [4, 3],
                "line-opacity": 0.78,
              },
            });
            attachOperationalLayers(map);
            loadedRef.current = true;
          });
          if (onCursorMove) {
            map.on("mousemove", (e) => onCursorMove({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
          }
          mapRef.current = map as unknown as MapLike;
        } else {
          const maplibregl = (await import("maplibre-gl")).default;
          await import("maplibre-gl/dist/maplibre-gl.css");
          if (disposed || !containerRef.current) return;
          const map = new maplibregl.Map({
            container: containerRef.current,
            style: {
              version: 8,
              glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
              sources: {
                cartoDark: {
                  type: "raster",
                  tiles: [
                    "https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
                    "https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
                    "https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
                  ],
                  tileSize: 256,
                  attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
                },
                cityBbox: {
                  type: "geojson",
                  data: bboxGeoJson,
                },
              },
              layers: [
                {
                  id: "carto-dark-tiles",
                  type: "raster",
                  source: "cartoDark",
                  minzoom: 0,
                  maxzoom: 19,
                },
                {
                  id: "city-bbox-outline",
                  type: "line",
                  source: "cityBbox",
                  paint: {
                    "line-color": "#A68A55",
                    "line-width": 1.4,
                    "line-dasharray": [4, 3],
                    "line-opacity": 0.78,
                  },
                },
              ],
            },
            center: [city.centerLon, city.centerLat],
            zoom: interactive ? city.defaultZoom : 11.4,
            maxBounds,
            interactive,
            attributionControl: interactive ? undefined : false,
          });
          setEngineLabel("osm");
          if (interactive) {
            map.addControl(
              new maplibregl.NavigationControl({ showCompass: false }),
              "bottom-left",
            );
            map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
          }
          map.on("load", () => {
            if (disposed) return;
            attachOperationalLayers(map);
            loadedRef.current = true;
          });
          if (onCursorMove) {
            map.on("mousemove", (e) => onCursorMove({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
          }
          mapRef.current = map as unknown as MapLike;
        }
      } catch {
        if (!disposed) setEngineLabel("fallback");
      }
    }

    mount();
    return () => {
      disposed = true;
      loadedRef.current = false;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // Mount once per city/token/mode; dynamic updates handled in dedicated effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, interactive, mapboxToken, onCursorMove]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.getSource("incidents")?.setData(buildIncidentsGeoJson(incidents));
  }, [incidents]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.getSource("osm-waterways")?.setData(waterwaysGeoJson);
  }, [waterwaysGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.getSource("low-lying-dem")?.setData(lowLyingGeoJson);
  }, [lowLyingGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.getSource("geopulse-hotspots")?.setData(hotspotsGeoJson);
  }, [hotspotsGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.getSource("indore-wards")?.setData(wardsGeoJson);
  }, [wardsGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.getSource("riskcast-hexes")?.setData(riskGeoJson);
  }, [riskGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("incident-selected-ring")) {
      map.setFilter("incident-selected-ring", ["==", ["get", "id"], selectedIncidentId ?? ""]);
    }
    if (selectedIncidentId) {
      const target = incidents.find((i) => i.id === selectedIncidentId);
      if (target) {
        map.flyTo({ center: [target.lon, target.lat], zoom: 14.5, duration: 400 });
      }
    }
  }, [selectedIncidentId, incidents]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const setVis = (ids: string[], visible: boolean) => {
      const v = visible ? "visible" : "none";
      for (const id of ids) {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", v);
      }
    };
    setVis(
      [
        "incident-clusters",
        "incident-cluster-count",
        "incident-points",
        "incident-selected-ring",
      ],
      showIncidentsLayer,
    );
    setVis(["city-bbox-outline"], showBoundaryLayer);
    setVis(["waterways-line"], showWaterwaysLayer);
    setVis(["low-lying-fill", "low-lying-outline"], showLowLyingLayer);
    setVis(["hotspots-fill", "hotspots-outline"], showHotspotsLayer);
    setVis(["wards-outline"], showWardsLayer);
    setVis(["riskcast-fill", "riskcast-outline"], showRiskLayer);
  }, [
    showIncidentsLayer,
    showBoundaryLayer,
    showWaterwaysLayer,
    showLowLyingLayer,
    showHotspotsLayer,
    showWardsLayer,
    showRiskLayer,
  ]);

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-forest-deep ${className}`}
      data-map-engine={engineLabel}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, #A68A55 1px, transparent 1px), linear-gradient(to bottom, #A68A55 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
