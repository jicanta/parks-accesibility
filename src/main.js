import './style.css';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

const VIEW = {
  COVER: 'cover',
  ACCESSIBILITY: 'accessibility',
  MEETING: 'meeting'
};

const appState = {
  data: null,
  map: null,
  h3Layer: null,
  parkLayer: null,
  selectionOverlayLayer: null,
  view: VIEW.COVER,
  accessibilitySelection: { type: null, index: null },
  meetingSelection: new Set(),
  h3LayerByIndex: new Map(),
  parkLayerByIndex: new Map(),
  sparseCache: {
    cellToPark: new Map(),
    parkToCell: new Map(),
    normalizedCellToPark: new Map(),
    normalizedParkToCell: new Map()
  },
  derived: { baseAccessibilityRange: { min: 0, max: 1 } },
  baseH3StyleCache: new Map(),
  lastRenderState: null,
  renderContext: {
    normalizedCellToPark: new Map(),
    normalizedParkToCell: new Map(),
    meetingScores: new Map()
  },
  showCells: true,
  showParks: true
};

// ─── HTML shell ───────────────────────────────────────────────────────────────

document.querySelector('#app').innerHTML = `
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="12" cy="12" r="9.5"/>
          <path d="M2.5 12H21.5M12 2.5V21.5" stroke-width="0.8"/>
          <path d="M12 2.5C6 8 6 16 12 21.5M12 2.5C18 8 18 16 12 21.5" stroke-width="0.8"/>
        </svg>
      </div>
      <div class="brand-text">
        <div class="brand-title">Espacios verdes · CABA</div>
        <div class="brand-sub">Análisis interactivo de accesibilidad</div>
      </div>
    </div>
    <nav class="tabs" role="tablist">
      <button class="tab is-active" id="view-cover" role="tab" aria-selected="true">
        <span class="tab-num">00</span>Carátula
      </button>
      <button class="tab" id="view-accessibility" role="tab" aria-selected="false">
        <span class="tab-num">01</span>Accesibilidad
      </button>
      <button class="tab" id="view-meeting" role="tab" aria-selected="false">
        <span class="tab-num">02</span>Importancia multiplicada
      </button>
    </nav>
    <div class="stats-strip">
      <div class="stat-item">
        <div class="stat-value" id="metric-cells">…</div>
        <div class="stat-label">celdas h3</div>
      </div>
      <div class="stat-item">
        <div class="stat-value" id="metric-parks">…</div>
        <div class="stat-label">espacios verdes</div>
      </div>
    </div>
  </header>

  <div class="cover-screen" id="cover-screen">
    <div class="cover-content">
      <img src="/logo.png" alt="ITBA" class="cover-logo" />
      <div class="cover-title">Accesibilidad a Espacios Verdes</div>
      <div class="cover-dept">INGENIERIA INFORMÁTICA · ITBA</div>
      <div class="cover-divider"></div>
      <div class="cover-authors">
        <div class="cover-author">Juan Ignacio Cantarella</div>
        <div class="cover-author">Ariel Salgado</div>
        <div class="cover-author">Carlos Sarraute</div>
      </div>
    </div>
  </div>

  <div class="app-body" id="app-body" hidden>
    <aside class="sidebar" id="sidebar">
      <div class="sidebar-intro" id="sb-intro">
        <div class="intro-eyebrow">Cargando</div>
        <div class="intro-title">Preparando datos…</div>
        <p class="intro-desc">El mapa se está inicializando.</p>
      </div>

      <div class="panel-block" id="sb-search-block">
        <div class="panel-block-title">Buscar</div>
        <input class="search-input" id="search-input"
          placeholder="h3_address o nombre del espacio verde…"
          autocomplete="off" />
        <div class="search-results" id="search-results" hidden></div>
      </div>

      <div class="panel-block" id="sb-toggles">
        <div class="panel-block-title">Capas</div>
        <label class="toggle-row">
          <input type="checkbox" id="toggle-cells" checked />
          <span class="toggle-dot cells"></span>
          <span>Celdas (grilla H3)</span>
        </label>
        <label class="toggle-row">
          <input type="checkbox" id="toggle-parks" checked />
          <span class="toggle-dot parks"></span>
          <span>Espacios verdes</span>
        </label>
      </div>

      <div id="sb-selection"></div>

      <div class="panel-block" id="sb-legend">
        <div class="panel-block-title">Referencia</div>
        <p class="panel-empty soft">Cargando…</p>
      </div>

      <div class="panel-block" id="sb-rankings">
        <div class="panel-block-title">Top resultados</div>
        <p class="panel-empty">Seleccioná una feature para ver los mejores matches.</p>
      </div>
    </aside>

    <main class="map-wrap">
      <div class="mode-badge" id="mode-badge">
        <div class="mode-dot idle" id="mode-dot"></div>
        <div class="mode-text">
          <div class="mode-title" id="mode-title">Cargando</div>
          <div class="mode-detail" id="mode-detail">Iniciando la aplicación…</div>
        </div>
      </div>
      <div class="onboard" id="onboard" hidden>
        Tocá una celda o un parque para empezar a explorar.
      </div>
      <div id="map"></div>
    </main>
  </div>
`;

// ─── Refs ─────────────────────────────────────────────────────────────────────

const refs = {
  metricCells: document.querySelector('#metric-cells'),
  metricParks: document.querySelector('#metric-parks'),
  coverButton: document.querySelector('#view-cover'),
  accessButton: document.querySelector('#view-accessibility'),
  meetingButton: document.querySelector('#view-meeting'),
  coverScreen: document.querySelector('#cover-screen'),
  appBody: document.querySelector('#app-body'),
  sbIntro: document.querySelector('#sb-intro'),
  sbSelection: document.querySelector('#sb-selection'),
  sbLegend: document.querySelector('#sb-legend'),
  sbRankings: document.querySelector('#sb-rankings'),
  searchInput: document.querySelector('#search-input'),
  searchResults: document.querySelector('#search-results'),
  toggleCells: document.querySelector('#toggle-cells'),
  toggleParks: document.querySelector('#toggle-parks'),
  modeDot: document.querySelector('#mode-dot'),
  modeTitle: document.querySelector('#mode-title'),
  modeDetail: document.querySelector('#mode-detail'),
  onboard: document.querySelector('#onboard')
};

if (import.meta.env.DEV) {
  window.__interactiveMapsDebug = { appState, refs };
}

