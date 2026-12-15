import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  CircleDot,
  Crosshair,
  Flame,
  MapPin,
  Maximize2,
  Minus,
  Phone,
  Plus,
  RotateCcw,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { MapPoint } from '../types';

interface IndonesiaMapProps {
  points: MapPoint[];
  selectedOfficeId: number | null;
  onSelectOffice: (officeId: number | null) => void;
  onJumpToEmployees: (officeId: number, contractStatus?: string) => void;
}

const LON_MIN = 94.5;
const LON_MAX = 141.5;
const LAT_MAX = 6.5;
const LAT_MIN = -11.5;
const VIEW_W = 1000;
const VIEW_H = 420;
const MIN_ZOOM = 1;
const MAX_ZOOM = 14;
const CLUSTER_SCREEN_RADIUS = 23; // px in screen/viewBox-scaled space
const DETAIL_LABEL_ZOOM = 9.0; // optional subtle code label only at detail zoom

function project(lat: number, lon: number): [number, number] {
  const x = ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * VIEW_W;
  const y = ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * VIEW_H;
  return [x, y];
}

function clampCenter(cx: number, cy: number, zoom: number): { cx: number; cy: number } {
  const halfW = VIEW_W / (2 * zoom);
  const halfH = VIEW_H / (2 * zoom);
  return {
    cx: Math.min(VIEW_W - halfW, Math.max(halfW, cx)),
    cy: Math.min(VIEW_H - halfH, Math.max(halfH, cy)),
  };
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - t, 5);
}

