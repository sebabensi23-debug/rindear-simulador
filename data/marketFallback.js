export default {
  fx: {
    dolarMEP: 1661.90,
    dolarCCL: 1751.30,
    dolarOficial: 1625.00,
    dolarBlue: 1695.00,
    dolarCripto: 1742.22,
    fechaActualizacion: '2026-11-27T20:59:00.000Z',
    fuente: 'Respaldo base (DolarAPI / BYMA)'
  },
  macroDefaults: {
    inflacionMensualPct: 2.3,
    variacionAnualCCLPct: 22.0,
    variacionAnualMEPPct: 21.0,
    comisionBrokerPct: 0.5,
    ivaComisionPct: 21.0
  },
  cedears: {
    SPY: {
      ticker: 'SPY',
      nombre: 'S&P 500 ETF',
      ratio: 20,
      volatilidadAnual: 0.15,
      retornoEsperadoUSD: 0.09,
      precioUSD: 244.62,
      precioARSFallback: 21420,
      cambioDiarioPct: null
    },
    QQQ: {
      ticker: 'QQQ',
      nombre: 'Invesco QQQ (Nasdaq 100)',
      ratio: 20,
      volatilidadAnual: 0.20,
      retornoEsperadoUSD: 0.12,
      precioUSD: 653.23,
      precioARSFallback: 57200,
      cambioDiarioPct: null
    },
    KO: {
      ticker: 'KO',
      nombre: 'The Coca-Cola Co.',
      ratio: 5,
      volatilidadAnual: 0.10,
      retornoEsperadoUSD: 0.06,
      precioUSD: 97.81,
      precioARSFallback: 34260,
      cambioDiarioPct: null
    },
    AAPL: {
      ticker: 'AAPL',
      nombre: 'Apple Inc.',
      ratio: 20,
      volatilidadAnual: 0.22,
      retornoEsperadoUSD: 0.12,
      precioUSD: 359.50,
      precioARSFallback: 31480,
      cambioDiarioPct: null
    },
    MSFT: {
      ticker: 'MSFT',
      nombre: 'Microsoft Corp.',
      ratio: 30,
      volatilidadAnual: 0.20,
      retornoEsperadoUSD: 0.13,
      precioUSD: 496.77,
      precioARSFallback: 29000,
      cambioDiarioPct: null
    },
    NVDA: {
      ticker: 'NVDA',
      nombre: 'NVIDIA Corp.',
      ratio: 24,
      volatilidadAnual: 0.38,
      retornoEsperadoUSD: 0.20,
      precioUSD: 150.75,
      precioARSFallback: 11000,
      cambioDiarioPct: null
    },
    TSLA: {
      ticker: 'TSLA',
      nombre: 'Tesla Inc.',
      ratio: 15,
      volatilidadAnual: 0.45,
      retornoEsperadoUSD: 0.18,
      precioUSD: 399.99,
      precioARSFallback: 46700,
      cambioDiarioPct: null
    },
    MELI: {
      ticker: 'MELI',
      nombre: 'MercadoLibre Inc.',
      ratio: 120,
      volatilidadAnual: 0.35,
      retornoEsperadoUSD: 0.18,
      precioUSD: 1534.86,
      precioARSFallback: 22400,
      cambioDiarioPct: null
    }
  },
  activosLocales: {
    LECAP_S31E7: {
      symbolBYMA: 'S29E7',
      displayTicker: 'S31E7',
      precioActual: 107.27,
      pagoFinal: 112.75,
      diasAlVencimiento: 64,
      cambioDiarioPct: null
    },
    FCI_MM: {
      tna: 0.285,
      precioCuotaparte: 1000,
      cambioDiarioPct: null
    },
    CAUCION: {
      tna: 0.305,
      cambioDiarioPct: null
    },
    ON_CORP: {
      symbolBYMA: 'YCA6O',
      tir: 0.08,
      precioUSD100: 101.40,
      cambioDiarioPct: null
    },
    BONO_AL30: {
      symbolBYMA: 'AL30D',
      tir: 0.138,
      precioUSD100: 49.61,
      precioARS100: 82200,
      cambioDiarioPct: null
    },
    ACCION_GGAL: {
      symbolBYMA: 'GGAL',
      precioARS: 4980,
      retornoEsperadoUSD: 0.16,
      volatilidadAnual: 0.42,
      cambioDiarioPct: null
    },
    CRIPTO_BTC: {
      precioUSD: 64800,
      retornoEsperadoUSD: 0.25,
      volatilidadAnual: 0.50,
      cambioDiarioPct: null
    }
  }
};
