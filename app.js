/* app.js
   Updated:
   - Road class color mapping (A brown, B red, C orange, Au/Bu/Cu light purple,
     D/E/F/G + Du/Eu/Fu/Gu light grey)
   - Charts aggregate total Km (RdLength) per category and show values in km
     formatted to two decimal places. Total length on page also shown with 2 dp.
   - Legend reflects class colors and surface/condition swatches.
   - Added loading animations for Apply and Clear buttons
   - Improved filter spacing and responsiveness
   - Added download feature for charts
   - Added collapsible legend with toggle button
   - Added satellite basemap with layer control (OpenStreetMap is default)
   - Otherwise keeps the previous single-layer, style-switch approach.
*/

document.addEventListener('DOMContentLoaded', () => {
  /* ---------------- Map init ---------------- */
  const map = L.map('map').setView([0.3, 37.8], 7);
  
  // Define base maps
  const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { 
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors'
  });
  
  const satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: '© Esri, Maxar, Earthstar Geographics'
  });
  
  // Add default basemap (OpenStreetMap)
  osmLayer.addTo(map);
  
  // Create basemap control
  const baseMaps = {
    "Street Map": osmLayer,
    "Satellite": satelliteLayer
  };
  
  L.control.layers(baseMaps, null, { position: 'topleft' }).addTo(map);

  /* ---------------- Globals ---------------- */
  const GEOJSON_PATH = './Data/Road_Network.geojson';
  let rawFeatures = [];
  let geojsonLayer = null;
  let userMarker = null, userCircle = null;
  let currentStyleMode = 'condition'; // 'condition' | 'surface' | 'roadClass'

  // Add a locate control below the basemap toggle (top-left)
  const LocateControl = L.Control.extend({
    options: { position: 'topleft' },
    onAdd: function(map) {
      const container = L.DomUtil.create('div', 'leaflet-bar locate-control');
      container.style.marginTop = '6px';
      const btn = L.DomUtil.create('a', '', container);
      btn.href = '#';
      btn.title = 'Locate me';
      btn.style.display = 'inline-flex';
      btn.style.alignItems = 'center';
      btn.style.justifyContent = 'center';
      btn.style.width = '36px';
      btn.style.height = '36px';
      btn.style.background = 'white';
      btn.style.borderRadius = '4px';
      btn.style.color = '#2a5934';
      btn.style.boxShadow = '0 1px 3px rgba(0,0,0,0.15)';
      btn.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="3"></circle>
          <path d="M12 2v2"></path>
          <path d="M12 20v2"></path>
          <path d="M2 12h2"></path>
          <path d="M20 12h2"></path>
        </svg>`;

      L.DomEvent.disableClickPropagation(container);

      L.DomEvent.on(btn, 'click', function(e){
        L.DomEvent.stopPropagation(e);
        L.DomEvent.preventDefault(e);
        // visual feedback
        btn.classList.add('locating');
        if (!navigator.geolocation) {
          alert('Geolocation is not supported by your browser');
          btn.classList.remove('locating');
          return;
        }
        map.locate({ setView: true, maxZoom: 16, watch: false });
      });

      return container;
    }
  });

  map.addControl(new LocateControl());

  // --- Measure control (draw multi-vertex polyline, live distance, end on double-click)
  let measuring = false;
  let measurePoints = [];
  let measurementLayer = null;
  let measureTooltip = null;
  let measureResultMarker = null;

  function formatKmLabel(meters){
    const km = (meters || 0) / 1000;
    return km.toFixed(3) + ' km';
  }

  function updateMeasurementDisplay(latlng){
    // compute total distance in meters for measurePoints + optional moving point
    if (!measurePoints || measurePoints.length === 0) return 0;
    const pts = measurePoints.slice();
    if (latlng) pts.push(latlng);
    let total = 0;
    for (let i=1;i<pts.length;i++) total += map.distance(pts[i-1], pts[i]);
    // update tooltip (live)
    if (measureTooltip) {
      measureTooltip.setLatLng(latlng || pts[pts.length-1]);
      measureTooltip.setContent(formatKmLabel(total));
    } else if (latlng) {
      measureTooltip = L.tooltip({permanent:false, direction:'top', className:'measure-tooltip'})
        .setLatLng(latlng)
        .setContent(formatKmLabel(total))
        .addTo(map);
    }
    return total;
  }

  function refreshMeasurementLayer(latlng){
    const pts = measurePoints.slice();
    if (latlng) pts.push(latlng);
    if (!measurementLayer) {
      measurementLayer = L.polyline(pts, { color: '#5bc0ff', weight: 4, opacity: 0.9 }).addTo(map);
    } else {
      measurementLayer.setLatLngs(pts);
    }
  }

  function clearMeasurement(keepResult=false){
    if (measurementLayer && !keepResult) { map.removeLayer(measurementLayer); measurementLayer = null; }
    if (measureTooltip) { map.removeLayer(measureTooltip); measureTooltip = null; }
    if (measureResultMarker && !keepResult) { map.removeLayer(measureResultMarker); measureResultMarker = null; }
    measurePoints = [];
  }

  function onMapClickForMeasure(e){
    // add vertex
    measurePoints.push(e.latlng);
    refreshMeasurementLayer();
    updateMeasurementDisplay(e.latlng);
  }

  function onMapMouseMoveForMeasure(e){
    // live update with moving point
    refreshMeasurementLayer(e.latlng);
    updateMeasurementDisplay(e.latlng);
  }

  function finishMeasurement(){
    if (!measuring) return;
    // finalize: compute final distance, place permanent label
    const totalMeters = updateMeasurementDisplay();
    // place a non-interactive label at the line end
    const last = measurePoints.length ? measurePoints[measurePoints.length-1] : null;
    if (last) {
      if (measureResultMarker) map.removeLayer(measureResultMarker);
      measureResultMarker = L.marker(last, { interactive:false, opacity:1 }).addTo(map);
      measureResultMarker.bindTooltip(formatKmLabel(totalMeters), { permanent:true, direction:'top', className:'measure-result' }).openTooltip();
    }
    // stop listening but keep the polyline and result
    map.off('click', onMapClickForMeasure);
    map.off('mousemove', onMapMouseMoveForMeasure);
    map.off('dblclick', finishMeasurement);
    map.doubleClickZoom.enable();
    measuring = false;
    const btn = document.querySelector('.measure-control a'); if (btn) btn.classList.remove('measuring');
    if (measureTooltip) { map.removeLayer(measureTooltip); measureTooltip = null; }
  }

  function startMeasurement(){
    // clear any previous transient measurement (keep previous result marker if present)
    if (measurementLayer) { map.removeLayer(measurementLayer); measurementLayer = null; }
    if (measureTooltip) { map.removeLayer(measureTooltip); measureTooltip = null; }
    measurePoints = [];
    // capture clicks and mousemove
    map.on('click', onMapClickForMeasure);
    map.on('mousemove', onMapMouseMoveForMeasure);
    map.on('dblclick', finishMeasurement);
    map.doubleClickZoom.disable();
    measuring = true;
  }

  const MeasureControl = L.Control.extend({
    options: { position: 'topleft' },
    onAdd: function(map) {
      const container = L.DomUtil.create('div', 'leaflet-bar measure-control');
      container.style.marginTop = '6px';
      const btn = L.DomUtil.create('a', '', container);
      btn.href = '#';
      btn.title = 'Measure distance (dbl-click to finish)';
      btn.style.display = 'inline-flex';
      btn.style.alignItems = 'center';
      btn.style.justifyContent = 'center';
      btn.style.width = '36px';
      btn.style.height = '36px';
      btn.style.background = 'white';
      btn.style.borderRadius = '4px';
      btn.style.color = '#0b66c3';
      btn.style.boxShadow = '0 1px 3px rgba(0,0,0,0.15)';
      btn.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 21L21 3" />
          <path d="M7 17L11 13" />
          <path d="M11 13L15 9" />
          <path d="M15 9L19 5" />
        </svg>`;

      L.DomEvent.disableClickPropagation(container);

      L.DomEvent.on(btn, 'click', function(e){
        L.DomEvent.stopPropagation(e); L.DomEvent.preventDefault(e);
        if (!measuring) { btn.classList.add('measuring'); startMeasurement(); }
        else { // cancel current measurement and remove transient layers
          btn.classList.remove('measuring');
          map.off('click', onMapClickForMeasure);
          map.off('mousemove', onMapMouseMoveForMeasure);
          map.off('dblclick', finishMeasurement);
          map.doubleClickZoom.enable();
          measuring = false;
          clearMeasurement(false);
        }
      });

      return container;
    }
  });

  map.addControl(new MeasureControl());

  // handle location events
  map.on('locationfound', function(e){
    // remove previous
    if (userMarker) map.removeLayer(userMarker);
    if (userCircle) map.removeLayer(userCircle);
    userMarker = L.marker(e.latlng).addTo(map);
    userCircle = L.circle(e.latlng, { radius: e.accuracy ? e.accuracy/2 : 50, color:'#2a5934', fill:false }).addTo(map);
    // clear locating visual (find the control button)
    const btn = document.querySelector('.locate-control a'); if (btn) btn.classList.remove('locating');
  });

  map.on('locationerror', function(e){
    const btn = document.querySelector('.locate-control a'); if (btn) btn.classList.remove('locating');
    alert('Unable to retrieve location: ' + e.message);
  });

  // Condition & surface color schemes
  const conditionColor = {
    "Good": "#2ecc71",
    "Fair": "#f1c40f",
    "Poor": "#e74c3c",
    "Under Construction": "#000000"
  };
  const surfaceColor = {
    "Paved": "#2ecc71",
    "Unpaved": "#e74c3c"
  };
  const defaultColor = "#888888";

  // Road class color mapping per request
  const roadClassColor = {
    "A": "#8B4513",        // brown
    "S": "#8B4513",
    "B": "#e31a1c",        // red
    "C": "#ff8c00",        // orange
    "Au": "#c9a3e6",       // light purple
    "Bu": "#c9a3e6",
    "Cu": "#c9a3e6",
    // the many lower classes grouped to light grey
    "D": "#d3d3d3", "E": "#d3d3d3", "F": "#d3d3d3", "G": "#d3d3d3",
    "Du": "#d3d3d3", "Eu": "#d3d3d3", "Fu": "#d3d3d3", "Gu": "#d3d3d3"
  };

  function getRoadClassColor(code) {
    if (!code) return defaultColor;
    const key = String(code).trim();
    if (roadClassColor[key]) return roadClassColor[key];
    // fallback: small deterministic palette for unexpected classes
    const palette = ['#006d2c','#2b8cbe','#7b3294','#238b45','#6a3d9a'];
    let h = 0; for (let i = 0; i < key.length; i++) h = (h<<5)-h + key.charCodeAt(i);
    return palette[Math.abs(h) % palette.length];
  }

  /* ---------------- Utilities ---------------- */
  function safeGet(id) { return document.getElementById(id) || null; }
  function getColorCondition(v) { return conditionColor[v] ?? defaultColor; }
  function getColorSurface(v) { return surfaceColor[v] ?? defaultColor; }
  function ensureMapSize() { setTimeout(()=>map.invalidateSize({animate:false}), 200); }
  function isValidBounds(b){ return b && b.isValid && b.isValid(); }

  /* ---------------- Loading Animation Helper ---------------- */
  function addLoadingState(button, duration = 800) {
    if (!button) return;
    
    // Store original text
    const originalText = button.textContent;
    
    // Add loading class and disable
    button.classList.add('loading');
    button.disabled = true;
    
    // Remove loading state after duration
    setTimeout(() => {
      button.classList.remove('loading');
      button.disabled = false;
      button.textContent = originalText;
    }, duration);
  }

  /* ---------------- Popup & style fns ---------------- */
  function popupHtml(p) {
    return `<div style="font-size:13px;line-height:1.3">
      <strong>${p.RdNum24_1 || ''}</strong><br/>
      <b>Name:</b> ${p.RdName24_1 || ''}<br/>
      <b>County:</b> ${p.CountyNa_1 || ''}<br/>
      <b>Class:</b> ${p.RdClass24_ || ''}<br/>
      <b>Surface:</b> ${p.Agg_Surf_T || ''}<br/>
      <b>Condition:</b> ${p.AggSurfCon || ''}<br/>
      <b>Length:</b> ${p.RdLength != null ? Number(p.RdLength).toFixed(2) + ' km' : 'N/A'}</div>`;
  }
  function onEachFeature(f, layer) { if(f && f.properties) layer.bindPopup(popupHtml(f.properties)); }

  function styleForCondition(f) {
    const v = f.properties ? f.properties.AggSurfCon : null;
    return { color: getColorCondition(v), weight: 3, opacity: 0.95 };
  }
  function styleForSurface(f) {
    const v = f.properties ? f.properties.Agg_Surf_T : null;
    const dash = (String(v || '').toLowerCase().includes('unpaved')) ? '6,4' : '';
    return { color: getColorSurface(v), weight: 3, opacity: 0.95, dashArray: dash };
  }
  function styleForRoadClass(f) {
    const v = f.properties ? f.properties.RdClass24_ : null;
    return { color: getRoadClassColor(v), weight: 3, opacity: 0.95 };
  }

  function styleDispatcher(feat) {
    if (currentStyleMode === 'condition') return styleForCondition(feat);
    if (currentStyleMode === 'surface') return styleForSurface(feat);
    return styleForRoadClass(feat);
  }

  /* ---------------- Load GeoJSON ---------------- */
  fetch(GEOJSON_PATH)
    .then(res => { if(!res.ok) throw new Error(`${res.status} ${res.statusText}`); return res.json(); })
    .then(gj => {
      if (Array.isArray(gj)) rawFeatures = gj;
      else if (gj && gj.type === 'FeatureCollection' && Array.isArray(gj.features)) rawFeatures = gj.features;
      else throw new Error('GeoJSON must be FeatureCollection or feature array');

      // create single geojson layer
      geojsonLayer = L.geoJSON({ type:'FeatureCollection', features: rawFeatures }, {
        style: styleDispatcher,
        onEachFeature
      }).addTo(map);

      try { const b = geojsonLayer.getBounds(); if(isValidBounds(b)) map.fitBounds(b, { padding:[20,20] }); } catch(e){console.warn(e);}
      ensureMapSize();

      populateFilters(rawFeatures);
      updateDashboard(rawFeatures);

      addStyleSwitchControl();
      updateLegend();
    })
    .catch(err => { console.error(err); alert('Error loading GeoJSON: '+err.message); });

  /* ---------------- Legend & style control ---------------- */
  function addStyleSwitchControl(){
    const StyleControl = L.Control.extend({
      options:{ position: 'topright' },
      onAdd: function(map){
        const div = L.DomUtil.create('div','style-control card');
        div.style.background='white'; div.style.padding='8px'; div.style.borderRadius='6px';
        div.style.boxShadow='0 1px 4px rgba(0,0,0,0.2)'; div.style.fontSize='13px';
        div.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <span style="font-weight:600">Map styling</span>
            <button id="toggleLegendBtn" style="background:none;border:none;cursor:pointer;padding:4px;color:#2a5934" title="Toggle legend">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </button>
          </div>
          <div id="legendContent">
            <label style="display:block"><input type="radio" name="styleMode" value="condition" ${currentStyleMode==='condition'?'checked':''}/> Surface condition</label>
            <label style="display:block"><input type="radio" name="styleMode" value="surface" ${currentStyleMode==='surface'?'checked':''}/> Surface type</label>
            <label style="display:block"><input type="radio" name="styleMode" value="roadClass" ${currentStyleMode==='roadClass'?'checked':''}/> Road class</label>
            <div id="map-legend" style="margin-top:8px"></div>
          </div>
        `;
        L.DomEvent.disableClickPropagation(div);
        return div;
      }
    });
    map.addControl(new StyleControl());

    // Toggle legend functionality
    const toggleBtn = document.getElementById('toggleLegendBtn');
    const legendContent = document.getElementById('legendContent');
    let legendVisible = true;
    
    if (toggleBtn && legendContent) {
      toggleBtn.addEventListener('click', () => {
        legendVisible = !legendVisible;
        legendContent.style.display = legendVisible ? 'block' : 'none';
        
        // Rotate arrow icon
        const svg = toggleBtn.querySelector('svg');
        if (svg) {
          svg.style.transform = legendVisible ? 'rotate(0deg)' : 'rotate(-90deg)';
          svg.style.transition = 'transform 0.2s ease';
        }
      });
    }

    document.addEventListener('change', (e) => {
      if (e.target && e.target.name === 'styleMode') {
        currentStyleMode = e.target.value;
        if (geojsonLayer) geojsonLayer.setStyle(styleDispatcher);
        updateLegend();
      }
    });
  }

  function updateLegend(){
    const legendDiv = safeGet('map-legend');
    if(!legendDiv) return;
    legendDiv.innerHTML = '';
    if (currentStyleMode === 'condition') {
      ['Good','Fair','Poor','Under Construction'].forEach(k => {
        const c = getColorCondition(k);
        legendDiv.insertAdjacentHTML('beforeend',
          `<div style="display:flex;align-items:center;margin:2px 0">
            <span style="width:16px;height:12px;background:${c};display:inline-block;margin-right:8px;border:1px solid #ccc"></span>${k}
          </div>`);
      });
    } else if (currentStyleMode === 'surface') {
      ['Paved','Unpaved'].forEach(k => {
        const c = getColorSurface(k);
        legendDiv.insertAdjacentHTML('beforeend',
          `<div style="display:flex;align-items:center;margin:2px 0">
            <span style="width:16px;height:12px;background:${c};display:inline-block;margin-right:8px;border:1px solid #ccc"></span>${k}
          </div>`);
      });
    } else {
      // grouped classes for a more compact legend while preserving colours
      const groups = [
        { label: 'A', keys: ['A'] },
        { label: 'B', keys: ['B'] },
        { label: 'C', keys: ['C'] },
        { label: 'Au, Bu & Cu', keys: ['Au','Bu','Cu'] },
        { label: 'D, E, F & G', keys: ['D','E','F','G','Du','Eu','Fu','Gu'] }
      ];
      groups.forEach(g => {
        // use the first key as representative for colour (they share the same colour in mapping)
        const rep = g.keys[0];
        const c = getRoadClassColor(rep);
        legendDiv.insertAdjacentHTML('beforeend',
          `<div style="display:flex;align-items:center;margin:2px 0">
            <span style="width:16px;height:12px;background:${c};display:inline-block;margin-right:8px;border:1px solid #ccc"></span>${g.label}
          </div>`);
      });
    }
  }

  /* ---------------- Filters ---------------- */
  function getUnique(features, field){
    const s = new Set();
    (features||[]).forEach(f => { const v = f.properties ? f.properties[field] : null; if (v !== null && v !== undefined && String(v).trim() !== '') s.add(String(v)); });
    return Array.from(s).sort((a,b)=>a.localeCompare(b));
  }
  function fillSelect(id, list, label='All'){
    const el = safeGet(id); if(!el) return;
    el.innerHTML = `<option value="">${label}</option>` + list.map(v=>`<option value="${v}">${v}</option>`).join('');
  }
  function populateFilters(features){
    fillSelect('filter-road-category', getUnique(features,'RoadCatego'), 'All Categories');
    fillSelect('filter-road-agency', getUnique(features,'RoadAgency'), 'All Agencies');
    fillSelect('filter-county', getUnique(features,'CountyNa_1'), 'All Counties');
    fillSelect('filter-constituency', getUnique(features,'ConstName_'), 'All Constituencies');
    fillSelect('filter-road-number', getUnique(features,'RdNum24_1'), 'All Road Numbers');
  }

  /* ---------------- Apply / Clear ---------------- */
  function getFilters(){
    return {
      fc: safeGet('filter-road-category') ? safeGet('filter-road-category').value : '',
      fa: safeGet('filter-road-agency') ? safeGet('filter-road-agency').value : '',
      co: safeGet('filter-county') ? safeGet('filter-county').value : '',
      ct: safeGet('filter-constituency') ? safeGet('filter-constituency').value : '',
      rn: safeGet('filter-road-number') ? safeGet('filter-road-number').value : ''
    };
  }

  function applyFilters(){
    const {fc,fa,co,ct,rn} = getFilters();
    const filtered = rawFeatures.filter(f => {
      const p = f.properties || {};
      return (!fc || String(p.RoadCatego) === fc)
          && (!fa || String(p.RoadAgency) === fa)
          && (!co || String(p.CountyNa_1) === co)
          && (!ct || String(p.ConstName_) === ct)
          && (!rn || String(p.RdNum24_1) === rn);
    });

    if(geojsonLayer) map.removeLayer(geojsonLayer);
    geojsonLayer = L.geoJSON({type:'FeatureCollection', features: filtered}, { style: styleDispatcher, onEachFeature });
    geojsonLayer.addTo(map);
    try { const b = geojsonLayer.getBounds(); if (isValidBounds(b)) map.fitBounds(b,{padding:[18,18]}); } catch(e){/*ignore*/}
    ensureMapSize();
    updateDashboard(filtered);
  }

  function clearFilters(){
    ['filter-road-category','filter-road-agency','filter-county','filter-constituency','filter-road-number'].forEach(id => { 
      const el = safeGet(id); 
      if(el) el.value=''; 
    });
    if(geojsonLayer) map.removeLayer(geojsonLayer);
    geojsonLayer = L.geoJSON({type:'FeatureCollection', features: rawFeatures}, { style: styleDispatcher, onEachFeature });
    geojsonLayer.addTo(map);
    try { const b = geojsonLayer.getBounds(); if(isValidBounds(b)) map.fitBounds(b,{padding:[18,18]}); } catch(e){}
    ensureMapSize();
    updateDashboard(rawFeatures);
  }

  // Apply button with loading animation
  const applyBtn = safeGet('applyFiltersBtn'); 
  if (applyBtn) {
    applyBtn.addEventListener('click', () => {
      // Add loading state
      addLoadingState(applyBtn, 800);
      
      // Delay execution slightly to show loading animation
      setTimeout(() => {
        applyFilters();
      }, 50);
    });
  }

  // Clear button with loading animation
  const clearBtn = safeGet('clearFiltersBtn'); 
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      // Add loading state
      addLoadingState(clearBtn, 800);
      
      // Delay execution slightly to show loading animation
      setTimeout(() => {
        clearFilters();
      }, 50);
    });
  }

  /* ---------------- Dashboard (aggregate by length) ---------------- */
  let surfaceChart = null, conditionChart = null;
  let lengthClassChart = null;

  function aggregateLengthByField(features, field){
    const out = {};
    (features||[]).forEach(f => {
      const v = f.properties ? f.properties[field] : null;
      const len = Number((f.properties && f.properties.RdLength) || 0);
      if (v === null || v === undefined || String(v).trim() === '' || isNaN(len)) return;
      const key = String(v);
      out[key] = (out[key] || 0) + len;
    });
    return out; // total km per category (not rounded)
  }

  function updateDashboard(features){
    updateSurfaceChart(features);
    updateConditionChart(features);
    updateLength(features);
    updateClassLengthChart(features);
  }

  function updateClassLengthChart(features){
    // aggregate by road class field
    const agg = aggregateLengthByField(features,'RdClass24_');

    // define grouped buckets per request
    const groups = [
      { label: 'A', keys: ['A'] },
      { label: 'S', keys: ['S'] },
      { label: 'B', keys: ['B'] },
      { label: 'C', keys: ['C'] },
      { label: 'Au, Bu & Cu', keys: ['Au','Bu','Cu'] },
      { label: 'D, E, F & G', keys: ['D','E','F','G','Du','Eu','Fu','Gu'] }
    ];

    // compute summed value per group
    const labels = [];
    const values = [];
    const colors = [];
    groups.forEach(g => {
      const sum = g.keys.reduce((s,k) => s + (Number(agg[k] || 0)), 0);
      if (sum > 0) {
        labels.push(g.label);
        values.push(sum);
        // use representative key colour (first key)
        colors.push(getRoadClassColor(g.keys[0]));
      }
    });

    // fallback: if nothing matched (no RdClass values), show any existing keys
    if (labels.length === 0) {
      const rawKeys = Object.keys(agg);
      rawKeys.forEach(k => {
        labels.push(k);
        values.push(Number(agg[k] || 0));
        colors.push(getRoadClassColor(k));
      });
    }

    const ctx = safeGet('lengthClassChart'); if(!ctx) return;
    if(lengthClassChart) lengthClassChart.destroy();
    lengthClassChart = new Chart(ctx, {
      type: 'bar',
      data: { labels, datasets:[{ data: values, backgroundColor: colors }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        indexAxis: 'x',
        scales: {
          x: { ticks: { font: { size: 11 }, autoSkip: false } },
          y: { beginAtZero:true, ticks: { callback: v => Number(v).toFixed(2), font: { size: 11 } } }
        },
        plugins: {
          legend: { display:false, labels: { font: { size: 11 } } },
          title: { display:true, text:`Length by Road Class (km)`, font: { size: 12 } },
          tooltip: {
            bodyFont: { size: 12 },
            callbacks: { label: function(context){ return `${Number(context.raw || 0).toFixed(2)} km`; } }
          }
        }
      }
    });
    try{ if(lengthClassChart && typeof lengthClassChart.resize === 'function') lengthClassChart.resize(); }catch(e){}

    // render numeric table below chart
    const totalClassKm = values.reduce((s,v)=>s+Number(v||0),0);
    renderTable('lengthClassTable', labels, values, 'km', { showPercent:true, total: totalClassKm });
    updateDownloadButton('downloadLengthClassBtn', lengthClassChart, 'Length_by_Class_Chart');
  }

  function formatKm(num){ return Number(num || 0).toFixed(2); }

  function updateSurfaceChart(features){
    const agg = aggregateLengthByField(features,'Agg_Surf_T');
    const labels = Object.keys(agg);
    const values = labels.map(l => Number(agg[l] || 0));
    const colors = labels.map(l => getColorSurface(l));
    const totalKm = values.reduce((s,v)=>s+v,0);
    const ctx = safeGet('surfaceChart'); if(!ctx) return;
    if(surfaceChart) surfaceChart.destroy();
    surfaceChart = new Chart(ctx, {
      type: 'pie',
      data: { labels, datasets:[{ data: values, backgroundColor: colors }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position:'bottom', labels: { font: { size: 11 } } },
          title: { display:true, text:`Surface Type (total ${formatKm(totalKm)} km)`, font: { size: 12 } },
          tooltip: {
            bodyFont: { size: 12 },
            callbacks: {
              label: function(context){
                const label = context.label || '';
                const val = context.raw || 0;
                return `${label}: ${formatKm(val)} km`;
              }
            }
          }
        },
        parsing: false
      }
    });

    renderTable('surfaceTable', labels, values, 'km', { showPercent:true, total: totalKm });
    updateDownloadButton('downloadSurfaceBtn', surfaceChart, 'Surface_Type_Chart');
  }

  function updateConditionChart(features){
    const agg = aggregateLengthByField(features,'AggSurfCon');
    const labels = Object.keys(agg);
    const values = labels.map(l => Number(agg[l] || 0));
    const colors = labels.map(l => getColorCondition(l));
    const totalKm = values.reduce((s,v)=>s+v,0);
    const ctx = safeGet('conditionChart'); if(!ctx) return;
    if(conditionChart) conditionChart.destroy();
    conditionChart = new Chart(ctx, {
      type: 'bar',
      data: { labels, datasets:[{ data: values, backgroundColor: colors }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { ticks: { font: { size: 11 }, autoSkip: false } },
          y: { beginAtZero:true, ticks: { callback: v => Number(v).toFixed(2), font: { size: 11 } } }
        },
        plugins: {
          legend: { display:false, labels: { font: { size: 11 } } },
          title: { display:true, text:`Surface Condition (total ${formatKm(totalKm)} km)`, font: { size: 12 } },
          tooltip: { bodyFont: { size: 12 }, callbacks: { label: function(context){ const val = context.raw || 0; return `${formatKm(val)} km`; } } }
        }
      }
    });

    renderTable('conditionTable', labels, values, 'km', { showPercent:true, total: totalKm });
    updateDownloadButton('downloadConditionBtn', conditionChart, 'Condition_Chart');
  }

  /* ---------------- Table renderer for chart numeric summaries ---------------- */
  function formatNumber(n){ return Number(n||0).toLocaleString('en-US'); }

  function renderTable(containerId, labels, values, unit, options){
    // options: { showPercent: bool, total: number }
    const el = safeGet(containerId);
    if(!el) return;
    if(!Array.isArray(labels) || labels.length === 0){ el.innerHTML = '<div style="font-size:12px;color:#666">No data</div>'; return; }
    const showPercent = options && options.showPercent;
    const total = (options && options.total) ? Number(options.total) : values.reduce((s,v)=>s+Number(v||0),0);
    let html = '<table><thead><tr><th>Category</th><th style="text-align:right">Length ('+unit+')</th>';
    if(showPercent) html += '<th style="text-align:right">% of Total</th>';
    html += '</tr></thead><tbody>';
    for(let i=0;i<labels.length;i++){
      const v = Number(values[i]||0);
      const pct = total>0 ? (v/total*100) : 0;
      // display lengths as rounded integers with thousands separators to match requested style
      html += `<tr><td>${labels[i]}</td><td class="value">${formatNumber(Math.round(v))}</td>`;
      if(showPercent) html += `<td class="percent">${pct.toFixed(1)}%</td>`;
      html += '</tr>';
    }
    html += '</tbody></table>';
    el.innerHTML = html;
  }

  function updateLength(features){
    const total = (features || []).reduce((s,f) => s + Number((f.properties && f.properties.RdLength) || 0), 0);
    const el = safeGet('lengthValue'); if (el) el.textContent = formatKm(total) + ' km';
    // also update a page-wide total if you want a header element (id="totalNetworkLength")
    const pageEl = safeGet('totalNetworkLength');
    if (pageEl) pageEl.textContent = formatKm(total) + ' km';
  }

  /* ---------------- window resize ---------------- */
  let resizeTimer = null;
  window.addEventListener('resize', ()=>{ if(resizeTimer) clearTimeout(resizeTimer); resizeTimer = setTimeout(()=>{ try{ map.invalidateSize(); }catch(e){} }, 200); });

  /* ---------------- Download Chart Function ---------------- */
  function updateDownloadButton(buttonId, chartInstance, filename) {
    const btn = safeGet(buttonId);
    if (!btn || !chartInstance) return;
    
    btn.onclick = function() {
      try {
        // Get the canvas element
        const canvas = chartInstance.canvas;
        
        // Create a temporary link element
        const link = document.createElement('a');
        link.download = `${filename}_${new Date().toISOString().split('T')[0]}.png`;
        link.href = canvas.toDataURL('image/png');
        
        // Trigger download
        link.click();
      } catch (error) {
        console.error('Error downloading chart:', error);
        alert('Error downloading chart. Please try again.');
      }
    };
  }

});