function projectPath(coords: Array<[number, number]>, close = false): string {
  return (
    coords
      .map(([lat, lon], idx) => {
        const [x, y] = project(lat, lon);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(' ') + (close ? ' Z' : '')
  );
}

const JAVA_COASTLINE_COORDS: Array<[number, number]> = [
  [-6.10, 105.85], [-5.92, 106.05], [-6.05, 106.45], [-6.12, 106.88], [-6.00, 107.12],
  [-6.22, 107.82], [-6.32, 108.35], [-6.72, 108.58], [-6.83, 108.95], [-6.86, 109.15],
  [-6.88, 109.45], [-6.88, 109.68], [-6.91, 109.95], [-6.92, 110.22], [-6.95, 110.43],
  [-6.85, 110.60], [-6.58, 110.66], [-6.42, 110.86], [-6.52, 111.08], [-6.69, 111.25],
  [-6.71, 111.48], [-6.82, 111.95], [-6.90, 112.42], [-7.18, 112.75], [-7.55, 112.88],
  [-7.72, 113.45], [-7.75, 114.12], [-7.90, 114.42], [-8.42, 114.36], [-8.66, 114.10],
  [-8.48, 113.45], [-8.38, 112.60], [-8.28, 111.75], [-8.22, 111.08], [-8.06, 110.50],
  [-7.98, 110.12], [-7.82, 109.82], [-7.76, 109.42], [-7.73, 109.02], [-7.69, 108.65],
  [-7.76, 108.12], [-7.65, 107.55], [-7.42, 106.80], [-7.05, 106.42], [-6.85, 105.62],
  [-6.55, 105.55],
];

const JATENG_PROVINCE_COORDS: Array<[number, number]> = [
  [-6.83, 108.82], [-6.86, 109.15], [-6.88, 109.45], [-6.88, 109.68], [-6.91, 109.95],
  [-6.92, 110.22], [-6.95, 110.43], [-6.85, 110.60], [-6.58, 110.66], [-6.42, 110.86],
  [-6.52, 111.08], [-6.69, 111.25], [-6.71, 111.55], [-7.05, 111.62], [-7.38, 111.35],
  [-7.75, 111.18], [-8.12, 110.95], [-8.02, 110.68], [-7.76, 110.52], [-7.62, 110.35],
  [-7.78, 110.15], [-7.88, 110.02], [-7.82, 109.78], [-7.76, 109.42], [-7.73, 109.02],
  [-7.68, 108.74], [-7.35, 108.76], [-7.12, 108.84],
];

const DIY_PROVINCE_COORDS: Array<[number, number]> = [
  [-7.62, 110.35], [-7.76, 110.52], [-8.02, 110.68], [-8.14, 110.48],
  [-7.98, 110.12], [-7.88, 110.02], [-7.78, 110.15],
];

const REGIONAL_ROADS: Array<Array<[number, number]>> = [
  [[-6.72, 108.56], [-6.87, 109.04], [-6.87, 109.13], [-6.89, 109.38], [-6.89, 109.67], [-6.92, 109.74], [-6.93, 110.18], [-6.98, 110.42], [-6.89, 110.64], [-6.75, 111.04], [-6.71, 111.34], [-6.89, 112.06]],
  [[-6.98, 110.42], [-7.16, 110.41], [-7.33, 110.50], [-7.53, 110.60], [-7.57, 110.83], [-7.42, 111.02], [-7.39, 111.35]],
  [[-7.57, 110.83], [-7.68, 110.84], [-7.81, 110.93]],
  [[-7.57, 110.83], [-7.60, 110.95], [-7.66, 111.12]],
  [[-6.98, 110.42], [-7.26, 110.22], [-7.48, 110.22], [-7.72, 110.01], [-7.78, 110.36]],
  [[-6.87, 109.13], [-7.15, 109.14], [-7.43, 109.24], [-7.57, 109.19], [-7.66, 109.65], [-7.72, 109.85], [-7.88, 110.08]],
  [[-7.43, 109.24], [-7.38, 109.37], [-7.40, 109.70], [-7.37, 109.90], [-7.48, 110.22]],
];

const HIGHLAND_CONTOURS: Array<{ lat: number; lon: number; rx: number; ry: number }> = [
  { lat: -7.24, lon: 109.21, rx: 5.5, ry: 4.0 },
  { lat: -7.21, lon: 109.92, rx: 6.5, ry: 4.2 },
  { lat: -7.45, lon: 110.44, rx: 5.0, ry: 4.5 },
  { lat: -7.62, lon: 111.19, rx: 4.8, ry: 3.8 },
];

const REGIONAL_LABELS: Array<{ text: string; lat: number; lon: number; kind: 'sea' | 'province' | 'island'; minZoom: number; maxZoom?: number }> = [
  { text: 'LAUT JAWA', lat: -5.65, lon: 110.2, kind: 'sea', minZoom: 1 },
  { text: 'SAMUDERA HINDIA', lat: -9.35, lon: 109.9, kind: 'sea', minZoom: 1 },
  { text: 'SUMATERA', lat: -0.6, lon: 101.8, kind: 'island', minZoom: 1, maxZoom: 3.2 },
  { text: 'KALIMANTAN', lat: -0.4, lon: 114.2, kind: 'island', minZoom: 1, maxZoom: 3.2 },
  { text: 'SULAWESI', lat: -1.8, lon: 120.2, kind: 'island', minZoom: 1, maxZoom: 3.2 },
  { text: 'PAPUA', lat: -4.2, lon: 136.0, kind: 'island', minZoom: 1, maxZoom: 3.2 },
  { text: 'JAWA BARAT', lat: -6.92, lon: 107.65, kind: 'province', minZoom: 2.4 },
  { text: 'JAWA TENGAH', lat: -7.22, lon: 110.18, kind: 'province', minZoom: 2.2 },
  { text: 'DI YOGYAKARTA', lat: -7.88, lon: 110.36, kind: 'province', minZoom: 3.2 },
  { text: 'JAWA TIMUR', lat: -7.55, lon: 112.15, kind: 'province', minZoom: 2.4 },
];

const JAVA_LAND_PATH = projectPath(JAVA_COASTLINE_COORDS, true);
const JATENG_LAND_PATH = projectPath(JATENG_PROVINCE_COORDS, true);
const DIY_LAND_PATH = projectPath(DIY_PROVINCE_COORDS, true);
const ROAD_PATHS = REGIONAL_ROADS.map((r) => projectPath(r, false));

const ISLAND_PATHS: Array<{ id: string; name: string; d: string }> = [
  {
    id: 'sumatra',
    name: 'Sumatera',
    d: 'M 20,28 L 58,40 L 92,76 L 128,118 L 166,158 L 204,196 L 234,234 L 222,258 L 202,262 L 174,238 L 146,204 L 116,166 L 84,132 L 50,92 L 22,52 Z',
  },
  {
    id: 'bangka',
    name: 'Bangka Belitung',
    d: 'M 226,184 L 244,186 L 248,204 L 234,206 Z M 256,200 L 268,200 L 270,214 L 258,214 Z',
  },
  {
    id: 'java',
    name: 'Jawa',
    d: JAVA_LAND_PATH,
  },
  {
    id: 'madura',
    name: 'Madura',
    d: 'M 390,315 L 415,314 L 418,322 L 392,322 Z',
  },
  {
    id: 'bali-ntb-ntt',
    name: 'Bali & Nusa Tenggara',
    d: 'M 448,308 L 464,306 L 466,318 L 450,318 Z M 472,310 L 494,308 L 496,320 L 474,320 Z M 502,312 L 538,312 L 540,322 L 504,322 Z M 548,312 L 598,310 L 602,322 L 552,322 Z M 574,332 L 622,326 L 626,342 L 578,344 Z M 630,322 L 664,312 L 670,326 L 636,336 Z',
  },
  {
    id: 'kalimantan',
    name: 'Kalimantan',
    d: 'M 322,126 L 368,118 L 406,96 L 442,70 L 484,66 L 512,92 L 514,132 L 492,168 L 478,206 L 454,226 L 424,228 L 386,222 L 348,214 L 320,188 L 312,154 Z',
  },
  {
    id: 'sulawesi',
    name: 'Sulawesi',
    d: 'M 526,162 L 558,154 L 596,128 L 638,118 L 656,126 L 642,138 L 606,144 L 574,168 L 608,184 L 604,198 L 572,188 L 566,214 L 592,240 L 584,262 L 566,254 L 556,226 L 544,248 L 532,268 L 518,264 L 520,232 L 528,198 Z',
  },
  {
    id: 'maluku',
    name: 'Maluku',
    d: 'M 684,116 L 704,118 L 700,152 L 686,154 L 688,136 Z M 678,204 L 728,198 L 732,216 L 682,220 Z M 652,208 L 672,208 L 672,220 L 652,220 Z',
  },
  {
    id: 'papua',
    name: 'Papua',
    d: 'M 756,158 L 792,150 L 814,174 L 848,176 L 888,186 L 948,198 L 976,204 L 976,308 L 942,318 L 908,296 L 878,264 L 844,244 L 804,228 L 774,202 L 752,184 Z',
  },
];

const SEVERITY_COLORS = {
  merah: { fill: '#dc2626', ring: 'rgba(220, 38, 38, 0.24)', label: 'Kritis (<7 hr)' },
  kuning: { fill: '#ea580c', ring: 'rgba(234, 88, 12, 0.24)', label: 'Warning (7–30 hr)' },
  hijau: { fill: '#0056d6', ring: 'rgba(0, 86, 214, 0.22)', label: 'Aman (>30 hr)' },
};

interface ClusterNode {
  id: string;
  cx: number;
  cy: number;
  points: MapPoint[];
  totalAktif: number;
  maxSpreadSvg: number;
  hasCritical: boolean;
  hasWarning: boolean;
}

type HoverTarget =
  | { kind: 'point'; point: MapPoint }
  | { kind: 'cluster'; cluster: ClusterNode };

function shortAreaLabel(namaArea: string): string {
  const m = /\(([^)]+)\)/.exec(namaArea);
  return m ? m[1] : namaArea;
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

  const [mapMode, setMapMode] = useState<'bubble' | 'heatmap'>('bubble');
  const [settledZoom, setSettledZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [spiderClusterId, setSpiderClusterId] = useState<string | null>(null);
  const [popupDismissedId, setPopupDismissedId] = useState<number | null>(null);

  const [listSearch, setListSearch] = useState('');
  const [listSeverity, setListSeverity] = useState<'all' | 'merah' | 'kuning' | 'hijau'>('all');
  const [listSort, setListSort] = useState<'aktif' | 'kode'>('aktif');

  const camRef = useRef({ zoom: 1, cx: VIEW_W / 2, cy: VIEW_H / 2 });
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const lastFlyTargetRef = useRef<string | null>(null);
  const initialFramedRef = useRef(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    startCx: VIEW_W / 2,
    startCy: VIEW_H / 2,
    moved: false,
  });

  const projectedMap = useMemo(() => {
    const map = new Map<number, [number, number]>();
    for (const pt of points) {
      map.set(pt.id, project(pt.latitude, pt.longitude));
    }
    return map;
  }, [points]);

  const computeBoundsCamera = useCallback(
    (subset: MapPoint[]) => {
      if (subset.length === 0) return { zoom: 1, cx: VIEW_W / 2, cy: VIEW_H / 2 };
      if (subset.length === 1) {
        const [px, py] = project(subset[0].latitude, subset[0].longitude);
        return { zoom: 9.5, cx: px, cy: py };
      }
      let minX = VIEW_W;
      let maxX = 0;
      let minY = VIEW_H;
      let maxY = 0;
      for (const pt of subset) {
        const [px, py] = project(pt.latitude, pt.longitude);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const spanX = Math.max(26, (maxX - minX) * 1.45);
      const spanY = Math.max(18, (maxY - minY) * 1.65);
      const fitZoom = Math.min(MAX_ZOOM, Math.max(1, Math.min(VIEW_W / spanX, VIEW_H / spanY)));
      return { zoom: fitZoom, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
    },
    []
  );

  const paintCamera = useCallback((zoom: number, cx: number, cy: number) => {
    camRef.current = { zoom, cx, cy };
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const vbW = VIEW_W / zoom;
    const vbH = VIEW_H / zoom;
    const vbX = cx - vbW / 2;
    const vbY = cy - vbH / 2;
    svgEl.setAttribute('viewBox', `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`);
  }, []);

  const stopCameraAnim = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const scheduleZoomSync = useCallback((z: number) => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      setSettledZoom(Number(z.toFixed(2)));
    }, 80);
  }, []);

  const animateCameraTo = useCallback(
    (targetZoomRaw: number, targetCxRaw: number, targetCyRaw: number, force = false) => {
      const targetZoom = Number(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, targetZoomRaw)).toFixed(2));
      const clamped =
        targetZoom <= 1.01
          ? { cx: VIEW_W / 2, cy: VIEW_H / 2 }
          : clampCenter(targetCxRaw, targetCyRaw, targetZoom);

      const start = { ...camRef.current };
      const dist = Math.hypot(clamped.cx - start.cx, clamped.cy - start.cy);
      const zoomDiff = Math.abs(targetZoom - start.zoom);

      if (!force && dist < 0.6 && zoomDiff < 0.04) return;

      stopCameraAnim();

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        paintCamera(targetZoom, clamped.cx, clamped.cy);
        setSettledZoom(targetZoom);
        return;
      }

      const isFarFly = dist > 120;
      const duration = isFarFly
        ? Math.min(1150, Math.max(760, 680 + dist * 0.65))
        : Math.min(720, Math.max(360, 340 + dist * 1.5 + zoomDiff * 40));

      const arcDip = isFarFly ? Math.min(0.32, (dist / VIEW_W) * 0.5) : 0;
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const rawT = Math.min(1, elapsed / duration);
        const t = isFarFly ? easeInOutCubic(rawT) : easeOutQuint(rawT);

        const cx = start.cx + (clamped.cx - start.cx) * t;
        const cy = start.cy + (clamped.cy - start.cy) * t;
        const linearZoom = start.zoom + (targetZoom - start.zoom) * t;
        const arcFactor = arcDip > 0 ? Math.sin(rawT * Math.PI) * arcDip : 0;
        const z = Math.max(MIN_ZOOM, linearZoom * (1 - arcFactor));
        const safe = clampCenter(cx, cy, z);

        paintCamera(z, safe.cx, safe.cy);

        if (rawT < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
          paintCamera(targetZoom, clamped.cx, clamped.cy);
          setSettledZoom(targetZoom);
        }
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [paintCamera, stopCameraAnim]
  );

  useEffect(() => {
    if (initialFramedRef.current || points.length === 0) return;
    initialFramedRef.current = true;
    const fit = computeBoundsCamera(points);
    const clamped = clampCenter(fit.cx, fit.cy, fit.zoom);
    paintCamera(fit.zoom, clamped.cx, clamped.cy);
    setSettledZoom(Number(fit.zoom.toFixed(2)));
  }, [points, computeBoundsCamera, paintCamera]);

  const selectedPoint = useMemo(
    () => points.find((p) => p.id === selectedOfficeId) || null,
    [points, selectedOfficeId]
  );

  useEffect(() => {
    setPopupDismissedId(null);
  }, [selectedOfficeId]);

  useEffect(() => {
    const key = selectedPoint ? `${selectedPoint.id}:${selectedPoint.latitude}:${selectedPoint.longitude}` : 'ALL';
    if (lastFlyTargetRef.current === key) return;
    lastFlyTargetRef.current = key;

    if (selectedPoint) {
      const [px, py] = project(selectedPoint.latitude, selectedPoint.longitude);
      animateCameraTo(Math.max(camRef.current.zoom, 9.5), px, py);
    } else if (initialFramedRef.current && points.length > 0) {
      setSpiderClusterId(null);
      const fit = computeBoundsCamera(points);
      animateCameraTo(fit.zoom, fit.cx, fit.cy);
    }
  }, [selectedPoint, points, computeBoundsCamera, animateCameraTo]);

  useEffect(() => {
    return () => {
      stopCameraAnim();
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, [stopCameraAnim]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      stopCameraAnim();
      const svgEl = svgRef.current;
      if (!svgEl) return;
      const rect = svgEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const prev = camRef.current;
      const vbW = VIEW_W / prev.zoom;
      const vbH = VIEW_H / prev.zoom;
      const vbX = prev.cx - vbW / 2;
      const vbY = prev.cy - vbH / 2;
      const focalX = vbX + ((e.clientX - rect.left) / rect.width) * vbW;
      const focalY = vbY + ((e.clientY - rect.top) / rect.height) * vbH;

      const factor = e.deltaY < 0 ? 1.24 : 1 / 1.24;
      const nextZoom = Number(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * factor)).toFixed(3));
      if (nextZoom <= 1.01) {
        paintCamera(1, VIEW_W / 2, VIEW_H / 2);
        scheduleZoomSync(1);
        setSpiderClusterId(null);
        return;
      }

      const ratio = prev.zoom / nextZoom;
      const nextCx = focalX + (prev.cx - focalX) * ratio;
      const nextCy = focalY + (prev.cy - focalY) * ratio;
      const clamped = clampCenter(nextCx, nextCy, nextZoom);
      paintCamera(nextZoom, clamped.cx, clamped.cy);
      scheduleZoomSync(nextZoom);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [paintCamera, scheduleZoomSync, stopCameraAnim]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      (e.target as HTMLElement).closest('[data-pin="true"]') ||
      (e.target as HTMLElement).closest('[data-popup="true"]') ||
      (e.target as HTMLElement).closest('button')
    ) {
      return;
    }
    stopCameraAnim();
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startCx: camRef.current.cx,
      startCy: camRef.current.cy,
      moved: false,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxPx = e.clientX - dragRef.current.startX;
    const dyPx = e.clientY - dragRef.current.startY;
    if (Math.abs(dxPx) > 3 || Math.abs(dyPx) > 3) dragRef.current.moved = true;

    const z = camRef.current.zoom;
    const dxSvg = (dxPx / rect.width) * (VIEW_W / z);
    const dySvg = (dyPx / rect.height) * (VIEW_H / z);
    const clamped = clampCenter(dragRef.current.startCx - dxSvg, dragRef.current.startCy - dySvg, z);
    paintCamera(z, clamped.cx, clamped.cy);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const didMove = dragRef.current.moved;
    dragRef.current.active = false;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!didMove) {
      setSpiderClusterId(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (
      (e.target as HTMLElement).closest('[data-pin="true"]') ||
      (e.target as HTMLElement).closest('[data-popup="true"]') ||
      (e.target as HTMLElement).closest('button')
    ) {
      return;
    }
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const prev = camRef.current;
    const vbW = VIEW_W / prev.zoom;
    const vbH = VIEW_H / prev.zoom;
    const focalX = prev.cx - vbW / 2 + ((e.clientX - rect.left) / rect.width) * vbW;
    const focalY = prev.cy - vbH / 2 + ((e.clientY - rect.top) / rect.height) * vbH;
    animateCameraTo(prev.zoom >= MAX_ZOOM - 1 ? 1 : prev.zoom * 1.8, focalX, focalY, true);
  };

  const handleFitBounds = () => {
    setSpiderClusterId(null);
    const fit = computeBoundsCamera(points);
    animateCameraTo(fit.zoom, fit.cx, fit.cy, true);
  };

  const clusters = useMemo<ClusterNode[]>(() => {
    const svgThreshold = CLUSTER_SCREEN_RADIUS / Math.max(1, settledZoom);
    const used = new Set<number>();
    const out: ClusterNode[] = [];

    for (let i = 0; i < points.length; i++) {
      if (used.has(i)) continue;
      const base = points[i];
      const [bx, by] = projectedMap.get(base.id) || project(base.latitude, base.longitude);
      const group: MapPoint[] = [base];
      used.add(i);

      for (let j = i + 1; j < points.length; j++) {
        if (used.has(j)) continue;
        const cand = points[j];
        const [cx, cy] = projectedMap.get(cand.id) || project(cand.latitude, cand.longitude);
        if (Math.hypot(cx - bx, cy - by) <= svgThreshold) {
          group.push(cand);
          used.add(j);
        }
      }

      let sumX = 0;
      let sumY = 0;
      let maxSpread = 0;
      for (const p of group) {
        const [px, py] = projectedMap.get(p.id) || project(p.latitude, p.longitude);
        sumX += px;
        sumY += py;
      }
      const avgX = sumX / group.length;
      const avgY = sumY / group.length;
      for (const p of group) {
        const [px, py] = projectedMap.get(p.id) || project(p.latitude, p.longitude);
        maxSpread = Math.max(maxSpread, Math.hypot(px - avgX, py - avgY));
      }

      out.push({
        id: group.map((g) => g.id).sort((a, b) => a - b).join('-'),
        cx: avgX,
        cy: avgY,
        points: group,
        totalAktif: group.reduce((s, p) => s + p.total_aktif, 0),
        maxSpreadSvg: maxSpread,
        hasCritical: group.some((p) => p.kontrak_merah > 0),
        hasWarning: group.some((p) => p.kontrak_kuning > 0),
      });
    }
    return out;
  }, [points, projectedMap, settledZoom]);

  useEffect(() => {
    if (!selectedOfficeId) return;
    const hostCluster = clusters.find(
      (c) => c.points.length > 1 && c.points.some((p) => p.id === selectedOfficeId)
    );
    if (hostCluster && (settledZoom >= 8.5 || hostCluster.maxSpreadSvg * MAX_ZOOM < 14)) {
      setSpiderClusterId(hostCluster.id);
    }
  }, [selectedOfficeId, clusters, settledZoom]);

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

  const invZoom = 1 / Math.max(1, settledZoom);
  const maxAktif = Math.max(1, ...points.map((p) => p.total_aktif));
  const totalNationwideAktif = points.reduce((s, p) => s + p.total_aktif, 0);
  const totalNationwideRed = points.reduce((s, p) => s + p.kontrak_merah, 0);
  const showDetailCode = settledZoom >= DETAIL_LABEL_ZOOM;
  const showSelectedPopup = selectedPoint !== null && popupDismissedId !== selectedPoint.id;

  const handleClusterClick = (cluster: ClusterNode) => {
    const canZoomSplit = cluster.maxSpreadSvg * MAX_ZOOM >= 18 && settledZoom < MAX_ZOOM - 1.2;
    if (!canZoomSplit || settledZoom >= 9.5) {
      setSpiderClusterId((cur) => (cur === cluster.id ? null : cluster.id));
      animateCameraTo(Math.max(camRef.current.zoom, 9.5), cluster.cx, cluster.cy, true);
      return;
    }
    const fit = computeBoundsCamera(cluster.points);
    const nextZoom = Math.min(MAX_ZOOM, Math.max(camRef.current.zoom * 1.9, fit.zoom));
    setSpiderClusterId(null);
    animateCameraTo(nextZoom, fit.cx, fit.cy, true);
  };

  const handleSelectFromSidebar = (pt: MapPoint) => {
    setPopupDismissedId(null);
    const [px, py] = projectedMap.get(pt.id) || project(pt.latitude, pt.longitude);
    if (selectedOfficeId === pt.id) {
      animateCameraTo(Math.max(camRef.current.zoom, 9.5), px, py, true);
    } else {
      onSelectOffice(pt.id);
    }
  };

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
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                Interactive Map Dashboard — Sebaran Area Manpower
              </h2>
              <span
                className="font-mono-num rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--text-2)' }}
              >
                {points.length} Area Aktif
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Arahkan kursor untuk tooltip, klik klaster untuk memecah / spiderfy, atau pilih langsung dari daftar wilayah di kanan.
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
            <button
              type="button"
              onClick={() => setMapMode('bubble')}
              title="Bubble & Cluster Map"
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer"
              style={{
                background: mapMode === 'bubble' ? 'var(--brand-blue)' : 'transparent',
                color: mapMode === 'bubble' ? '#ffffff' : 'var(--text-2)',
              }}
            >
              <CircleDot className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bubble</span>
            </button>
            <button
              type="button"
              onClick={() => setMapMode('heatmap')}
              title="Heatmap Kepadatan Manpower"
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer"
              style={{
                background: mapMode === 'heatmap' ? 'var(--brand-blue)' : 'transparent',
                color: mapMode === 'heatmap' ? '#ffffff' : 'var(--text-2)',
              }}
            >
              <Flame className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Heatmap</span>
            </button>
          </div>

          <div
            className="flex items-center gap-0.5 rounded-lg p-0.5"
            style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
          >
            <button
              type="button"
              disabled={settledZoom <= MIN_ZOOM}
              onClick={() => animateCameraTo(camRef.current.zoom / 1.5, camRef.current.cx, camRef.current.cy, true)}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-40 cursor-pointer"
              title="Perkecil (Zoom Out)"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitBounds}
              className="font-mono-num min-w-[46px] rounded px-1.5 py-1 text-center text-xs font-semibold hover:bg-black/5 cursor-pointer"
              style={{ color: 'var(--text)' }}
              title="Bingkai otomatis semua area aktif"
            >
              {settledZoom.toFixed(1)}×
            </button>
            <button
              type="button"
              disabled={settledZoom >= MAX_ZOOM}
              onClick={() => animateCameraTo(camRef.current.zoom * 1.5, camRef.current.cx, camRef.current.cy, true)}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-40 cursor-pointer"
              title="Perbesar (Zoom In)"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitBounds}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              title="Fit Bounds — Fokus semua area aktif"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSpiderClusterId(null);
                onSelectOffice(null);
                animateCameraTo(1, VIEW_W / 2, VIEW_H / 2, true);
              }}
              className="fl-btn-ghost flex h-7 w-7 items-center justify-center rounded-md cursor-pointer"
              title="Reset ke Peta Nasional (1.0×)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div
          ref={containerRef}
          className="relative overflow-hidden lg:col-span-8 select-none touch-none"
          style={{
            background: 'linear-gradient(180deg, var(--map-ocean) 0%, var(--map-ocean-2) 100%)',
            borderRight: '1px solid var(--line)',
            minHeight: '420px',
            cursor: dragging ? 'grabbing' : settledZoom > 1 ? 'grab' : 'default',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onMouseMove={(e) => {
            if (!containerRef.current) return;
            const rect = containerRef.current.getBoundingClientRect();
            setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
          }}
          onMouseLeave={() => {
            setHoverTarget(null);
            setTooltipPos(null);
          }}
        >
          <div
            className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-lg px-2.5 py-1 text-[11px] font-medium shadow-xs"
            style={{ background: 'color-mix(in srgb, var(--surface) 92%, transparent)', border: '1px solid var(--line)', color: 'var(--text-2)' }}
          >
            <span className="font-semibold" style={{ color: 'var(--text)' }}>
              {mapMode === 'heatmap' ? 'Heatmap Manpower' : 'Peta Klaster Wilayah'}
            </span>
            <span style={{ color: 'var(--line-strong)' }}>·</span>
            <span className="font-mono-num">{totalNationwideAktif} MP Aktif</span>
            {spiderClusterId && (
              <>
                <span style={{ color: 'var(--line-strong)' }}>·</span>
                <span className="font-semibold" style={{ color: 'var(--brand-blue)' }}>Mode Spiderfy</span>
              </>
            )}
          </div>

          {(selectedOfficeId || spiderClusterId) && (
            <button
              type="button"
              onClick={() => {
                setSpiderClusterId(null);
                onSelectOffice(null);
                handleFitBounds();
              }}
              className="fl-btn fl-btn-secondary absolute top-3 right-3 z-20 !py-1 !px-2.5 !text-xs shadow-sm"
            >
              <RotateCcw className="h-3 w-3" /> Reset Pilihan
            </button>
          )}

          <div
            className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded-xl px-3 py-1.5 text-[11px]"
            style={{ background: 'color-mix(in srgb, var(--surface) 92%, transparent)', border: '1px solid var(--line)', color: 'var(--text-2)' }}
          >
            {mapMode === 'bubble' ? (
              <>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#0056d6] opacity-90" /> Aman</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#ea580c] opacity-90" /> Warning</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#dc2626] opacity-90" /> Kritis</span>
                <span className="hidden items-center gap-1.5 border-l pl-2.5 font-mono-num text-[10px] sm:inline-flex" style={{ borderColor: 'var(--line)', color: 'var(--text-3)' }}>
                  <span className="inline-block h-1 w-8 rounded-full" style={{ background: 'var(--text-3)', opacity: 0.55 }} />
                  ~{Math.max(5, Math.round(420 / settledZoom))} km
                </span>
              </>
            ) : (
              <span className="flex items-center gap-2">
                <span>Rendah</span>
                <span className="h-2 w-20 rounded-full" style={{ background: 'linear-gradient(90deg, rgba(14,165,233,0.45), #0056d6, #ea580c, #dc2626)' }} />
                <span>Tinggi</span>
              </span>
            )}
          </div>

          {hoverTarget && tooltipPos && !dragging && (
            <div
              className="bsm-dropdown-panel pointer-events-none absolute z-30 w-56 rounded-xl p-3 text-xs"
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
              {hoverTarget.kind === 'point' ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className="font-mono-num inline-block rounded px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
                      >
                        {hoverTarget.point.kode_kantor}
                      </span>
                      <div className="mt-1 font-bold leading-snug" style={{ color: 'var(--text)' }}>
                        {hoverTarget.point.nama_area}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                        {hoverTarget.point.kab_kota}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between pt-1.5 text-[11px]" style={{ borderTop: '1px solid var(--line)', color: 'var(--text-2)' }}>
                    <span>Manpower Aktif</span>
                    <strong className="font-mono-num text-xs" style={{ color: 'var(--text)' }}>
                      {hoverTarget.point.total_aktif} org
                    </strong>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                    <span>Kritis / Warning / Aman</span>
                    <span className="font-mono-num font-semibold">
                      <span style={{ color: 'var(--red)' }}>{hoverTarget.point.kontrak_merah}</span> /{' '}
                      <span style={{ color: 'var(--yellow)' }}>{hoverTarget.point.kontrak_kuning}</span> /{' '}
                      <span style={{ color: 'var(--green)' }}>{hoverTarget.point.kontrak_hijau}</span>
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold" style={{ color: 'var(--text)' }}>
                      Klaster {hoverTarget.cluster.points.length} Wilayah
                    </span>
                    <span className="font-mono-num rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}>
                      {hoverTarget.cluster.totalAktif} MP
                    </span>
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[11px]" style={{ color: 'var(--text-2)' }}>
                    {hoverTarget.cluster.points.slice(0, 4).map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          <strong className="font-mono-num">{p.kode_kantor}</strong> · {shortAreaLabel(p.nama_area)}
                        </span>
                        <span className="font-mono-num shrink-0 font-semibold">{p.total_aktif}</span>
                      </div>
                    ))}
                    {hoverTarget.cluster.points.length > 4 && (
                      <div className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                        +{hoverTarget.cluster.points.length - 4} wilayah lainnya
                      </div>
                    )}
                  </div>
                  <div className="mt-2 pt-1.5 text-[10.5px] font-semibold" style={{ borderTop: '1px solid var(--line)', color: 'var(--brand-blue)' }}>
                    Klik untuk zoom / pecah klaster (spiderfy)
                  </div>
                </>
              )}
            </div>
          )}

          {showSelectedPopup && selectedPoint && (
            <div
              data-popup="true"
              className="bsm-modal-panel absolute right-3 bottom-3 z-20 w-[calc(100%-1.5rem)] max-w-[300px] rounded-xl p-3.5 text-xs shadow-2xl"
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
                      className="font-mono-num inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold"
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
                  className="badge-merah rounded-lg px-1.5 py-1.5 cursor-pointer transition hover:opacity-90"
                >
                  <div className="text-[9.5px] font-semibold">Kritis</div>
                  <div className="text-sm font-bold">{selectedPoint.kontrak_merah}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedPoint.id, 'kuning')}
                  className="badge-kuning rounded-lg px-1.5 py-1.5 cursor-pointer transition hover:opacity-90"
                >
                  <div className="text-[9.5px] font-semibold">Warning</div>
                  <div className="text-sm font-bold">{selectedPoint.kontrak_kuning}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedPoint.id, 'hijau')}
                  className="badge-hijau rounded-lg px-1.5 py-1.5 cursor-pointer transition hover:opacity-90"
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

              <div className="mt-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedPoint.id)}
                  className="fl-btn fl-btn-primary flex-1 !py-1.5 !text-[11px]"
                >
                  Lihat {selectedPoint.total_aktif} Karyawan →
                </button>
              </div>
            </div>
          )}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-[420px] w-full lg:h-[445px]"
          >
            <defs>
              <filter id="bsm-land-shadow" x="-5%" y="-5%" width="110%" height="110%">
                <feDropShadow dx="0" dy="0.8" stdDeviation="1.4" floodColor="#0b2a66" floodOpacity="0.16" />
              </filter>
              <pattern id="bsm-topo-dots" width="10" height="10" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="0.55" fill="var(--map-land-stroke)" fillOpacity="0.14" />
              </pattern>
              <linearGradient id="bsm-jateng-tint" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0056d6" stopOpacity="0.13" />
                <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.06" />
              </linearGradient>
              {points.map((pt) => {
                const intensity = Math.min(1, pt.total_aktif / maxAktif);
                const innerColor = intensity > 0.7 ? '#dc2626' : intensity > 0.4 ? '#ea580c' : '#0056d6';
                return (
                  <radialGradient key={`heat-${pt.id}`} id={`heat-grad-${pt.id}`}>
                    <stop offset="0%" stopColor={innerColor} stopOpacity="0.68" />
                    <stop offset="48%" stopColor="#0ea5e9" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
                  </radialGradient>
                );
              })}
            </defs>

            {[100, 105, 110, 115, 120, 130, 140].map((lon) => {
              const [gx] = project(0, lon);
              return (
                <line
                  key={`lon-${lon}`}
                  x1={gx}
                  y1={0}
                  x2={gx}
                  y2={VIEW_H}
                  stroke="var(--map-grid)"
                  strokeWidth={0.9 * invZoom}
                  strokeDasharray={`${3 * invZoom} ${4 * invZoom}`}
                />
              );
            })}
            {[5, 0, -5, -7, -10].map((lat) => {
              const [, gy] = project(lat, 100);
              return (
                <line
                  key={`lat-${lat}`}
                  x1={0}
                  y1={gy}
                  x2={VIEW_W}
                  y2={gy}
                  stroke="var(--map-grid)"
                  strokeWidth={0.9 * invZoom}
                  strokeDasharray={lat === 0 ? 'none' : `${3 * invZoom} ${4 * invZoom}`}
                />
              );
            })}

            <g filter="url(#bsm-land-shadow)">
              {ISLAND_PATHS.map((island) => (
                <path
                  key={island.id}
                  d={island.d}
                  fill="var(--map-land)"
                  stroke="var(--map-land-stroke)"
                  strokeWidth={1.05 * invZoom}
                  strokeLinejoin="round"
                />
              ))}
            </g>

            <g className="pointer-events-none">
              <path
                d={JATENG_LAND_PATH}
                fill="url(#bsm-jateng-tint)"
                stroke="var(--brand-blue)"
                strokeOpacity={0.42}
                strokeWidth={1.25 * invZoom}
                strokeDasharray={`${4 * invZoom} ${2.5 * invZoom}`}
                strokeLinejoin="round"
              />
              <path
                d={JATENG_LAND_PATH}
                fill="url(#bsm-topo-dots)"
              />
              <path
                d={DIY_LAND_PATH}
                fill="var(--map-land)"
                fillOpacity={0.55}
                stroke="var(--map-land-stroke)"
                strokeWidth={0.9 * invZoom}
                strokeDasharray={`${3 * invZoom} ${2 * invZoom}`}
                strokeLinejoin="round"
              />

              {settledZoom >= 3.2 &&
                HIGHLAND_CONTOURS.map((h, idx) => {
                  const [hx, hy] = project(h.lat, h.lon);
                  return (
                    <g key={`hl-${idx}`}>
                      <ellipse
                        cx={hx}
                        cy={hy}
                        rx={h.rx}
                        ry={h.ry}
                        fill="var(--map-land-stroke)"
                        fillOpacity={0.1}
                        stroke="var(--map-land-stroke)"
                        strokeOpacity={0.2}
                        strokeWidth={0.6 * invZoom}
                      />
                      <ellipse
                        cx={hx}
                        cy={hy}
                        rx={h.rx * 0.55}
                        ry={h.ry * 0.55}
                        fill="none"
                        stroke="var(--map-land-stroke)"
                        strokeOpacity={0.22}
                        strokeWidth={0.55 * invZoom}
                      />
                    </g>
                  );
                })}

              {settledZoom >= 2.2 &&
                ROAD_PATHS.map((d, idx) => (
                  <g key={`road-${idx}`}>
                    <path
                      d={d}
                      fill="none"
                      stroke="var(--surface)"
                      strokeOpacity={0.55}
                      strokeWidth={(idx === 0 ? 2.1 : 1.35) * invZoom}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke="var(--brand-cyan)"
                      strokeOpacity={idx === 0 ? 0.42 : 0.28}
                      strokeWidth={(idx === 0 ? 1.05 : 0.7) * invZoom}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                ))}

              {REGIONAL_LABELS.map((lbl) => {
                if (settledZoom < lbl.minZoom) return null;
                if (lbl.maxZoom && settledZoom > lbl.maxZoom) return null;
                const [lx, ly] = project(lbl.lat, lbl.lon);
                const isSea = lbl.kind === 'sea';
                return (
                  <text
                    key={lbl.text}
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    fill={isSea ? 'var(--map-land-stroke)' : 'var(--text-3)'}
                    fillOpacity={isSea ? 0.52 : 0.42}
                    fontSize={(isSea ? 9.2 : lbl.kind === 'province' ? 9.5 : 8.5) * invZoom}
                    fontWeight={isSea ? 600 : 700}
                    fontStyle={isSea ? 'italic' : 'normal'}
                    letterSpacing={`${(isSea ? 2.4 : 1.6) * invZoom}px`}
                  >
                    {lbl.text}
                  </text>
                );
              })}
            </g>

            {mapMode === 'heatmap' &&
              points.map((pt) => {
                const [cx, cy] = projectedMap.get(pt.id) || project(pt.latitude, pt.longitude);
                const weight = Math.max(0.35, pt.total_aktif / maxAktif);
                const heatR = (22 + weight * 38) * invZoom;
                const isSelected = selectedOfficeId === pt.id;
                return (
                  <g
                    key={`hm-${pt.id}`}
                    data-pin="true"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverTarget({ kind: 'point', point: pt })}
                    onMouseLeave={() => setHoverTarget(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (dragRef.current.moved) return;
                      setPopupDismissedId(null);
                      onSelectOffice(isSelected ? null : pt.id);
                    }}
                  >
                    <circle cx={cx} cy={cy} r={heatR} fill={`url(#heat-grad-${pt.id})`} />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={(isSelected ? 5.5 : 3.5) * invZoom}
                      fill={isSelected ? '#0056d6' : '#ffffff'}
                      fillOpacity={0.9}
                      stroke="#0056d6"
                      strokeWidth={1.4 * invZoom}
                    />
                  </g>
                );
              })}

            {mapMode === 'bubble' &&
              clusters.map((cluster) => {
                const isSpiderfied = cluster.points.length > 1 && spiderClusterId === cluster.id;

                if (isSpiderfied) {
                  const count = cluster.points.length;
                  const fanRadius = Math.max(24, 18 + count * 3.2) * invZoom;
                  return (
                    <g key={`spider-${cluster.id}`}>
                      <circle
                        cx={cluster.cx}
                        cy={cluster.cy}
                        r={3 * invZoom}
                        fill="var(--brand-blue)"
                        fillOpacity={0.55}
                      />
                      {cluster.points.map((pt, idx) => {
                        const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
                        const sx = cluster.cx + Math.cos(angle) * fanRadius;
                        const sy = cluster.cy + Math.sin(angle) * fanRadius;
                        const isSelected = selectedOfficeId === pt.id;
                        const isHovered = hoverTarget?.kind === 'point' && hoverTarget.point.id === pt.id;
                        const palette = SEVERITY_COLORS[pt.severity];
                        const r = Math.min(11.5, Math.max(7.5, 6.8 + Math.sqrt(pt.total_aktif) * 1.35));

                        return (
                          <g key={`sp-pt-${pt.id}`}>
                            <line
                              x1={cluster.cx}
                              y1={cluster.cy}
                              x2={sx}
                              y2={sy}
                              stroke="var(--text-3)"
                              strokeWidth={1.1 * invZoom}
                              strokeOpacity={0.65}
                              strokeDasharray={`${2.5 * invZoom} ${2 * invZoom}`}
                            />
                            <g
                              data-pin="true"
                              transform={`translate(${sx}, ${sy}) scale(${invZoom})`}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoverTarget({ kind: 'point', point: pt })}
                              onMouseLeave={() => setHoverTarget(null)}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (dragRef.current.moved) return;
                                setPopupDismissedId(null);
                                onSelectOffice(pt.id);
                              }}
                            >
                              {isSelected && (
                                <circle cx={0} cy={0} r={r + 5} fill="none" stroke="#0056d6" strokeWidth="1.4" opacity="0.8">
                                  <animate attributeName="r" from={String(r + 2)} to={String(r + 10)} dur="1.7s" repeatCount="indefinite" />
                                  <animate attributeName="opacity" from="0.75" to="0" dur="1.7s" repeatCount="indefinite" />
                                </circle>
                              )}
                              <circle
                                cx={0}
                                cy={0}
                                r={isHovered ? r + 1.3 : r}
                                fill={palette.fill}
                                fillOpacity={isSelected || isHovered ? 0.96 : 0.88}
                                stroke="#ffffff"
                                strokeWidth={isSelected ? 1.8 : 1.25}
                                style={{ transition: 'r 160ms ease' }}
                              />
                              <text x={0} y={3} textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="700">
                                {pt.total_aktif}
                              </text>
                              <text
                                x={0}
                                y={r + 8.5}
                                textAnchor="middle"
                                fill="var(--text)"
                                stroke="var(--surface)"
                                strokeWidth="2.4"
                                paintOrder="stroke"
                                fontSize="7.5"
                                fontWeight="700"
                              >
                                {pt.kode_kantor}
                              </text>
                            </g>
                          </g>
                        );
                      })}
                    </g>
                  );
                }

                if (cluster.points.length > 1) {
                  const r = Math.min(15.5, 10 + Math.sqrt(cluster.points.length) * 2.1);
                  const fill = cluster.hasCritical ? '#dc2626' : cluster.hasWarning ? '#ea580c' : '#0056d6';
                  const isHovered = hoverTarget?.kind === 'cluster' && hoverTarget.cluster.id === cluster.id;

                  return (
                    <g
                      key={`cluster-${cluster.id}`}
                      data-pin="true"
                      transform={`translate(${cluster.cx}, ${cluster.cy}) scale(${invZoom})`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoverTarget({ kind: 'cluster', cluster })}
                      onMouseLeave={() => setHoverTarget(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragRef.current.moved) return;
                        handleClusterClick(cluster);
                      }}
                    >
                      <circle
                        cx={0}
                        cy={0}
                        r={isHovered ? r + 5.5 : r + 3.5}
                        fill={fill}
                        fillOpacity={0.2}
                        style={{ transition: 'r 180ms ease' }}
                      />
                      <circle
                        cx={0}
                        cy={0}
                        r={isHovered ? r + 1.2 : r}
                        fill={fill}
                        fillOpacity={0.88}
                        stroke="#ffffff"
                        strokeWidth="1.5"
                        style={{ transition: 'r 180ms ease' }}
                      />
                      <text x={0} y={3.2} textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="800">
                        {cluster.totalAktif}
                      </text>
                      <circle
                        cx={r * 0.78}
                        cy={-r * 0.78}
                        r={5.8}
                        fill="var(--surface)"
                        stroke={fill}
                        strokeWidth="1.2"
                      />
                      <text
                        x={r * 0.78}
                        y={-r * 0.78 + 2.4}
                        textAnchor="middle"
                        fill={fill}
                        fontSize="6.8"
                        fontWeight="800"
                      >
                        {cluster.points.length}
                      </text>
                    </g>
                  );
                }

                const pt = cluster.points[0];
                const isSelected = selectedOfficeId === pt.id;
                const isHovered = hoverTarget?.kind === 'point' && hoverTarget.point.id === pt.id;
                const palette = SEVERITY_COLORS[pt.severity];
                const baseR = Math.min(12, Math.max(7.2, 6.4 + Math.sqrt(pt.total_aktif) * 1.45));

                return (
                  <g
                    key={pt.id}
                    data-pin="true"
                    transform={`translate(${cluster.cx}, ${cluster.cy}) scale(${invZoom})`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverTarget({ kind: 'point', point: pt })}
                    onMouseLeave={() => setHoverTarget(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (dragRef.current.moved) return;
                      setPopupDismissedId(null);
                      onSelectOffice(isSelected ? null : pt.id);
                    }}
                  >
                    {isSelected && (
                      <circle
                        cx={0}
                        cy={0}
                        r={baseR + 5}
                        fill="none"
                        stroke="#0056d6"
                        strokeWidth="1.4"
                        opacity="0.75"
                      >
                        <animate attributeName="r" from={String(baseR + 2)} to={String(baseR + 11)} dur="1.8s" repeatCount="indefinite" />
                        <animate attributeName="opacity" from="0.75" to="0" dur="1.8s" repeatCount="indefinite" />
                      </circle>
                    )}

                    {(isSelected || isHovered) && (
                      <circle cx={0} cy={0} r={baseR + 3.8} fill={palette.ring} />
                    )}

                    <circle
                      cx={0}
                      cy={0}
                      r={isHovered || isSelected ? baseR + 1.2 : baseR}
                      fill={palette.fill}
                      fillOpacity={isSelected || isHovered ? 0.96 : 0.87}
                      stroke="#ffffff"
                      strokeWidth={isSelected ? 1.8 : 1.2}
                      style={{ transition: 'r 160ms ease' }}
                    />

                    <text x={0} y={3} textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="700">
                      {pt.total_aktif}
                    </text>

                    {(showDetailCode || isSelected) && (
                      <text
                        x={0}
                        y={baseR + 9}
                        textAnchor="middle"
                        fill="var(--text)"
                        stroke="var(--surface)"
                        strokeWidth="2.6"
                        paintOrder="stroke"
                        fontSize="7.8"
                        fontWeight="700"
                      >
                        {pt.kode_kantor}
                      </text>
                    )}
                  </g>
                );
              })}
          </svg>
        </div>

        <div
          className="flex h-[420px] flex-col lg:col-span-4 lg:h-[445px]"
          style={{ background: 'var(--surface)' }}
        >
          <div className="space-y-2.5 p-3.5" style={{ borderBottom: '1px solid var(--line)' }}>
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

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--text-3)' }} />
              <input
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="Cari kode (KCU, RBG...) atau cabang..."
                className="fl-input !py-1.5 !pl-8 !pr-7 text-xs"
              />
              {listSearch && (
                <button
                  type="button"
                  onClick={() => setListSearch('')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 hover:bg-black/5 cursor-pointer"
                  style={{ color: 'var(--text-3)' }}
                  aria-label="Hapus pencarian wilayah"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['all', `Semua (${points.length})`],
                  ['merah', `Kritis (${points.filter((p) => p.severity === 'merah').length})`],
                  ['kuning', `Warning (${points.filter((p) => p.severity === 'kuning').length})`],
                  ['hijau', `Aman (${points.filter((p) => p.severity === 'hijau').length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setListSeverity(key)}
                  className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition cursor-pointer"
                  style={{
                    background: listSeverity === key ? 'var(--brand-blue)' : 'var(--surface-2)',
                    color: listSeverity === key ? '#ffffff' : 'var(--text-2)',
                    border: `1px solid ${listSeverity === key ? 'var(--brand-blue)' : 'var(--line)'}`,
                  }}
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
                    onMouseEnter={() => setHoverTarget({ kind: 'point', point: pt })}
                    onMouseLeave={() => setHoverTarget(null)}
                    onClick={() => handleSelectFromSidebar(pt)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer"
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
                        className="font-mono-num shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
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
