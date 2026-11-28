import { buildInstrumentsCatalog, PORTFOLIO_TEMPLATES } from './data/instruments.js';
import { cloneInitialMarketState, loadLiveMarketData } from './services/marketService.js';
import {
  runFullSimulation,
  computeBrokerCommissionRate,
  distributeBudgetFromWeights,
  rebalanceRemainingAmount
} from './engine/calculator.js';

const FALLBACK_COLORS = ['#128765', '#2074b4', '#d9822b', '#c94a29', '#0f766e', '#b45309'];

const state = {
  market: cloneInitialMarketState(),
  catalog: [],
  catalogMap: new Map(),

  // Presupuesto objetivo superior y moneda
  montoInput: 5_000_000,
  monedaInput: 'ARS', // 'ARS' | 'USD'
  dcaAbierto: false,
  aporteMensualInput: 0,
  gastoMensualObjetivoInput: 300_000,
  modoRetiro: 'nominal', // 'nominal' | 'sostenible'
  vistaResultados: 'ARS', // 'ARS' | 'USD_MEP' | 'REAL_ARS'

  // Modo: 'single' (1 instrumento) | 'custom' (distribuir distintos montos en varios activos)
  mode: 'custom',
  activeRiskTab: 'bajo',
  selectedInstrumentId: 'LECAP_S31E7',

  // Cartera personalizada con distintos montos por inversión
  activeTemplateId: 'equilibrado',
  customAllocations: [
    { instrumentId: 'LECAP_S31E7', montoInput: 2_250_000 },
    { instrumentId: 'CEDEAR_SPY', montoInput: 1_750_000 },
    { instrumentId: 'ON_CORP', montoInput: 1_000_000 }
  ],
  pickerOpen: false,
  pickerRiskFilter: 'all',

  // Gráfico y tema
  chartType: 'line',
  theme: 'light',

  // Supuestos ajustables
  assumptions: {
    dolarMEP: 1661.9,
    dolarCCL: 1751.3,
    inflacionMensualPct: 2.3,
    variacionAnualCCLPct: 22.0,
    variacionAnualMEPPct: 21.0,
    incluirComisionBroker: false,
    remunerarSobranteFci: true,
    tnaFciSobrante: 0.285,
    comisionBrokerPct: 0.5,
    ivaComisionPct: 21.0,
    tnaOverride: null,
    tirOverride: null,
    temOverride: null,
    retornoUSDOverride: null
  }
};

let chartInstance = null;
let lastMinUnitaryARS = 0;
let lastCapitalNecesarioInput = null;

// Utilidades de formato numérico argentino
function fmtMoney(val, vista = 'ARS', compact = false) {
  const n = Number(val) || 0;
  const isUsd = vista === 'USD_MEP' || vista === 'USD';
  const symbol = isUsd ? 'US$ ' : '$ ';

  if (compact && Math.abs(n) >= 1_000_000) {
    return `${symbol}${(n / 1_000_000).toLocaleString('es-AR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}M`;
  }

  const decimals = isUsd ? (Math.abs(n) < 100 ? 2 : 0) : 0;
  return (
    symbol +
    n.toLocaleString('es-AR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    })
  );
}

function fmtSignedPct(pct) {
  const n = Number(pct) || 0;
  const sign = n > 0.04 ? '+' : '';
  return `${sign}${n.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function parseLocaleNumber(raw) {
  if (!raw) return 0;
  const str = String(raw).trim();
  const cleaned = str.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function formatInputInteger(n) {
  if (!n || n <= 0) return '0';
  return Math.round(n).toLocaleString('es-AR');
}

function formatHora(isoString) {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function getSliderStep() {
  if (state.monedaInput === 'USD') {
    return state.montoInput <= 1000 ? 10 : 50;
  }
  return state.montoInput <= 1_000_000 ? 10_000 : 50_000;
}

function getInstColor(inst, idx = 0) {
  return inst?.colorHex || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
}

function rebuildCatalogFromMarket() {
  state.catalog = buildInstrumentsCatalog(state.market);
  state.catalogMap = new Map(state.catalog.map((inst) => [inst.id, inst]));
  const fci = state.catalogMap.get('FCI_MM');
  if (fci?.params?.tna) {
    state.assumptions.tnaFciSobrante = fci.params.tna;
  }
}

// Tema Claro / Oscuro
function initTheme() {
  const saved = localStorage.getItem('rindear_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  state.theme = saved || (prefersDark ? 'dark' : 'light');
  applyTheme();
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('rindear_theme', state.theme);
  const btn = document.getElementById('btn-theme-toggle');
  if (btn) {
    btn.innerHTML =
      state.theme === 'dark'
        ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`
        : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
  }
}

function renderQuickChips() {
  const amountContainer = document.getElementById('quick-amount-chips');
  const dcaContainer = document.getElementById('quick-dca-chips');
  const expenseContainer = document.getElementById('quick-expense-chips');

  const mainPresets =
    state.monedaInput === 'ARS'
      ? [
          { label: '$1M', val: 1_000_000 },
          { label: '$5M', val: 5_000_000 },
          { label: '$15M', val: 15_000_000 }
        ]
      : [
          { label: 'US$ 1.000', val: 1_000 },
          { label: 'US$ 5.000', val: 5_000 },
          { label: 'US$ 15.000', val: 15_000 }
        ];

  const dcaPresets =
    state.monedaInput === 'ARS'
      ? [
          { label: '+$100k', val: 100_000 },
          { label: '+$250k', val: 250_000 }
        ]
      : [
          { label: '+US$ 100', val: 100 },
          { label: '+US$ 300', val: 300 }
        ];

  const expensePresets =
    state.monedaInput === 'ARS'
      ? [
          { label: '$300k', val: 300_000 },
          { label: '$600k', val: 600_000 },
          { label: '$1,2M', val: 1_200_000 }
        ]
      : [
          { label: 'US$ 300', val: 300 },
          { label: 'US$ 700', val: 700 },
          { label: 'US$ 1.500', val: 1_500 }
        ];

  amountContainer.innerHTML = mainPresets
    .map((p) => `<button type="button" class="mini-chip" data-preset-amount="${p.val}">${p.label}</button>`)
    .join('');

  dcaContainer.innerHTML = dcaPresets
    .map((p) => `<button type="button" class="mini-chip" data-preset-dca="${p.val}">${p.label}</button>`)
    .join('');

  if (expenseContainer) {
    expenseContainer.innerHTML = expensePresets
      .map((p) => `<button type="button" class="mini-chip" data-preset-expense="${p.val}">${p.label}</button>`)
      .join('');
  }
}