// ─── Tab buttons ──────────────────────────────────────────────────────────────

refs.coverButton.addEventListener('click', () => {
  appState.view = VIEW.COVER;
  render();
});

refs.accessButton.addEventListener('click', () => {
  const wasOnCover = appState.view === VIEW.COVER;
  appState.view = VIEW.ACCESSIBILITY;
  render();
  if (wasOnCover && appState.map) {
    setTimeout(() => {
      appState.map.invalidateSize();
      appState.map.fitBounds(appState.h3Layer.getBounds(), { padding: [24, 24] });
    }, 0);
  }
});

refs.meetingButton.addEventListener('click', () => {
  const wasOnCover = appState.view === VIEW.COVER;
  appState.view = VIEW.MEETING;
  render();
  if (wasOnCover && appState.map) {
    setTimeout(() => {
      appState.map.invalidateSize();
      appState.map.fitBounds(appState.h3Layer.getBounds(), { padding: [24, 24] });
    }, 0);
  }
});

// ─── Bootstrap ────────────────────────────────────────────────────────────────

bootstrap().catch((error) => {
  refs.sbIntro.innerHTML = `
    <div class="intro-eyebrow">Error</div>
    <div class="intro-title">Error al cargar datos</div>
    <p class="intro-desc">${error.message}</p>
  `;
  console.error(error);
});

async function bootstrap() {
  const response = await fetch('/data/interactive-map-data.json');
  if (!response.ok) {
    throw new Error('No se pudo cargar los datos. Ejecutá npm run prepare-data e intentá de nuevo.');
  }

  appState.data = await response.json();
  refs.metricCells.textContent = appState.data.meta.h3Count.toLocaleString('es-AR');
  refs.metricParks.textContent = appState.data.meta.parkCount.toLocaleString('es-AR');

  const baseValues = appState.data.h3.features.map((f) => f.properties.accessibilityNorm);
  appState.derived.baseAccessibilityRange = {
    min: Math.min(...baseValues),
    max: Math.max(...baseValues)
  };

  initMap();
  initSearch();
  initLayerToggles();
  precomputeBaseH3Styles();
  render();
}

// ─── Map initialization ───────────────────────────────────────────────────────

function initMap() {
  appState.map = L.map('map', {
    preferCanvas: true,
    zoomControl: false,
    minZoom: 10
  });

  L.control.zoom({ position: 'bottomright' }).addTo(appState.map);

  L.tileLayer(
    'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · © <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 19,
      opacity: 0.92
    }
  ).addTo(appState.map);

  appState.map.createPane('featuresPane');
  appState.map.getPane('featuresPane').style.zIndex = '415';

  appState.map.createPane('selectionPane');
  appState.map.getPane('selectionPane').style.zIndex = '450';
  appState.map.getPane('selectionPane').style.pointerEvents = 'none';

  appState.map.createPane('labelPane');
  appState.map.getPane('labelPane').style.zIndex = '460';
  appState.map.getPane('labelPane').style.pointerEvents = 'none';

  appState.h3Layer = L.geoJSON(appState.data.h3, {
    pane: 'featuresPane',
    bubblingMouseEvents: false,
    style: (feature) => getH3Style(feature.properties),
    onEachFeature: onEachH3Feature
  }).addTo(appState.map);

  appState.parkLayer = L.geoJSON(appState.data.parks, {
    pane: 'featuresPane',
    bubblingMouseEvents: false,
    style: (feature) => getParkStyle(feature.properties),
    onEachFeature: onEachParkFeature
  }).addTo(appState.map);

  appState.selectionOverlayLayer = L.layerGroup().addTo(appState.map);

  appState.map.on('click', () => {
    if (!hasActiveSelection()) return;
    if (appState.view === VIEW.ACCESSIBILITY) {
      appState.accessibilitySelection = { type: null, index: null };
    } else {
      appState.meetingSelection.clear();
    }
    render();
  });

  appState.map.fitBounds(appState.h3Layer.getBounds(), { padding: [24, 24] });
  window.addEventListener('resize', () => appState.map.invalidateSize());
}

// ─── Search ───────────────────────────────────────────────────────────────────

function initSearch() {
  refs.searchInput.addEventListener('input', () => {
    const q = refs.searchInput.value.trim().toLowerCase();
    if (!q) {
      refs.searchResults.hidden = true;
      refs.searchResults.innerHTML = '';
      return;
    }

    const cellHits = appState.data.h3.features
      .filter((f) => f.properties.h3_address.toLowerCase().includes(q))
      .slice(0, 4);

    const parkHits = appState.data.parks.features
      .filter((f) => getDisplayParkName(f.properties.name).toLowerCase().includes(q))
      .slice(0, 6);

    if (cellHits.length === 0 && parkHits.length === 0) {
      refs.searchResults.hidden = false;
      refs.searchResults.innerHTML = '<p class="panel-empty" style="border:none;padding:10px 11px;">Sin resultados.</p>';
      return;
    }

    let html = '';

    if (parkHits.length > 0) {
      html += `<div class="search-group">
        <div class="search-group-title">Espacios verdes</div>
        ${parkHits.map((p) => `
          <div class="search-result" data-type="park" data-idx="${p.properties.parkIndex}">
            <span>${getDisplayParkName(p.properties.name)}</span>
            <span class="mute">${formatDecimal(p.properties.hectareas)} ha</span>
          </div>`).join('')}
      </div>`;
    }

    if (cellHits.length > 0) {
      html += `<div class="search-group">
        <div class="search-group-title">Celdas H3</div>
        ${cellHits.map((c) => `
          <div class="search-result" data-type="cell" data-idx="${c.properties.cellIndex}">
            <span class="mono">${c.properties.h3_address.slice(0, 14)}…</span>
            <span class="mute">acc ${formatDecimal(c.properties.accessibilityNorm)}</span>
          </div>`).join('')}
      </div>`;
    }

    refs.searchResults.innerHTML = html;
    refs.searchResults.hidden = false;

    refs.searchResults.querySelectorAll('.search-result').forEach((el) => {
      el.addEventListener('click', () => {
        const type = el.dataset.type;
        const idx = Number(el.dataset.idx);

        if (type === 'park') {
          appState.view = VIEW.ACCESSIBILITY;
          appState.accessibilitySelection = { type: 'park', index: idx };
          const layer = appState.parkLayerByIndex.get(idx);
          if (layer) appState.map.fitBounds(layer.getBounds(), { maxZoom: 15, padding: [80, 80] });
        } else {
          appState.view = VIEW.ACCESSIBILITY;
          appState.accessibilitySelection = { type: 'h3', index: idx };
          const layer = appState.h3LayerByIndex.get(idx);
          if (layer) appState.map.fitBounds(layer.getBounds(), { maxZoom: 15, padding: [80, 80] });
        }

        refs.searchInput.value = '';
        refs.searchResults.hidden = true;
        refs.searchResults.innerHTML = '';
        render();
      });
    });
  });

  document.addEventListener('click', (e) => {
    if (!document.querySelector('#sb-search-block').contains(e.target)) {
      refs.searchResults.hidden = true;
    }
  });
}

