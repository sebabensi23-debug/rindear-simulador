import { FALLBACK_MARKET } from '../data/instruments.js';

export const MARKET_CACHE_KEY = 'rindear_market_cache_v1';
export const MARKET_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutos

const ENDPOINTS = {
  dolares: 'https://dolarapi.com/v1/dolares',
  cedears: 'https://data912.com/live/arg_cedears',
  notes: 'https://data912.com/live/arg_notes',
  bonds: 'https://data912.com/live/arg_bonds',
  corp: 'https://data912.com/live/arg_corp',
  stocks: 'https://data912.com/live/arg_stocks',
  btcUsd: 'https://criptoya.com/api/btc/usd'
};

function hasLocalStorage() {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

function readMarketCache() {
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(MARKET_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.timestamp !== 'number' ||
      !parsed.state?.fx?.dolarMEP ||
      !parsed.state?.fx?.dolarCCL
    ) {
      return null;
    }
    if (Date.now() - parsed.timestamp > MARKET_CACHE_TTL_MS) {
      return null;
    }
    const cachedState = structuredClone(parsed.state);
    cachedState.status = {
      ...cachedState.status,
      cargando: false,
      desdeCache: true
    };
    return cachedState;
  } catch {
    return null;
  }
}

function writeMarketCache(state) {
  if (!hasLocalStorage() || !state?.status?.enVivo) return;
  try {
    localStorage.setItem(
      MARKET_CACHE_KEY,
      JSON.stringify({
        timestamp: Date.now(),
        state
      })
    );
  } catch {
    // Ignora cuotas excedidas o modos de navegación restringidos
  }
}

