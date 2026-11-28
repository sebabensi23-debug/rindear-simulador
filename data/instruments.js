import fallbackData from './marketFallback.js';

export const CEDEARS_DICTIONARY = fallbackData.cedears;
export const FALLBACK_MARKET = fallbackData;

export const RISK_GROUPS = [
  {
    id: 'bajo',
    nombre: 'Riesgo Bajo',
    subtitulo: 'Conservador · Liquidez y tasa fija',
    badge: 'Conservador'
  },
  {
    id: 'medio',
    nombre: 'Riesgo Medio',
    subtitulo: 'Moderado · Renta dólar y S&P 500',
    badge: 'Moderado'
  },
  {
    id: 'alto',
    nombre: 'Riesgo Alto',
    subtitulo: 'Agresivo · Tech, Merval y Cripto',
    badge: 'Agresivo'
  }
];

const INSTRUMENT_COLORS = {
  LECAP_S31E7: '#0d9488',
  FCI_MM: '#10b981',
  CAUCION: '#0284c7',
  CEDEAR_SPY: '#2563eb',
  CEDEAR_KO: '#dc2626',
  ON_CORP: '#0f766e',
  BONO_AL30: '#4f46e5',
  CEDEAR_QQQ: '#7c3aed',
  CEDEAR_AAPL: '#475569',
  CEDEAR_MSFT: '#0369a1',
  CEDEAR_NVDA: '#65a30d',
  CEDEAR_MELI: '#eab308',
  ACCION_GGAL: '#ea580c',
  CRIPTO_BTC: '#f59e0b',
  CEDEAR_TSLA: '#e11d48'
};