// ─── Layer toggles ────────────────────────────────────────────────────────────

function initLayerToggles() {
  refs.toggleCells.addEventListener('change', () => {
    appState.showCells = refs.toggleCells.checked;
    if (!appState.map || !appState.h3Layer) return;
    if (appState.showCells) {
      appState.h3Layer.addTo(appState.map);
    } else {
      appState.map.removeLayer(appState.h3Layer);
    }
  });

  refs.toggleParks.addEventListener('change', () => {
    appState.showParks = refs.toggleParks.checked;
    if (!appState.map || !appState.parkLayer) return;
    if (appState.showParks) {
      appState.parkLayer.addTo(appState.map);
    } else {
      appState.map.removeLayer(appState.parkLayer);
    }
  });
}

// ─── Feature handlers ─────────────────────────────────────────────────────────

function onEachH3Feature(feature, layer) {
  appState.h3LayerByIndex.set(feature.properties.cellIndex, layer);

  layer.bindTooltip(() => buildH3Tooltip(feature.properties), {
    sticky: true, direction: 'top', className: 'map-tooltip'
  });

  layer.on('mouseover', () => {
    if (appState.view === VIEW.MEETING && appState.meetingSelection.has(feature.properties.cellIndex)) return;
    layer.setStyle({ weight: 1.3, opacity: 0.9 });
  });

  layer.on('mouseout', () => {
    layer.setStyle(getH3Style(feature.properties));
  });

  layer.on('click', (event) => {
    L.DomEvent.stopPropagation(event);

    if (appState.view === VIEW.ACCESSIBILITY) {
      const isSame =
        appState.accessibilitySelection.type === 'h3' &&
        appState.accessibilitySelection.index === feature.properties.cellIndex;
      appState.accessibilitySelection = {
        type: isSame ? null : 'h3',
        index: isSame ? null : feature.properties.cellIndex
      };
    } else {
      if (appState.meetingSelection.has(feature.properties.cellIndex)) {
        appState.meetingSelection.delete(feature.properties.cellIndex);
      } else {
        appState.meetingSelection.add(feature.properties.cellIndex);
      }
    }
    render();
  });
}

function onEachParkFeature(feature, layer) {
  appState.parkLayerByIndex.set(feature.properties.parkIndex, layer);

  layer.bindTooltip(() => buildParkTooltip(feature.properties), {
    sticky: true, direction: 'top', className: 'map-tooltip'
  });

  layer.on('mouseover', () => {
    layer.setStyle({ weight: 2, opacity: 1 });
  });

  layer.on('mouseout', () => {
    layer.setStyle(getParkStyle(feature.properties));
  });

  layer.on('click', (event) => {
    L.DomEvent.stopPropagation(event);
    if (appState.view !== VIEW.ACCESSIBILITY) return;

    const isSame =
      appState.accessibilitySelection.type === 'park' &&
      appState.accessibilitySelection.index === feature.properties.parkIndex;
    appState.accessibilitySelection = {
      type: isSame ? null : 'park',
      index: isSame ? null : feature.properties.parkIndex
    };
    render();
  });
}

// ─── Render orchestration ─────────────────────────────────────────────────────

function render() {
  const previousRenderState = appState.lastRenderState;
  updateToolbarState();
  if (appState.view === VIEW.COVER) {
    appState.lastRenderState = captureRenderState();
    return;
  }
  rebuildRenderContext();
  updateModeBadge();
  updateOnboard();
  updateSidebar();
  updatePanePriority();
  refreshMapStyles(previousRenderState);
  updateSelectionOverlay();
  appState.lastRenderState = captureRenderState();
}

function captureRenderState() {
  return {
    view: appState.view,
    accessibilitySelection: { ...appState.accessibilitySelection },
    meetingSelectionKey: [...appState.meetingSelection].sort((a, b) => a - b).join(',')
  };
}

function updateToolbarState() {
  const isCover = appState.view === VIEW.COVER;
  const isAccessibility = appState.view === VIEW.ACCESSIBILITY;
  const isMeeting = appState.view === VIEW.MEETING;
  refs.coverButton.classList.toggle('is-active', isCover);
  refs.accessButton.classList.toggle('is-active', isAccessibility);
  refs.meetingButton.classList.toggle('is-active', isMeeting);
  refs.coverButton.setAttribute('aria-selected', String(isCover));
  refs.accessButton.setAttribute('aria-selected', String(isAccessibility));
  refs.meetingButton.setAttribute('aria-selected', String(isMeeting));
  refs.coverScreen.hidden = !isCover;
  refs.appBody.hidden = isCover;
}

// ─── Mode badge ───────────────────────────────────────────────────────────────

function updateModeBadge() {
  let title, detail, variant = 'accent';

  if (appState.view === VIEW.ACCESSIBILITY) {
    const sel = appState.accessibilitySelection;
    if (sel.type === 'h3') {
      const h3 = appState.data.h3.features[sel.index];
      title = 'Celda H3 seleccionada';
      detail = `Parques coloreados por importancia para ${shortH3Address(h3.properties.h3_address)}.`;
    } else if (sel.type === 'park') {
      const park = appState.data.parks.features[sel.index];
      title = `${shortParkName(getDisplayParkName(park.properties.name))}`;
      detail = 'Celdas coloreadas por afinidad hacia este parque.';
    } else {
      title = 'Vista base · accesibilidad';
      detail = 'Celdas en escala viridis. Hacé click en una celda o parque para explorar.';
      variant = 'idle';
    }
  } else {
    const size = appState.meetingSelection.size;
    if (size === 0) {
      title = 'Importancia multiplicada';
      detail = 'Elegí dos o más celdas para calcular importancia conjunta de parques.';
      variant = 'idle';
    } else if (size === 1) {
      title = 'Una celda elegida';
      detail = 'Falta al menos una celda más para calcular importancia conjunta.';
      variant = 'select-mode';
    } else {
      title = `${size} celdas seleccionadas`;
      detail = 'Parques coloreados por importancia conjunta (producto, normalizado).';
    }
  }

  refs.modeDot.className = `mode-dot ${variant}`;
  refs.modeTitle.textContent = title;
  refs.modeDetail.textContent = detail;
}

