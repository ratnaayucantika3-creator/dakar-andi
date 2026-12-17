import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

if (typeof window !== 'undefined') {
  maplibregl.setWorkerUrl(`${import.meta.env.BASE_URL}maplibre-gl-worker.mjs`);
}

import {
  ArrowUpDown,
  CircleDot,
  Compass,
  Crosshair,
  Flame,
  Hexagon,
  MapPin,
  Maximize2,
  Minus,
  Phone,
  Plus,
  RotateCcw,
  RotateCw,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { MapPoint } from '../types';
import { AutocompleteCombobox, type ComboboxOption } from './AutocompleteCombobox';

interface IndonesiaMapProps {
  points: MapPoint[];
  selectedOfficeId: number | null;
  onSelectOffice: (officeId: number | null) => void;
  onJumpToEmployees: (officeId: number, contractStatus?: string) => void;
}

const STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/liberty';
const STYLE_DARK = 'https://tiles.openfreemap.org/styles/fiord';
const DEFAULT_CENTER: [number, number] = [110.22, -7.24];
const DEFAULT_ZOOM = 7.6;
const TILT_PITCH_3D = 46;
const TILT_BEARING_3D = -12;
const FONT_STACK = ['Noto Sans Regular'];

const SEVERITY_COLORS = {
  merah: { fill: '#dc2626', glow: '#f87171', border: '#fecaca', label: 'Kritis (<7 hr)' },
  kuning: { fill: '#ea580c', glow: '#fb923c', border: '#fed7aa', label: 'Warning (7–30 hr)' },
  hijau: { fill: '#0056d6', glow: '#38bdf8', border: '#bae6fd', label: 'Aman (>30 hr)' },
};

type MapVisualMode = 'area' | 'zone' | 'heatmap';

type HoverState =
  | { kind: 'point'; point: MapPoint }
  | { kind: 'cluster'; count: number; totalAktif: number; sampleNames: string[] };

function shortAreaLabel(namaArea: string): string {
  const m = /\(([^)]+)\)/.exec(namaArea);
  return m ? m[1] : namaArea;
}

function getCurrentTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function getStyleUrl(mode: 'light' | 'dark'): string {
  return mode === 'dark' ? STYLE_DARK : STYLE_LIGHT;
}

function createCirclePolygon(lon: number, lat: number, radiusKm: number, sides = 32): number[][] {
  const latDeg = radiusKm / 111.32;
  const lonDeg = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const ring: number[][] = [];
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * Math.PI * 2;
    ring.push([
      Number((lon + Math.cos(angle) * lonDeg).toFixed(6)),
      Number((lat + Math.sin(angle) * latDeg).toFixed(6)),
    ]);
  }
  return ring;
}

function buildPointsGeoJson(points: MapPoint[], selectedId: number | null) {
  return {
    type: 'FeatureCollection' as const,
    features: points.map((pt) => {
      const palette = SEVERITY_COLORS[pt.severity];
      return {
        type: 'Feature' as const,
        id: pt.id,
        properties: {
          id: pt.id,
          kode_kantor: pt.kode_kantor,
          nama_area: pt.nama_area,
          kab_kota: pt.kab_kota,
          total_aktif: pt.total_aktif,
          kontrak_merah: pt.kontrak_merah,
          kontrak_kuning: pt.kontrak_kuning,
          kontrak_hijau: pt.kontrak_hijau,
          severity: pt.severity,
          color: palette.fill,
          glow: palette.glow,
          selected: selectedId === pt.id ? 1 : 0,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [pt.longitude, pt.latitude],
        },
      };
    }),
  };
}

function buildAreaZonesGeoJson(points: MapPoint[], selectedId: number | null, sides = 32) {
  const maxAktif = Math.max(1, ...points.map((p) => p.total_aktif));
  return {
    type: 'FeatureCollection' as const,
    features: points.map((pt) => {
      const ratio = Math.sqrt(pt.total_aktif / maxAktif);
      const isSelected = selectedId === pt.id;
      const radiusKm = (isSelected ? 10.5 : 5.2 + ratio * 5.8);
      const palette = SEVERITY_COLORS[pt.severity];
      return {
        type: 'Feature' as const,
        id: pt.id,
        properties: {
          id: pt.id,
          kode_kantor: pt.kode_kantor,
          nama_area: pt.nama_area,
          total_aktif: pt.total_aktif,
          severity: pt.severity,
          color: palette.fill,
          glow: palette.glow,
          reliefHeight: isSelected ? 2400 : Math.round(650 + ratio * 1550),
          selected: isSelected ? 1 : 0,
        },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [createCirclePolygon(pt.longitude, pt.latitude, radiusKm, sides)],
        },
      };
    }),
  };
}

function buildEmptyFeatureCollection() {
  return {
    type: 'FeatureCollection' as const,
    features: [],
  };
}

