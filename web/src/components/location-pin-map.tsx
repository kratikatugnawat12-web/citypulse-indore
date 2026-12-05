"use client";

import { useEffect, useRef } from "react";
import { getActiveCity } from "@/config/city.config";

interface LocationPinMapProps {
  lat: number;
  lon: number;
  onChange: (lat: number, lon: number) => void;
}

interface GenericMap {
  flyTo: (opts: { center: [number, number]; zoom?: number; duration?: number }) => void;
  remove: () => void;
}

interface GenericMarker {
  setLngLat: (coords: [number, number]) => void;
  remove: () => void;
}

export function LocationPinMap({ lat, lon, onChange }: LocationPinMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GenericMap | null>(null);
  const markerRef = useRef<GenericMarker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const city = getActiveCity();
  const mapboxToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim() || "";

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;

    const bboxGeoJson = {
      type: "Feature" as const,
      properties: {},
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
      [city.bbox.west - 0.05, city.bbox.south - 0.04],
      [city.bbox.east + 0.05, city.bbox.north + 0.04],
    ];

    async function init() {
      try {
        if (mapboxToken) {
          const mapboxgl = (await import("mapbox-gl")).default;
          await import("mapbox-gl/dist/mapbox-gl.css");
          if (disposed || !containerRef.current) return;
          mapboxgl.accessToken = mapboxToken;
          const map = new mapboxgl.Map({
            container: containerRef.current,
            style: "mapbox://styles/mapbox/dark-v11",
            center: [lon, lat],
            zoom: 13.5,
            maxBounds,
          });
          map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
          map.on("load", () => {
            if (disposed) return;
            map.addSource("indore-bbox", { type: "geojson", data: bboxGeoJson });
            map.addLayer({
              id: "indore-bbox-line",
              type: "line",
              source: "indore-bbox",
              paint: {
                "line-color": "#A68A55",
                "line-width": 1.4,
                "line-dasharray": [4, 3],
                "line-opacity": 0.8,
              },
            });
          });
          const marker = new mapboxgl.Marker({ color: "#B86F50", draggable: true })
            .setLngLat([lon, lat])
            .addTo(map);
          marker.on("dragend", () => {
            const pos = marker.getLngLat();
            onChangeRef.current(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
          });
          map.on("click", (e) => {
            marker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
            onChangeRef.current(Number(e.lngLat.lat.toFixed(6)), Number(e.lngLat.lng.toFixed(6)));
          });
          mapRef.current = map;
          markerRef.current = marker;
        } else {
          const maplibregl = (await import("maplibre-gl")).default;
          await import("maplibre-gl/dist/maplibre-gl.css");
          if (disposed || !containerRef.current) return;
          const map = new maplibregl.Map({
            container: containerRef.current,
            style: {
              version: 8,
              sources: {
                cartoDark: {
                  type: "raster",
                  tiles: [
                    "https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
                    "https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
                  ],
                  tileSize: 256,
                  attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
                },
                indoreBbox: { type: "geojson", data: bboxGeoJson },
              },
              layers: [
                { id: "tiles", type: "raster", source: "cartoDark" },
                {
                  id: "bbox-line",
                  type: "line",
                  source: "indoreBbox",
                  paint: {
                    "line-color": "#A68A55",
                    "line-width": 1.4,
                    "line-dasharray": [4, 3],
                    "line-opacity": 0.8,
                  },
                },
              ],
            },
            center: [lon, lat],
            zoom: 13.5,
            maxBounds,
          });
          map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
          const marker = new maplibregl.Marker({ color: "#B86F50", draggable: true })
            .setLngLat([lon, lat])
            .addTo(map);
          marker.on("dragend", () => {
            const pos = marker.getLngLat();
            onChangeRef.current(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
          });
          map.on("click", (e) => {
            marker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
            onChangeRef.current(Number(e.lngLat.lat.toFixed(6)), Number(e.lngLat.lng.toFixed(6)));
          });
          mapRef.current = map;
          markerRef.current = marker;
        }
      } catch {
        // Fallback grid remains visible if WebGL is unavailable.
      }
    }

    init();
    return () => {
      disposed = true;
      markerRef.current?.remove();
      mapRef.current?.remove();
      markerRef.current = null;
      mapRef.current = null;
    };
    // Intentionally mount once for the active city; pin updates handled in effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.slug, mapboxToken]);

  useEffect(() => {
    markerRef.current?.setLngLat([lon, lat]);
    mapRef.current?.flyTo({ center: [lon, lat], duration: 350 });
  }, [lat, lon]);

  return (
    <div className="relative h-64 w-full overflow-hidden rounded-sm border border-line-strong bg-forest-deep shadow-editorial">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, #A68A55 1px, transparent 1px), linear-gradient(to bottom, #A68A55 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