// ─── Onboard callout ──────────────────────────────────────────────────────────

function updateOnboard() {
  const show = !hasActiveSelection();
  refs.onboard.hidden = !show;
  if (show) {
    refs.onboard.textContent =
      appState.view === VIEW.MEETING
        ? 'Elegí dos o más celdas para calcular importancia conjunta.'
        : 'Tocá una celda o un parque para empezar a explorar.';
  }
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

function updateSidebar() {
  updateSbIntro();
  updateSbSelection();
  renderLegend();
  updateSbRankings();
}

function updateSbIntro() {
  if (appState.view === VIEW.ACCESSIBILITY) {
    const sel = appState.accessibilitySelection;
    if (sel.type === 'h3') {
      const h3 = appState.data.h3.features[sel.index];
      refs.sbIntro.innerHTML = `
        <div class="intro-eyebrow">Tablero 01</div>
        <div class="intro-title">Celda H3 seleccionada</div>
        <p class="intro-desc">Parques coloreados por importancia relativa desde <strong>${shortH3Address(h3.properties.h3_address)}</strong>.</p>
      `;
    } else if (sel.type === 'park') {
      const park = appState.data.parks.features[sel.index];
      refs.sbIntro.innerHTML = `
        <div class="intro-eyebrow">Tablero 01</div>
        <div class="intro-title">${shortParkName(getDisplayParkName(park.properties.name))}</div>
        <p class="intro-desc">Celdas H3 coloreadas por afinidad desde la matriz parque→celda.</p>
      `;
    } else {
      refs.sbIntro.innerHTML = `
        <div class="intro-eyebrow">Tablero 01</div>
        <div class="intro-title">Flujos entre celdas y parques</div>
        <p class="intro-desc">Hacé click en una celda para ver qué parques son relevantes, o en un parque para ver su zona de influencia.</p>
      `;
    }
  } else {
    const size = appState.meetingSelection.size;
    refs.sbIntro.innerHTML = `
      <div class="intro-eyebrow">Tablero 02</div>
      <div class="intro-title">Importancia multiplicada</div>
      <p class="intro-desc">${size >= 2
        ? `${size} celdas activas. Parques con importancia conjunta normalizada.`
        : 'Elegí dos o más celdas. La importancia de cada parque se calcula como producto de flujos, normalizado.'
      }</p>
    `;
  }
}

function updateSbSelection() {
  if (appState.view === VIEW.ACCESSIBILITY) {
    const sel = appState.accessibilitySelection;

    if (sel.type === 'h3') {
      const feature = appState.data.h3.features[sel.index];
      refs.sbSelection.innerHTML = `
        <div class="panel-block">
          <div class="panel-block-title">Selección</div>
          <div class="details-card is-cell">
            <dl class="details-list">
              <dt>Celda H3</dt><dd>${feature.properties.h3_address}</dd>
              <dt>Accesibilidad</dt><dd>${formatDecimal(feature.properties.accessibilityNorm)}</dd>
              <dt>Raw score</dt><dd>${formatDecimal(feature.properties.accessibilityRaw)}</dd>
            </dl>
          </div>
          <button class="btn-reset" id="btn-reset">↺ Reiniciar</button>
        </div>
      `;
      document.querySelector('#btn-reset').addEventListener('click', () => {
        appState.accessibilitySelection = { type: null, index: null };
        render();
      });
      return;
    }

    if (sel.type === 'park') {
      const feature = appState.data.parks.features[sel.index];
      refs.sbSelection.innerHTML = `
        <div class="panel-block">
          <div class="panel-block-title">Selección</div>
          <div class="details-card is-park">
            <dl class="details-list">
              <dt>Parque</dt><dd class="plain">${getDisplayParkName(feature.properties.name)}</dd>
              <dt>Área</dt><dd>${formatDecimal(feature.properties.hectareas)} ha</dd>
              <dt>Verdor NDVI</dt><dd>${feature.properties.verdorScore}/100</dd>
            </dl>
          </div>
          <button class="btn-reset" id="btn-reset">↺ Reiniciar</button>
        </div>
      `;
      document.querySelector('#btn-reset').addEventListener('click', () => {
        appState.accessibilitySelection = { type: null, index: null };
        render();
      });
      return;
    }

    refs.sbSelection.innerHTML = `
      <div class="panel-block">
        <div class="panel-block-title">Selección</div>
        <p class="panel-empty soft">Hacé click sobre una celda o un parque para ver detalles.</p>
      </div>
    `;
    return;
  }

  // Meeting view
  const selectedCells = [...appState.meetingSelection];
  const pairSlots = selectedCells.map((cellIndex, i) => {
    const h3 = appState.data.h3.features[cellIndex].properties.h3_address;
    return `
      <div class="pair-slot is-filled">
        <span class="pair-index">c${i + 1}</span>
        <span class="pair-value">${shortH3Address(h3)}</span>
        <button class="pair-x" data-cell="${cellIndex}" aria-label="quitar">×</button>
      </div>
    `;
  });

  const emptyCount = Math.max(0, 2 - selectedCells.length);
  for (let i = 0; i < emptyCount; i++) {
    pairSlots.push(`
      <div class="pair-slot is-empty">
        <span class="pair-index">c${selectedCells.length + i + 1}</span>
        <span class="pair-value">—</span>
        <span></span>
      </div>
    `);
  }

  refs.sbSelection.innerHTML = `
    <div class="panel-block">
      <div class="panel-block-title">Celdas seleccionadas</div>
      <div class="pair-slots">${pairSlots.join('')}</div>
      ${selectedCells.length > 0 ? '<button class="btn-reset" id="btn-reset">↺ Reiniciar</button>' : ''}
    </div>
  `;

  refs.sbSelection.querySelectorAll('.pair-x').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.meetingSelection.delete(Number(btn.dataset.cell));
      render();
    });
  });

  const resetBtn = document.querySelector('#btn-reset');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      appState.meetingSelection.clear();
      render();
    });
  }
}