function renderTopbarStatus() {
  const dot = document.getElementById('fx-status-dot');
  const mepEl = document.getElementById('topbar-mep');
  const cclEl = document.getElementById('topbar-ccl');
  const updEl = document.getElementById('topbar-updated');
  const footerEl = document.getElementById('fuente-detalle-footer');

  mepEl.textContent = `$ ${state.assumptions.dolarMEP.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  cclEl.textContent = `$ ${state.assumptions.dolarCCL.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

  dot.classList.toggle('is-live', state.market.status.enVivo);
  const hora = formatHora(state.market.status.ultimaActualizacion);
  updEl.textContent = state.market.status.cargando
    ? 'Sincronizando...'
    : state.market.status.enVivo
      ? `Vivo ${hora}`
      : 'Respaldo';

  footerEl.textContent = `${state.market.status.fuenteResumen}${hora ? ` · Cotización ${hora} hs` : ''}`;
}

function renderTemplateBar() {
  const container = document.getElementById('portfolio-presets-bar');
  const chipsHtml = PORTFOLIO_TEMPLATES.map((tpl) => {
    const isAct = state.activeTemplateId === tpl.id;
    return `
      <button
        type="button"
        class="preset-chip ${isAct ? 'is-active' : ''}"
        data-template-id="${tpl.id}"
        title="${tpl.descripcion}"
      >
        ${tpl.etiquetaCorta}
      </button>
    `;
  }).join('');

  container.innerHTML = `<span class="portfolio-presets-label">Plantillas:</span>${chipsHtml}`;
}

function applyTemplate(templateId) {
  const tpl = PORTFOLIO_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return;
  state.activeTemplateId = templateId;
  const baseTotal = state.montoInput > 0 ? state.montoInput : state.monedaInput === 'USD' ? 1000 : 1_000_000;
  if (state.montoInput <= 0) {
    state.montoInput = baseTotal;
    document.getElementById('input-monto').value = formatInputInteger(baseTotal);
  }
  const distributed = distributeBudgetFromWeights(baseTotal, tpl.items, state.monedaInput);
  state.customAllocations = distributed.map((d) => ({
    instrumentId: d.instrumentId,
    montoInput: d.montoInput
  }));
  renderTemplateBar();
  renderPortfolioBuilderStructure();
  renderSimulation();
}

// Renderiza la estructura de filas del constructor multi-inversión (solo al agregar/quitar/rebalancear)
function renderPortfolioBuilderStructure() {
  const badgeCount = document.getElementById('portfolio-count-badge');
  badgeCount.textContent = String(state.customAllocations.length);

  const listEl = document.getElementById('alloc-list');
  const prefix = state.monedaInput === 'USD' ? 'US$' : '$';
  const sumAssigned = state.customAllocations.reduce((acc, a) => acc + (Number(a.montoInput) || 0), 0);
  const sliderMax = Math.max(state.montoInput, sumAssigned, state.monedaInput === 'USD' ? 500 : 250_000);
  const step = getSliderStep();

  if (!state.customAllocations.length) {
    listEl.innerHTML = `
      <div style="padding: 14px; text-align: center; font-size: 0.8rem; color: var(--text-muted); border: 1px dashed var(--border-strong); border-radius: 10px;">
        Tu cartera está vacía. Sumá inversiones abajo o elegí una plantilla rápida arriba.
      </div>
    `;
  } else {
    listEl.innerHTML = state.customAllocations
      .map((item, idx) => {
        const inst = state.catalogMap.get(item.instrumentId);
        if (!inst) return '';
        const color = getInstColor(inst, idx);
        const pct = sumAssigned > 0 ? ((item.montoInput / sumAssigned) * 100).toFixed(1) : '0.0';
        const sliderPct = sliderMax > 0 ? Math.min(100, (item.montoInput / sliderMax) * 100) : 0;
        const riskLabels = { bajo: 'Bajo', medio: 'Medio', alto: 'Alto' };

        return `
          <div class="alloc-row" data-alloc-row="${inst.id}">
            <div class="alloc-row-top">
              <div class="alloc-ident">
                <span class="alloc-dot" style="background-color: ${color}"></span>
                <div class="alloc-title-group">
                  <span class="alloc-ticker">${inst.codigo}</span>
                  <span class="alloc-name">${inst.descripcionCorta}</span>
                </div>
              </div>
              <div class="alloc-row-meta">
                <span class="inst-currency-tag">${inst.monedaOrigen}</span>
                <span class="alloc-risk-tag ${inst.riesgo}">${riskLabels[inst.riesgo] || ''}</span>
                <span class="alloc-pct-badge num" data-pct-for="${inst.id}">${pct}%</span>
                <button
                  type="button"
                  class="alloc-remove-btn"
                  data-remove-inst="${inst.id}"
                  aria-label="Quitar ${inst.codigo}"
                  title="Quitar de la cartera"
                >×</button>
              </div>
            </div>

            <div class="alloc-controls">
              <div class="alloc-amount-box">
                <span class="alloc-currency-prefix">${prefix}</span>
                <input
                  type="text"
                  inputmode="decimal"
                  class="alloc-amount-input"
                  data-amount-for="${inst.id}"
                  value="${formatInputInteger(item.montoInput)}"
                  aria-label="Monto asignado a ${inst.nombre}"
                />
              </div>
              <input
                type="range"
                class="alloc-slider"
                data-slider-for="${inst.id}"
                min="0"
                max="${sliderMax}"
                step="${step}"
                value="${Math.min(sliderMax, Math.round(item.montoInput))}"
                style="--slider-pct: ${sliderPct.toFixed(1)}%"
                aria-label="Deslizador de monto para ${inst.nombre}"
              />
            </div>

            <div class="alloc-buy-preview" data-preview-for="${inst.id}"></div>
          </div>
        `;
      })
      .join('');
  }

  renderAssetPicker();
}

function renderAssetPicker() {
  const pickerEl = document.getElementById('add-asset-picker');
  const toggleBtn = document.getElementById('btn-toggle-asset-picker');
  pickerEl.hidden = !state.pickerOpen;
  toggleBtn.setAttribute('aria-expanded', String(state.pickerOpen));
  toggleBtn.textContent = state.pickerOpen
    ? 'Cerrar catálogo de activos'
    : '+ Sumar otra inversión a la cartera';

  if (!state.pickerOpen) return;

  document.querySelectorAll('[data-picker-risk]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.pickerRisk === state.pickerRiskFilter);
  });

  const existingIds = new Set(state.customAllocations.map((a) => a.instrumentId));
  const filtered = state.catalog.filter(
    (inst) => state.pickerRiskFilter === 'all' || inst.riesgo === state.pickerRiskFilter
  );

  document.getElementById('picker-chips-container').innerHTML = filtered
    .map((inst) => {
      const added = existingIds.has(inst.id);
      return `
        <button
          type="button"
          class="picker-chip ${added ? 'is-added' : ''}"
          data-add-inst="${inst.id}"
          ${added ? 'disabled' : ''}
        >
          <span class="risk-dot ${inst.riesgo}"></span>
          <span class="picker-chip-ticker">${inst.codigo}</span>
          <span class="picker-chip-meta">${added ? 'En cartera' : inst.etiquetaMetrica}</span>
        </button>
      `;
    })
    .join('');
}

function renderModeAndSingleSelector() {
  const isCustom = state.mode === 'custom';
  document.getElementById('tab-mode-single').classList.toggle('is-active', !isCustom);
  document.getElementById('tab-mode-single').setAttribute('aria-selected', String(!isCustom));
  document.getElementById('tab-mode-custom').classList.toggle('is-active', isCustom);
  document.getElementById('tab-mode-custom').setAttribute('aria-selected', String(isCustom));

  document.getElementById('single-asset-panel').hidden = isCustom;
  document.getElementById('portfolio-builder-panel').hidden = !isCustom;
  document.getElementById('portfolio-count-badge').textContent = String(state.customAllocations.length);

  if (isCustom) {
    renderTemplateBar();
    return;
  }

  document.querySelectorAll('.risk-tab').forEach((tab) => {
    const isCurrent = tab.dataset.risk === state.activeRiskTab;
    tab.classList.toggle('is-active', isCurrent);
    tab.setAttribute('aria-selected', String(isCurrent));
  });

  const filtered = state.catalog.filter((i) => i.riesgo === state.activeRiskTab);
  document.getElementById('instruments-grid').innerHTML = filtered
    .map((inst) => {
      const selected = inst.id === state.selectedInstrumentId;
      const dailyBadge =
        inst.cambioDiarioPct !== null && inst.cambioDiarioPct !== undefined
          ? `<span class="num" style="font-size:0.66rem; color:${inst.cambioDiarioPct >= 0 ? 'var(--positive)' : 'var(--negative)'};">${inst.cambioDiarioPct >= 0 ? '+' : ''}${inst.cambioDiarioPct.toFixed(1)}% hoy</span>`
          : `<span class="inst-currency-tag">${inst.monedaOrigen}</span>`;

      return `
        <button
          type="button"
          class="inst-btn ${selected ? 'is-selected' : ''}"
          data-inst-id="${inst.id}"
          id="inst-card-${inst.id}"
        >
          <div class="inst-top-line">
            <span class="inst-ticker">${inst.codigo}</span>
            ${dailyBadge}
          </div>
          <span class="inst-name">${inst.descripcionCorta}</span>
          <span class="inst-metric">${inst.etiquetaMetrica}</span>
        </button>
      `;
    })
    .join('');
}