export const IndonesiaMap: React.FC<IndonesiaMapProps> = React.memo(({
  points: rawPoints,
  selectedOfficeId,
  onSelectOffice,
  onJumpToEmployees,
}) => {
  const points = useMemo(
    () => rawPoints.filter((p) => (p.total_aktif ?? 0) > 0),
    [rawPoints]
  );

  const [mapMode, setMapMode] = useState<MapVisualMode>('area');
  const [is3D, setIs3D] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(getCurrentTheme);
  const [zoomDisplay, setZoomDisplay] = useState(DEFAULT_ZOOM);
  const [pitchDisplay, setPitchDisplay] = useState(0);
  const [bearingDisplay, setBearingDisplay] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [webglError, setWebglError] = useState('');
  const [hoverState, setHoverState] = useState<HoverState | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [spiderActive, setSpiderActive] = useState(false);
  const [popupDismissedId, setPopupDismissedId] = useState<number | null>(null);

  const [listSearch, setListSearch] = useState('');
  const [listSeverity, setListSeverity] = useState<'all' | 'merah' | 'kuning' | 'hijau'>('all');
  const [listSort, setListSort] = useState<'aktif' | 'kode'>('aktif');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapHostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pointsRef = useRef<MapPoint[]>(points);
  const selectedIdRef = useRef<number | null>(selectedOfficeId);
  const mapModeRef = useRef<MapVisualMode>(mapMode);
  const is3DRef = useRef<boolean>(is3D);
  const themeRef = useRef<'light' | 'dark'>(theme);
  const loadedThemeRef = useRef<'light' | 'dark'>(theme);
  const lastFlyKeyRef = useRef<string | null>(null);
  const initialFramedRef = useRef(false);
  const onSelectOfficeRef = useRef(onSelectOffice);

  pointsRef.current = points;
  selectedIdRef.current = selectedOfficeId;
  mapModeRef.current = mapMode;
  is3DRef.current = is3D;
  onSelectOfficeRef.current = onSelectOffice;

  const pointsById = useMemo(() => new Map(points.map((p) => [p.id, p])), [points]);
  const pointsByIdRef = useRef(pointsById);
  pointsByIdRef.current = pointsById;

  const selectedPoint = useMemo(
    () => (selectedOfficeId ? pointsById.get(selectedOfficeId) || null : null),
    [pointsById, selectedOfficeId]
  );

  const clearSpiderfy = useCallback((map?: MapLibreMap | null) => {
    const m = map || mapRef.current;
    if (!m) return;
    const lineSrc = m.getSource('bsm-spider-lines') as GeoJSONSource | undefined;
    const ptSrc = m.getSource('bsm-spider-points') as GeoJSONSource | undefined;
    if (lineSrc) lineSrc.setData(buildEmptyFeatureCollection());
    if (ptSrc) ptSrc.setData(buildEmptyFeatureCollection());
    setSpiderActive(false);
  }, []);

  const applyLayerVisibility = useCallback((map: MapLibreMap, mode: MapVisualMode) => {
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
      }
    };
    const isAreaMode = mode === 'area';
    const isZoneMode = mode === 'zone';
    const isHeatMode = mode === 'heatmap';

    setVis('bsm-area-zones-fill', isAreaMode);
    setVis('bsm-area-zones-ring', isAreaMode);
    setVis('bsm-clusters-pulse', isAreaMode);
    setVis('bsm-clusters', isAreaMode);
    setVis('bsm-cluster-count', isAreaMode);
    setVis('bsm-unclustered-pulse', isAreaMode);
    setVis('bsm-unclustered-ring', isAreaMode);
    setVis('bsm-unclustered', isAreaMode);
    setVis('bsm-unclustered-count', isAreaMode);
    setVis('bsm-unclustered-code', isAreaMode);

    setVis('bsm-hex-pad', isZoneMode);
    setVis('bsm-hex-outline', isZoneMode);
    setVis('bsm-hex-core', isZoneMode);
    setVis('bsm-hex-count', isZoneMode);
    setVis('bsm-hex-code', isZoneMode);

    setVis('bsm-heatmap', isHeatMode);
    setVis('bsm-heat-dots', isHeatMode);
  }, []);

  const syncMapSources = useCallback((map: MapLibreMap) => {
    const pts = pointsRef.current;
    const sel = selectedIdRef.current;

    const ptSrc = map.getSource('bsm-points') as GeoJSONSource | undefined;
    if (ptSrc) ptSrc.setData(buildPointsGeoJson(pts, sel));

    const allSrc = map.getSource('bsm-all-points') as GeoJSONSource | undefined;
    if (allSrc) allSrc.setData(buildPointsGeoJson(pts, sel));

    const areaZoneSrc = map.getSource('bsm-area-zones') as GeoJSONSource | undefined;
    if (areaZoneSrc) areaZoneSrc.setData(buildAreaZonesGeoJson(pts, sel, 36));

    const hexZoneSrc = map.getSource('bsm-hex-zones') as GeoJSONSource | undefined;
    if (hexZoneSrc) hexZoneSrc.setData(buildAreaZonesGeoJson(pts, sel, 6));
  }, []);

  const setupLayersOnStyle = useCallback(
    (map: MapLibreMap) => {
      const dark = themeRef.current === 'dark';

      try {
        map.setLight({
          anchor: 'viewport',
          color: dark ? '#e2ecff' : '#ffffff',
          intensity: dark ? 0.5 : 0.42,
          position: [1.3, 210, 40],
        });
      } catch {
      }

      if (!map.getSource('bsm-points')) {
        map.addSource('bsm-points', {
          type: 'geojson',
          data: buildPointsGeoJson(pointsRef.current, selectedIdRef.current),
          cluster: true,
          clusterMaxZoom: 11,
          clusterRadius: 34,
          clusterProperties: {
            sumAktif: ['+', ['get', 'total_aktif']],
            sumMerah: ['+', ['get', 'kontrak_merah']],
            sumKuning: ['+', ['get', 'kontrak_kuning']],
          },
        });
      }

      if (!map.getSource('bsm-all-points')) {
        map.addSource('bsm-all-points', {
          type: 'geojson',
          data: buildPointsGeoJson(pointsRef.current, selectedIdRef.current),
        });
      }

      if (!map.getSource('bsm-area-zones')) {
        map.addSource('bsm-area-zones', {
          type: 'geojson',
          data: buildAreaZonesGeoJson(pointsRef.current, selectedIdRef.current, 36),
        });
      }

      if (!map.getSource('bsm-hex-zones')) {
        map.addSource('bsm-hex-zones', {
          type: 'geojson',
          data: buildAreaZonesGeoJson(pointsRef.current, selectedIdRef.current, 6),
        });
      }

      if (!map.getSource('bsm-spider-lines')) {
        map.addSource('bsm-spider-lines', {
          type: 'geojson',
          data: buildEmptyFeatureCollection(),
        });
      }

      if (!map.getSource('bsm-spider-points')) {
        map.addSource('bsm-spider-points', {
          type: 'geojson',
          data: buildEmptyFeatureCollection(),
        });
      }

      if (!map.getLayer('bsm-area-zones-fill')) {
        map.addLayer({
          id: 'bsm-area-zones-fill',
          type: 'fill',
          source: 'bsm-area-zones',
          paint: {
            'fill-color': ['get', 'color'],
            'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.24, 0.1],
          },
        });
      }

      if (!map.getLayer('bsm-area-zones-ring')) {
        map.addLayer({
          id: 'bsm-area-zones-ring',
          type: 'line',
          source: 'bsm-area-zones',
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['case', ['==', ['get', 'selected'], 1], 2.2, 1.15],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.82, 0.36],
            'line-dasharray': [2.5, 2],
          },
        });
      }

      if (!map.getLayer('bsm-clusters-pulse')) {
        map.addLayer({
          id: 'bsm-clusters-pulse',
          type: 'circle',
          source: 'bsm-points',
          filter: ['has', 'point_count'],
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['get', 'point_count'], 2, 20, 10, 29],
            'circle-color': [
              'case',
              ['>', ['get', 'sumMerah'], 0],
              '#dc2626',
              ['>', ['get', 'sumKuning'], 0],
              '#ea580c',
              '#0056d6',
            ],
            'circle-opacity': 0.22,
            'circle-blur': 0.35,
          },
        });
      }

      if (!map.getLayer('bsm-clusters')) {
        map.addLayer({
          id: 'bsm-clusters',
          type: 'circle',
          source: 'bsm-points',
          filter: ['has', 'point_count'],
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['get', 'point_count'], 2, 13.5, 10, 19.5],
            'circle-color': [
              'case',
              ['>', ['get', 'sumMerah'], 0],
              '#dc2626',
              ['>', ['get', 'sumKuning'], 0],
              '#ea580c',
              '#0056d6',
            ],
            'circle-opacity': 0.9,
            'circle-stroke-width': 1.8,
            'circle-stroke-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-cluster-count')) {
        map.addLayer({
          id: 'bsm-cluster-count',
          type: 'symbol',
          source: 'bsm-points',
          filter: ['has', 'point_count'],
          layout: {
            'text-font': FONT_STACK,
            'text-field': ['to-string', ['get', 'sumAktif']],
            'text-size': 10.5,
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-unclustered-pulse')) {
        map.addLayer({
          id: 'bsm-unclustered-pulse',
          type: 'circle',
          source: 'bsm-points',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-radius': ['case', ['==', ['get', 'selected'], 1], 24, 15],
            'circle-color': ['get', 'glow'],
            'circle-opacity': ['case', ['==', ['get', 'selected'], 1], 0.36, 0.16],
            'circle-blur': 0.45,
          },
        });
      }

      if (!map.getLayer('bsm-unclustered-ring')) {
        map.addLayer({
          id: 'bsm-unclustered-ring',
          type: 'circle',
          source: 'bsm-points',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['get', 'total_aktif'],
              1,
              ['case', ['==', ['get', 'selected'], 1], 14.5, 11.5],
              6,
              ['case', ['==', ['get', 'selected'], 1], 17, 13.5],
              12,
              ['case', ['==', ['get', 'selected'], 1], 19.5, 15.5],
            ],
            'circle-color': 'rgba(0,0,0,0)',
            'circle-stroke-width': ['case', ['==', ['get', 'selected'], 1], 2, 1],
            'circle-stroke-color': ['get', 'color'],
            'circle-stroke-opacity': ['case', ['==', ['get', 'selected'], 1], 0.85, 0.42],
          },
        });
      }

      if (!map.getLayer('bsm-unclustered')) {
        map.addLayer({
          id: 'bsm-unclustered',
          type: 'circle',
          source: 'bsm-points',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['get', 'total_aktif'],
              1,
              8.5,
              6,
              10.5,
              12,
              13,
            ],
            'circle-color': ['get', 'color'],
            'circle-opacity': 0.9,
            'circle-stroke-width': ['case', ['==', ['get', 'selected'], 1], 2.4, 1.5],
            'circle-stroke-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-unclustered-count')) {
        map.addLayer({
          id: 'bsm-unclustered-count',
          type: 'symbol',
          source: 'bsm-points',
          filter: ['!', ['has', 'point_count']],
          layout: {
            'text-font': FONT_STACK,
            'text-field': ['to-string', ['get', 'total_aktif']],
            'text-size': 9.5,
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-unclustered-code')) {
        map.addLayer({
          id: 'bsm-unclustered-code',
          type: 'symbol',
          source: 'bsm-points',
          filter: ['!', ['has', 'point_count']],
          minzoom: 9.6,
          layout: {
            'text-font': FONT_STACK,
            'text-field': ['get', 'kode_kantor'],
            'text-size': 9.5,
            'text-offset': [0, 1.55],
            'text-anchor': 'top',
          },
          paint: {
            'text-color': dark ? '#f8fafc' : '#0f172a',
            'text-halo-color': dark ? '#0b1120' : '#ffffff',
            'text-halo-width': 2,
          },
        });
      }

      if (!map.getLayer('bsm-hex-pad')) {
        map.addLayer({
          id: 'bsm-hex-pad',
          type: 'fill-extrusion',
          source: 'bsm-hex-zones',
          paint: {
            'fill-extrusion-color': ['get', 'color'],
            'fill-extrusion-height': ['get', 'reliefHeight'],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': ['case', ['==', ['get', 'selected'], 1], 0.56, 0.34],
            'fill-extrusion-vertical-gradient': true,
          },
        });
      }

      if (!map.getLayer('bsm-hex-outline')) {
        map.addLayer({
          id: 'bsm-hex-outline',
          type: 'line',
          source: 'bsm-hex-zones',
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['case', ['==', ['get', 'selected'], 1], 2.2, 1.3],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.95, 0.65],
          },
        });
      }

      if (!map.getLayer('bsm-hex-core')) {
        map.addLayer({
          id: 'bsm-hex-core',
          type: 'circle',
          source: 'bsm-all-points',
          paint: {
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['get', 'total_aktif'],
              1,
              8,
              6,
              10,
              12,
              12.5,
            ],
            'circle-color': ['get', 'color'],
            'circle-opacity': 0.92,
            'circle-stroke-width': ['case', ['==', ['get', 'selected'], 1], 2.4, 1.5],
            'circle-stroke-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-hex-count')) {
        map.addLayer({
          id: 'bsm-hex-count',
          type: 'symbol',
          source: 'bsm-all-points',
          layout: {
            'text-font': FONT_STACK,
            'text-field': ['to-string', ['get', 'total_aktif']],
            'text-size': 9.5,
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-hex-code')) {
        map.addLayer({
          id: 'bsm-hex-code',
          type: 'symbol',
          source: 'bsm-all-points',
          minzoom: 9.2,
          layout: {
            'text-font': FONT_STACK,
            'text-field': ['get', 'kode_kantor'],
            'text-size': 9.5,
            'text-offset': [0, 1.5],
            'text-anchor': 'top',
          },
          paint: {
            'text-color': dark ? '#f8fafc' : '#0f172a',
            'text-halo-color': dark ? '#0b1120' : '#ffffff',
            'text-halo-width': 2,
          },
        });
      }

      if (!map.getLayer('bsm-heatmap')) {
        map.addLayer({
          id: 'bsm-heatmap',
          type: 'heatmap',
          source: 'bsm-all-points',
          paint: {
            'heatmap-weight': ['interpolate', ['linear'], ['get', 'total_aktif'], 1, 0.28, 12, 1],
            'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 12, 2.2],
            'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 5, 24, 10, 46, 14, 68],
            'heatmap-opacity': 0.82,
            'heatmap-color': [
              'interpolate',
              ['linear'],
              ['heatmap-density'],
              0,
              'rgba(14, 165, 233, 0)',
              0.22,
              'rgba(14, 165, 233, 0.48)',
              0.48,
              '#0056d6',
              0.74,
              '#ea580c',
              1,
              '#dc2626',
            ],
          },
        });
      }

      if (!map.getLayer('bsm-heat-dots')) {
        map.addLayer({
          id: 'bsm-heat-dots',
          type: 'circle',
          source: 'bsm-all-points',
          paint: {
            'circle-radius': ['case', ['==', ['get', 'selected'], 1], 7, 4.5],
            'circle-color': ['get', 'color'],
            'circle-opacity': 0.92,
            'circle-stroke-width': 1.4,
            'circle-stroke-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-spider-lines')) {
        map.addLayer({
          id: 'bsm-spider-lines',
          type: 'line',
          source: 'bsm-spider-lines',
          paint: {
            'line-color': dark ? '#94a3b8' : '#475569',
            'line-width': 1.4,
            'line-dasharray': [2, 2],
            'line-opacity': 0.8,
          },
        });
      }

      if (!map.getLayer('bsm-spider-points')) {
        map.addLayer({
          id: 'bsm-spider-points',
          type: 'circle',
          source: 'bsm-spider-points',
          paint: {
            'circle-radius': 10.5,
            'circle-color': ['get', 'color'],
            'circle-opacity': 0.94,
            'circle-stroke-width': 1.6,
            'circle-stroke-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('bsm-spider-labels')) {
        map.addLayer({
          id: 'bsm-spider-labels',
          type: 'symbol',
          source: 'bsm-spider-points',
          layout: {
            'text-font': FONT_STACK,
            'text-field': ['get', 'kode_kantor'],
            'text-size': 9,
            'text-offset': [0, 1.45],
            'text-anchor': 'top',
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': dark ? '#f8fafc' : '#0f172a',
            'text-halo-color': dark ? '#0b1120' : '#ffffff',
            'text-halo-width': 1.8,
          },
        });
      }

      applyLayerVisibility(map, mapModeRef.current);
    },
    [applyLayerVisibility]
  );

  const fitAllPoints = useCallback((map?: MapLibreMap | null, instant = false) => {
    const m = map || mapRef.current;
    const pts = pointsRef.current;
    if (!m || pts.length === 0) return;

    m.stop();
    if (pts.length === 1) {
      m.flyTo({
        center: [pts[0].longitude, pts[0].latitude],
        zoom: 10.2,
        pitch: is3DRef.current ? TILT_PITCH_3D : 0,
        bearing: is3DRef.current ? TILT_BEARING_3D : 0,
        duration: instant ? 0 : 900,
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    for (const p of pts) {
      bounds.extend([p.longitude, p.latitude]);
    }
    m.fitBounds(bounds, {
      padding: { top: 64, bottom: 52, left: 56, right: 56 },
      pitch: is3DRef.current ? TILT_PITCH_3D : 0,
      bearing: is3DRef.current ? TILT_BEARING_3D : 0,
      maxZoom: 10.5,
      duration: instant ? 0 : 900,
    });
  }, []);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      const next = getCurrentTheme();
      if (next !== themeRef.current) {
        themeRef.current = next;
        setTheme(next);
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!mapHostRef.current || mapRef.current) return;

    const initTheme = themeRef.current;
    loadedThemeRef.current = initTheme;

    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: mapHostRef.current,
        style: getStyleUrl(initTheme),
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        pitch: 0,
        bearing: 0,
        minZoom: 4,
        maxZoom: 16,
        maxPitch: 68,
        attributionControl: false,
      });
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL tidak tersedia pada browser ini.');
      return;
    }

    mapRef.current = map;

    const updateTelemetry = () => {
      setZoomDisplay(Number(map.getZoom().toFixed(1)));
      setPitchDisplay(Math.round(map.getPitch()));
      setBearingDisplay(Math.round(map.getBearing()));
    };

    map.on('load', () => {
      setupLayersOnStyle(map);
      setMapReady(true);
      updateTelemetry();
      map.resize();
      // Keep attribution collapsed as compact (i) button so it never overlaps the bottom-left legend
      const attribEl = mapHostRef.current?.querySelector('.maplibregl-ctrl-attrib');
      if (attribEl) attribEl.classList.remove('maplibregl-compact-show');
      if (!initialFramedRef.current && pointsRef.current.length > 0) {
        initialFramedRef.current = true;
        fitAllPoints(map, true);
      }
    });

    map.on('error', (ev) => {
      const msg = ev?.error?.message || '';
      if (msg && /webgl|context|shader/i.test(msg)) {
        setWebglError(msg);
      }
    });

    map.on('moveend', updateTelemetry);
    map.on('pitchend', updateTelemetry);
    map.on('rotateend', updateTelemetry);

    const interactivePointLayers = [
      'bsm-unclustered',
      'bsm-hex-core',
      'bsm-hex-pad',
      'bsm-area-zones-fill',
      'bsm-heat-dots',
      'bsm-spider-points',
    ];

    for (const layerId of interactivePointLayers) {
      map.on('mouseenter', layerId, (e) => {
        map.getCanvas().style.cursor = 'pointer';
        const feat = e.features?.[0];
        const id = Number(feat?.properties?.id);
        const pt = pointsByIdRef.current.get(id);
        if (pt) {
          setHoverState({ kind: 'point', point: pt });
          setTooltipPos({ x: e.point.x, y: e.point.y });
        }
      });

      map.on('mousemove', layerId, (e) => {
        const feat = e.features?.[0];
        const id = Number(feat?.properties?.id);
        const pt = pointsByIdRef.current.get(id);
        if (pt) {
          setHoverState({ kind: 'point', point: pt });
          setTooltipPos({ x: e.point.x, y: e.point.y });
        }
      });

      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
        setHoverState(null);
      });

      map.on('click', layerId, (e) => {
        const feat = e.features?.[0];
        const id = Number(feat?.properties?.id);
        if (!id) return;
        setPopupDismissedId(null);
        onSelectOfficeRef.current(selectedIdRef.current === id ? null : id);
      });
    }

    map.on('mouseenter', 'bsm-clusters', async (e) => {
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      if (!feat) return;
      const clusterId = Number(feat.properties?.cluster_id);
      const count = Number(feat.properties?.point_count || 0);
      const totalAktif = Number(feat.properties?.sumAktif || 0);
      const src = map.getSource('bsm-points') as GeoJSONSource | undefined;
      let sampleNames: string[] = [];
      if (src && Number.isFinite(clusterId)) {
        try {
          const leaves = await src.getClusterLeaves(clusterId, 4, 0);
          sampleNames = leaves.map((l) => `${l.properties?.kode_kantor || ''} · ${shortAreaLabel(String(l.properties?.nama_area || ''))}`);
        } catch {
        }
      }
      setHoverState({ kind: 'cluster', count, totalAktif, sampleNames });
      setTooltipPos({ x: e.point.x, y: e.point.y });
    });

    map.on('mousemove', 'bsm-clusters', (e) => {
      setTooltipPos({ x: e.point.x, y: e.point.y });
    });

    map.on('mouseleave', 'bsm-clusters', () => {
      map.getCanvas().style.cursor = '';
      setHoverState(null);
    });

    map.on('click', 'bsm-clusters', async (e) => {
      const feat = e.features?.[0];
      if (!feat || feat.geometry.type !== 'Point') return;
      const clusterId = Number(feat.properties?.cluster_id);
      const coords = feat.geometry.coordinates as [number, number];
      const src = map.getSource('bsm-points') as GeoJSONSource | undefined;
      if (!src || !Number.isFinite(clusterId)) return;

      try {
        const expZoom = await src.getClusterExpansionZoom(clusterId);
        if (expZoom <= 13.2 && map.getZoom() < expZoom - 0.15) {
          clearSpiderfy(map);
          map.stop();
          map.flyTo({
            center: coords,
            zoom: Math.min(13.5, expZoom + 0.65),
            pitch: is3DRef.current ? TILT_PITCH_3D : 0,
            duration: 760,
          });
        } else {
          const leaves = await src.getClusterLeaves(clusterId, 16, 0);
          const count = leaves.length;
          const radiusDeg = 0.08 / Math.pow(2, Math.max(0, map.getZoom() - 9));
          const lineFeatures = [];
          const ptFeatures = [];

          for (let i = 0; i < count; i++) {
            const lf = leaves[i];
            const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
            const sx = coords[0] + Math.cos(angle) * radiusDeg * 1.15;
            const sy = coords[1] + Math.sin(angle) * radiusDeg;
            lineFeatures.push({
              type: 'Feature' as const,
              properties: {},
              geometry: { type: 'LineString' as const, coordinates: [coords, [sx, sy]] },
            });
            ptFeatures.push({
              type: 'Feature' as const,
              properties: lf.properties || {},
              geometry: { type: 'Point' as const, coordinates: [sx, sy] },
            });
          }

          (map.getSource('bsm-spider-lines') as GeoJSONSource | undefined)?.setData({
            type: 'FeatureCollection',
            features: lineFeatures,
          });
          (map.getSource('bsm-spider-points') as GeoJSONSource | undefined)?.setData({
            type: 'FeatureCollection',
            features: ptFeatures,
          });
          setSpiderActive(true);
        }
      } catch {
      }
    });

    map.on('click', (e) => {
      const hits = map.queryRenderedFeatures(e.point, {
        layers: [
          'bsm-unclustered',
          'bsm-clusters',
          'bsm-hex-core',
          'bsm-hex-pad',
          'bsm-area-zones-fill',
          'bsm-heat-dots',
          'bsm-spider-points',
        ].filter((l) => Boolean(map.getLayer(l))),
      });
      if (hits.length === 0) {
        clearSpiderfy(map);
      }
    });

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    if (containerRef.current) ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
      initialFramedRef.current = false;
    };
  }, [clearSpiderfy, fitAllPoints, setupLayersOnStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (loadedThemeRef.current === theme) return;
    loadedThemeRef.current = theme;

    const cam = {
      center: map.getCenter(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    };
    map.setStyle(getStyleUrl(theme), { diff: false });
    map.once('style.load', () => {
      setupLayersOnStyle(map);
      map.jumpTo(cam);
    });
  }, [theme, mapReady, setupLayersOnStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    syncMapSources(map);
    if (!initialFramedRef.current && points.length > 0) {
      initialFramedRef.current = true;
      fitAllPoints(map, true);
    }
  }, [points, selectedOfficeId, mapReady, syncMapSources, fitAllPoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    applyLayerVisibility(map, mapMode);
  }, [mapMode, mapReady, applyLayerVisibility]);

  useEffect(() => {
    setPopupDismissedId(null);
  }, [selectedOfficeId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const key = selectedPoint ? `${selectedPoint.id}:${selectedPoint.latitude}:${selectedPoint.longitude}` : 'ALL';
    if (lastFlyKeyRef.current === key) return;
    lastFlyKeyRef.current = key;

    if (selectedPoint) {
      clearSpiderfy(map);
      map.stop();
      map.flyTo({
        center: [selectedPoint.longitude, selectedPoint.latitude],
        zoom: Math.max(map.getZoom(), 10.4),
        pitch: is3DRef.current ? TILT_PITCH_3D : 0,
        bearing: is3DRef.current ? TILT_BEARING_3D : 0,
        speed: 1.2,
        curve: 1.3,
        essential: true,
      });
    } else if (initialFramedRef.current && points.length > 0) {
      clearSpiderfy(map);
      fitAllPoints(map, false);
    }
  }, [selectedPoint, points.length, mapReady, clearSpiderfy, fitAllPoints]);

  const setViewAngle = (next3D: boolean) => {
    const map = mapRef.current;
    setIs3D(next3D);
    if (!map) return;
    map.stop();
    map.easeTo({
      pitch: next3D ? TILT_PITCH_3D : 0,
      bearing: next3D ? TILT_BEARING_3D : 0,
      duration: 600,
    });
  };

  const rotateCamera = (deltaDeg: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.stop();
    map.easeTo({
      bearing: map.getBearing() + deltaDeg,
      duration: 460,
    });
  };

  const handleSelectFromSidebar = (pt: MapPoint) => {
    setPopupDismissedId(null);
    const map = mapRef.current;
    if (selectedOfficeId === pt.id && map) {
      map.stop();
      map.flyTo({
        center: [pt.longitude, pt.latitude],
        zoom: Math.max(map.getZoom(), 10.6),
        pitch: is3D ? TILT_PITCH_3D : 0,
        bearing: is3D ? TILT_BEARING_3D : 0,
        duration: 850,
      });
    } else {
      onSelectOffice(pt.id);
    }
  };

  const sidebarList = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    const filtered = points.filter((p) => {
      if (listSeverity !== 'all' && p.severity !== listSeverity) return false;
      if (!q) return true;
      return `${p.kode_kantor} ${p.nama_area} ${p.nama_kantor} ${p.kab_kota}`.toLowerCase().includes(q);
    });
    return [...filtered].sort((a, b) => {
      if (listSort === 'kode') return a.kode_kantor.localeCompare(b.kode_kantor);
      return b.total_aktif - a.total_aktif || a.kode_kantor.localeCompare(b.kode_kantor);
    });
  }, [points, listSearch, listSeverity, listSort]);

  const mapComboboxOptions = useMemo<ComboboxOption[]>(
    () =>
      points.map((p) => ({
        id: `map-pt-${p.id}`,
        label: `[${p.kode_kantor}] ${shortAreaLabel(p.nama_area)}`,
        sublabel: `${p.kab_kota} · ${p.total_aktif} MP aktif`,
        category: p.severity === 'merah' ? 'Kritis' : p.severity === 'kuning' ? 'Warning' : 'Aman',
        value: p.kode_kantor,
        meta: { point: p },
      })),
    [points]
  );

  const totalNationwideAktif = points.reduce((s, p) => s + p.total_aktif, 0);
  const totalNationwideRed = points.reduce((s, p) => s + p.kontrak_merah, 0);
  const showSelectedPopup = selectedPoint !== null && popupDismissedId !== selectedPoint.id;

  return (
    <div className="fl-panel overflow-hidden">
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        style={{ borderBottom: '1px solid var(--line)' }}
      >
        <div className="flex items-center gap-3">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-lg"
            style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
          >
            <Crosshair className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                Interactive Map Dashboard — Sebaran Area Manpower
              </h2>
              <span
                className="font-mono-num rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
              >
                {points.length} Area Aktif
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Radius proporsional manpower · Klik titik atau daftar wilayah untuk fokus area.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center rounded-lg p-0.5"
            style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
            role="group"
            aria-label="Mode Visualisasi Peta"
          >
            {(
              [
                ['area', 'Titik Area', <CircleDot key="c" className="h-3.5 w-3.5" />],
                ['zone', 'Zona Hex', <Hexagon key="h" className="h-3.5 w-3.5" />],
                ['heatmap', 'Heatmap', <Flame key="f" className="h-3.5 w-3.5" />],
              ] as const
            ).map(([modeKey, label, icon]) => (
              <button
                key={modeKey}
                type="button"
                onClick={() => setMapMode(modeKey)}
                className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer"
                style={{
                  background: mapMode === modeKey ? 'var(--brand-blue)' : 'transparent',
                  color: mapMode === modeKey ? '#ffffff' : 'var(--text-2)',
                }}
              >
                {icon}
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <div
            className="flex items-center rounded-lg p-0.5"
            style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
            role="group"
            aria-label="Sudut Pandang Kamera"
          >
            <button
              type="button"
              onClick={() => setViewAngle(false)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition cursor-pointer"
              style={{
                background: !is3D ? 'var(--brand-blue)' : 'transparent',
                color: !is3D ? '#ffffff' : 'var(--text-2)',
              }}
              title="Tampilan dari atas (Bird's-eye Top-Down)"
            >
              Atas
            </button>
            <button
              type="button"
              onClick={() => setViewAngle(true)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition cursor-pointer"
              style={{
                background: is3D ? 'var(--brand-blue)' : 'transparent',
                color: is3D ? '#ffffff' : 'var(--text-2)',
              }}
              title="Tampilan perspektif 3D miring"
            >
              <Compass className="h-3.5 w-3.5" />
              3D
            </button>
          </div>

          <div
            className="flex items-center gap-0.5 rounded-lg p-0.5"
            style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
          >
            <button
              type="button"
              onClick={() => rotateCamera(-30)}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              title="Putar peta ke kiri"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => rotateCamera(30)}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              title="Putar peta ke kanan"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut({ duration: 350 })}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              title="Perkecil (Zoom Out)"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn({ duration: 350 })}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              title="Perbesar (Zoom In)"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                clearSpiderfy();
                onSelectOffice(null);
                fitAllPoints(mapRef.current, false);
              }}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              title="Fit Bounds — Bingkai ulang semua area aktif"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div
          ref={containerRef}
          className="relative min-w-0 overflow-hidden lg:col-span-7"
          style={{
            background: 'var(--map-ocean)',
            borderRight: '1px solid var(--line)',
            minHeight: '460px',
          }}
        >
          <div
            ref={mapHostRef}
            style={{ width: '100%', height: '470px', position: 'relative' }}
          />

          {webglError && (
            <div className="absolute inset-0 z-30 flex items-center justify-center p-6 text-center text-xs" style={{ background: 'var(--surface)', color: 'var(--text-2)' }}>
              {webglError}
            </div>
          )}

          <div
            className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] font-medium shadow-sm backdrop-blur-md"
            style={{
              background: 'color-mix(in srgb, var(--surface) 88%, transparent)',
              border: '1px solid var(--line)',
              color: 'var(--text-2)',
            }}
          >
            <span className="font-bold" style={{ color: 'var(--text)' }}>
              {mapMode === 'area' ? 'Titik & Radius Area' : mapMode === 'zone' ? 'Zona Hex Area' : 'Heatmap Sebaran'}
            </span>
            <span style={{ color: 'var(--line-strong)' }}>·</span>
            <span className="font-mono-num">Z {zoomDisplay}</span>
            <span className="hidden font-mono-num sm:inline" style={{ color: 'var(--text-3)' }}>
              · {pitchDisplay === 0 ? 'Tampak Atas' : `3D ${pitchDisplay}°`}
              {bearingDisplay !== 0 ? ` · ${bearingDisplay}°` : ''}
            </span>
            {spiderActive && (
              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}>
                Spiderfy
              </span>
            )}
          </div>

          {(selectedOfficeId || spiderActive) && (
            <button
              type="button"
              onClick={() => {
                clearSpiderfy();
                onSelectOffice(null);
                fitAllPoints(mapRef.current, false);
              }}
              className="fl-btn fl-btn-secondary absolute top-3 right-3 z-20 !rounded-xl !py-1.5 !px-3 !text-xs shadow-md"
            >
              <RotateCcw className="h-3 w-3" /> Reset Kamera
            </button>
          )}

          <div
            className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 flex items-center gap-2.5 rounded-full px-2.5 py-1 text-[10.5px] font-medium shadow-sm backdrop-blur-md"
            style={{
              background: 'color-mix(in srgb, var(--surface) 90%, transparent)',
              border: '1px solid var(--line)',
              color: 'var(--text-2)',
            }}
          >
            {mapMode === 'heatmap' ? (
              <span className="flex items-center gap-2">
                <span>Rendah</span>
                <span className="h-2 w-16 rounded-full" style={{ background: 'linear-gradient(90deg, rgba(14,165,233,0.48), #0056d6, #ea580c, #dc2626)' }} />
                <span>Tinggi</span>
              </span>
            ) : (
              <>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#0056d6]" /> Aman</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#ea580c]" /> Warning</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#dc2626]" /> Kritis</span>
              </>
            )}
          </div>

          {hoverState && tooltipPos && (
            <div
              className="bsm-dropdown-panel pointer-events-none absolute z-30 w-56 rounded-2xl p-3 text-xs"
              style={{
                left: `${Math.min(
                  Math.max(10, tooltipPos.x + 14),
                  Math.max(10, (containerRef.current?.clientWidth || 520) - 236)
                )}px`,
                top: `${Math.max(10, tooltipPos.y - 96)}px`,
                background: 'var(--elevated)',
                border: '1px solid var(--line-strong)',
              }}
            >
              {hoverState.kind === 'point' ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-mono-num inline-block rounded px-1.5 py-0.5 text-[10px] font-bold"
                      style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
                    >
                      {hoverState.point.kode_kantor}
                    </span>
                    <span className="font-mono-num text-[11px] font-bold" style={{ color: 'var(--text)' }}>
                      {hoverState.point.total_aktif} MP
                    </span>
                  </div>
                  <div className="mt-1 font-bold leading-snug" style={{ color: 'var(--text)' }}>
                    {hoverState.point.nama_area}
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                    {hoverState.point.kab_kota}
                  </div>
                  <div className="mt-2 flex items-center justify-between pt-1.5 text-[10.5px]" style={{ borderTop: '1px solid var(--line)', color: 'var(--text-3)' }}>
                    <span>Kritis / Warning / Aman</span>
                    <span className="font-mono-num font-bold">
                      <span style={{ color: 'var(--red)' }}>{hoverState.point.kontrak_merah}</span> /{' '}
                      <span style={{ color: 'var(--yellow)' }}>{hoverState.point.kontrak_kuning}</span> /{' '}
                      <span style={{ color: 'var(--green)' }}>{hoverState.point.kontrak_hijau}</span>
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold" style={{ color: 'var(--text)' }}>
                      Klaster {hoverState.count} Wilayah
                    </span>
                    <span className="font-mono-num rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}>
                      {hoverState.totalAktif} MP
                    </span>
                  </div>
                  {hoverState.sampleNames.length > 0 && (
                    <div className="mt-1.5 space-y-0.5 text-[10.5px]" style={{ color: 'var(--text-2)' }}>
                      {hoverState.sampleNames.map((n, i) => (
                        <div key={i} className="truncate">{n}</div>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 pt-1.5 text-[10.5px] font-semibold" style={{ borderTop: '1px solid var(--line)', color: 'var(--brand-blue)' }}>
                    Klik untuk zoom / pecah klaster
                  </div>
                </>
              )}
            </div>
          )}

          {showSelectedPopup && selectedPoint && (
            <div
              className="bsm-modal-panel absolute right-3 bottom-3 z-20 w-[calc(100%-1.5rem)] max-w-[300px] rounded-2xl p-3.5 text-xs shadow-2xl"
              style={{
                background: 'var(--elevated)',
                border: '1.5px solid var(--brand-blue)',
                boxShadow: 'var(--shadow-float)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="font-mono-num inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                      style={{ background: 'var(--brand-blue)', color: '#ffffff' }}
                    >
                      <MapPin className="h-2.5 w-2.5" />
                      {selectedPoint.kode_kantor}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{
                        background:
                          selectedPoint.severity === 'merah'
                            ? 'var(--red-bg)'
                            : selectedPoint.severity === 'kuning'
                              ? 'var(--yellow-bg)'
                              : 'var(--green-bg)',
                        color:
                          selectedPoint.severity === 'merah'
                            ? 'var(--red-text)'
                            : selectedPoint.severity === 'kuning'
                              ? 'var(--yellow-text)'
                              : 'var(--green-text)',
                      }}
                    >
                      {selectedPoint.total_aktif} MP Aktif
                    </span>
                  </div>
                  <h3 className="font-display mt-1.5 text-sm font-bold leading-snug" style={{ color: 'var(--text)' }}>
                    {selectedPoint.nama_area}
                  </h3>
                  <p className="truncate text-[11px]" style={{ color: 'var(--text-3)' }}>
                    {selectedPoint.kab_kota} · {selectedPoint.kecamatan}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPopupDismissedId(selectedPoint.id)}
                  className="fl-btn fl-btn-ghost shrink-0 !p-1"
                  title="Tutup popup"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center font-mono-num">
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedPoint.id, 'merah')}
                  className="badge-merah rounded-xl px-1.5 py-1.5 cursor-pointer transition hover:opacity-90"
                >
                  <div className="text-[9.5px] font-semibold">Kritis</div>
                  <div className="text-sm font-bold">{selectedPoint.kontrak_merah}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedPoint.id, 'kuning')}
                  className="badge-kuning rounded-xl px-1.5 py-1.5 cursor-pointer transition hover:opacity-90"
                >
                  <div className="text-[9.5px] font-semibold">Warning</div>
                  <div className="text-sm font-bold">{selectedPoint.kontrak_kuning}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedPoint.id, 'hijau')}
                  className="badge-hijau rounded-xl px-1.5 py-1.5 cursor-pointer transition hover:opacity-90"
                >
                  <div className="text-[9.5px] font-semibold">Aman</div>
                  <div className="text-sm font-bold">{selectedPoint.kontrak_hijau}</div>
                </button>
              </div>

              <div className="mt-2.5 space-y-1 pt-2 text-[11px]" style={{ borderTop: '1px solid var(--line)', color: 'var(--text-2)' }}>
                <div className="flex items-center gap-1.5 truncate">
                  <UserCheck className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--brand-blue)' }} />
                  <span className="truncate font-semibold">{selectedPoint.nama_pimpinan}</span>
                </div>
                <div className="flex items-center gap-1.5 font-mono-num" style={{ color: 'var(--text-3)' }}>
                  <Phone className="h-3 w-3 shrink-0" style={{ color: 'var(--brand-blue)' }} />
                  <span>{selectedPoint.no_telp_kacab}</span>
                  {selectedPoint.min_manpower > 0 && (
                    <span className="ml-auto font-semibold" style={{ color: selectedPoint.deficit_manpower > 0 ? 'var(--red-text)' : 'var(--green-text)' }}>
                      Min: {selectedPoint.min_manpower}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-2.5">
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedPoint.id)}
                  className="fl-btn fl-btn-primary w-full !rounded-xl !py-1.5 !text-[11px]"
                >
                  Lihat {selectedPoint.total_aktif} Karyawan →
                </button>
              </div>
            </div>
          )}
        </div>

        <div
          className="flex h-[460px] min-w-0 flex-col lg:col-span-5 lg:h-[470px]"
          style={{ background: 'var(--surface)' }}
        >
          <div className="space-y-2.5 p-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                <Users className="h-3.5 w-3.5" style={{ color: 'var(--brand-blue)' }} />
                Daftar Wilayah ({sidebarList.length}/{points.length})
              </div>
              <button
                type="button"
                onClick={() => setListSort((s) => (s === 'aktif' ? 'kode' : 'aktif'))}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition hover:bg-[var(--surface-hover)] cursor-pointer"
                style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--text-2)' }}
                title="Ubah urutan daftar"
              >
                <ArrowUpDown className="h-3 w-3" />
                {listSort === 'aktif' ? 'Terbanyak' : 'Kode A–Z'}
              </button>
            </div>

            <AutocompleteCombobox
              options={mapComboboxOptions}
              value={listSearch}
              onChange={setListSearch}
              onSelect={(opt) => {
                const pt = opt.meta?.point as MapPoint | undefined;
                if (pt) {
                  setListSearch(pt.kode_kantor);
                  handleSelectFromSidebar(pt);
                } else {
                  setListSearch(opt.value);
                }
              }}
              placeholder="Cari kode (KCU, RBG...) atau cabang..."
              openOnFocus
              compact
              headerLabel="Pilih Wilayah / Cabang"
              ariaLabel="Cari kode atau cabang wilayah"
            />

            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  ['all', `Semua (${points.length})`],
                  ['merah', `Kritis (${points.filter((p) => p.severity === 'merah').length})`],
                  ['kuning', `Warn (${points.filter((p) => p.severity === 'kuning').length})`],
                  ['hijau', `Aman (${points.filter((p) => p.severity === 'hijau').length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setListSeverity(key)}
                  className="truncate rounded-lg px-1.5 py-1 text-center text-[10px] font-semibold transition cursor-pointer whitespace-nowrap"
                  style={{
                    background: listSeverity === key ? 'var(--brand-blue)' : 'var(--surface-2)',
                    color: listSeverity === key ? '#ffffff' : 'var(--text-2)',
                    border: `1px solid ${listSeverity === key ? 'var(--brand-blue)' : 'var(--line)'}`,
                  }}
                  title={label}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto p-2.5">
            {sidebarList.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center text-xs" style={{ color: 'var(--text-3)' }}>
                <MapPin className="h-5 w-5 opacity-50" />
                <span>Wilayah tidak ditemukan.</span>
              </div>
            ) : (
              sidebarList.map((pt) => {
                const isSelected = selectedOfficeId === pt.id;
                const palette = SEVERITY_COLORS[pt.severity];
                return (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => handleSelectFromSidebar(pt)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition cursor-pointer"
                    style={{
                      background: isSelected ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                      border: `1px solid ${isSelected ? 'var(--brand-blue)' : 'var(--line)'}`,
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: palette.fill, opacity: 0.9 }}
                      />
                      <span
                        className="font-mono-num shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                        style={{
                          background: isSelected ? 'var(--brand-blue)' : 'var(--surface)',
                          color: isSelected ? '#ffffff' : 'var(--text)',
                          border: `1px solid ${isSelected ? 'var(--brand-blue)' : 'var(--line)'}`,
                        }}
                      >
                        {pt.kode_kantor}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold" style={{ color: 'var(--text)' }}>
                          {shortAreaLabel(pt.nama_area)}
                        </div>
                        <div className="truncate text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                          {pt.kab_kota}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 font-mono-num">
                      {pt.deficit_manpower > 0 && (
                        <span className="badge-merah rounded-full px-1.5 py-0.2 text-[9.5px] font-bold">
                          -{pt.deficit_manpower}
                        </span>
                      )}
                      {pt.kontrak_merah > 0 && (
                        <span
                          className="rounded-full px-1.5 py-0.2 text-[9.5px] font-bold"
                          style={{ background: 'var(--red-bg)', color: 'var(--red-text)' }}
                          title={`${pt.kontrak_merah} kontrak kritis`}
                        >
                          !{pt.kontrak_merah}
                        </span>
                      )}
                      <span
                        className="min-w-[34px] rounded-md px-1.5 py-0.5 text-center text-[11px] font-bold"
                        style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--line)' }}
                      >
                        {pt.total_aktif}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div
            className="flex items-center justify-between px-3.5 py-2 text-[11px] font-mono-num"
            style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--line)', color: 'var(--text-3)' }}
          >
            <span>Total Aktif: <strong style={{ color: 'var(--text)' }}>{totalNationwideAktif} MP</strong></span>
            <span>Kritis: <strong style={{ color: 'var(--red-text)' }}>{totalNationwideRed}</strong></span>
          </div>
        </div>
      </div>
    </div>
  );
});