function renderLegend() {
  const sel = appState.accessibilitySelection;
  const isAccessibility = appState.view === VIEW.ACCESSIBILITY;

  if (isAccessibility && sel.type === 'h3') {
    refs.sbLegend.innerHTML = `
      <div class="panel-block-title">Referencia</div>
      <div class="legend">
        <p class="legend-label">Importancia del parque para la celda seleccionada</p>
        <div class="legend-bar" style="background: linear-gradient(to right,
          rgba(190,240,205,0.8), rgba(60,180,100,0.85), rgba(18,100,48,0.95))"></div>
        <div class="legend-ticks"><span>baja</span><span>alta</span></div>
      </div>
    `;
    return;
  }

  if (isAccessibility && sel.type === 'park') {
    refs.sbLegend.innerHTML = `
      <div class="panel-block-title">Referencia</div>
      <div class="legend">
        <p class="legend-label">Afinidad de la celda hacia el parque seleccionado</p>
        <div class="legend-bar" style="background: linear-gradient(to right,
          rgba(244,235,232,0.9), rgba(200,80,60,0.6), rgba(134,45,51,0.95))"></div>
        <div class="legend-ticks"><span>baja</span><span>alta</span></div>
      </div>
    `;
    return;
  }

  if (!isAccessibility && appState.meetingSelection.size >= 2) {
    refs.sbLegend.innerHTML = `
      <div class="panel-block-title">Referencia</div>
      <div class="legend">
        <p class="legend-label">Importancia conjunta de parques (producto normalizado)</p>
        <div class="legend-bar" style="background: linear-gradient(to right,
          rgba(190,240,205,0.8), rgba(60,180,100,0.85), rgba(18,100,48,0.95))"></div>
        <div class="legend-ticks"><span>baja</span><span>alta</span></div>
      </div>
    `;
    return;
  }

  // Base view: viridis ramp
  const stops = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]
    .map((t) => {
      const [r, g, b] = viridis(t);
      return `rgb(${r | 0},${g | 0},${b | 0})`;
    })
    .join(', ');

  refs.sbLegend.innerHTML = `
    <div class="panel-block-title">Referencia</div>
    <div class="legend">
      <p class="legend-label">Accesibilidad (escala viridis, normalizado en log)</p>
      <div class="legend-bar" style="background: linear-gradient(to right, ${stops})"></div>
      <div class="legend-ticks"><span>baja</span><span>alta</span></div>
    </div>
    <p class="panel-empty soft" style="margin-top:4px">Parques en verde. Clickeá una celda o parque para inspeccionar.</p>
  `;
}

function updateSbRankings() {
  let entries = [];
  let title = 'Top resultados';
  let isGreen = false;

  if (appState.view === VIEW.ACCESSIBILITY) {
    const sel = appState.accessibilitySelection;
    if (sel.type === 'h3') {
      entries = getTopParksForH3();
      title = 'Parques más relevantes';
      isGreen = true;
    } else if (sel.type === 'park') {
      entries = getTopH3ForPark();
      title = 'Celdas más afines';
      isGreen = false;
    }
  } else if (appState.meetingSelection.size >= 2) {
    entries = getTopMeetingParks(appState.renderContext.meetingScores);
    title = 'Parques con mayor importancia conjunta';
    isGreen = true;
  }

  if (entries.length === 0) {
    refs.sbRankings.innerHTML = `
      <div class="panel-block-title">${title}</div>
      <p class="panel-empty">Seleccioná una feature para ver los mejores matches.</p>
    `;
    return;
  }

  const maxVal = entries[0].value || 1;
  const items = entries.slice(0, 8).map((entry) => {
    const pct = ((entry.value / maxVal) * 100).toFixed(1);
    return `
      <li class="top-list-item">
        <div class="top-row">
          <span class="top-name">${entry.label}</span>
          <div class="top-bar-track">
            <div class="top-bar-fill ${isGreen ? 'is-green' : ''}" style="width:${pct}%"></div>
          </div>
        </div>
        <span class="top-value">${formatDecimal(entry.value)}</span>
      </li>
    `;
  }).join('');

  refs.sbRankings.innerHTML = `
    <div class="panel-block-title">${title}</div>
    <ol class="top-list">${items}</ol>
  `;
}

// ─── Pane priority ────────────────────────────────────────────────────────────

function updatePanePriority() {
  if (!appState.h3Layer || !appState.parkLayer) return;
  appState.parkLayer.bringToFront();
}

// ─── Render context ───────────────────────────────────────────────────────────

function rebuildRenderContext() {
  appState.renderContext = {
    normalizedCellToPark: new Map(),
    normalizedParkToCell: new Map(),
    meetingScores: new Map()
  };

  if (appState.view === VIEW.ACCESSIBILITY) {
    if (appState.accessibilitySelection.type === 'h3') {
      appState.renderContext.normalizedCellToPark = getNormalizedCellToParkScores(appState.accessibilitySelection.index);
    }
    if (appState.accessibilitySelection.type === 'park') {
      appState.renderContext.normalizedParkToCell = getNormalizedParkToCellScores(appState.accessibilitySelection.index);
    }
    return;
  }

  appState.renderContext.meetingScores = normalizeSparseMap(getMeetingScoreMap());
}

// ─── Map style refresh ────────────────────────────────────────────────────────

function refreshMapStyles(previousRenderState) {
  if (!previousRenderState || previousRenderState.view !== appState.view) {
    refreshAllH3Styles();
    refreshAllParkStyles();
    return;
  }

  if (appState.view === VIEW.MEETING) {
    const prevSet = new Set(
      previousRenderState.meetingSelectionKey.split(',').filter(Boolean).map(Number)
    );
    const changed = [];
    for (const idx of appState.meetingSelection) {
      if (!prevSet.has(idx)) changed.push(idx);
    }
    for (const idx of prevSet) {
      if (!appState.meetingSelection.has(idx)) changed.push(idx);
    }
    if (changed.length <= 3) {
      refreshIndexedH3Styles(changed);
    } else {
      refreshAllH3Styles();
    }
    refreshAllParkStyles();
    return;
  }

  const currentSelection = appState.accessibilitySelection;
  const previousSelection = previousRenderState.accessibilitySelection;

  if (!currentSelection.type && !previousSelection.type) return;

  if (currentSelection.type === 'h3' && previousSelection.type === 'h3') {
    refreshIndexedH3Styles([previousSelection.index, currentSelection.index]);
    refreshAllParkStyles();
    return;
  }

  if (currentSelection.type === 'park' && previousSelection.type === 'park') {
    refreshAllH3Styles();
    refreshIndexedParkStyles([previousSelection.index, currentSelection.index]);
    return;
  }

  refreshAllH3Styles();
  refreshAllParkStyles();
}