// Actualiza en vivo la barra de presupuesto y los previews de cada fila SIN recrear los inputs activos
function updatePortfolioLiveWidgets(sim) {
  if (state.mode !== 'custom' || !sim.carteraResumen) return;

  const cr = sim.carteraResumen;
  const curr = state.monedaInput === 'USD' ? 'USD' : 'ARS';
  const sumInput = cr.montoTotalAsignadoInput;
  const targetInput = state.montoInput;
  const diff = targetInput - sumInput;
  const tolerance = curr === 'USD' ? 0.5 : 10;

  const tracker = document.getElementById('budget-tracker');
  const amountsEl = document.getElementById('budget-amounts-readout');
  const statusEl = document.getElementById('budget-status-text');
  const trackBar = document.getElementById('budget-bar-track');
  const actionsBar = document.getElementById('budget-actions-bar');

  amountsEl.innerHTML = `${fmtMoney(sumInput, curr)} <span class="budget-amounts-total">/ ${fmtMoney(targetInput, curr)}</span>`;

  tracker.classList.remove('is-balanced', 'is-under', 'is-over');
  if (Math.abs(diff) <= tolerance && sumInput > 0) {
    tracker.classList.add('is-balanced');
    statusEl.textContent = '100% distribuido';
    actionsBar.innerHTML = `
      <button type="button" class="budget-action-btn" data-budget-action="equal-split">Partes iguales</button>
    `;
  } else if (diff > tolerance) {
    tracker.classList.add('is-under');
    statusEl.textContent = `Faltan ${fmtMoney(diff, curr)}`;
    actionsBar.innerHTML = `
      <button type="button" class="budget-action-btn" data-budget-action="scale-to-target">Prorratear a ${fmtMoney(targetInput, curr)}</button>
      <button type="button" class="budget-action-btn" data-budget-action="rest-to-fci">Enviar resto a FCI MM</button>
      <button type="button" class="budget-action-btn" data-budget-action="sync-top">Usar ${fmtMoney(sumInput, curr)} como total</button>
    `;
  } else {
    tracker.classList.add('is-over');
    statusEl.textContent = `Excede por ${fmtMoney(Math.abs(diff), curr)}`;
    actionsBar.innerHTML = `
      <button type="button" class="budget-action-btn" data-budget-action="sync-top">Actualizar total a ${fmtMoney(sumInput, curr)}</button>
      <button type="button" class="budget-action-btn" data-budget-action="scale-to-target">Ajustar a ${fmtMoney(targetInput, curr)}</button>
    `;
  }

  // Barra segmentada proporcional
  const denom = Math.max(targetInput, sumInput, 1);
  trackBar.innerHTML = sim.compraHoyMix.patas
    .map((pata, idx) => {
      const widthPct = Math.max(0, Math.min(100, (pata.montoAsignadoInput / denom) * 100));
      return `<div class="budget-bar-seg" style="width: ${widthPct.toFixed(2)}%; background: ${getInstColor(pata.instrument, idx)};"></div>`;
    })
    .join('');

  // Actualizar cada fila en el DOM sin perder foco
  const sliderMax = Math.max(state.montoInput, sumInput, state.monedaInput === 'USD' ? 500 : 250_000);
  const step = getSliderStep();
  const patasMap = new Map(sim.compraHoyMix.patas.map((p) => [p.instrumentId, p]));

  state.customAllocations.forEach((alloc) => {
    const pata = patasMap.get(alloc.instrumentId);
    const pctEl = document.querySelector(`[data-pct-for="${alloc.instrumentId}"]`);
    const inpEl = document.querySelector(`[data-amount-for="${alloc.instrumentId}"]`);
    const sldEl = document.querySelector(`[data-slider-for="${alloc.instrumentId}"]`);
    const prevEl = document.querySelector(`[data-preview-for="${alloc.instrumentId}"]`);

    const pctText = pata ? `${pata.pesoPct.toFixed(1)}%` : '0.0%';
    if (pctEl) pctEl.textContent = pctText;

    if (inpEl && document.activeElement !== inpEl) {
      inpEl.value = formatInputInteger(alloc.montoInput);
    }

    if (sldEl) {
      sldEl.max = String(sliderMax);
      sldEl.step = String(step);
      if (document.activeElement !== sldEl) {
        sldEl.value = String(Math.min(sliderMax, Math.round(alloc.montoInput)));
      }
      const sPct = sliderMax > 0 ? Math.min(100, (alloc.montoInput / sliderMax) * 100) : 0;
      sldEl.style.setProperty('--slider-pct', `${sPct.toFixed(1)}%`);
    }

    if (prevEl && pata) {
      const c = pata.compra;
      const rm = pata.rentaMensualPata;
      const rindeMesVista =
        state.modoRetiro === 'sostenible' ? rm?.retiroSostenibleVista || 0 : rm?.retiroNominalVista || 0;
      if (alloc.montoInput <= 0) {
        prevEl.className = 'alloc-buy-preview';
        prevEl.innerHTML = `<span>Sin monto asignado</span><span>$ 0 / mes</span>`;
      } else if (c.alertaMinimo) {
        prevEl.className = 'alloc-buy-preview is-warning';
        prevEl.innerHTML = `<span>Insuficiente p/ 1 u. entera</span><span class="num">Mín. $ ${c.minimoUnCedearARS.toLocaleString('es-AR')} ARS</span>`;
      } else {
        prevEl.className = 'alloc-buy-preview';
        const cantStr = c.esEntero
          ? c.cantidad.toLocaleString('es-AR')
          : c.decimalesCantidad
            ? c.cantidad.toFixed(c.decimalesCantidad)
            : Math.round(c.cantidad).toLocaleString('es-AR');
        prevEl.innerHTML = `<span>Compra <strong class="num">${cantStr} ${c.unidad}</strong></span><span class="num" style="color: var(--accent-primary); font-weight: 700;">+${fmtMoney(rindeMesVista, state.vistaResultados)}/mes</span>`;
      }
    }
  });
}

function syncDynamicRateField() {
  const wrap = document.getElementById('dynamic-rate-field');
  const label = document.getElementById('label-asset-rate');
  const input = document.getElementById('sup-asset-rate');
  const hint = document.getElementById('hint-asset-rate');

  if (state.mode === 'custom') {
    wrap.style.opacity = '0.55';
    input.disabled = true;
    label.textContent = 'Tasas por instrumento';
    input.value = '';
    input.placeholder = 'Según cada activo';
    hint.textContent = 'En cartera múltiple cada inversión aplica su propia TNA / TIR / retorno USD';
    return;
  }

  wrap.style.opacity = '1';
  input.disabled = false;
  const inst = state.catalogMap.get(state.selectedInstrumentId);
  if (!inst) return;

  if (inst.familia === 'lecap') {
    const baseTem =
      (Math.pow(inst.params.pagoFinal / inst.params.precioActual, 30 / inst.params.diasAlVencimiento) - 1) * 100;
    label.textContent = 'TEM Lecap mensual (%)';
    if (document.activeElement !== input) {
      input.value = (state.assumptions.temOverride ?? baseTem).toFixed(2);
    }
    hint.textContent = 'Tasa efectiva mensual capitalizable';
  } else if (inst.familia === 'fci_caucion') {
    const baseTna = inst.params.tna * 100;
    label.textContent = 'TNA anual (%)';
    if (document.activeElement !== input) {
      input.value = (state.assumptions.tnaOverride ?? baseTna).toFixed(1);
    }
    hint.textContent = 'Capitalización diaria (TNA / 365)';
  } else if (inst.familia === 'usd_tir') {
    const baseTir = inst.params.tir * 100;
    label.textContent = 'TIR anual en USD (%)';
    if (document.activeElement !== input) {
      input.value = (state.assumptions.tirOverride ?? baseTir).toFixed(1);
    }
    hint.textContent = 'Rendimiento anualizado en Dólar MEP';
  } else {
    const baseRet = inst.params.retornoAnualUSD * 100;
    label.textContent = 'Retorno anual USD est. (%)';
    if (document.activeElement !== input) {
      input.value = (state.assumptions.retornoUSDOverride ?? baseRet).toFixed(1);
    }
    hint.textContent = `Banda de volatilidad ±${Math.round(inst.params.volatilidadAnual * 100)}%`;
  }
}