function normalizeCambioDiario(val) {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

export function buildInstrumentsCatalog(marketState) {
  const fx = marketState?.fx || fallbackData.fx;
  const cedears = marketState?.cedears || fallbackData.cedears;
  const locales = marketState?.activosLocales || fallbackData.activosLocales;

  const makeCedearInstrument = (ticker, riesgo, destacado = true) => {
    const c = cedears[ticker];
    const id = `CEDEAR_${ticker}`;
    return {
      id,
      codigo: ticker,
      nombre: `CEDEAR ${ticker}`,
      descripcionCorta: c.nombre,
      riesgo,
      familia: 'cedear',
      monedaOrigen: 'ARS / CCL',
      destacado,
      sinComisionSuscripcion: false,
      colorHex: INSTRUMENT_COLORS[id] || '#2563eb',
      liquidez: '24 hs (T+1)',
      cambioDiarioPct: normalizeCambioDiario(c.cambioDiarioPct),
      params: {
        ticker: c.ticker,
        ratio: c.ratio,
        precioUSD: c.precioUSD,
        retornoAnualUSD: c.retornoEsperadoUSD,
        volatilidadAnual: c.volatilidadAnual
      },
      etiquetaMetrica: `${(c.retornoEsperadoUSD * 100).toFixed(0)}% USD est. · Ratio ${c.ratio}:1`
    };
  };

  const lecap = locales.LECAP_S31E7;
  const temLecap = Math.pow(lecap.pagoFinal / lecap.precioActual, 30 / lecap.diasAlVencimiento) - 1;

  return [
    // RIESGO BAJO
    {
      id: 'LECAP_S31E7',
      codigo: lecap.displayTicker || 'S31E7',
      nombre: 'Lecap Corta (S31E7)',
      descripcionCorta: `Letra Capitalizable · Vence en ${lecap.diasAlVencimiento}d`,
      riesgo: 'bajo',
      familia: 'lecap',
      monedaOrigen: 'ARS',
      destacado: true,
      sinComisionSuscripcion: false,
      colorHex: INSTRUMENT_COLORS.LECAP_S31E7,
      liquidez: '24 hs (T+1)',
      cambioDiarioPct: normalizeCambioDiario(lecap.cambioDiarioPct),
      params: {
        precioActual: lecap.precioActual,
        pagoFinal: lecap.pagoFinal,
        diasAlVencimiento: lecap.diasAlVencimiento,
        symbolBYMA: lecap.symbolBYMA
      },
      etiquetaMetrica: `TEM ${(temLecap * 100).toFixed(2)}% · ARS Fija`
    },
    {
      id: 'FCI_MM',
      codigo: 'FCI MM',
      nombre: 'FCI Money Market',
      descripcionCorta: 'Billetera Remunerada · Liquidez 24/7',
      riesgo: 'bajo',
      familia: 'fci_caucion',
      subtipo: 'fci',
      monedaOrigen: 'ARS',
      destacado: true,
      sinComisionSuscripcion: true,
      colorHex: INSTRUMENT_COLORS.FCI_MM,
      liquidez: 'Inmediata (T+0)',
      cambioDiarioPct: normalizeCambioDiario(locales.FCI_MM.cambioDiarioPct),
      params: {
        tna: locales.FCI_MM.tna,
        precioCuotaparte: locales.FCI_MM.precioCuotaparte,
        spreadEscenarioTNA: 0.025
      },
      etiquetaMetrica: `TNA ${(locales.FCI_MM.tna * 100).toFixed(1)}% · Sin comisión`
    },
    {
      id: 'CAUCION',
      codigo: 'CAUCIÓN',
      nombre: 'Caución Bursátil',
      descripcionCorta: 'Plazo fijo bursátil garantizado BYMA',
      riesgo: 'bajo',
      familia: 'fci_caucion',
      subtipo: 'caucion',
      monedaOrigen: 'ARS',
      destacado: true,
      sinComisionSuscripcion: false,
      colorHex: INSTRUMENT_COLORS.CAUCION,
      liquidez: '24 hs (T+1)',
      cambioDiarioPct: normalizeCambioDiario(locales.CAUCION.cambioDiarioPct),
      params: {
        tna: locales.CAUCION.tna,
        spreadEscenarioTNA: 0.02
      },
      etiquetaMetrica: `TNA ${(locales.CAUCION.tna * 100).toFixed(1)}% · Garantizada`
    },

    // RIESGO MEDIO
    makeCedearInstrument('SPY', 'medio', true),
    makeCedearInstrument('KO', 'medio', true),
    {
      id: 'ON_CORP',
      codigo: 'ON USD',
      nombre: 'Obligación Negociable',
      descripcionCorta: 'Deuda corporativa AAA (ej. YPF / Pampa)',
      riesgo: 'medio',
      familia: 'usd_tir',
      subtipo: 'on',
      monedaOrigen: 'USD MEP',
      destacado: true,
      sinComisionSuscripcion: false,
      colorHex: INSTRUMENT_COLORS.ON_CORP,
      liquidez: '24 hs (T+1)',
      cambioDiarioPct: normalizeCambioDiario(locales.ON_CORP.cambioDiarioPct),
      params: {
        tir: locales.ON_CORP.tir,
        precioUSD100: locales.ON_CORP.precioUSD100,
        symbolBYMA: locales.ON_CORP.symbolBYMA,
        spreadConservador: -0.015,
        spreadOptimista: 0.02
      },
      etiquetaMetrica: `TIR ~${(locales.ON_CORP.tir * 100).toFixed(1)}% USD anual`
    },
    {
      id: 'BONO_AL30',
      codigo: 'AL30',
      nombre: 'Bono Soberano AL30',
      descripcionCorta: 'Bonar 2030 Step-Up · Paridad USD',
      riesgo: 'medio',
      familia: 'usd_tir',
      subtipo: 'bono',
      monedaOrigen: 'USD MEP',
      destacado: true,
      sinComisionSuscripcion: false,
      colorHex: INSTRUMENT_COLORS.BONO_AL30,
      liquidez: '24 hs (T+1)',
      cambioDiarioPct: normalizeCambioDiario(locales.BONO_AL30.cambioDiarioPct),
      params: {
        tir: locales.BONO_AL30.tir,
        precioUSD100: locales.BONO_AL30.precioUSD100,
        symbolBYMA: locales.BONO_AL30.symbolBYMA,
        spreadConservador: -0.14,
        spreadOptimista: 0.10
      },
      etiquetaMetrica: `TIR ${(locales.BONO_AL30.tir * 100).toFixed(1)}% USD · US$${locales.BONO_AL30.precioUSD100.toFixed(1)}`
    },
    makeCedearInstrument('QQQ', 'medio', false),
    makeCedearInstrument('AAPL', 'medio', false),
    makeCedearInstrument('MSFT', 'medio', false),

    // RIESGO ALTO
    makeCedearInstrument('NVDA', 'alto', true),
    makeCedearInstrument('MELI', 'alto', true),
    {
      id: 'ACCION_GGAL',
      codigo: 'GGAL',
      nombre: 'Acciones Merval (GGAL)',
      descripcionCorta: 'Grupo Financiero Galicia · BYMA',
      riesgo: 'alto',
      familia: 'merval',
      monedaOrigen: 'ARS',
      destacado: true,
      sinComisionSuscripcion: false,
      colorHex: INSTRUMENT_COLORS.ACCION_GGAL,
      liquidez: '24 hs (T+1)',
      cambioDiarioPct: normalizeCambioDiario(locales.ACCION_GGAL.cambioDiarioPct),
      params: {
        precioARS: locales.ACCION_GGAL.precioARS,
        retornoAnualUSD: locales.ACCION_GGAL.retornoEsperadoUSD,
        volatilidadAnual: locales.ACCION_GGAL.volatilidadAnual,
        dolarCCLBase: fx.dolarCCL
      },
      etiquetaMetrica: `${(locales.ACCION_GGAL.retornoEsperadoUSD * 100).toFixed(0)}% USD est. · ±${(locales.ACCION_GGAL.volatilidadAnual * 100).toFixed(0)}% vol`
    },
    {
      id: 'CRIPTO_BTC',
      codigo: 'BTC',
      nombre: 'Bitcoin (BTC)',
      descripcionCorta: 'Compra fraccionada 24/7 en USD/ARS',
      riesgo: 'alto',
      familia: 'cripto',
      monedaOrigen: 'USD',
      destacado: true,
      sinComisionSuscripcion: false,
      colorHex: INSTRUMENT_COLORS.CRIPTO_BTC,
      liquidez: 'Inmediata (T+0)',
      cambioDiarioPct: normalizeCambioDiario(locales.CRIPTO_BTC.cambioDiarioPct),
      params: {
        precioUSD: locales.CRIPTO_BTC.precioUSD,
        retornoAnualUSD: locales.CRIPTO_BTC.retornoEsperadoUSD,
        volatilidadAnual: locales.CRIPTO_BTC.volatilidadAnual
      },
      etiquetaMetrica: `US$ ${Math.round(locales.CRIPTO_BTC.precioUSD).toLocaleString('es-AR')} · ±50% vol`
    },
    makeCedearInstrument('TSLA', 'alto', false)
  ];
}

export const AUTO_MIX_PROFILES = {
  equilibrado: {
    id: 'equilibrado',
    nombre: 'Mix Equilibrado',
    descripcion: 'Balance clásico argentino: tasa real en pesos + S&P 500 + renta fija corporativa en dólares.',
    composicion: [
      { instrumentId: 'LECAP_S31E7', peso: 0.50, etiqueta: '50% Lecaps (S31E7)' },
      { instrumentId: 'CEDEAR_SPY', peso: 0.30, etiqueta: '30% CEDEAR SPY' },
      { instrumentId: 'ON_CORP', peso: 0.20, etiqueta: '20% ONs USD (~8%)' }
    ]
  },
  conservador: {
    id: 'conservador',
    nombre: 'Mix Conservador',
    descripcion: 'Prioriza preservación de capital, liquidez inmediata y cobertura parcial en dólares.',
    composicion: [
      { instrumentId: 'LECAP_S31E7', peso: 0.50, etiqueta: '50% Lecaps (S31E7)' },
      { instrumentId: 'CAUCION', peso: 0.30, etiqueta: '30% Caución Bursátil' },
      { instrumentId: 'ON_CORP', peso: 0.20, etiqueta: '20% ONs USD (~8%)' }
    ]
  },
  agresivo: {
    id: 'agresivo',
    nombre: 'Mix Agresivo',
    descripcion: 'Busca crecimiento de capital a mediano plazo combinando tecnología, soberanos y Bitcoin.',
    composicion: [
      { instrumentId: 'CEDEAR_SPY', peso: 0.35, etiqueta: '35% CEDEAR SPY' },
      { instrumentId: 'CEDEAR_NVDA', peso: 0.25, etiqueta: '25% CEDEAR NVDA' },
      { instrumentId: 'BONO_AL30', peso: 0.25, etiqueta: '25% Bono AL30' },
      { instrumentId: 'CRIPTO_BTC', peso: 0.15, etiqueta: '15% Bitcoin (BTC)' }
    ]
  }
};

export const PORTFOLIO_TEMPLATES = [
  {
    id: 'conservador',
    nombre: 'Conservador',
    etiquetaCorta: 'Conservador',
    riesgo: 'bajo',
    descripcion: 'Prioriza liquidez inmediata para gastos del mes, tasa fija corta en pesos y respaldo corporativo en USD MEP.',
    monedaSugerida: 'ARS',
    montoTotalSugeridoARS: 1_000_000,
    items: [
      {
        instrumentId: 'LECAP_S31E7',
        peso: 0.50,
        montoARS: 500_000,
        montoUSD: 300,
        aporteMensualARS: 50_000,
        etiqueta: 'Lecap Corta (S31E7)'
      },
      {
        instrumentId: 'FCI_MM',
        peso: 0.30,
        montoARS: 300_000,
        montoUSD: 180,
        aporteMensualARS: 30_000,
        etiqueta: 'FCI Money Market (Liquidez T+0)'
      },
      {
        instrumentId: 'ON_CORP',
        peso: 0.20,
        montoARS: 200_000,
        montoUSD: 120,
        aporteMensualARS: 20_000,
        etiqueta: 'ON Corporativa USD MEP'
      }
    ]
  },
  {
    id: 'equilibrado',
    nombre: 'Equilibrado',
    etiquetaCorta: 'Equilibrado',
    riesgo: 'medio',
    descripcion: 'Balance argentino todoterreno: carry en pesos cortos, S&P 500 vía CCL y renta fija corporativa en dólares.',
    monedaSugerida: 'ARS',
    montoTotalSugeridoARS: 1_000_000,
    items: [
      {
        instrumentId: 'LECAP_S31E7',
        peso: 0.45,
        montoARS: 450_000,
        montoUSD: 270,
        aporteMensualARS: 50_000,
        etiqueta: 'Lecap Corta (S31E7)'
      },
      {
        instrumentId: 'CEDEAR_SPY',
        peso: 0.35,
        montoARS: 350_000,
        montoUSD: 210,
        aporteMensualARS: 40_000,
        etiqueta: 'CEDEAR S&P 500 (SPY)'
      },
      {
        instrumentId: 'ON_CORP',
        peso: 0.20,
        montoARS: 200_000,
        montoUSD: 120,
        aporteMensualARS: 20_000,
        etiqueta: 'ON Corporativa USD MEP'
      }
    ]
  },
  {
    id: 'agresivo',
    nombre: 'Agresivo',
    etiquetaCorta: 'Agresivo',
    riesgo: 'alto',
    descripcion: 'Crecimiento de capital combinando acciones tecnológicas en USD CCL, paridad soberana AL30 y Bitcoin.',
    monedaSugerida: 'ARS',
    montoTotalSugeridoARS: 1_500_000,
    items: [
      {
        instrumentId: 'CEDEAR_SPY',
        peso: 0.35,
        montoARS: 525_000,
        montoUSD: 315,
        aporteMensualARS: 60_000,
        etiqueta: 'CEDEAR S&P 500 (SPY)'
      },
      {
        instrumentId: 'CEDEAR_NVDA',
        peso: 0.25,
        montoARS: 375_000,
        montoUSD: 225,
        aporteMensualARS: 40_000,
        etiqueta: 'CEDEAR NVIDIA (NVDA)'
      },
      {
        instrumentId: 'BONO_AL30',
        peso: 0.25,
        montoARS: 375_000,
        montoUSD: 225,
        aporteMensualARS: 30_000,
        etiqueta: 'Bono Soberano AL30'
      },
      {
        instrumentId: 'CRIPTO_BTC',
        peso: 0.15,
        montoARS: 225_000,
        montoUSD: 135,
        aporteMensualARS: 20_000,
        etiqueta: 'Bitcoin (BTC)'
      }
    ]
  },
  {
    id: 'cobertura_dolar_liquidez',
    nombre: 'Cobertura Dólar + Liquidez',
    etiquetaCorta: 'Cobertura Dólar + Liquidez',
    riesgo: 'medio',
    descripcion: 'Dolariza el grueso del ahorro entre MEP y CCL dejando un fondo Money Market T+0 disponible en el acto.',
    monedaSugerida: 'ARS',
    montoTotalSugeridoARS: 1_500_000,
    items: [
      {
        instrumentId: 'ON_CORP',
        peso: 0.40,
        montoARS: 600_000,
        montoUSD: 360,
        aporteMensualARS: 60_000,
        etiqueta: 'ON Corporativa USD MEP'
      },
      {
        instrumentId: 'CEDEAR_SPY',
        peso: 0.30,
        montoARS: 450_000,
        montoUSD: 270,
        aporteMensualARS: 45_000,
        etiqueta: 'CEDEAR S&P 500 (SPY)'
      },
      {
        instrumentId: 'FCI_MM',
        peso: 0.20,
        montoARS: 300_000,
        montoUSD: 180,
        aporteMensualARS: 30_000,
        etiqueta: 'FCI Money Market (T+0)'
      },
      {
        instrumentId: 'CEDEAR_KO',
        peso: 0.10,
        montoARS: 150_000,
        montoUSD: 90,
        aporteMensualARS: 15_000,
        etiqueta: 'CEDEAR Coca-Cola (KO)'
      }
    ]
  },
  {
    id: 'renta_fija_pesos_mep',
    nombre: '100% Renta Fija Pesos + MEP',
    etiquetaCorta: '100% Renta Fija Pesos + MEP',
    riesgo: 'bajo',
    descripcion: 'Sin volatilidad accionaria: devenga tasa efectiva en pesos (Lecap + Caución) más cupones en Dólar MEP.',
    monedaSugerida: 'ARS',
    montoTotalSugeridoARS: 1_000_000,
    items: [
      {
        instrumentId: 'LECAP_S31E7',
        peso: 0.40,
        montoARS: 400_000,
        montoUSD: 240,
        aporteMensualARS: 40_000,
        etiqueta: 'Lecap Corta (S31E7)'
      },
      {
        instrumentId: 'ON_CORP',
        peso: 0.30,
        montoARS: 300_000,
        montoUSD: 180,
        aporteMensualARS: 30_000,
        etiqueta: 'ON Corporativa USD MEP'
      },
      {
        instrumentId: 'CAUCION',
        peso: 0.20,
        montoARS: 200_000,
        montoUSD: 120,
        aporteMensualARS: 20_000,
        etiqueta: 'Caución Bursátil BYMA'
      },
      {
        instrumentId: 'BONO_AL30',
        peso: 0.10,
        montoARS: 100_000,
        montoUSD: 60,
        aporteMensualARS: 10_000,
        etiqueta: 'Bono Soberano AL30 (MEP)'
      }
    ]
  }
];