function refreshAllH3Styles() {
  appState.h3Layer.eachLayer((layer) => {
    layer.setStyle(getH3Style(layer.feature.properties));
  });
}

function refreshAllParkStyles() {
  appState.parkLayer.eachLayer((layer) => {
    layer.setStyle(getParkStyle(layer.feature.properties));
  });
}

function refreshIndexedH3Styles(indices) {
  const unique = [...new Set(indices)].filter(Number.isInteger);
  for (const cellIndex of unique) {
    const layer = appState.h3LayerByIndex.get(cellIndex);
    if (layer) layer.setStyle(getH3Style(layer.feature.properties));
  }
}

function refreshIndexedParkStyles(indices) {
  const unique = [...new Set(indices)].filter(Number.isInteger);
  for (const parkIndex of unique) {
    const layer = appState.parkLayerByIndex.get(parkIndex);
    if (layer) layer.setStyle(getParkStyle(layer.feature.properties));
  }
}

// ─── Style getters ────────────────────────────────────────────────────────────

function precomputeBaseH3Styles() {
  const values = appState.data.h3.features.map((f) => f.properties.accessibilityRaw);
  const valMin = Math.min(...values);
  const valMax = Math.max(...values);

  appState.data.h3.features.forEach((feature) => {
    const t = normalize(feature.properties.accessibilityRaw, valMin, valMax);
    const [r, g, b] = viridis(t);
    appState.baseH3StyleCache.set(feature.properties.cellIndex, {
      fillColor: `rgb(${r | 0},${g | 0},${b | 0})`,
      fillOpacity: 0.65,
      color: 'rgba(40, 46, 44, 0.28)',
      weight: 0.5,
      opacity: 0.6
    });
  });
}

function getH3Style(properties) {
  if (appState.view === VIEW.MEETING) {
    if (appState.meetingSelection.has(properties.cellIndex)) {
      return {
        fillColor: '#1f5fa8',
        fillOpacity: 0.75,
        color: '#0a3b70',
        weight: 2.2,
        opacity: 1
      };
    }
    return {
      fillColor: '#b0b8b4',
      fillOpacity: 0.04,
      color: 'rgba(82, 94, 88, 0.18)',
      weight: 0.35,
      opacity: 0.2
    };
  }

  const selection = appState.accessibilitySelection;

  if (!selection.type) {
    return appState.baseH3StyleCache.get(properties.cellIndex) ?? {
      fillColor: '#6d9ca8',
      fillOpacity: 0.5,
      color: 'rgba(40, 46, 44, 0.3)',
      weight: 0.5,
      opacity: 0.5
    };
  }

  if (selection.type === 'h3') {
    if (selection.index === properties.cellIndex) {
      return {
        fillColor: '#253a4a',
        fillOpacity: 0.25,
        color: 'rgba(34, 197, 94, 0.85)',
        weight: 2,
        opacity: 1
      };
    }
    return {
      fillColor: '#c8ccc8',
      fillOpacity: 0.03,
      color: 'rgba(74, 85, 79, 0.12)',
      weight: 0.35,
      opacity: 0.15
    };
  }

  const score = appState.renderContext.normalizedParkToCell.get(properties.cellIndex) ?? 0;

  if (score <= 0) {
    return {
      fillColor: '#ddd',
      fillOpacity: 0.02,
      color: 'rgba(140, 120, 100, 0.08)',
      weight: 0.3,
      opacity: 0.08
    };
  }

  return {
    fillColor: colorRampAnalytical(score),
    fillOpacity: 0.1 + score * 0.62,
    color: `rgba(105, 35, 39, ${0.18 + score * 0.42})`,
    weight: 0.38 + score * 0.72,
    opacity: 0.24 + score * 0.42
  };
}

function getParkStyle(properties) {
  if (appState.view === VIEW.MEETING) {
    const meetingScoreMap = appState.renderContext.meetingScores;
    if (appState.meetingSelection.size < 2) return defaultParkStyle();

    const score = meetingScoreMap.get(properties.parkIndex) ?? 0;
    if (score <= 0) {
      return {
        fillColor: '#7bc98a',
        fillOpacity: 0.18,
        color: 'rgba(41, 92, 56, 0.3)',
        weight: 0.8,
        opacity: 0.35
      };
    }
    return {
      fillColor: colorRampParkImportanceVivid(score),
      fillOpacity: 0.3 + score * 0.6,
      color: `rgba(20, 100, 50, ${0.45 + score * 0.5})`,
      weight: 1 + score * 2.2,
      opacity: 0.55 + score * 0.4
    };
  }

  const selection = appState.accessibilitySelection;
  if (!selection.type) return defaultParkStyle();

  if (selection.type === 'park') {
    if (selection.index === properties.parkIndex) {
      return {
        fillColor: '#1a5c32',
        fillOpacity: 0.9,
        color: '#0a3a1e',
        weight: 2.2,
        opacity: 1
      };
    }
    return {
      fillColor: '#78b88a',
      fillOpacity: 0.16,
      color: 'rgba(42, 88, 56, 0.22)',
      weight: 0.7,
      opacity: 0.28
    };
  }

  const score = appState.renderContext.normalizedCellToPark.get(properties.parkIndex) ?? 0;

  if (score <= 0) {
    return {
      fillColor: '#78b88a',
      fillOpacity: 0.16,
      color: 'rgba(41, 92, 56, 0.3)',
      weight: 0.8,
      opacity: 0.35
    };
  }

  return {
    fillColor: colorRampParkImportanceVivid(score),
    fillOpacity: 0.3 + score * 0.6,
    color: `rgba(20, 100, 50, ${0.45 + score * 0.5})`,
    weight: 1 + score * 2.2,
    opacity: 0.55 + score * 0.4
  };
}

function defaultParkStyle() {
  return {
    fillColor: '#2e7d32',
    fillOpacity: 0.72,
    color: 'rgba(10, 48, 22, 0.82)',
    weight: 0.9,
    opacity: 0.78
  };
}

// ─── Tooltips ─────────────────────────────────────────────────────────────────