function renderMonthlyCashflowHero(sim) {
  const rm = sim.rentaMensual;
  if (!rm) return;

  const esSostenible = state.modoRetiro === 'sostenible';
  document.getElementById('btn-retiro-nominal').classList.toggle('is-active', !esSostenible);
  document.getElementById('btn-retiro-sostenible').classList.toggle('is-active', esSostenible);

  document.getElementById('cashflow-mode-subtitle').textContent = esSostenible
    ? 'Retiro limpio mensual (cuidando tu capital de la inflación y sin vender tus USD)'
    : 'Toda la ganancia estimada generada cada 30 días para tus gastos';

  document.getElementById('hero-monthly-amount').textContent = fmtMoney(
    rm.retiroElegidoVista,
    state.vistaResultados
  );

  const eqUsdText =
    state.vistaResultados === 'USD_MEP'
      ? `≈ $ ${Math.round(rm.retiroElegidoARS).toLocaleString('es-AR')} ARS/mes`
      : `≈ US$ ${rm.retiroElegidoUSD.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MEP/mes`;

  document.getElementById('hero-monthly-subs').innerHTML = `
    <span><strong>${eqUsdText}</strong></span>
    <span>·</span>
    <span>Por día: <strong>${fmtMoney(rm.porDiaVista, state.vistaResultados)}</strong></span>
    <span>·</span>
    <span>Por semana: <strong>${fmtMoney(rm.porSemanaVista, state.vistaResultados)}</strong></span>
  `;

  const consVal = esSostenible
    ? rm.porEscenario.conservador.retiroSostenibleVista
    : rm.porEscenario.conservador.retiroNominalVista;
  const optVal = esSostenible
    ? rm.porEscenario.optimista.retiroSostenibleVista
    : rm.porEscenario.optimista.retiroNominalVista;

  document.getElementById('hero-monthly-compare').innerHTML = `
    <div class="cashflow-compare-line">
      <span style="color: var(--text-muted);">Toda la ganancia:</span>
      <strong>${fmtMoney(rm.retiroNominalVista, state.vistaResultados)}/mes (${rm.tasaMensualNominalPct.toFixed(2)}%)</strong>
    </div>
    <div class="cashflow-compare-line">
      <span style="color: var(--text-muted);">Cuidando capital:</span>
      <strong style="color: var(--accent-primary);">${fmtMoney(rm.retiroSostenibleVista, state.vistaResultados)}/mes (${rm.tasaMensualSosteniblePct.toFixed(2)}%)</strong>
    </div>
    <div class="cashflow-compare-line">
      <span style="color: var(--text-muted);">Rango mes 1:</span>
      <span>${fmtMoney(consVal, state.vistaResultados, true)} a ${fmtMoney(optVal, state.vistaResultados, true)}</span>
    </div>
  `;

  const noteEl = document.getElementById('hero-monthly-note');
  if (esSostenible) {
    noteEl.innerHTML =
      `<strong>Modo Cuidando Capital:</strong> Reinvertís la inflación mensual (${state.assumptions.inflacionMensualPct.toFixed(1)}%) en activos en pesos y mantenés intactos tus dólares base, retirando solo el excedente real para gastar tranquilo.`;
  } else {
    noteEl.innerHTML =
      `<strong>Ojo con la inflación:</strong> Si retirás el 100% de la ganancia nominal todos los meses sin reinvertir una parte, en 1 año tu capital pierde aprox. <strong>-${rm.perdidaPoderCompra12mPct.toFixed(1)}%</strong> de poder de compra (con inflación de ${state.assumptions.inflacionMensualPct.toFixed(1)}%/mes). Probá el botón <em>"Cuidando capital"</em> para comparar.`;
  }

  // Meta de gastos mensuales
  const mg = rm.metaGastos;
  const progressBox = document.getElementById('expenses-progress-box');
  const applyBtn = document.getElementById('btn-apply-needed-capital');

  if (!mg || mg.gastoObjetivoInput <= 0) {
    progressBox.hidden = true;
    lastCapitalNecesarioInput = null;
    return;
  }

  progressBox.hidden = false;
  const pct = mg.coberturaPct || 0;
  document.getElementById('expenses-bar-fill').style.width = `${Math.min(100, Math.max(0, pct)).toFixed(1)}%`;

  const currIn = state.monedaInput === 'USD' ? 'USD' : 'ARS';
  if (pct >= 100) {
    const sobra = rm.retiroElegidoVista - mg.gastoObjetivoVista;
    document.getElementById('expenses-coverage-text').innerHTML =
      `<span style="color: var(--positive);">¡Cubrís el ${pct.toFixed(0)}% de tus gastos mensuales!</span>`;
    document.getElementById('expenses-missing-text').textContent =
      `Te sobran +${fmtMoney(Math.max(0, sobra), state.vistaResultados)}/mes`;
  } else {
    document.getElementById('expenses-coverage-text').textContent =
      `Cubrís el ${pct.toFixed(1)}% de tus gastos mensuales`;
    document.getElementById('expenses-missing-text').textContent =
      `Te faltan ${fmtMoney(mg.faltanteMensualVista, state.vistaResultados)}/mes`;
  }

  if (mg.capitalNecesarioInput && mg.capitalNecesarioInput > 0) {
    lastCapitalNecesarioInput = mg.capitalNecesarioInput;
    document.getElementById('expenses-needed-capital').innerHTML =
      `Capital necesario p/ cubrir <strong>${fmtMoney(mg.gastoObjetivoInput, currIn)}/mes</strong>: <strong>${fmtMoney(mg.capitalNecesarioInput, currIn)}</strong>`;
    applyBtn.hidden = Math.abs(mg.capitalNecesarioInput - state.montoInput) < (currIn === 'USD' ? 5 : 5000);
  } else {
    lastCapitalNecesarioInput = null;
    document.getElementById('expenses-needed-capital').textContent =
      'Con la inflación actual este criterio requiere mayor tasa real para retiro neto positivo.';
    applyBtn.hidden = true;
  }
}

