
/*
 * MapView — карта на MapLibre з двома режимами:
 *   'classic' — звичайна карта OSM, північ угорі;
 *   'neon'    — темна неонова 3D-карта (OpenFreeMap), нахил і поворот за напрямком руху.
 * Координати в API — [lat, lon], як у решті навігатора.
 */
(function (root) {
  'use strict';
  const OFM = 'https://tiles.openfreemap.org';
  const FONT = ['Noto Sans Regular'];
  const ll = p => [p[1], p[0]];
  const NAME = ['coalesce', ['get', 'name:uk'], ['get', 'name']];

  function classicStyle() {
    return {
      version: 8, glyphs: OFM + '/fonts/{fontstack}/{range}.pbf',
      sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap' } },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
    };
  }

  function neonStyle() {
    const road = (id, classes, color, w, blur, opacity, minzoom) => ({
      id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: minzoom || 0,
      filter: ['in', ['get', 'class'], ['literal', classes]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': color, 'line-opacity': opacity, 'line-blur': blur,
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, w * 0.25, 14, w, 18, w * 4]
      }
    });
    const MAJOR = ['motorway', 'trunk', 'primary'];
    const MID = ['secondary', 'tertiary'];
    const MINOR = ['minor', 'service'];
    return {
      version: 8, glyphs: OFM + '/fonts/{fontstack}/{range}.pbf',
      sources: { omt: { type: 'vector', url: OFM + '/planet', attribution: '© OpenMapTiles © OpenStreetMap' } },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#07020f' } },
        { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['park', 'cemetery', 'grass']]], paint: { 'fill-color': '#0b1a14', 'fill-opacity': 0.6 } },
        { id: 'wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]], paint: { 'fill-color': '#0a1712', 'fill-opacity': 0.6 } },
        { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#0c0838' } },
        { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': '#1d1470', 'line-width': 1.5 } },
        // світіння доріг: широкий розмитий шар + тонка яскрава серцевина
        road('minor-glow', MINOR, '#6a1fb0', 5, 4, 0.35, 13),
        road('minor', MINOR, '#a24dff', 1.2, 0, 0.8, 13),
        road('mid-glow', MID, '#c21fb8', 8, 5, 0.45),
        road('mid', MID, '#ff5ce6', 1.8, 0, 0.95),
        road('major-glow', MAJOR, '#ff1fb4', 12, 7, 0.55),
        road('major', MAJOR, '#ff8af0', 2.6, 0, 1),
        {
          id: 'bridge-rail', type: 'line', source: 'omt', 'source-layer': 'transportation',
          filter: ['==', ['get', 'class'], 'rail'], minzoom: 12,
          paint: { 'line-color': '#3a2a6a', 'line-width': 1, 'line-dasharray': [3, 3] }
        },
        {
          id: 'building-3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 14,
          paint: {
            'fill-extrusion-color': '#160a2e',
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
            'fill-extrusion-opacity': 0.75
          }
        },
        {
          id: 'road-names', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14,
          layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': FONT, 'text-size': 12 },
          paint: { 'text-color': '#e7c8ff', 'text-halo-color': '#07020f', 'text-halo-width': 1.5 }
        },
        {
          id: 'places', type: 'symbol', source: 'omt', 'source-layer': 'place',
          filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb', 'quarter', 'neighbourhood']]],
          layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': ['match', ['get', 'class'], 'city', 16, 13], 'text-transform': 'uppercase', 'text-letter-spacing': 0.1 },
          paint: { 'text-color': '#7fe7ff', 'text-halo-color': '#07020f', 'text-halo-width': 2 }
        }
      ]
    };
  }

  // Коло радіусом r метрів як полігон (для кола похибки)
  function circle(p, r) {
    const pts = [], k = 111320 * Math.cos(p[0] * Math.PI / 180);
    for (let i = 0; i <= 40; i++) {
      const a = i / 40 * 2 * Math.PI;
      pts.push([p[1] + r * Math.cos(a) / k, p[0] + r * Math.sin(a) / 110540]);
    }
    return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] } };
  }
  const fc = feats => ({ type: 'FeatureCollection', features: feats });
  const lineF = pts => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map(ll) } });
  const pointF = p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: ll(p) } });

  function el(cls, html) {
    const e = document.createElement('div');
    e.className = cls; if (html != null) e.innerHTML = html;
    return e;
  }

  const ARROW = '<svg viewBox="0 0 40 40" width="40" height="40"><path d="M20 3 L34 35 L20 27 L6 35 Z" fill="#ffffff" stroke="#00e5ff" stroke-width="2.5" stroke-linejoin="round"/></svg>';

  const MV = {
    map: null, theme: 'classic', ready: false,
    data: { route: [], signals: [], acc: null },
    markers: { pos: null, start: null, dest: null, pois: [], pins: [], alerts: [] },
    posKind: 'gps', bearing: 0, handlers: {},

    supported() {
      try {
        const c = document.createElement('canvas');
        return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
      } catch (e) { return false; }
    },

    init(container, theme, center) {
      this.theme = theme;
      this.map = new maplibregl.Map({
        container, style: theme === 'neon' ? neonStyle() : classicStyle(),
        center: ll(center), zoom: 12, pitch: 0, bearing: 0,
        attributionControl: { compact: true }, maxPitch: 70, dragRotate: false, pitchWithRotate: false
      });
      this.map.touchZoomRotate.disableRotation();
      this.map.on('style.load', () => { this.ready = true; this._addLayers(); });
      const userMove = e => { if (e.originalEvent && this.handlers.userMove) this.handlers.userMove(); };
      this.map.on('dragstart', userMove);
      this.map.on('zoomstart', userMove);
      this.map.on('click', e => this.handlers.click && this.handlers.click([e.lngLat.lat, e.lngLat.lng]));
      this._longPress();
      // здалеку значки мереж — лише іконки, щоб не захаращувати мапу
      const zf = () => document.body.classList.toggle('zfar', this.map.getZoom() < 15);
      this.map.on('zoom', zf); zf();
      document.body.classList.toggle('neon', theme === 'neon');
    },

    on(name, fn) { this.handlers[name] = fn; },

    // Довге натискання (≈0,6 с) — для міток
    _longPress() {
      let t = null, start = null;
      const cancel = () => { clearTimeout(t); t = null; };
      this.map.on('touchstart', e => {
        if (e.originalEvent.touches.length !== 1) return cancel();
        start = e.point; const lng = e.lngLat;
        t = setTimeout(() => { t = null; this.handlers.longPress && this.handlers.longPress([lng.lat, lng.lng]); }, 600);
      });
      this.map.on('touchmove', e => { if (t && start && (Math.abs(e.point.x - start.x) > 10 || Math.abs(e.point.y - start.y) > 10)) cancel(); });
      this.map.on('touchend', cancel);
      this.map.on('contextmenu', e => this.handlers.longPress && this.handlers.longPress([e.lngLat.lat, e.lngLat.lng]));
    },

    setTheme(theme) {
      if (theme === this.theme) return;
      this.theme = theme; this.ready = false;
      document.body.classList.toggle('neon', theme === 'neon');
      this.map.setStyle(theme === 'neon' ? neonStyle() : classicStyle(), { diff: false });
      if (theme === 'classic') this.map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    },

    _addLayers() {
      const m = this.map, neon = this.theme === 'neon';
      m.addSource('acc', { type: 'geojson', data: this.data.acc || fc([]) });
      m.addSource('route', { type: 'geojson', data: this.data.route.length ? lineF(this.data.route) : fc([]) });
      m.addSource('signals', { type: 'geojson', data: fc(this.data.signals.map(pointF)) });
      m.addLayer({ id: 'acc-fill', type: 'fill', source: 'acc', paint: { 'fill-color': neon ? '#00e5ff' : '#1f7ae0', 'fill-opacity': 0.12 } });
      if (neon) {
        m.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#00e5ff', 'line-width': 22, 'line-blur': 14, 'line-opacity': 0.55 } });
        m.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#9ff6ff', 'line-width': 6 } });
      } else {
        m.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#1f7ae0', 'line-width': 6, 'line-opacity': 0.85 } });
      }
      m.addLayer({ id: 'signals', type: 'circle', source: 'signals',
        paint: { 'circle-radius': neon ? 5 : 4, 'circle-color': '#ff2d55', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1, 'circle-blur': neon ? 0.3 : 0 } });
    },

    _set(id, data) { const s = this.ready && this.map.getSource(id); if (s) s.setData(data); },

    setRoute(pts) { this.data.route = pts || []; this._set('route', pts && pts.length ? lineF(pts) : fc([])); },
    setSignals(pts) { this.data.signals = pts || []; this._set('signals', fc(this.data.signals.map(pointF))); },

    drawPos(p, r, kind, bearing) {
      const now = performance.now();
      if (!this._accT || now - this._accT > 200) { this._accT = now; this.data.acc = circle(p, r); this._set('acc', this.data.acc); }
      if (!this.markers.pos) {
        const e = el('mv-pos');
        this.markers.pos = new maplibregl.Marker({ element: e, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(ll(p)).addTo(this.map);
      }
      const e = this.markers.pos.getElement();
      const arrow = bearing != null;
      const want = (arrow ? 'arrow' : 'dot') + kind;
      if (e.dataset.k !== want) {
        e.dataset.k = want;
        e.innerHTML = arrow ? ARROW : '<div class="mv-dot"></div>';
        e.classList.toggle('dr', kind !== 'gps');
      }
      this.markers.pos.setLngLat(ll(p)).setRotation(arrow ? bearing : 0);
    },

    marker(key, p, html, cls) {
      if (this.markers[key]) { this.markers[key].remove(); this.markers[key] = null; }
      if (!p) return;
      this.markers[key] = new maplibregl.Marker({ element: el('mv-pin ' + (cls || ''), html), anchor: 'bottom' }).setLngLat(ll(p)).addTo(this.map);
    },

    setPois(list, onTap) {
      this.markers.pois.forEach(m => m.remove()); this.markers.pois = [];
      for (const poi of list || []) {
        // мережа — значок із назвою; інше — іконка категорії. Колір рамки — тип місця.
        const e = poi.chain
          ? el('mv-poi chain c' + (poi.cat || 0), '<span class="i">' + poi.icon + '</span><span class="t"></span>')
          : el('mv-poi c' + (poi.cat || 0), '<span>' + poi.icon + '</span>');
        if (poi.chain) e.querySelector('.t').textContent = poi.chain;
        e.title = poi.name;
        if (onTap) e.addEventListener('click', ev => { ev.stopPropagation(); onTap(poi); });
        this.markers.pois.push(new maplibregl.Marker({ element: e }).setLngLat(ll([poi.lat, poi.lon])).addTo(this.map));
      }
    },

    setPins(list, onTap) {
      this.markers.pins.forEach(m => m.remove()); this.markers.pins = [];
      for (const pin of list || []) {
        const e = el('mv-pin pin', '📌<b>' + pin.name.replace(/[<>&]/g, '') + '</b>');
        e.addEventListener('click', ev => { ev.stopPropagation(); onTap && onTap(pin); });
        this.markers.pins.push(new maplibregl.Marker({ element: e, anchor: 'bottom' }).setLngLat(ll([pin.lat, pin.lon])).addTo(this.map));
      }
    },

    setAlerts(list, onTap) {
      this.markers.alerts.forEach(m => m.remove()); this.markers.alerts = [];
      const subtypeLabels = {
        ACCIDENT_MINOR: 'ДТП', ACCIDENT_MAJOR: 'Серйозна ДТП', ACCIDENT_PILEUP: 'Масове ДТП',
        HAZARD_ON_ROAD_CONSTRUCTION: 'Дорожні роботи', HAZARD_ON_ROAD_POT_HOLE: 'Яма на дорозі',
        HAZARD_ON_ROAD_OBJECT: 'Перешкода на дорозі', HAZARD_ON_ROAD_ICE: 'Ожеледиця', HAZARD_WEATHER_ICE: 'Ожеледиця',
        HAZARD_ON_SHOULDER_CAR_STOPPED: 'Авто на узбіччі', HAZARD_ON_ROAD_CAR_STOPPED: 'Зупинене авто',
        HAZARD_WEATHER_HEAVY_SNOW: 'Сильний снігопад', HAZARD_WEATHER_HAIL: 'Град',
        HAZARD_WEATHER_FOG: 'Туман', HAZARD_WEATHER_HEAVY_RAIN: 'Сильний дощ', HAZARD_WEATHER_STORM: 'Гроза',
        HAZARD_WEATHER_FLOOD: 'Підтоплення', HAZARD_ON_ROAD_ROAD_KILL: 'Тварина на дорозі',
        HAZARD_ON_ROAD_LANE_CLOSED: 'Смуга перекрита', ROAD_CLOSED: 'Перекриття дороги',
        POLICE: 'Поліція', CAMERA: 'Камера контролю швидкості', JAM: 'Затор'
      };
      const typeLabels = { POLICE: 'Поліція', CAMERA: 'Камера контролю швидкості', ACCIDENT: 'ДТП', HAZARD: 'Небезпека на дорозі', ROAD_CLOSED: 'Перекриття дороги', JAM: 'Затор' };
      const pictograms = {
        ice: '<rect x="20" y="9" width="24" height="46" rx="5" fill="#e6e9ed" stroke="#252b33" stroke-width="3"/><path d="M25 20h14M25 27h14M25 34h14" stroke="#12bce8" stroke-width="4" stroke-linecap="round"/><path d="M32 39v10m-5-5 5 5 5-5" fill="none" stroke="#12bce8" stroke-width="3"/>',
        fog: '<path d="M10 37h39M15 44h31M8 51h24" fill="none" stroke="#59636d" stroke-width="3.5" stroke-linecap="round"/><path d="M12 35a9 9 0 0 1 6-15 13 13 0 0 1 24 1 8 8 0 0 1 1 14H12Z" fill="#d2d5d8" stroke="#45484b" stroke-width="3.5" stroke-linejoin="round"/>',
        flood: '<path d="M7 42q6-5 12 0t12 0 12 0 12 0v12H7Z" fill="#31bde8" stroke="#176c98" stroke-width="3"/><path d="M15 31h30l-3-12H20l-5 12Z" fill="#e04b27" stroke="#493b35" stroke-width="3"/><path d="M22 19l3-7h12l4 7" fill="#f4bb36" stroke="#493b35" stroke-width="3"/><path d="M14 35h34" stroke="#493b35" stroke-width="3" stroke-linecap="round"/>',
        weather: '<path d="M16 36a12 12 0 0 1 3-23 16 16 0 0 1 29 6 9 9 0 0 1-1 18H16Z" fill="#d2d5d8" stroke="#45484b" stroke-width="4" stroke-linejoin="round"/><path d="m26 31-7 12h8l-3 12 14-18h-9l4-6" fill="#24b9e8" stroke="#45484b" stroke-width="2.5" stroke-linejoin="round"/><path d="m42 42-2 5m9-5-2 5" stroke="#f4c333" stroke-width="3.5" stroke-linecap="round"/>',
        works: '<path d="M13 26c0-9 7-16 19-16s19 7 19 16v4H13v-4Z" fill="#f5c93d" stroke="#984639" stroke-width="4" stroke-linejoin="round"/><path d="M13 25h38M22 14l-2 12m22-12 2 12M17 32c2 10 8 16 15 16s13-6 15-16" fill="none" stroke="#984639" stroke-width="4" stroke-linecap="round"/><path d="M24 38c3 3 13 3 16 0" fill="none" stroke="#984639" stroke-width="3" stroke-linecap="round"/>',
        cone: '<path d="M27 9h10l12 42H15L27 9Z" fill="#f47721" stroke="#413b37" stroke-width="4" stroke-linejoin="round"/><path d="M23 24h18M19 38h26" stroke="#fff" stroke-width="6"/><path d="M13 52h38" stroke="#413b37" stroke-width="4" stroke-linecap="round"/>',
        closure: '<rect x="10" y="15" width="44" height="19" rx="3" fill="#f4f1e8" stroke="#8d3f31" stroke-width="4"/><path d="m14 16 14 0-12 17h-6Zm20 0h12L34 33H22Z" fill="#e34b55"/><path d="M18 35v17h9V35m12 0v17h9V35" fill="#d7d4cb" stroke="#8d3f31" stroke-width="4" stroke-linejoin="round"/><path d="M15 24h34" stroke="#fff" stroke-width="2"/>',
        pothole: '<ellipse cx="32" cy="50" rx="21" ry="8" fill="#59636d" stroke="#763e32" stroke-width="3"/><ellipse cx="32" cy="49" rx="13" ry="4.5" fill="#111820"/><path d="M31 33v12" stroke="#9b4636" stroke-width="4" stroke-linecap="round"/><path d="M32 7 55 34H9L32 7Z" fill="#ffcf3f" stroke="#9b4636" stroke-width="4" stroke-linejoin="round"/><path d="M32 16v8" stroke="#9b4636" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="29" r="2.2" fill="#9b4636"/>',
        animal: '<path d="M16 37c5-3 6-11 11-11h9c5 0 6 6 5 11l5 8-4 4-9-8-7 3-4 8h-7l3-12-8 3-5 8H9l2-11c1-4 2-8 5-13l1-8 5-3 4 5-2 5Z" fill="none" stroke="#914332" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M33 26c1-4-1-8-5-10l-5-2m10 11 7-4-2-6m-11 0-3-6m8 6 3-6" fill="none" stroke="#914332" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
        police: '<path d="M14 38h36l-4-13H22l-8 13Z" fill="#f8fafc" stroke="#252b33" stroke-width="3"/><path d="M22 25h17l5 9H17l5-9Z" fill="#20a7e8" stroke="#252b33" stroke-width="2"/><path d="M28 19h10v5H28z" fill="#ef4444" stroke="#252b33" stroke-width="2"/><circle cx="22" cy="40" r="4" fill="#252b33"/><circle cx="43" cy="40" r="4" fill="#252b33"/>',
        camera: '<rect x="12" y="17" width="40" height="31" rx="5" fill="#e5e7eb" stroke="#252b33" stroke-width="3"/><circle cx="34" cy="32" r="10" fill="#f47b20" stroke="#252b33" stroke-width="3"/><circle cx="34" cy="32" r="4" fill="#252b33"/><path d="M18 17v-5h11v5" fill="#e5e7eb" stroke="#252b33" stroke-width="3"/>',
        crash: '<path d="M12 37h24l-3-12H20l-8 12Z" fill="#13b9f1" stroke="#194c82" stroke-width="4"/><path d="M30 30h22l-3-12H38l-8 12Z" fill="#18b96c" stroke="#155c48" stroke-width="4"/><path d="M16 37v7m16-7v7m7-14v7m12-7v7" stroke="#59636d" stroke-width="4"/><path d="m32 4 4 7 8-3-3 8 7 4-8 3-1 9-6-6-7 5 2-9-7-4 9-2 2-8Z" fill="#fff" stroke="#bd4d39" stroke-width="4" stroke-linejoin="round"/>',
        car: '<path d="M13 37h38l-4-13H22l-9 13Z" fill="#fff" stroke="#252b33" stroke-width="3"/><path d="M23 24h16l5 9H17l6-9Z" fill="#38bdf8" stroke="#252b33" stroke-width="2"/><circle cx="22" cy="40" r="4" fill="#252b33"/><circle cx="43" cy="40" r="4" fill="#252b33"/>',
        jam: '<path d="M7 38h25l-3-9H14l-7 9Zm24 5h27l-4-10H37l-6 10Z" fill="#fff" stroke="#252b33" stroke-width="3"/><path d="M16 29h12m15 4h10" stroke="#38bdf8" stroke-width="3"/><circle cx="16" cy="40" r="3" fill="#252b33"/><circle cx="25" cy="40" r="3" fill="#252b33"/><circle cx="39" cy="45" r="3" fill="#252b33"/><circle cx="50" cy="45" r="3" fill="#252b33"/>',
        warning: '<path d="M32 9 56 51H8L32 9Z" fill="#ffda37" stroke="#252b33" stroke-width="4" stroke-linejoin="round"/><path d="M32 23v13" stroke="#252b33" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="43" r="2.8" fill="#252b33"/>'
      };
      const svg = (key, tone) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 58" width="48" height="58" aria-hidden="true"><path d="M24 57 8.4 38.5A24 24 0 1 1 39.6 38.5Z" fill="#fff"/><path d="M24 51 11 35.5a20 20 0 1 1 26 0Z" fill="' + tone + '"/><g transform="translate(0 -2) scale(.75)">' + pictograms[key] + '</g></svg>';
      for (const alert of list || []) {
        const lat = Number(alert.locationY), lon = Number(alert.locationX);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        const kind = String(alert.type || '').toUpperCase();
        const sub = String(alert.subType || '').toUpperCase();
        let pictogram = 'warning', tone = '#ffd21c';
        if (sub.includes('ICE') || sub.includes('FROST')) pictogram = 'ice';
        else if (sub.includes('FLOOD')) { pictogram = 'flood'; tone = '#55bde6'; }
        else if (sub.includes('FOG')) { pictogram = 'fog'; tone = '#d8dadd'; }
        else if (sub.includes('WEATHER') || sub.includes('RAIN') || sub.includes('SNOW') || sub.includes('HAIL') || sub.includes('STORM')) pictogram = 'weather';
        else if (kind === 'POLICE' || sub.includes('POLICE')) pictogram = 'police';
        else if (kind === 'CAMERA' || sub.includes('CAMERA')) pictogram = 'camera';
        else if (kind === 'ACCIDENT' || sub.includes('ACCIDENT')) { pictogram = 'crash'; tone = '#b8c4c4'; }
        else if (sub.includes('ANIMAL') || sub.includes('ROAD_KILL')) pictogram = 'animal';
        else if (sub.includes('CONSTRUCTION')) { pictogram = 'works'; tone = '#f3b92e'; }
        else if (sub.includes('LANE_CLOSED')) { pictogram = 'cone'; tone = '#f3b92e'; }
        else if (sub.includes('CLOSED') || sub.includes('CLOSURE') || kind === 'ROAD_CLOSED') { pictogram = 'closure'; tone = '#ee7d31'; }
        else if (sub.includes('POT_HOLE')) pictogram = 'pothole';
        else if (sub.includes('CAR_STOPPED')) pictogram = 'car';
        else if (kind === 'JAM') { pictogram = 'jam'; tone = '#fb923c'; }
        const label = subtypeLabels[sub] || typeLabels[kind] || 'Дорожна подія';
        const e = document.createElement('button');
        e.type = 'button'; e.className = 'mv-alert'; e.innerHTML = svg(pictogram, tone);
        e.style.width = '48px'; e.style.height = '58px'; e.style.padding = '0'; e.style.boxSizing = 'border-box';
        e.style.border = '0'; e.style.borderRadius = '0'; e.style.display = 'flex';
        e.style.alignItems = 'center'; e.style.justifyContent = 'center'; e.style.backgroundColor = 'transparent';
        e.style.boxShadow = '0 1px 5px rgba(0,0,0,.55)'; e.style.cursor = 'pointer';
        e.title = [alert.street, label].filter(Boolean).join(' · ');
        e.setAttribute('aria-label', e.title);
        if (onTap) e.addEventListener('click', ev => { ev.stopPropagation(); onTap(alert); });
        this.markers.alerts.push(new maplibregl.Marker({ element: e, anchor: 'bottom' }).setLngLat(ll([lat, lon])).addTo(this.map));
      }
    },
setView(p, z) { this.map.jumpTo({ center: ll(p), zoom: z }); },

    fit(pts, padding) {
      if (!pts || !pts.length) return;
      let a = [180, 90], b = [-180, -90];
      for (const p of pts) { a = [Math.min(a[0], p[1]), Math.min(a[1], p[0])]; b = [Math.max(b[0], p[1]), Math.max(b[1], p[0])]; }
      this.map.fitBounds([a, b], { padding: padding || 40, bearing: 0, pitch: 0, duration: 0 });
    },

    // Камера навігації: у неоні — нахил 60° і поворот за курсом, машина внизу екрана
    follow(p, bearing, pad) {
      const neon = this.theme === 'neon';
      this.map.easeTo({
        center: ll(p), zoom: neon ? 17 : 16.5,
        bearing: neon && bearing != null ? bearing : 0,
        pitch: neon ? 60 : 0,
        padding: pad || { top: 0, bottom: 0, left: 0, right: 0 },
        duration: 900, easing: t => t, essential: true
      });
    },

    // Камера, що щокадру тримає машину: без анімацій, тому без ривків і відставання
    cam(p, bearing, pitch, zoom, pad) {
      this.map.jumpTo({ center: ll(p), bearing: bearing == null ? this.map.getBearing() : bearing, pitch, zoom, padding: pad });
    },

    idle(pad, view) {
      const flat = view === 'heading' || view === 'north';
      this.map.easeTo({ pitch: this.theme === 'neon' && !flat ? 45 : 0, bearing: 0, padding: pad || { top: 0, bottom: 0, left: 0, right: 0 }, duration: 600 });
    }
  };

  root.MapView = MV;
})(window);