function buildH3Tooltip(properties) {
  const lines = [
    `<strong>H3</strong> ${properties.h3_address}`,
    `Accesibilidad: ${formatDecimal(properties.accessibilityNorm)}`,
    `Puntaje raw: ${formatDecimal(properties.accessibilityRaw)}`
  ];

  if (appState.view === VIEW.ACCESSIBILITY && appState.accessibilitySelection.type === 'park') {
    const score = appState.renderContext.normalizedParkToCell.get(properties.cellIndex);
    if (score) lines.push(`Score parque→H3: ${formatDecimal(score)}`);
  }

  return lines.join('<br />');
}

function buildParkTooltip(properties) {
  const lines = [
    `<strong>${getDisplayParkName(properties.name)}</strong>`,
    `Área: ${formatDecimal(properties.hectareas)} ha`,
    `Verdor (NDVI): ${properties.verdorScore}/100`
  ];

  if (appState.view === VIEW.ACCESSIBILITY && appState.accessibilitySelection.type === 'h3') {
    const score = appState.renderContext.normalizedCellToPark.get(properties.parkIndex);
    if (score) lines.push(`Importancia: ${formatDecimal(score)}`);
  }

  if (appState.view === VIEW.MEETING && appState.meetingSelection.size >= 2) {
    const score = appState.renderContext.meetingScores.get(properties.parkIndex);
    if (score) lines.push(`Meeting score: ${formatDecimal(score)}`);
  }

  return lines.join('<br />');
}

// ─── Selection overlay ────────────────────────────────────────────────────────

function updateSelectionOverlay() {
  if (!appState.selectionOverlayLayer) return;

  appState.selectionOverlayLayer.clearLayers();

  if (appState.view === VIEW.ACCESSIBILITY) {
    const sel = appState.accessibilitySelection;

    if (sel.type !== 'h3') return;

    const selectedFeature = appState.data.h3.features[sel.index];
    const selectedLayer = appState.h3LayerByIndex.get(selectedFeature.properties.cellIndex);
    const selectedCenter = getFeatureLabelCenter(selectedLayer);

    addH3SelectionOutline(selectedFeature);

    if (selectedCenter) {
      addOverlayBadge(
        selectedCenter,
        buildH3SelectionBadge(selectedFeature.properties),
        'selection-badge-marker is-h3-badge'
      );
    }

    const topParks = getTopParksForH3();
    addParkGlowLayers(topParks);
    addParkSelectionBadges(topParks);
    return;
  }

  if (appState.view !== VIEW.MEETING || appState.meetingSelection.size === 0) return;
  if (appState.meetingSelection.size < 2) return;

  const topParks = getTopMeetingParks(appState.renderContext.meetingScores);
  addParkGlowLayers(topParks);
  addParkSelectionBadges(topParks);
}

function addParkGlowLayers(entries) {
  entries.forEach((entry, orderIndex) => {
    const score = entry.value;
    const t = clamp(score, 0, 1);
    const feature = appState.data.parks.features[entry.index];
    if (!feature) return;

    if (orderIndex === 0) {
      const halo = L.geoJSON(feature, {
        pane: 'selectionPane',
        interactive: false,
        style: {
          fillOpacity: 0,
          color: 'rgba(74, 222, 128, 0.7)',
          weight: 12,
          opacity: 0.38
        }
      });
      appState.selectionOverlayLayer.addLayer(halo);
    }

    const glow = L.geoJSON(feature, {
      pane: 'selectionPane',
      interactive: false,
      style: {
        fillColor: colorRampParkImportanceVivid(t),
        fillOpacity: 0.24 + t * 0.55,
        color: `rgba(30, 180, 80, ${0.55 + t * 0.42})`,
        weight: 2.5 + t * 5.5,
        opacity: 0.6 + t * 0.38
      }
    });
    appState.selectionOverlayLayer.addLayer(glow);
  });
}

function addParkSelectionBadges(entries) {
  entries.forEach((entry, orderIndex) => {
    const layer = appState.parkLayerByIndex.get(entry.index);
    const anchor = getFeatureLabelNorthCenter(layer);
    if (!anchor) return;
    addOverlayBadge(anchor, buildParkSelectionBadge(entry, orderIndex + 1), 'selection-badge-marker is-park-badge');
  });
}

function addOverlayBadge(center, html, className = 'selection-badge-marker') {
  const marker = L.marker(center, {
    pane: 'labelPane',
    interactive: false,
    icon: L.divIcon({ className, html })
  });
  appState.selectionOverlayLayer.addLayer(marker);
}

function addH3SelectionOutline(feature) {
  const halo = L.geoJSON(feature, {
    pane: 'selectionPane',
    interactive: false,
    style: {
      fillOpacity: 0,
      color: 'rgba(34, 197, 94, 0.65)',
      weight: 7,
      opacity: 0.6
    }
  });
  const outline = L.geoJSON(feature, {
    pane: 'selectionPane',
    interactive: false,
    style: {
      fillOpacity: 0,
      color: '#fff',
      weight: 2,
      opacity: 0.9
    }
  });
  appState.selectionOverlayLayer.addLayer(halo);
  appState.selectionOverlayLayer.addLayer(outline);
}

function buildParkSelectionBadge(entry, rank) {
  return `<div class="selection-badge selection-badge--park selection-badge--num-only"><span class="selection-badge-index">${rank}</span></div>`;
}

function buildH3SelectionBadge(properties) {
  return `
    <div class="selection-badge selection-badge--h3">
      <div class="selection-badge-body">
        <span class="selection-badge-kicker">H3 seleccionado</span>
        <span class="selection-badge-title">${shortH3Address(properties.h3_address)}</span>
        <span class="selection-badge-meta">Accesibilidad ${formatDecimal(properties.accessibilityNorm)}</span>
        <span class="selection-badge-meta">Puntaje raw ${formatDecimal(properties.accessibilityRaw)}</span>
      </div>
    </div>
  `;
}

// ─── Scoring helpers ──────────────────────────────────────────────────────────

function hasActiveSelection() {
  if (appState.view === VIEW.ACCESSIBILITY) return Boolean(appState.accessibilitySelection.type);
  return appState.meetingSelection.size > 0;
}

function getCellToParkMap(cellIndex) {
  if (!appState.sparseCache.cellToPark.has(cellIndex)) {
    const flat = appState.data.sparse.cellToPark[cellIndex] ?? [];
    const map = new Map();
    for (let i = 0; i < flat.length; i += 2) map.set(flat[i], flat[i + 1]);
    appState.sparseCache.cellToPark.set(cellIndex, map);
  }
  return appState.sparseCache.cellToPark.get(cellIndex);
}