function renderPortfolioXray(sim) {
  const xrayEl = document.getElementById('portfolio-xray');
  if (state.mode !== 'custom' || !sim.carteraResumen) {
    xrayEl.hidden = true;
    return;
  }

  xrayEl.hidden = false;
  const cr = sim.carteraResumen;
  const cm = sim.compraHoyMix;

  const riskDotCls = cr.riesgoScore < 38 ? 'bajo' : cr.riesgoScore <= 68 ? 'medio' : 'alto';
  document.getElementById('xray-risk-score').innerHTML = `
    <span class="risk-dot ${riskDotCls}"></span>
    Perfil ${cr.riesgoEtiqueta} · Score ${Math.round(cr.riesgoScore)}/100
  `;

  const arsPct = Math.round(cr.exposicionARS_Pct);
  const usdPct = Math.max(0, 100 - arsPct);
  document.getElementById('fx-label-ars').textContent = `Tasa Pesos (ARS): ${arsPct}%`;
  document.getElementById('fx-label-usd').textContent = `Dolarizado / Cobertura: ${usdPct}%`;
  document.getElementById('fx-bar-ars').style.width = `${arsPct}%`;
  document.getElementById('fx-bar-usd').style.width = `${usdPct}%`;

  const sweepRow = document.getElementById('sweep-remainder-row');
  const sweepChk = document.getElementById('chk-sweep-fci');
  sweepChk.checked = Boolean(state.assumptions.remunerarSobranteFci);
  sweepRow.hidden = cm.sobranteTotalARS < 1;
  document.getElementById('sweep-amount-tag').textContent =
    `$ ${Math.round(cm.sobranteTotalARS).toLocaleString('es-AR')} ARS (${(state.assumptions.tnaFciSobrante * 100).toFixed(1)}% TNA)`;

  // Lista de atribución por activo (mensual + 1 año)
  const maxFinal = Math.max(...cm.patas.map((p) => p.proyeccion1yVista || 0), 1);
  const attrEl = document.getElementById('attribution-list');

  if (!cm.patas.length) {
    attrEl.innerHTML = '';
    return;
  }

  attrEl.innerHTML = cm.patas
    .map((pata, idx) => {
      const c = pata.compra;
      const rmPata = pata.rentaMensualPata;
      const rindeMes =
        state.modoRetiro === 'sostenible'
          ? rmPata?.retiroSostenibleVista || 0
          : rmPata?.retiroNominalVista || 0;
      const cantStr = c.esEntero
        ? c.cantidad.toLocaleString('es-AR')
        : c.decimalesCantidad
          ? c.cantidad.toFixed(c.decimalesCantidad)
          : Math.round(c.cantidad).toLocaleString('es-AR');
      const color = getInstColor(pata.instrument, idx);
      const barWidth = Math.max(3, ((pata.proyeccion1yVista || 0) / maxFinal) * 100);
      const currInput = state.monedaInput === 'USD' ? 'USD' : 'ARS';

      return `
        <div class="attribution-row">
          <div class="attribution-asset">
            <span class="alloc-dot" style="background-color: ${color}"></span>
            <div class="attribution-asset-info">
              <span class="attribution-asset-name">${pata.instrument.nombre} (${pata.pesoPct.toFixed(1)}%)</span>
              <span class="attribution-asset-sub num">
                Hoy: ${fmtMoney(pata.montoAsignadoInput, currInput)} (${cantStr} ${c.unidad})
              </span>
            </div>
          </div>
          <div class="attribution-values num">
            <span class="attribution-final" style="color: var(--accent-primary);">+${fmtMoney(rindeMes, state.vistaResultados)}/mes</span>
            <span class="attribution-gain">
              A 1 año: ${fmtMoney(pata.proyeccion1yVista, state.vistaResultados, true)} (${fmtSignedPct(pata.rendimiento1yPct)})
            </span>
          </div>
          <div class="attribution-bar-track">
            <div class="attribution-bar-fill" style="width: ${barWidth.toFixed(1)}%; background-color: ${color}"></div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderSimulation() {
  const isInputUSD = state.monedaInput === 'USD';
  document.getElementById('prefix-monto').textContent = isInputUSD ? 'US$' : '$';
  document.getElementById('prefix-dca').textContent = isInputUSD ? 'US$' : '$';
  document.getElementById('prefix-gasto').textContent = isInputUSD ? 'US$' : '$';

  const equivEl = document.getElementById('equiv-monto-hint');
  if (isInputUSD) {
    const eqArs = state.montoInput * state.assumptions.dolarMEP;
    equivEl.textContent = `≈ $ ${Math.round(eqArs).toLocaleString('es-AR')} ARS (a MEP)`;
  } else {
    const eqUsd = state.assumptions.dolarMEP > 0 ? state.montoInput / state.assumptions.dolarMEP : 0;
    equivEl.textContent = `≈ US$ ${eqUsd.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MEP`;
  }

  const dcaBadge = document.getElementById('dca-status-badge');
  if (state.aporteMensualInput > 0) {
    dcaBadge.textContent = `+${fmtMoney(state.aporteMensualInput, isInputUSD ? 'USD' : 'ARS')}/mes`;
    dcaBadge.classList.add('is-active');
  } else {
    dcaBadge.textContent = 'Opcional';
    dcaBadge.classList.remove('is-active');
  }

  const infAnual = (Math.pow(1 + state.assumptions.inflacionMensualPct / 100, 12) - 1) * 100;
  document.getElementById('hint-inflacion-anual').textContent = `≈ ${infAnual.toFixed(1)}% anual acumulada`;
  const ccl12m = state.assumptions.dolarCCL * (1 + state.assumptions.variacionAnualCCLPct / 100);
  document.getElementById('hint-ccl-12m').textContent = `CCL a 1 año: $ ${Math.round(ccl12m).toLocaleString('es-AR')}`;
  const mep12m = state.assumptions.dolarMEP * (1 + state.assumptions.variacionAnualMEPPct / 100);
  document.getElementById('hint-mep-12m').textContent = `MEP a 1 año: $ ${Math.round(mep12m).toLocaleString('es-AR')}`;

  syncDynamicRateField();

  const selectedInstrument = state.catalogMap.get(state.selectedInstrumentId);
  const sim = runFullSimulation({
    mode: state.mode,
    instrument: selectedInstrument,
    customAllocations: state.customAllocations,
    catalogMap: state.catalogMap,
    montoInput: state.montoInput,
    monedaInput: state.monedaInput,
    aporteMensualInput: state.aporteMensualInput,
    gastoMensualObjetivoInput: state.gastoMensualObjetivoInput,
    modoRetiro: state.modoRetiro,
    vistaResultados: state.vistaResultados,
    assumptions: state.assumptions
  });

  renderMonthlyCashflowHero(sim);
  updatePortfolioLiveWidgets(sim);

  const titleEl = document.getElementById('active-asset-title');
  const riskPill = document.getElementById('active-risk-pill');
  const purchaseGrid = document.getElementById('purchase-today-grid');
  const alertEl = document.getElementById('cedear-min-alert');

  if (sim.mode === 'custom') {
    const cr = sim.carteraResumen;
    const cm = sim.compraHoyMix;
    titleEl.textContent = `Mi Cartera (${cr.cantidadActivos} ${cr.cantidadActivos === 1 ? 'inversión' : 'inversiones'})`;
    riskPill.className = 'risk-pill mix';
    riskPill.textContent = `Riesgo ${cr.riesgoEtiqueta}`;
    alertEl.hidden = true;

    const comisionLabel = state.assumptions.incluirComisionBroker
      ? `-$ ${Math.round(cm.comisionTotalARS).toLocaleString('es-AR')} ARS`
      : '$ 0 (Sin aplicar)';

    purchaseGrid.innerHTML = `
      <div>
        <div class="kpi-label">Total asignado en cartera hoy</div>
        <div class="kpi-value num">$ ${Math.round(cr.montoTotalAsignadoARS).toLocaleString('es-AR')}</div>
        <div class="kpi-sub num">Comprado en activos: $ ${Math.round(cm.invertidoTotalARS).toLocaleString('es-AR')}</div>
      </div>
      <div>
        <div class="kpi-label">Efectivo remanente (lotes enteros)</div>
        <div class="kpi-value num">$ ${Math.round(cm.sobranteTotalARS).toLocaleString('es-AR')}</div>
        <div class="kpi-sub">${state.assumptions.remunerarSobranteFci && cm.sobranteTotalARS > 1 ? 'Rindiendo en FCI Money Market' : 'Líquido en cuenta en ARS'}</div>
      </div>
      <div>
        <div class="kpi-label">Comisión total estimada</div>
        <div class="kpi-value num">${comisionLabel}</div>
        <div class="kpi-sub">FCI 0% · Mercado ~0,5% + IVA</div>
      </div>
    `;
  } else {
    titleEl.textContent = sim.tituloActivo;
    const riskNames = { bajo: 'Riesgo Bajo', medio: 'Riesgo Medio', alto: 'Riesgo Alto' };
    riskPill.className = `risk-pill ${selectedInstrument.riesgo}`;
    riskPill.textContent = riskNames[selectedInstrument.riesgo] || 'Activo';

    const ch = sim.compraHoy;
    const cantFormatted = ch.esEntero
      ? ch.cantidad.toLocaleString('es-AR')
      : ch.decimalesCantidad
        ? ch.cantidad.toFixed(ch.decimalesCantidad)
        : ch.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 2 });

    const comisionTexto = ch.sinComisionSuscripcion
      ? '$ 0 (Sin comisión en FCI)'
      : state.assumptions.incluirComisionBroker
        ? `-$ ${Math.round(ch.comisionARS).toLocaleString('es-AR')} (${ch.comisionPctEfectiva.toFixed(3)}%)`
        : '$ 0 (Toggle desactivado)';

    const thirdCard = ch.esEntero
      ? `
        <div>
          <div class="kpi-label">Saldo sobrante sin invertir</div>
          <div class="kpi-value num">$ ${Math.round(ch.sobranteARS).toLocaleString('es-AR')}</div>
          <div class="kpi-sub">Efectivo remanente tras compra entera</div>
        </div>
      `
      : `
        <div>
          <div class="kpi-label">Parámetro técnico y liquidez</div>
          <div class="kpi-value num" style="font-size: 0.96rem;">${selectedInstrument.etiquetaMetrica}</div>
          <div class="kpi-sub">${selectedInstrument.liquidez || ''} · ${ch.detalleTecnico}</div>
        </div>
      `;

    purchaseGrid.innerHTML = `
      <div>
        <div class="kpi-label">Comprás hoy con tu monto</div>
        <div class="kpi-value num">${cantFormatted} <span style="font-size: 0.85rem; font-weight: 600;">${ch.unidad}</span></div>
        <div class="kpi-sub num">${ch.precioUnitarioLabel}</div>
      </div>
      ${thirdCard}
      <div>
        <div class="kpi-label">Comisión estimada de bróker</div>
        <div class="kpi-value num" style="font-size: 1rem;">${comisionTexto}</div>
        <div class="kpi-sub num">Neto operado: $ ${Math.round(ch.montoNetoARS).toLocaleString('es-AR')} ARS</div>
      </div>
    `;

    if (ch.alertaMinimo) {
      alertEl.hidden = false;
      document.getElementById('cedear-min-alert-text').textContent = ch.alertaMinimo;
      const rate = selectedInstrument.sinComisionSuscripcion ? 0 : computeBrokerCommissionRate(state.assumptions);
      lastMinUnitaryARS = Math.ceil(ch.minimoUnCedearARS / (1 - rate));
    } else {
      alertEl.hidden = true;
    }
  }

  renderPortfolioXray(sim);

  const captionMap = {
    ARS: 'Expresado en Pesos nominales proyectados (ARS)',
    USD_MEP: `Expresado en Dólares MEP (base hoy $ ${state.assumptions.dolarMEP.toLocaleString('es-AR')})`,
    REAL_ARS: `Ajustado por inflación estimada (${state.assumptions.inflacionMensualPct.toFixed(1)}% mensual · poder de compra de hoy)`
  };
  document.getElementById('projection-view-caption').textContent = captionMap[state.vistaResultados];

  const cardsContainer = document.getElementById('horizon-cards-container');
  cardsContainer.innerHTML = sim.proyecciones
    .map((p, idx) => {
      const esp = p.escenarios.esperado;
      const cons = p.escenarios.conservador;
      const opt = p.escenarios.optimista;
      const isPos = esp.gananciaVista >= 0;
      const gananciaSign = esp.gananciaVista >= 0 ? '+' : '-';
      const gananciaAbs = fmtMoney(Math.abs(esp.gananciaVista), state.vistaResultados);

      return `
        <article class="horizon-card ${idx === 2 ? 'is-highlight' : ''}">
          <div class="horizon-top">
            <span class="horizon-name">${p.etiqueta}</span>
            <span class="gain-pill ${isPos ? 'pos' : 'neg'}">${fmtSignedPct(esp.rendimientoPct)}</span>
          </div>
          <div class="horizon-main-val num">${fmtMoney(esp.capitalFinalVista, state.vistaResultados)}</div>
          <div class="horizon-range num">
            Resultado neto: <strong>${gananciaSign}${gananciaAbs}</strong>
          </div>
          <div class="horizon-range num" style="margin-top: 3px;">
            Rango: ${fmtMoney(cons.capitalFinalVista, state.vistaResultados, true)} a ${fmtMoney(opt.capitalFinalVista, state.vistaResultados, true)}
          </div>
        </article>
      `;
    })
    .join('');

  const tbody = document.getElementById('scenarios-table-body');
  tbody.innerHTML = sim.proyecciones
    .map((p) => {
      const renderCell = (scObj, isExpected = false) => {
        const cls = scObj.rendimientoPct >= 0 ? 'pos' : 'neg';
        return `
          <td class="num ${isExpected ? 'col-expected' : ''}">
            ${fmtMoney(scObj.capitalFinalVista, state.vistaResultados)}
            <span class="cell-pct ${cls}">${fmtSignedPct(scObj.rendimientoPct)} (${scObj.gananciaVista >= 0 ? '+' : '-'}${fmtMoney(Math.abs(scObj.gananciaVista), state.vistaResultados, true)})</span>
          </td>
        `;
      };

      const dcaNote =
        state.aporteMensualInput > 0
          ? `<span style="display:block; font-size:0.68rem; color:var(--text-muted);" class="num">Aportado: ${fmtMoney(p.escenarios.esperado.aportadoVista, state.vistaResultados, true)}</span>`
          : '';

      return `
        <tr>
          <td>
            <strong>${p.etiqueta}</strong>
            ${dcaNote}
          </td>
          ${renderCell(p.escenarios.conservador)}
          ${renderCell(p.escenarios.esperado, true)}
          ${renderCell(p.escenarios.optimista)}
        </tr>
      `;
    })
    .join('');

  renderChart(sim);
}

function renderChart(sim) {
  const canvas = document.getElementById('projection-chart');
  if (!canvas || typeof window.Chart === 'undefined') return;

  const styles = getComputedStyle(document.documentElement);
  const textColor = styles.getPropertyValue('--text-secondary').trim() || '#64748b';
  const gridColor = styles.getPropertyValue('--border-subtle').trim() || 'rgba(148,163,184,0.2)';
  const primaryColor = styles.getPropertyValue('--accent-primary').trim() || '#128765';
  const mepColor = styles.getPropertyValue('--accent-mep').trim() || '#2074b4';
  const mutedColor = styles.getPropertyValue('--text-muted').trim() || '#94a3b8';

  let labels;
  let dsConservador;
  let dsEsperado;
  let dsOptimista;
  let dsAportado;

  if (state.chartType === 'bar') {
    labels = sim.proyecciones.map((p) => p.etiqueta);
    dsConservador = sim.proyecciones.map((p) => p.escenarios.conservador.capitalFinalVista);
    dsEsperado = sim.proyecciones.map((p) => p.escenarios.esperado.capitalFinalVista);
    dsOptimista = sim.proyecciones.map((p) => p.escenarios.optimista.capitalFinalVista);
    dsAportado = sim.proyecciones.map((p) => p.escenarios.esperado.aportadoVista);
  } else {
    labels = sim.serieMensual.labels;
    dsConservador = sim.serieMensual.conservador;
    dsEsperado = sim.serieMensual.esperado;
    dsOptimista = sim.serieMensual.optimista;
    dsAportado = sim.serieMensual.aportado;
  }

  const datasets =
    state.chartType === 'line'
      ? [
          {
            label: 'Optimista',
            data: dsOptimista,
            borderColor: mepColor,
            backgroundColor: 'transparent',
            borderDash: [4, 4],
            borderWidth: 1.8,
            pointRadius: 2.5,
            tension: 0.3
          },
          {
            label: 'Esperado (Base)',
            data: dsEsperado,
            borderColor: primaryColor,
            backgroundColor: state.theme === 'dark' ? 'rgba(38, 194, 142, 0.12)' : 'rgba(18, 135, 101, 0.10)',
            fill: true,
            borderWidth: 2.8,
            pointRadius: 3.5,
            tension: 0.3
          },
          {
            label: 'Conservador',
            data: dsConservador,
            borderColor: '#d9822b',
            backgroundColor: 'transparent',
            borderDash: [3, 3],
            borderWidth: 1.8,
            pointRadius: 2.5,
            tension: 0.3
          },
          {
            label: 'Capital aportado',
            data: dsAportado,
            borderColor: mutedColor,
            backgroundColor: 'transparent',
            borderWidth: 1.3,
            pointRadius: 0,
            tension: 0.1
          }
        ]
      : [
          {
            label: 'Conservador',
            data: dsConservador,
            backgroundColor: 'rgba(217, 130, 43, 0.78)',
            borderRadius: 6
          },
          {
            label: 'Esperado',
            data: dsEsperado,
            backgroundColor: primaryColor,
            borderRadius: 6
          },
          {
            label: 'Optimista',
            data: dsOptimista,
            backgroundColor: mepColor,
            borderRadius: 6
          }
        ];

  if (chartInstance) {
    chartInstance.destroy();
  }

  chartInstance = new window.Chart(canvas, {
    type: state.chartType,
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          align: 'end',
          labels: {
            color: textColor,
            boxWidth: 10,
            boxHeight: 10,
            usePointStyle: true,
            font: { family: "'Plus Jakarta Sans', sans-serif", size: 11, weight: '600' }
          }
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              return ` ${ctx.dataset.label}: ${fmtMoney(ctx.parsed.y, state.vistaResultados)}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: textColor,
            font: { family: "'JetBrains Mono', monospace", size: 11 }
          }
        },
        y: {
          grid: { color: gridColor },
          ticks: {
            color: textColor,
            maxTicksLimit: 5,
            font: { family: "'JetBrains Mono', monospace", size: 11 },
            callback(value) {
              return fmtMoney(value, state.vistaResultados, true);
            }
          }
        }
      }
    }
  });
}