function parsePctChange(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const val = Number(raw);
  return Number.isFinite(val) ? Number(val.toFixed(2)) : null;
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} en ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function computeMedian(values) {
  const valid = values.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 !== 0 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

export function cloneInitialMarketState() {
  const raw = structuredClone(FALLBACK_MARKET);
  return {
    ...raw,
    status: {
      enVivo: false,
      cargando: true,
      desdeCache: false,
      dolarLive: false,
      bymaLive: false,
      criptoLive: false,
      ultimaActualizacion: raw.fx.fechaActualizacion,
      fuenteResumen: 'Datos iniciales de respaldo'
    }
  };
}

export async function fetchDolarRealtime() {
  const list = await fetchJsonWithTimeout(ENDPOINTS.dolares, 4500);
  if (!Array.isArray(list)) throw new Error('Formato inesperado de DolarAPI');

  const byCasa = Object.fromEntries(list.map((item) => [item.casa, item]));
  const mep = Number(byCasa.bolsa?.venta || byCasa.bolsa?.compra);
  const ccl = Number(byCasa.contadoconliqui?.venta || byCasa.contadoconliqui?.compra);

  if (!Number.isFinite(mep) || mep <= 0 || !Number.isFinite(ccl) || ccl <= 0) {
    throw new Error('Cotizaciones MEP/CCL inválidas');
  }

  return {
    dolarMEP: mep,
    dolarCCL: ccl,
    dolarOficial: Number(byCasa.oficial?.venta) || FALLBACK_MARKET.fx.dolarOficial,
    dolarBlue: Number(byCasa.blue?.venta) || FALLBACK_MARKET.fx.dolarBlue,
    dolarCripto: Number(byCasa.cripto?.venta) || FALLBACK_MARKET.fx.dolarCripto,
    fechaActualizacion:
      byCasa.bolsa?.fechaActualizacion ||
      byCasa.contadoconliqui?.fechaActualizacion ||
      new Date().toISOString(),
    fuente: 'DolarAPI en vivo'
  };
}

export async function fetchCryptoRealtime() {
  const payload = await fetchJsonWithTimeout(ENDPOINTS.btcUsd, 4500);
  if (!payload || typeof payload !== 'object') throw new Error('Respuesta CriptoYa inválida');

  const preferredExchanges = ['letsbit', 'ripio', 'decrypto', 'satoshitango', 'buenbit', 'fiwind', 'lemoncash'];
  const asks = [];

  for (const key of preferredExchanges) {
    const quote = payload[key];
    const price = Number(quote?.totalAsk || quote?.ask);
    if (Number.isFinite(price) && price > 10000 && price < 500000) {
      asks.push(price);
    }
  }

  if (!asks.length) {
    for (const val of Object.values(payload)) {
      const price = Number(val?.ask);
      if (Number.isFinite(price) && price > 10000 && price < 500000) {
        asks.push(price);
      }
    }
  }

  const medianBtc = computeMedian(asks);
  if (!medianBtc) throw new Error('Sin cotizaciones BTC válidas');
  return Number(medianBtc.toFixed(2));
}

export async function fetchBymaRealtime(dolarCCL, dolarMEP) {
  const [cedearsRes, notesRes, bondsRes, stocksRes, corpRes] = await Promise.allSettled([
    fetchJsonWithTimeout(ENDPOINTS.cedears, 5000),
    fetchJsonWithTimeout(ENDPOINTS.notes, 5000),
    fetchJsonWithTimeout(ENDPOINTS.bonds, 5000),
    fetchJsonWithTimeout(ENDPOINTS.stocks, 5000),
    fetchJsonWithTimeout(ENDPOINTS.corp, 5000)
  ]);

  const updates = {
    cedears: {},
    lecapPrecio: null,
    lecapSymbol: null,
    lecapCambioDiarioPct: null,
    onCorpPrecioUSD100: null,
    onCorpSymbol: null,
    onCorpCambioDiarioPct: null,
    al30PrecioUSD100: null,
    al30CambioDiarioPct: null,
    ggalPrecioARS: null,
    ggalCambioDiarioPct: null,
    anySuccess: false
  };

  if (cedearsRes.status === 'fulfilled' && Array.isArray(cedearsRes.value)) {
    const map = new Map(cedearsRes.value.map((item) => [item.symbol, item]));
    for (const [ticker, base] of Object.entries(FALLBACK_MARKET.cedears)) {
      const item = map.get(ticker);
      const pxArs = Number(item?.px_ask > 0 ? item.px_ask : item?.c);
      if (Number.isFinite(pxArs) && pxArs > 100) {
        // Se despeja precioUSD subyacente consistente con el ratio oficial para que
        // (precioUSD / ratio) * dolarCCL coincida exactamente con la pizarra BYMA actual
        const impliedUsd = Number(((pxArs / dolarCCL) * base.ratio).toFixed(2));
        updates.cedears[ticker] = {
          ...base,
          precioUSD: impliedUsd,
          precioARSFallback: pxArs,
          cambioDiarioPct: parsePctChange(item?.pct_change)
        };
        updates.anySuccess = true;
      }
    }
  }

  if (notesRes.status === 'fulfilled' && Array.isArray(notesRes.value)) {
    const map = new Map(notesRes.value.map((item) => [item.symbol, item]));
    const candidates = ['S31E7', 'S29E7', 'S26F7'];
    for (const sym of candidates) {
      const note = map.get(sym);
      const px = Number(note?.px_ask > 0 ? note.px_ask : note?.c);
      if (Number.isFinite(px) && px > 80 && px < 250) {
        updates.lecapPrecio = Number(px.toFixed(2));
        updates.lecapSymbol = sym;
        updates.lecapCambioDiarioPct = parsePctChange(note?.pct_change);
        updates.anySuccess = true;
        break;
      }
    }
  }

  if (bondsRes.status === 'fulfilled' && Array.isArray(bondsRes.value)) {
    const map = new Map(bondsRes.value.map((item) => [item.symbol, item]));
    const al30d = map.get('AL30D');
    const al30Ars = map.get('AL30');
    const pxUsd = Number(al30d?.px_ask > 0 ? al30d.px_ask : al30d?.c);
    const pxArs = Number(al30Ars?.px_ask > 0 ? al30Ars.px_ask : al30Ars?.c);
    if (Number.isFinite(pxUsd) && pxUsd > 20 && pxUsd < 110) {
      updates.al30PrecioUSD100 = Number(pxUsd.toFixed(2));
      updates.al30CambioDiarioPct = parsePctChange(al30d?.pct_change);
      updates.anySuccess = true;
    } else if (Number.isFinite(pxArs) && pxArs > 10000) {
      updates.al30PrecioUSD100 = Number((pxArs / dolarMEP).toFixed(2));
      updates.al30CambioDiarioPct = parsePctChange(al30Ars?.pct_change);
      updates.anySuccess = true;
    }
  }

  if (corpRes.status === 'fulfilled' && Array.isArray(corpRes.value)) {
    const map = new Map(corpRes.value.map((item) => [item.symbol, item]));
    // Prioriza ONs corporativas AAA líquidas en BYMA (especie D en USD MEP o especie O en ARS convertida por MEP)
    const corpCandidates = [
      'YCA6D',
      'YCA6O',
      'YMCHD',
      'YMCHO',
      'YM34D',
      'YMCXD',
      'PN35D',
      'TLCPD',
      'YM34O',
      'YMCXO'
    ];
    for (const sym of corpCandidates) {
      const corp = map.get(sym);
      const rawPx = Number(corp?.px_ask > 0 ? corp.px_ask : corp?.c);
      if (!Number.isFinite(rawPx) || rawPx <= 0) continue;

      let usd100 = null;
      if (rawPx >= 70 && rawPx <= 135) {
        usd100 = rawPx;
      } else if (sym.endsWith('O') && rawPx > 50000 && Number.isFinite(dolarMEP) && dolarMEP > 0) {
        const implied = rawPx / dolarMEP;
        if (implied >= 70 && implied <= 135) {
          usd100 = implied;
        }
      }

      if (usd100 !== null) {
        updates.onCorpPrecioUSD100 = Number(usd100.toFixed(2));
        updates.onCorpSymbol = sym;
        updates.onCorpCambioDiarioPct = parsePctChange(corp?.pct_change);
        updates.anySuccess = true;
        break;
      }
    }
  }

  if (stocksRes.status === 'fulfilled' && Array.isArray(stocksRes.value)) {
    const map = new Map(stocksRes.value.map((item) => [item.symbol, item]));
    const ggal = map.get('GGAL');
    const px = Number(ggal?.px_ask > 0 ? ggal.px_ask : ggal?.c);
    if (Number.isFinite(px) && px > 100) {
      updates.ggalPrecioARS = Number(px.toFixed(2));
      updates.ggalCambioDiarioPct = parsePctChange(ggal?.pct_change);
      updates.anySuccess = true;
    }
  }

  return updates;
}

export async function loadLiveMarketData({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readMarketCache();
    if (cached) {
      return cached;
    }
  }

  const state = cloneInitialMarketState();

  const [dolarRes, btcRes] = await Promise.allSettled([
    fetchDolarRealtime(),
    fetchCryptoRealtime()
  ]);

  if (dolarRes.status === 'fulfilled') {
    state.fx = dolarRes.value;
    state.status.dolarLive = true;
    state.status.ultimaActualizacion = dolarRes.value.fechaActualizacion;
  }

  if (btcRes.status === 'fulfilled') {
    state.activosLocales.CRIPTO_BTC.precioUSD = btcRes.value;
    state.status.criptoLive = true;
  }

  try {
    const byma = await fetchBymaRealtime(state.fx.dolarCCL, state.fx.dolarMEP);
    if (byma.anySuccess) {
      state.status.bymaLive = true;
      state.cedears = {
        ...state.cedears,
        ...byma.cedears
      };
      if (byma.lecapPrecio) {
        const ratioPago = state.activosLocales.LECAP_S31E7.pagoFinal / state.activosLocales.LECAP_S31E7.precioActual;
        state.activosLocales.LECAP_S31E7.precioActual = byma.lecapPrecio;
        state.activosLocales.LECAP_S31E7.pagoFinal = Number((byma.lecapPrecio * Math.max(1.042, ratioPago)).toFixed(2));
        state.activosLocales.LECAP_S31E7.symbolBYMA = byma.lecapSymbol;
        state.activosLocales.LECAP_S31E7.cambioDiarioPct = byma.lecapCambioDiarioPct;
      }
      if (byma.onCorpPrecioUSD100) {
        state.activosLocales.ON_CORP.precioUSD100 = byma.onCorpPrecioUSD100;
        state.activosLocales.ON_CORP.symbolBYMA = byma.onCorpSymbol;
        state.activosLocales.ON_CORP.cambioDiarioPct = byma.onCorpCambioDiarioPct;
      }
      if (byma.al30PrecioUSD100) {
        state.activosLocales.BONO_AL30.precioUSD100 = byma.al30PrecioUSD100;
        state.activosLocales.BONO_AL30.cambioDiarioPct = byma.al30CambioDiarioPct;
      }
      if (byma.ggalPrecioARS) {
        state.activosLocales.ACCION_GGAL.precioARS = byma.ggalPrecioARS;
        state.activosLocales.ACCION_GGAL.cambioDiarioPct = byma.ggalCambioDiarioPct;
      }
    }
  } catch {
    // Mantiene respaldo local sin interrumpir la experiencia
  }

  const fuentesActivas = [];
  if (state.status.dolarLive) fuentesActivas.push('DolarAPI');
  if (state.status.bymaLive) fuentesActivas.push('BYMA');
  if (state.status.criptoLive) fuentesActivas.push('CriptoYa');

  state.status.cargando = false;
  state.status.desdeCache = false;
  state.status.enVivo = fuentesActivas.length > 0;
  state.status.fuenteResumen = fuentesActivas.length
    ? `En vivo (${fuentesActivas.join(' · ')})`
    : 'Modo offline (datos de respaldo)';

  if (state.status.enVivo) {
    writeMarketCache(state);
  }

  return state;
}