function getParkToCellMap(parkIndex) {
  if (!appState.sparseCache.parkToCell.has(parkIndex)) {
    const flat = appState.data.sparse.parkToCell[parkIndex] ?? [];
    const map = new Map();
    for (let i = 0; i < flat.length; i += 2) map.set(flat[i], flat[i + 1]);
    appState.sparseCache.parkToCell.set(parkIndex, map);
  }
  return appState.sparseCache.parkToCell.get(parkIndex);
}

function getNormalizedCellToParkScores(cellIndex) {
  if (!appState.sparseCache.normalizedCellToPark.has(cellIndex)) {
    appState.sparseCache.normalizedCellToPark.set(cellIndex, normalizeSparseMap(getCellToParkMap(cellIndex)));
  }
  return appState.sparseCache.normalizedCellToPark.get(cellIndex);
}

function getNormalizedParkToCellScores(parkIndex) {
  if (!appState.sparseCache.normalizedParkToCell.has(parkIndex)) {
    appState.sparseCache.normalizedParkToCell.set(parkIndex, normalizeSparseMap(getParkToCellMap(parkIndex)));
  }
  return appState.sparseCache.normalizedParkToCell.get(parkIndex);
}

function getMeetingScoreMap() {
  if (appState.meetingSelection.size < 2) return new Map();

  const selectedCellIndices = [...appState.meetingSelection];
  const seedMap = new Map(getCellToParkMap(selectedCellIndices[0]));

  for (const cellIndex of selectedCellIndices.slice(1)) {
    const nextMap = getCellToParkMap(cellIndex);
    for (const [parkIndex, currentValue] of [...seedMap.entries()]) {
      const nextValue = nextMap.get(parkIndex);
      if (!nextValue) { seedMap.delete(parkIndex); continue; }
      seedMap.set(parkIndex, currentValue * nextValue);
    }
  }

  const total = [...seedMap.values()].reduce((sum, v) => sum + v, 0);
  if (total <= 0) return new Map();
  for (const [parkIndex, value] of seedMap.entries()) seedMap.set(parkIndex, value / total);
  return seedMap;
}

function getTopParksForH3() {
  return getTopEntries(appState.renderContext.normalizedCellToPark, 'parks');
}

function getTopH3ForPark() {
  return getTopEntries(appState.renderContext.normalizedParkToCell, 'h3');
}

function getTopMeetingParks(scoreMap) {
  return getTopEntries(scoreMap, 'parks');
}

function getTopEntries(scoreMap, target) {
  return [...scoreMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([index, value], orderIndex) => {
      if (target === 'parks') {
        const park = appState.data.parks.features[index];
        return {
          rank: orderIndex + 1,
          index,
          label: getDisplayParkName(park.properties.name),
          meta: [`${formatDecimal(park.properties.hectareas)} ha`, `Verdor ${park.properties.verdorScore}/100`],
          value,
          hectareas: park.properties.hectareas,
          verdorScore: park.properties.verdorScore
        };
      }
      const h3 = appState.data.h3.features[index];
      return {
        rank: orderIndex + 1,
        index,
        label: h3.properties.h3_address,
        meta: [`Accesibilidad ${formatDecimal(h3.properties.accessibilityNorm)}`],
        value
      };
    });
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function normalizeSparseMap(scoreMap) {
  const maxValue = Math.max(0, ...scoreMap.values());
  if (maxValue <= 0) return new Map();
  const normalized = new Map();
  for (const [key, value] of scoreMap.entries()) normalized.set(key, value / maxValue);
  return normalized;
}

function normalize(value, min, max) {
  if (max <= min) return 0;
  return clamp((value - min) / (max - min), 0, 1);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Viridis color scale (perceptually uniform, 11 stops)
const VIRIDIS_STOPS = [
  [68, 1, 84], [72, 35, 116], [64, 67, 135], [52, 94, 141],
  [41, 120, 142], [32, 144, 140], [34, 167, 132], [68, 190, 112],
  [121, 209, 81], [189, 222, 38], [253, 231, 36]
];

function viridis(t) {
  t = clamp(t, 0, 1);
  const seg = t * (VIRIDIS_STOPS.length - 1);
  const i = Math.floor(seg);
  const f = seg - i;
  const a = VIRIDIS_STOPS[i];
  const b = VIRIDIS_STOPS[Math.min(i + 1, VIRIDIS_STOPS.length - 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function colorRampAnalytical(t) {
  return mixColor([244, 235, 232], [134, 45, 51], t);
}

function colorRampParkImportanceVivid(t) {
  const start = [190, 240, 205];
  const mid = [46, 160, 90];
  const end = [16, 90, 42];
  if (t < 0.5) return mixColor(start, mid, t / 0.5);
  return mixColor(mid, end, (t - 0.5) / 0.5);
}

function mixColor(start, end, amount) {
  const t = clamp(amount, 0, 1);
  const values = start.map((channel, i) => Math.round(channel + (end[i] - channel) * t));
  return `rgb(${values[0]}, ${values[1]}, ${values[2]})`;
}

function formatDecimal(value) {
  return Number(value ?? 0).toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
}

function getFeatureLabelCenter(layer) {
  if (!layer) return null;
  if (typeof layer.getCenter === 'function') return layer.getCenter();
  if (typeof layer.getBounds === 'function') return layer.getBounds().getCenter();
  return null;
}

function getFeatureLabelNorthCenter(layer) {
  if (!layer) return null;
  if (typeof layer.getBounds === 'function') {
    const bounds = layer.getBounds();
    return L.latLng(bounds.getNorth(), bounds.getCenter().lng);
  }
  return getFeatureLabelCenter(layer);
}

function getDisplayParkName(name) {
  if (name == null) return 'Parque';
  const normalized = String(name).replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.toLowerCase() === 'null') return 'Parque';
  const letterCount = (normalized.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
  if (letterCount < 3) return 'Parque';
  return normalized;
}

function shortParkName(name) {
  const displayName = getDisplayParkName(name);
  if (displayName.length <= 26) return displayName;
  return `${displayName.slice(0, 23)}…`;
}

function shortH3Address(h3Address) {
  if (!h3Address || h3Address.length <= 10) return h3Address;
  return `${h3Address.slice(0, 6)}…${h3Address.slice(-3)}`;
}