function populateAssumptionsInputs() {
  document.getElementById('sup-dolar-mep').value = state.assumptions.dolarMEP.toFixed(2);
  document.getElementById('sup-dolar-ccl').value = state.assumptions.dolarCCL.toFixed(2);
  document.getElementById('sup-inflacion-mensual').value = state.assumptions.inflacionMensualPct.toFixed(1);
  document.getElementById('sup-var-ccl').value = state.assumptions.variacionAnualCCLPct.toFixed(1);
  document.getElementById('sup-var-mep').value = state.assumptions.variacionAnualMEPPct.toFixed(1);
}

function clearRateOverrides() {
  state.assumptions.tnaOverride = null;
  state.assumptions.tirOverride = null;
  state.assumptions.temOverride = null;
  state.assumptions.retornoUSDOverride = null;
}

async function hydrateMarketQuotes(forceRefresh = false) {
  const refreshBtn = document.getElementById('btn-refresh-quotes');
  refreshBtn.style.opacity = '0.5';
  try {
    const fresh = await loadLiveMarketData({ forceRefresh });
    state.market = fresh;
    state.assumptions.dolarMEP = fresh.fx.dolarMEP;
    state.assumptions.dolarCCL = fresh.fx.dolarCCL;
    rebuildCatalogFromMarket();
    populateAssumptionsInputs();
    renderTopbarStatus();
    renderModeAndSingleSelector();
    if (state.mode === 'custom') renderPortfolioBuilderStructure();
    renderSimulation();
  } finally {
    refreshBtn.style.opacity = '1';
  }
}

function switchMode(nextMode) {
  state.mode = nextMode;
  renderModeAndSingleSelector();
  if (state.mode === 'custom') {
    renderPortfolioBuilderStructure();
  }
  renderSimulation();
}

function bindEvents() {
  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    renderSimulation();
  });

  document.getElementById('btn-refresh-quotes').addEventListener('click', () => {
    hydrateMarketQuotes(true);
  });

  // Monto objetivo superior
  const montoEl = document.getElementById('input-monto');
  montoEl.addEventListener('input', (e) => {
    state.montoInput = parseLocaleNumber(e.target.value);
    renderSimulation();
  });
  montoEl.addEventListener('blur', (e) => {
    e.target.value = formatInputInteger(state.montoInput);
  });

  // Moneda de ingreso (ARS | USD) — convierte presupuesto y cada monto individual de la cartera
  document.querySelectorAll('[data-currency]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextCurr = btn.dataset.currency;
      if (nextCurr === state.monedaInput) return;

      const mep = state.assumptions.dolarMEP || 1661.9;
      if (nextCurr === 'USD') {
        state.montoInput = Math.max(10, Math.round(state.montoInput / mep));
        state.aporteMensualInput =
          state.aporteMensualInput > 0 ? Math.max(5, Math.round(state.aporteMensualInput / mep)) : 0;
        state.gastoMensualObjetivoInput =
          state.gastoMensualObjetivoInput > 0 ? Math.max(10, Math.round(state.gastoMensualObjetivoInput / mep)) : 0;
        state.customAllocations = state.customAllocations.map((a) => ({
          ...a,
          montoInput: a.montoInput > 0 ? Math.max(1, Math.round(a.montoInput / mep)) : 0
        }));
      } else {
        state.montoInput = Math.round((state.montoInput * mep) / 1000) * 1000;
        state.aporteMensualInput =
          state.aporteMensualInput > 0 ? Math.round((state.aporteMensualInput * mep) / 1000) * 1000 : 0;
        state.gastoMensualObjetivoInput =
          state.gastoMensualObjetivoInput > 0
            ? Math.round((state.gastoMensualObjetivoInput * mep) / 1000) * 1000
            : 0;
        state.customAllocations = state.customAllocations.map((a) => ({
          ...a,
          montoInput: Math.round((a.montoInput * mep) / 1000) * 1000
        }));
      }

      state.monedaInput = nextCurr;
      document.querySelectorAll('[data-currency]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.currency === nextCurr)
      );
      montoEl.value = formatInputInteger(state.montoInput);
      document.getElementById('input-dca').value = formatInputInteger(state.aporteMensualInput);
      document.getElementById('input-gasto-mensual').value = formatInputInteger(state.gastoMensualObjetivoInput);
      renderQuickChips();
      if (state.mode === 'custom') renderPortfolioBuilderStructure();
      renderSimulation();
    });
  });

  // Switch criterio de retiro mensual (Toda la ganancia vs Cuidando capital)
  document.querySelectorAll('[data-retiro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.modoRetiro = btn.dataset.retiro;
      renderSimulation();
    });
  });

  // Meta de gastos mensuales
  const gastoEl = document.getElementById('input-gasto-mensual');
  gastoEl.addEventListener('input', (e) => {
    state.gastoMensualObjetivoInput = parseLocaleNumber(e.target.value);
    renderSimulation();
  });
  gastoEl.addEventListener('blur', (e) => {
    e.target.value = formatInputInteger(state.gastoMensualObjetivoInput);
  });

  document.getElementById('quick-expense-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-preset-expense]');
    if (!chip) return;
    state.gastoMensualObjetivoInput = Number(chip.dataset.presetExpense);
    gastoEl.value = formatInputInteger(state.gastoMensualObjetivoInput);
    renderSimulation();
  });

  document.getElementById('btn-apply-needed-capital').addEventListener('click', () => {
    if (!lastCapitalNecesarioInput || lastCapitalNecesarioInput <= 0) return;
    state.montoInput = lastCapitalNecesarioInput;
    montoEl.value = formatInputInteger(lastCapitalNecesarioInput);

    if (state.mode === 'custom' && state.customAllocations.length > 0) {
      const rebal = rebalanceRemainingAmount(
        lastCapitalNecesarioInput,
        state.customAllocations,
        null,
        state.monedaInput
      );
      state.customAllocations = rebal.allocations.map((d) => ({
        instrumentId: d.instrumentId,
        montoInput: d.montoInput
      }));
      renderPortfolioBuilderStructure();
    }
    renderSimulation();
  });

  document.getElementById('quick-amount-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-preset-amount]');
    if (!chip) return;
    const prevTarget = state.montoInput;
    const nextTarget = Number(chip.dataset.presetAmount);
    state.montoInput = nextTarget;
    montoEl.value = formatInputInteger(nextTarget);

    // Si estaba balanceado en modo cartera, escala suavemente los montos al nuevo chip elegido
    if (state.mode === 'custom' && state.customAllocations.length > 0) {
      const sumCurr = state.customAllocations.reduce((s, a) => s + a.montoInput, 0);
      if (Math.abs(sumCurr - prevTarget) <= (state.monedaInput === 'USD' ? 2 : 1000)) {
        const rebal = rebalanceRemainingAmount(nextTarget, state.customAllocations, null, state.monedaInput);
        state.customAllocations = rebal.allocations.map((x) => ({
          instrumentId: x.instrumentId,
          montoInput: x.montoInput
        }));
        renderPortfolioBuilderStructure();
      }
    }
    renderSimulation();
  });

  document.getElementById('quick-dca-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-preset-dca]');
    if (!chip) return;
    state.aporteMensualInput = Number(chip.dataset.presetDca);
    document.getElementById('input-dca').value = formatInputInteger(state.aporteMensualInput);
    renderSimulation();
  });

  // Colapsable DCA
  const btnDca = document.getElementById('btn-toggle-dca');
  const bodyDca = document.getElementById('dca-panel-body');
  btnDca.addEventListener('click', () => {
    state.dcaAbierto = !state.dcaAbierto;
    bodyDca.hidden = !state.dcaAbierto;
    btnDca.setAttribute('aria-expanded', String(state.dcaAbierto));
  });

  const dcaInput = document.getElementById('input-dca');
  dcaInput.addEventListener('input', (e) => {
    state.aporteMensualInput = parseLocaleNumber(e.target.value);
    renderSimulation();
  });
  dcaInput.addEventListener('blur', (e) => {
    e.target.value = formatInputInteger(state.aporteMensualInput);
  });
  document.getElementById('btn-clear-dca').addEventListener('click', () => {
    state.aporteMensualInput = 0;
    dcaInput.value = '0';
    renderSimulation();
  });

  // Switch de visualización
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.vistaResultados = btn.dataset.view;
      document.querySelectorAll('[data-view]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.view === state.vistaResultados)
      );
      renderSimulation();
    });
  });

  // Selector principal de modo (1 Instrumento vs Distribuir en Varios)
  document.querySelectorAll('[data-mode-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchMode(btn.dataset.modeSwitch);
    });
  });

  // Botón rápido "Armar Mix Automático" abre el constructor con la plantilla equilibrada lista para personalizar
  document.getElementById('btn-quick-auto-mix').addEventListener('click', () => {
    state.mode = 'custom';
    renderModeAndSingleSelector();
    applyTemplate(state.activeTemplateId || 'equilibrado');
  });

  // Tabs de Riesgo (modo 1 instrumento)
  document.querySelectorAll('.risk-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.activeRiskTab = tab.dataset.risk;
      const firstInGroup = state.catalog.find((i) => i.riesgo === state.activeRiskTab);
      if (firstInGroup) {
        state.selectedInstrumentId = firstInGroup.id;
        clearRateOverrides();
      }
      renderModeAndSingleSelector();
      renderSimulation();
    });
  });

  document.getElementById('instruments-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-inst-id]');
    if (!btn) return;
    state.selectedInstrumentId = btn.dataset.instId;
    clearRateOverrides();
    renderModeAndSingleSelector();
    renderSimulation();
  });

  // Eventos del Constructor Multi-Inversión (Plantillas, Acciones de Presupuesto, Inputs, Sliders, Quitar y Agregar)
  document.getElementById('portfolio-presets-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-template-id]');
    if (!btn) return;
    applyTemplate(btn.dataset.templateId);
  });

  document.getElementById('budget-actions-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-budget-action]');
    if (!btn) return;
    const action = btn.dataset.budgetAction;
    state.activeTemplateId = null;
    renderTemplateBar();

    if (action === 'sync-top') {
      const sum = state.customAllocations.reduce((acc, a) => acc + a.montoInput, 0);
      state.montoInput = sum;
      montoEl.value = formatInputInteger(sum);
      renderPortfolioBuilderStructure();
      renderSimulation();
      return;
    }

    if (action === 'equal-split' && state.customAllocations.length > 0) {
      const equalItems = state.customAllocations.map((a) => ({
        instrumentId: a.instrumentId,
        peso: 1 / state.customAllocations.length
      }));
      const dist = distributeBudgetFromWeights(state.montoInput, equalItems, state.monedaInput);
      state.customAllocations = dist.map((d) => ({ instrumentId: d.instrumentId, montoInput: d.montoInput }));
      renderPortfolioBuilderStructure();
      renderSimulation();
      return;
    }

    if (action === 'scale-to-target' && state.customAllocations.length > 0) {
      const rebal = rebalanceRemainingAmount(state.montoInput, state.customAllocations, null, state.monedaInput);
      state.customAllocations = rebal.allocations.map((d) => ({
        instrumentId: d.instrumentId,
        montoInput: d.montoInput
      }));
      renderPortfolioBuilderStructure();
      renderSimulation();
      return;
    }

    if (action === 'rest-to-fci') {
      const rebal = rebalanceRemainingAmount(state.montoInput, state.customAllocations, 'FCI_MM', state.monedaInput);
      state.customAllocations = rebal.allocations.map((d) => ({
        instrumentId: d.instrumentId,
        montoInput: d.montoInput
      }));
      renderPortfolioBuilderStructure();
      renderSimulation();
    }
  });

  const allocListEl = document.getElementById('alloc-list');

  allocListEl.addEventListener('input', (e) => {
    const amountInp = e.target.closest('[data-amount-for]');
    if (amountInp) {
      const id = amountInp.dataset.amountFor;
      const val = parseLocaleNumber(amountInp.value);
      const item = state.customAllocations.find((a) => a.instrumentId === id);
      if (item) {
        item.montoInput = val;
        state.activeTemplateId = null;
        renderTemplateBar();
        renderSimulation();
      }
      return;
    }

    const sliderInp = e.target.closest('[data-slider-for]');
    if (sliderInp) {
      const id = sliderInp.dataset.sliderFor;
      const val = Number(sliderInp.value) || 0;
      const item = state.customAllocations.find((a) => a.instrumentId === id);
      if (item) {
        item.montoInput = val;
        state.activeTemplateId = null;
        renderTemplateBar();
        renderSimulation();
      }
    }
  });

  allocListEl.addEventListener(
    'blur',
    (e) => {
      const amountInp = e.target.closest('[data-amount-for]');
      if (!amountInp) return;
      const id = amountInp.dataset.amountFor;
      const item = state.customAllocations.find((a) => a.instrumentId === id);
      if (item) {
        amountInp.value = formatInputInteger(item.montoInput);
      }
    },
    true
  );

  allocListEl.addEventListener('click', (e) => {
    const rmBtn = e.target.closest('[data-remove-inst]');
    if (!rmBtn) return;
    const id = rmBtn.dataset.removeInst;
    state.customAllocations = state.customAllocations.filter((a) => a.instrumentId !== id);
    state.activeTemplateId = null;
    renderTemplateBar();
    renderPortfolioBuilderStructure();
    renderSimulation();
  });

  // Selector "+ Sumar otra inversión"
  document.getElementById('btn-toggle-asset-picker').addEventListener('click', () => {
    state.pickerOpen = !state.pickerOpen;
    renderAssetPicker();
  });

  document.getElementById('picker-filter-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-picker-risk]');
    if (!btn) return;
    state.pickerRiskFilter = btn.dataset.pickerRisk;
    renderAssetPicker();
  });

  document.getElementById('picker-chips-container').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-add-inst]');
    if (!chip || chip.disabled) return;
    const instId = chip.dataset.addInst;
    if (state.customAllocations.some((a) => a.instrumentId === instId)) return;

    const currentSum = state.customAllocations.reduce((acc, a) => acc + a.montoInput, 0);
    const remaining = state.montoInput - currentSum;
    const defaultSuggested =
      remaining > 0
        ? remaining
        : state.monedaInput === 'USD'
          ? 200
          : 200_000;

    state.customAllocations.push({
      instrumentId: instId,
      montoInput: defaultSuggested
    });
    state.activeTemplateId = null;
    renderTemplateBar();
    renderPortfolioBuilderStructure();
    renderSimulation();
  });

  // Comisiones y Barrido de sobrante FCI
  document.getElementById('chk-broker-fee').addEventListener('change', (e) => {
    state.assumptions.incluirComisionBroker = e.target.checked;
    renderSimulation();
  });

  document.getElementById('chk-sweep-fci').addEventListener('change', (e) => {
    state.assumptions.remunerarSobranteFci = e.target.checked;
    renderSimulation();
  });

  document.getElementById('btn-adjust-min-cedear').addEventListener('click', () => {
    if (lastMinUnitaryARS <= 0) return;
    if (state.monedaInput === 'USD') {
      state.montoInput = Math.ceil(lastMinUnitaryARS / state.assumptions.dolarMEP);
    } else {
      state.montoInput = lastMinUnitaryARS;
    }
    montoEl.value = formatInputInteger(state.montoInput);
    renderSimulation();
  });

  // Tipo de gráfico
  document.querySelectorAll('[data-chart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.chartType = btn.dataset.chart;
      document.querySelectorAll('[data-chart]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.chart === state.chartType)
      );
      renderSimulation();
    });
  });

  // Acordeón de supuestos
  document.getElementById('sup-dolar-mep').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (v > 0) {
      state.assumptions.dolarMEP = v;
      renderTopbarStatus();
      renderSimulation();
    }
  });

  document.getElementById('sup-dolar-ccl').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (v > 0) {
      state.assumptions.dolarCCL = v;
      renderTopbarStatus();
      renderSimulation();
    }
  });

  document.getElementById('sup-inflacion-mensual').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v) && v >= 0) {
      state.assumptions.inflacionMensualPct = v;
      renderSimulation();
    }
  });

  document.getElementById('sup-var-ccl').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.assumptions.variacionAnualCCLPct = v;
      renderSimulation();
    }
  });

  document.getElementById('sup-var-mep').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.assumptions.variacionAnualMEPPct = v;
      renderSimulation();
    }
  });

  document.getElementById('sup-asset-rate').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (!Number.isFinite(v) || state.mode === 'custom') return;
    const inst = state.catalogMap.get(state.selectedInstrumentId);
    if (!inst) return;

    if (inst.familia === 'lecap') state.assumptions.temOverride = v;
    else if (inst.familia === 'fci_caucion') state.assumptions.tnaOverride = v;
    else if (inst.familia === 'usd_tir') state.assumptions.tirOverride = v;
    else state.assumptions.retornoUSDOverride = v;

    renderSimulation();
  });

  document.getElementById('btn-reset-assumptions').addEventListener('click', () => {
    state.assumptions.dolarMEP = state.market.fx.dolarMEP;
    state.assumptions.dolarCCL = state.market.fx.dolarCCL;
    state.assumptions.inflacionMensualPct = state.market.macroDefaults.inflacionMensualPct;
    state.assumptions.variacionAnualCCLPct = state.market.macroDefaults.variacionAnualCCLPct;
    state.assumptions.variacionAnualMEPPct = state.market.macroDefaults.variacionAnualMEPPct;
    clearRateOverrides();
    populateAssumptionsInputs();
    renderTopbarStatus();
    renderSimulation();
  });
}

function bootstrap() {
  initTheme();
  rebuildCatalogFromMarket();
  renderQuickChips();
  populateAssumptionsInputs();
  renderTopbarStatus();
  renderModeAndSingleSelector();
  if (state.mode === 'custom') {
    renderPortfolioBuilderStructure();
  }
  bindEvents();

  if (typeof window.Chart !== 'undefined') {
    renderSimulation();
  } else {
    window.addEventListener('load', () => renderSimulation(), { once: true });
    renderSimulation();
  }

  hydrateMarketQuotes(false);
}

bootstrap();
