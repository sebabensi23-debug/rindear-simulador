/**
 * Motor de Cálculo Matemático — Simulador de Inversiones en Argentina
 * Implementa las fórmulas exactas para Lecaps, CEDEARs (doble efecto USD + CCL),
 * FCI Money Market / Caución, ONs / Bonos Soberanos en USD, Acciones Merval y Cripto,
 * incluyendo comisiones de bróker opcionales, DCA mensual y vistas en ARS / USD MEP / Real.
 */

export const HORIZONS = [
  { key: '30d', etiqueta: '30 días', dias: 30, meses: 1 },
  { key: '6m', etiqueta: '6 meses', dias: 180, meses: 6 },
  { key: '1y', etiqueta: '1 año', dias: 365, meses: 12 }
];

export const SCENARIOS = ['conservador', 'esperado', 'optimista'];

export function computeBrokerCommissionRate(assumptions) {
  if (!assumptions.incluirComisionBroker) return 0;
  const base = (assumptions.comisionBrokerPct ?? 0.5) / 100;
  const iva = 1 + (assumptions.ivaComisionPct ?? 21) / 100;
  return base * iva; // 0.5% * 1.21 = 0.605%
}

/**
 * Convierte el monto ingresado (en ARS o USD) a ARS base de inversión.
 * Si el usuario ingresa USD, equivale a operar esos dólares a tipo de cambio MEP.
 */
export function normalizeInputToARS(monto, monedaInput, dolarMEP) {
  const clean = Math.max(0, Number(monto) || 0);
  return monedaInput === 'USD' ? clean * dolarMEP : clean;
}

/**
 * Convierte un valor nominal proyectado en ARS (a `dias` en el futuro) a la unidad de visualización elegida:
 * - 'ARS': Pesos nominales proyectados
 * - 'USD_MEP': Dólares MEP proyectados (o directos en activos USD)
 * - 'REAL_ARS': Pesos constantes de hoy ajustados por inflación estimada acumulada
 */
export function convertOutputDisplay(valorNominalARS, dias, vistaResultados, assumptions) {
  const { dolarMEP, variacionAnualMEPPct, inflacionMensualPct } = assumptions;
  const varMepAnual = (Number(variacionAnualMEPPct) || 0) / 100;
  const infMensual = (Number(inflacionMensualPct) || 0) / 100;

  if (vistaResultados === 'USD_MEP') {
    const mepFuturo = dolarMEP * Math.pow(1 + varMepAnual, dias / 365);
    return mepFuturo > 0 ? valorNominalARS / mepFuturo : 0;
  }

  if (vistaResultados === 'REAL_ARS') {
    const factorInflacion = Math.pow(1 + infMensual, dias / 30);
    return factorInflacion > 0 ? valorNominalARS / factorInflacion : valorNominalARS;
  }

  return valorNominalARS;
}

/**
 * 1. LECAPS — Fórmula exacta:
 * nominales = (monto / precioActual) * 100
 * tasaDirecta = (pagoFinal / precioActual) - 1
 * TEM = Math.pow(pagoFinal / precioActual, 30 / diasAlVencimiento) - 1
 * Capital proyectado con interés compuesto mensual (TEM) y banda mínima ±0.5% entre escenarios.
 */
export function calculateLecapToday(montoNetoARS, params) {
  const { precioActual, pagoFinal, diasAlVencimiento } = params;
  const nominales = precioActual > 0 ? (montoNetoARS / precioActual) * 100 : 0;
  const tasaDirecta = precioActual > 0 ? pagoFinal / precioActual - 1 : 0;
  const tem =
    precioActual > 0 && diasAlVencimiento > 0
      ? Math.pow(pagoFinal / precioActual, 30 / diasAlVencimiento) - 1
      : 0;

  return {
    cantidad: nominales,
    esEntero: false,
    unidad: 'nominales (VN)',
    precioUnitarioLabel: `$ ${precioActual.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} c/100 VN`,
    montoInvertidoARS: montoNetoARS,
    sobranteARS: 0,
    tem,
    tasaDirecta,
    detalleTecnico: `Tasa directa ${(tasaDirecta * 100).toFixed(2)}% (${diasAlVencimiento}d) · TEM ${(tem * 100).toFixed(2)}%`
  };
}

function projectLecapLumpSum(montoNetoARS, dias, params, scenario, temOverride = null) {
  if (montoNetoARS <= 0 || dias <= 0) return montoNetoARS;
  const baseTem =
    temOverride !== null
      ? temOverride
      : Math.pow(params.pagoFinal / params.precioActual, 30 / params.diasAlVencimiento) - 1;

  const meses = dias / 30;
  const capitalBase = montoNetoARS * Math.pow(1 + baseTem, meses);

  // Variación mínima ±0.5% a 30 días, escalando suavemente por riesgo de reinversión
  const spread = 0.005 * Math.sqrt(Math.max(1, meses));
  if (scenario === 'conservador') return capitalBase * (1 - spread);
  if (scenario === 'optimista') return capitalBase * (1 + spread);
  return capitalBase;
}

/**
 * 2. CEDEARS — Doble efecto (Activo en USD + Dólar CCL):
 * precioCEDEAR_ARS = (precioUSD / ratio) * dolarCCL
 * cantidadEntera = Math.floor(monto / precioCEDEAR_ARS)
 * Proyección: (cantidadEntera * precioCEDEAR_ARS) * Math.pow(1 + retornoAnualUSD, dias / 365) * (1 + variacionProyectadaCCL)
 */
export function calculateCedearToday(montoNetoARS, params, dolarCCL) {
  const { precioUSD, ratio, ticker } = params;
  const precioCEDEAR_ARS = (precioUSD / ratio) * dolarCCL;
  const cantidadEntera = precioCEDEAR_ARS > 0 ? Math.floor(montoNetoARS / precioCEDEAR_ARS) : 0;
  const montoInvertidoARS = cantidadEntera * precioCEDEAR_ARS;
  const sobranteARS = Math.max(0, montoNetoARS - montoInvertidoARS);

  return {
    cantidad: cantidadEntera,
    esEntero: true,
    unidad: cantidadEntera === 1 ? `CEDEAR ${ticker}` : `CEDEARs ${ticker}`,
    precioUnitarioARS: precioCEDEAR_ARS,
    precioUnitarioLabel: `$ ${Math.round(precioCEDEAR_ARS).toLocaleString('es-AR')} c/u (Ratio ${ratio}:1)`,
    montoInvertidoARS,
    sobranteARS,
    alertaMinimo:
      montoNetoARS > 0 && cantidadEntera === 0
        ? `Necesitás al menos $ ${Math.ceil(precioCEDEAR_ARS).toLocaleString('es-AR')} ARS netos para comprar 1 CEDEAR entero de ${ticker}.`
        : null,
    minimoUnCedearARS: Math.ceil(precioCEDEAR_ARS),
    detalleTecnico: `Subyacente US$ ${precioUSD.toFixed(2)} ÷ ${ratio} × CCL $ ${dolarCCL.toLocaleString('es-AR')}`
  };
}

function getScenarioEquityReturnUSD(baseReturn, vol, scenario) {
  if (scenario === 'conservador') return Math.max(-0.85, baseReturn - vol);
  if (scenario === 'optimista') return baseReturn + vol;
  return baseReturn;
}

function projectCedearHoldings(cantidadEntera, precioCEDEAR_ARS, sobranteARS, dias, params, scenario, variacionAnualCCL) {
  if (dias <= 0) {
    const baseVal = cantidadEntera * precioCEDEAR_ARS;
    return { totalARS: baseVal + sobranteARS, activosARS: baseVal, sobranteARS };
  }
  const retornoEscenarioUSD = getScenarioEquityReturnUSD(
    params.retornoAnualUSD,
    params.volatilidadAnual,
    scenario
  );
  const variacionProyectadaCCL = Math.pow(1 + variacionAnualCCL, dias / 365) - 1;
  const valorCedearsARS =
    cantidadEntera *
    precioCEDEAR_ARS *
    Math.pow(1 + retornoEscenarioUSD, dias / 365) *
    (1 + variacionProyectadaCCL);

  return {
    totalARS: valorCedearsARS + sobranteARS,
    activosARS: valorCedearsARS,
    sobranteARS
  };
}

/**
 * 3. FCI MONEY MARKET / CAUCIÓN — Capitalización diaria:
 * capitalFinal = monto * Math.pow(1 + (TNA / 365), dias)
 */
export function calculateDailyCompoundToday(montoNetoARS, instrument, tnaEfectiva) {
  const esFci = instrument.subtipo === 'fci';
  const precioCuota = instrument.params.precioCuotaparte || 1000;
  const cantidad = esFci ? montoNetoARS / precioCuota : montoNetoARS;

  return {
    cantidad,
    esEntero: false,
    unidad: esFci ? 'cuotapartes' : 'ARS colocados',
    precioUnitarioLabel: esFci
      ? `$ ${precioCuota.toLocaleString('es-AR')} c/cuotaparte`
      : `TNA ${(tnaEfectiva * 100).toFixed(1)}% (${((tnaEfectiva / 365) * 100).toFixed(3)}% diario)`,
    montoInvertidoARS: montoNetoARS,
    sobranteARS: 0,
    tna: tnaEfectiva,
    detalleTecnico: `Capitalización diaria (TNA ${(tnaEfectiva * 100).toFixed(1)}% ÷ 365)`
  };
}

function projectDailyCompoundLumpSum(montoNetoARS, dias, baseTna, spreadTna, scenario) {
  if (montoNetoARS <= 0 || dias <= 0) return montoNetoARS;
  let tna = baseTna;
  if (scenario === 'conservador') tna = Math.max(0.01, baseTna - spreadTna);
  if (scenario === 'optimista') tna = baseTna + spreadTna;
  return montoNetoARS * Math.pow(1 + tna / 365, dias);
}

/**
 * 4. ONs Y BONOS SOBERANOS EN USD — Conversión MEP + TIR anualizada:
 * capitalUSD = monto / dolarMEP
 * finalUSD = capitalUSD * Math.pow(1 + TIR, dias / 365)
 */
export function calculateUsdTirToday(montoNetoARS, params, dolarMEP, tirEfectiva) {
  const capitalUSD = dolarMEP > 0 ? montoNetoARS / dolarMEP : 0;
  const nominales = params.precioUSD100 > 0 ? (capitalUSD / params.precioUSD100) * 100 : 0;

  return {
    cantidad: nominales,
    esEntero: false,
    unidad: 'nominales USD (VN)',
    capitalInicialUSD: capitalUSD,
    precioUnitarioLabel: `US$ ${params.precioUSD100.toFixed(2)} c/100 VN (MEP $ ${dolarMEP.toLocaleString('es-AR')})`,
    montoInvertidoARS: montoNetoARS,
    sobranteARS: 0,
    tir: tirEfectiva,
    detalleTecnico: `Equivale a US$ ${capitalUSD.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MEP · TIR ${(tirEfectiva * 100).toFixed(1)}% anual`
  };
}

function projectUsdTirLumpSum(montoNetoARS, dias, params, baseTir, scenario, dolarMEP, variacionAnualMEP) {
  const capitalUSD = dolarMEP > 0 ? montoNetoARS / dolarMEP : 0;
  let tir = baseTir;
  if (scenario === 'conservador') tir = Math.max(-0.5, baseTir + (params.spreadConservador ?? -0.02));
  if (scenario === 'optimista') tir = baseTir + (params.spreadOptimista ?? 0.02);

  const finalUSD = dias > 0 ? capitalUSD * Math.pow(1 + tir, dias / 365) : capitalUSD;
  const mepFuturo = dolarMEP * Math.pow(1 + variacionAnualMEP, dias / 365);
  return {
    finalUSD,
    finalARS: finalUSD * mepFuturo
  };
}

/**
 * 5. ACCIONES MERVAL (GGAL) y BITCOIN (BTC)
 */
export function calculateMervalToday(montoNetoARS, params) {
  const { precioARS } = params;
  const cantidadEntera = precioARS > 0 ? Math.floor(montoNetoARS / precioARS) : 0;
  const montoInvertidoARS = cantidadEntera * precioARS;
  const sobranteARS = Math.max(0, montoNetoARS - montoInvertidoARS);

  return {
    cantidad: cantidadEntera,
    esEntero: true,
    unidad: cantidadEntera === 1 ? 'acción GGAL' : 'acciones GGAL',
    precioUnitarioARS: precioARS,
    precioUnitarioLabel: `$ ${precioARS.toLocaleString('es-AR')} por acción`,
    montoInvertidoARS,
    sobranteARS,
    alertaMinimo:
      montoNetoARS > 0 && cantidadEntera === 0
        ? `Necesitás al menos $ ${Math.ceil(precioARS).toLocaleString('es-AR')} ARS netos para comprar 1 acción.`
        : null,
    minimoUnCedearARS: Math.ceil(precioARS),
    detalleTecnico: `Renta variable BYMA · Volatilidad anual ±${(params.volatilidadAnual * 100).toFixed(0)}%`
  };
}

export function calculateCryptoToday(montoNetoARS, params, dolarMEP) {
  const capitalUSD = dolarMEP > 0 ? montoNetoARS / dolarMEP : 0;
  const cantidadBTC = params.precioUSD > 0 ? capitalUSD / params.precioUSD : 0;

  return {
    cantidad: cantidadBTC,
    esEntero: false,
    decimalesCantidad: 6,
    unidad: 'BTC',
    capitalInicialUSD: capitalUSD,
    precioUnitarioLabel: `US$ ${Math.round(params.precioUSD).toLocaleString('es-AR')} / BTC`,
    montoInvertidoARS: montoNetoARS,
    sobranteARS: 0,
    detalleTecnico: `Compra fraccionada exacta (${cantidadBTC.toFixed(6)} BTC · US$ ${capitalUSD.toFixed(2)})`
  };
}

/**
 * Simula un único instrumento en un horizonte `dias` y `scenario`,
 * soportando tanto inversión única (lump sum exacto a las fórmulas de sección 3)
 * como DCA / aportes mensuales escalonados cuando `aporteMensualARS > 0`.
 */
export function simulateSingleInstrumentHorizon(instrument, montoBrutoARS, aporteMensualBrutoARS, horizon, scenario, assumptions) {
  const { dias, meses } = horizon;
  const comisionRate = instrument.sinComisionSuscripcion ? 0 : computeBrokerCommissionRate(assumptions);
  const montoNetoInicial = montoBrutoARS * (1 - comisionRate);
  const aporteNetoMensual = aporteMensualBrutoARS * (1 - comisionRate);

  const dolarMEP = Number(assumptions.dolarMEP) || 1661.9;
  const dolarCCL = Number(assumptions.dolarCCL) || 1751.3;
  const varCCL = (Number(assumptions.variacionAnualCCLPct) || 0) / 100;
  const varMEP = (Number(assumptions.variacionAnualMEPPct) || 0) / 100;

  // Overrides opcionales desde el acordeón "Ajustar supuestos del cálculo"
  const customTna = assumptions.tnaOverride !== null && assumptions.tnaOverride !== undefined
    ? Number(assumptions.tnaOverride) / 100
    : null;
  const customTir = assumptions.tirOverride !== null && assumptions.tirOverride !== undefined
    ? Number(assumptions.tirOverride) / 100
    : null;
  const customTem = assumptions.temOverride !== null && assumptions.temOverride !== undefined
    ? Number(assumptions.temOverride) / 100
    : null;
  const customRetornoUSD = assumptions.retornoUSDOverride !== null && assumptions.retornoUSDOverride !== undefined
    ? Number(assumptions.retornoUSDOverride) / 100
    : null;

  const remunerarSobranteFci = Boolean(assumptions?.remunerarSobranteFci);
  const tnaFciSobrante = Number(assumptions?.tnaFciSobrante) || 0.285;

  const evalTramo = (netoARS, diasRestantes, carrySobranteARS = 0, capitalizarSobranteAlFinal = true) => {
    const disponibleARS = netoARS + carrySobranteARS;

    switch (instrument.familia) {
      case 'lecap': {
        const val = projectLecapLumpSum(disponibleARS, diasRestantes, instrument.params, scenario, customTem);
        return { totalARS: val, activosARS: val, nuevoSobranteARS: 0 };
      }

      case 'cedear': {
        const params = customRetornoUSD !== null
          ? { ...instrument.params, retornoAnualUSD: customRetornoUSD }
          : instrument.params;
        // En meses futuros el precio en ARS del CEDEAR acompaña el CCL y el subyacente
        const diasTranscurridos = dias - diasRestantes;
        const cclEnCompra = dolarCCL * Math.pow(1 + varCCL, diasTranscurridos / 365);
        const retAcumUSD = Math.pow(
          1 + getScenarioEquityReturnUSD(params.retornoAnualUSD, params.volatilidadAnual, scenario),
          diasTranscurridos / 365
        );
        const precioCedearEnCompra = ((params.precioUSD * retAcumUSD) / params.ratio) * cclEnCompra;
        const cant = precioCedearEnCompra > 0 ? Math.floor(disponibleARS / precioCedearEnCompra) : 0;
        const sobrante = Math.max(0, disponibleARS - cant * precioCedearEnCompra);
        const sobranteProyectado =
          capitalizarSobranteAlFinal && remunerarSobranteFci && diasRestantes > 0
            ? sobrante * Math.pow(1 + tnaFciSobrante / 365, diasRestantes)
            : sobrante;

        const res = projectCedearHoldings(
          cant,
          precioCedearEnCompra,
          0,
          diasRestantes,
          params,
          scenario,
          varCCL
        );
        return {
          totalARS: res.activosARS + sobranteProyectado,
          activosARS: res.activosARS,
          nuevoSobranteARS: sobranteProyectado
        };
      }

      case 'fci_caucion': {
        const tnaBase = customTna !== null ? customTna : instrument.params.tna;
        const val = projectDailyCompoundLumpSum(
          disponibleARS,
          diasRestantes,
          tnaBase,
          instrument.params.spreadEscenarioTNA ?? 0.02,
          scenario
        );
        return { totalARS: val, activosARS: val, nuevoSobranteARS: 0 };
      }

      case 'usd_tir': {
        const tirBase = customTir !== null ? customTir : instrument.params.tir;
        const diasTranscurridos = dias - diasRestantes;
        const mepEnCompra = dolarMEP * Math.pow(1 + varMEP, diasTranscurridos / 365);
        // Al proyectar desde mepEnCompra por diasRestantes, el MEP final es exactamente dolarMEP * (1+varMEP)^(dias/365)
        const res = projectUsdTirLumpSum(
          disponibleARS,
          diasRestantes,
          instrument.params,
          tirBase,
          scenario,
          mepEnCompra,
          varMEP
        );
        return { totalARS: res.finalARS, activosARS: res.finalARS, nuevoSobranteARS: 0 };
      }

      case 'merval': {
        const params = customRetornoUSD !== null
          ? { ...instrument.params, retornoAnualUSD: customRetornoUSD }
          : instrument.params;
        const diasTranscurridos = dias - diasRestantes;
        const cclFactorCompra = Math.pow(1 + varCCL, diasTranscurridos / 365);
        const retUsdRate = getScenarioEquityReturnUSD(params.retornoAnualUSD, params.volatilidadAnual, scenario);
        const precioEnCompra =
          params.precioARS * Math.pow(1 + retUsdRate, diasTranscurridos / 365) * cclFactorCompra;

        const cant = precioEnCompra > 0 ? Math.floor(disponibleARS / precioEnCompra) : 0;
        const sobrante = Math.max(0, disponibleARS - cant * precioEnCompra);
        const sobranteProyectado =
          capitalizarSobranteAlFinal && remunerarSobranteFci && diasRestantes > 0
            ? sobrante * Math.pow(1 + tnaFciSobrante / 365, diasRestantes)
            : sobrante;
        const variacionProyectadaCCL = Math.pow(1 + varCCL, diasRestantes / 365) - 1;
        const activosFuturos =
          cant * precioEnCompra * Math.pow(1 + retUsdRate, diasRestantes / 365) * (1 + variacionProyectadaCCL);

        return {
          totalARS: activosFuturos + sobranteProyectado,
          activosARS: activosFuturos,
          nuevoSobranteARS: sobranteProyectado
        };
      }

      case 'cripto': {
        const params = customRetornoUSD !== null
          ? { ...instrument.params, retornoAnualUSD: customRetornoUSD }
          : instrument.params;
        const diasTranscurridos = dias - diasRestantes;
        const mepEnCompra = dolarMEP * Math.pow(1 + varMEP, diasTranscurridos / 365);
        const capitalUSD = mepEnCompra > 0 ? disponibleARS / mepEnCompra : 0;
        const retUsdRate = getScenarioEquityReturnUSD(params.retornoAnualUSD, params.volatilidadAnual, scenario);
        const finalUSD = diasRestantes > 0 ? capitalUSD * Math.pow(1 + retUsdRate, diasRestantes / 365) : capitalUSD;
        const mepFinal = dolarMEP * Math.pow(1 + varMEP, dias / 365);
        const totalARS = finalUSD * mepFinal;
        return { totalARS, activosARS: totalARS, nuevoSobranteARS: 0 };
      }

      default:
        return { totalARS: disponibleARS, activosARS: disponibleARS, nuevoSobranteARS: 0 };
    }
  };

  if (aporteMensualBrutoARS <= 0) {
    // Tramo único inicial (t = 0, capitaliza durante `dias` completos)
    const inicial = evalTramo(montoNetoInicial, dias, 0, true);
    return {
      capitalAportadoBrutoARS: montoBrutoARS,
      capitalFinalNominalARS: inicial.totalARS,
      valorActivosARS: inicial.activosARS,
      sobranteFinalARS: inicial.nuevoSobranteARS
    };
  }

  // DCA escalonado: el sobrante entre aportes capitaliza por tramo si remunerarSobranteFci === true
  const inicialDCA = evalTramo(montoNetoInicial, dias, 0, false);
  let acumuladoActivosARS = inicialDCA.activosARS;
  let sobranteAcumuladoARS = inicialDCA.nuevoSobranteARS;
  let prevDiasRestantes = dias;

  for (let m = 1; m <= meses; m++) {
    const diasRestantes = Math.max(0, Math.round(dias * (1 - m / meses)));
    const diasCarry = Math.max(0, prevDiasRestantes - diasRestantes);
    const carryParaMes =
      remunerarSobranteFci && diasCarry > 0
        ? sobranteAcumuladoARS * Math.pow(1 + tnaFciSobrante / 365, diasCarry)
        : sobranteAcumuladoARS;
    const esUltimoMes = m === meses;
    const tramoMes = evalTramo(aporteNetoMensual, diasRestantes, carryParaMes, esUltimoMes);
    acumuladoActivosARS += tramoMes.activosARS;
    sobranteAcumuladoARS = tramoMes.nuevoSobranteARS;
    prevDiasRestantes = diasRestantes;
  }

  const totalAportadoBruto = montoBrutoARS + aporteMensualBrutoARS * meses;
  return {
    capitalAportadoBrutoARS: totalAportadoBruto,
    capitalFinalNominalARS: acumuladoActivosARS + sobranteAcumuladoARS,
    valorActivosARS: acumuladoActivosARS,
    sobranteFinalARS: sobranteAcumuladoARS
  };
}

export function getPurchaseTodaySummary(instrument, montoBrutoARS, assumptions) {
  const comisionRate = instrument.sinComisionSuscripcion ? 0 : computeBrokerCommissionRate(assumptions);
  const comisionARS = montoBrutoARS * comisionRate;
  const montoNetoARS = Math.max(0, montoBrutoARS - comisionARS);

  const dolarMEP = Number(assumptions.dolarMEP) || 1661.9;
  const dolarCCL = Number(assumptions.dolarCCL) || 1751.3;

  let detalle;
  switch (instrument.familia) {
    case 'lecap':
      detalle = calculateLecapToday(montoNetoARS, instrument.params);
      break;
    case 'cedear':
      detalle = calculateCedearToday(montoNetoARS, instrument.params, dolarCCL);
      break;
    case 'fci_caucion': {
      const tna = assumptions.tnaOverride !== null && assumptions.tnaOverride !== undefined
        ? Number(assumptions.tnaOverride) / 100
        : instrument.params.tna;
      detalle = calculateDailyCompoundToday(montoNetoARS, instrument, tna);
      break;
    }
    case 'usd_tir': {
      const tir = assumptions.tirOverride !== null && assumptions.tirOverride !== undefined
        ? Number(assumptions.tirOverride) / 100
        : instrument.params.tir;
      detalle = calculateUsdTirToday(montoNetoARS, instrument.params, dolarMEP, tir);
      break;
    }
    case 'merval':
      detalle = calculateMervalToday(montoNetoARS, instrument.params);
      break;
    case 'cripto':
      detalle = calculateCryptoToday(montoNetoARS, instrument.params, dolarMEP);
      break;
    default:
      detalle = {
        cantidad: montoNetoARS,
        esEntero: false,
        unidad: 'ARS',
        precioUnitarioLabel: '$ 1,00',
        montoInvertidoARS: montoNetoARS,
        sobranteARS: 0,
        detalleTecnico: ''
      };
  }

  return {
    montoBrutoARS,
    comisionARS,
    comisionPctEfectiva: comisionRate * 100,
    sinComisionSuscripcion: Boolean(instrument.sinComisionSuscripcion),
    montoNetoARS,
    ...detalle
  };
}

function computeContributedInView(montoBrutoARS, aporteBrutoARS, meses, vistaResultados, assumptions) {
  const dolarMEP = Number(assumptions.dolarMEP) || 1661.9;
  const varMepAnual = (Number(assumptions.variacionAnualMEPPct) || 0) / 100;
  const infMensual = (Number(assumptions.inflacionMensualPct) || 0) / 100;

  if (vistaResultados === 'USD_MEP') {
    let usdTotal = dolarMEP > 0 ? montoBrutoARS / dolarMEP : 0;
    for (let m = 1; m <= meses; m++) {
      const mepMes = dolarMEP * Math.pow(1 + varMepAnual, (m * 30) / 365);
      usdTotal += mepMes > 0 ? aporteBrutoARS / mepMes : 0;
    }
    return usdTotal;
  }

  if (vistaResultados === 'REAL_ARS') {
    let realTotal = montoBrutoARS;
    for (let m = 1; m <= meses; m++) {
      realTotal += aporteBrutoARS / Math.pow(1 + infMensual, m);
    }
    return realTotal;
  }

  return montoBrutoARS + aporteBrutoARS * meses;
}

const ARS_FIXED_FAMILIES = new Set(['lecap', 'fci_caucion']);
const DOLLARIZED_FAMILIES = new Set(['cedear', 'usd_tir', 'merval', 'cripto']);
const RISK_SCORE_MAP = { bajo: 22, medio: 55, alto: 88 };

function getRiskLabelFromScore(score) {
  if (score < 38) return 'Conservador';
  if (score <= 68) return 'Moderado';
  return 'Agresivo';
}

/**
 * Convierte pesos relativos o porcentuales (`peso`, `pesoPct` o `weight`) en montos redondeados limpios
 * (enteros en ARS cuando el total es entero, o 2 decimales en USD / totales con decimales)
 * usando el Método del Resto Mayor (Hamilton) para garantizar que la suma dé exactamente `montoTotalInput`.
 */
export function distributeBudgetFromWeights(montoTotalInput, itemsWithWeight, monedaInput = 'ARS') {
  if (!Array.isArray(itemsWithWeight) || itemsWithWeight.length === 0) {
    return [];
  }

  const total = Math.max(0, Number(montoTotalInput) || 0);
  const decimals = monedaInput === 'USD' ? 2 : Number.isInteger(total) ? 0 : 2;
  const factor = Math.pow(10, decimals);
  const totalUnits = Math.round(total * factor);

  const rawWeights = itemsWithWeight.map((item) =>
    Math.max(0, Number(item?.peso ?? item?.pesoPct ?? item?.weight ?? 0) || 0)
  );
  const sumWeights = rawWeights.reduce((acc, w) => acc + w, 0);

  if (totalUnits <= 0 || sumWeights <= 0) {
    return itemsWithWeight.map((item) => ({
      ...item,
      instrumentId: item.instrumentId,
      montoInput: 0,
      peso: 0,
      pesoPct: 0
    }));
  }

  const normalizedWeights = rawWeights.map((w) => w / sumWeights);
  const exactUnits = normalizedWeights.map((w) => totalUnits * w);
  const floorUnits = exactUnits.map((u) => Math.floor(u + 1e-12));
  let remainingUnits = totalUnits - floorUnits.reduce((acc, u) => acc + u, 0);

  const rankedIndices = exactUnits
    .map((u, idx) => ({
      idx,
      remainder: u - floorUnits[idx],
      weight: normalizedWeights[idx]
    }))
    .sort((a, b) => {
      if (Math.abs(b.remainder - a.remainder) > 1e-12) return b.remainder - a.remainder;
      if (Math.abs(b.weight - a.weight) > 1e-12) return b.weight - a.weight;
      return a.idx - b.idx;
    });

  for (let i = 0; i < rankedIndices.length && remainingUnits > 0; i++) {
    floorUnits[rankedIndices[i].idx] += 1;
    remainingUnits -= 1;
  }

  return itemsWithWeight.map((item, idx) => {
    const monto = Number((floorUnits[idx] / factor).toFixed(decimals));
    const peso = total > 0 ? monto / total : 0;
    return {
      ...item,
      instrumentId: item.instrumentId,
      montoInput: monto,
      peso,
      pesoPct: peso * 100
    };
  });
}

/**
 * Calcula cuánto asignarle a un activo específico (`targetInstrumentId`) para completar `montoObjetivoInput`,
 * o cómo repartir/rebalancear el remanente entre las asignaciones cuando no se indica `targetInstrumentId`.
 */
export function rebalanceRemainingAmount(
  montoObjetivoInput,
  allocations,
  targetInstrumentId = null,
  monedaInput = 'ARS'
) {
  const objetivo = Math.max(0, Number(montoObjetivoInput) || 0);
  const list = Array.isArray(allocations)
    ? allocations.map((item) => ({
        ...item,
        instrumentId: item.instrumentId,
        montoInput: Math.max(0, Number(item?.montoInput) || 0)
      }))
    : [];

  const hasDecimals =
    monedaInput === 'USD' ||
    !Number.isInteger(objetivo) ||
    list.some((item) => !Number.isInteger(item.montoInput));
  const decimals = hasDecimals ? 2 : 0;
  const roundClean = (val) => Number(Math.max(0, val).toFixed(decimals));

  const sumaPrevia = roundClean(list.reduce((acc, item) => acc + item.montoInput, 0));
  const rawRemanentePrevio = objetivo - sumaPrevia;
  const remanentePrevio = Math.abs(rawRemanentePrevio) < 1e-9 ? 0 : Number(rawRemanentePrevio.toFixed(decimals));

  // Caso 1: Asignar el remanente disponible a un instrumento puntual
  if (targetInstrumentId !== null && targetInstrumentId !== undefined && targetInstrumentId !== '') {
    const sumaOtros = list
      .filter((item) => item.instrumentId !== targetInstrumentId)
      .reduce((acc, item) => acc + item.montoInput, 0);
    const montoAsignadoTarget = roundClean(Math.max(0, objetivo - sumaOtros));

    const existsInList = list.some((item) => item.instrumentId === targetInstrumentId);
    const rawUpdated = existsInList
      ? list.map((item) =>
          item.instrumentId === targetInstrumentId ? { ...item, montoInput: montoAsignadoTarget } : item
        )
      : [...list, { instrumentId: targetInstrumentId, montoInput: montoAsignadoTarget }];

    const sumaFinal = roundClean(rawUpdated.reduce((acc, item) => acc + item.montoInput, 0));
    const rawRemFinal = objetivo - sumaFinal;
    const remanenteFinal = Math.abs(rawRemFinal) < 1e-9 ? 0 : Number(rawRemFinal.toFixed(decimals));

    const updatedAllocations = rawUpdated.map((item) => {
      const peso = sumaFinal > 0 ? item.montoInput / sumaFinal : 0;
      return {
        ...item,
        peso,
        pesoPct: peso * 100
      };
    });

    return {
      allocations: updatedAllocations,
      montoObjetivo: objetivo,
      sumaPrevia,
      remanentePrevio,
      montoAsignadoTarget,
      sumaFinal,
      remanenteFinal
    };
  }

  // Caso 2: Sin targetInstrumentId -> repartir remanente o rebalancear proporcionalmente al objetivo
  if (list.length === 0) {
    return {
      allocations: [],
      montoObjetivo: objetivo,
      sumaPrevia: 0,
      remanentePrevio: objetivo,
      montoAsignadoTarget: null,
      sumaFinal: 0,
      remanenteFinal: objetivo
    };
  }

  const effectiveMoneda = decimals === 2 ? 'USD' : 'ARS';
  let updatedAllocations;

  if (sumaPrevia <= 0) {
    // Todas las patas están en 0: repartir en partes iguales
    updatedAllocations = distributeBudgetFromWeights(
      objetivo,
      list.map((item) => ({ ...item, peso: 1 })),
      effectiveMoneda
    );
  } else {
    const zeroItems = list.filter((item) => item.montoInput === 0);
    if (remanentePrevio > 0 && zeroItems.length > 0) {
      // Hay remanente positivo y patas sin asignar: respetar montos cargados y repartir el resto entre las vacías
      const distributedZeros = distributeBudgetFromWeights(
        remanentePrevio,
        zeroItems.map((item) => ({ ...item, peso: 1 })),
        effectiveMoneda
      );
      let zeroIdx = 0;
      const merged = list.map((item) => {
        if (item.montoInput === 0) {
          const assigned = distributedZeros[zeroIdx++];
          return { ...item, montoInput: assigned.montoInput };
        }
        return { ...item };
      });
      const mergedSum = roundClean(merged.reduce((acc, item) => acc + item.montoInput, 0));
      updatedAllocations = merged.map((item) => {
        const peso = mergedSum > 0 ? item.montoInput / mergedSum : 0;
        return { ...item, peso, pesoPct: peso * 100 };
      });
    } else {
      // Rebalancear todas las patas proporcionalmente a sus pesos actuales
      updatedAllocations = distributeBudgetFromWeights(
        objetivo,
        list.map((item) => ({ ...item, peso: item.montoInput })),
        effectiveMoneda
      );
    }
  }

  const sumaFinal = roundClean(updatedAllocations.reduce((acc, item) => acc + item.montoInput, 0));
  const rawRemFinal = objetivo - sumaFinal;
  const remanenteFinal = Math.abs(rawRemFinal) < 1e-9 ? 0 : Number(rawRemFinal.toFixed(decimals));

  return {
    allocations: updatedAllocations,
    montoObjetivo: objetivo,
    sumaPrevia,
    remanentePrevio,
    montoAsignadoTarget: null,
    sumaFinal,
    remanenteFinal
  };
}

/**
 * Calcula cuánto genera de ganancia retirables a 30 días un activo individual:
 * - `retiroNominalARS`: toda la ganancia en pesos del mes (sin reinvertir inflación).
 * - `retiroSostenibleARS`: ganancia retirable cuidando el capital (reinvirtiendo inflación en activos ARS
 *   o manteniendo 100% intacto el capital en dólares en activos dolarizados).
 */
export function computeLegMonthlyCashflow(
  instrument,
  montoBrutoARS,
  vistaResultados,
  assumptions,
  scenario = 'esperado'
) {
  const cleanMonto = Math.max(0, Number(montoBrutoARS) || 0);
  const dolarMEP = Number(assumptions.dolarMEP) || 1661.9;
  const infMensual = (Number(assumptions.inflacionMensualPct) || 0) / 100;
  const varCCL = (Number(assumptions.variacionAnualCCLPct) || 0) / 100;
  const varMEP = (Number(assumptions.variacionAnualMEPPct) || 0) / 100;
  const mep30d = dolarMEP * Math.pow(1 + varMEP, 30 / 365);

  if (!instrument || cleanMonto <= 0) {
    return {
      retiroNominalARS: 0,
      retiroNominalUSD: 0,
      retiroNominalVista: 0,
      retiroSostenibleARS: 0,
      retiroSostenibleUSD: 0,
      retiroSostenibleVista: 0,
      tasaNominalMensualPct: 0,
      tasaSostenibleMensualPct: 0,
      erosionCapitalMensualARS: 0
    };
  }

  const horizon30d = { key: '30d', etiqueta: '30 días', dias: 30, meses: 1 };
  const sim30d = simulateSingleInstrumentHorizon(instrument, cleanMonto, 0, horizon30d, scenario, assumptions);
  const capital30dARS = sim30d.capitalFinalNominalARS;

  const gananciaBrutaARS = capital30dARS - cleanMonto;
  const retiroNominalARS = Math.max(0, gananciaBrutaARS);

  let umbralCapitalProtegidoARS;
  if (ARS_FIXED_FAMILIES.has(instrument.familia)) {
    umbralCapitalProtegidoARS = cleanMonto * (1 + infMensual);
  } else if (instrument.familia === 'cedear' || instrument.familia === 'merval') {
    umbralCapitalProtegidoARS = cleanMonto * Math.pow(1 + varCCL, 30 / 365);
  } else {
    umbralCapitalProtegidoARS = cleanMonto * Math.pow(1 + varMEP, 30 / 365);
  }

  const excedenteSostenibleARS = capital30dARS - umbralCapitalProtegidoARS;
  const retiroSostenibleARS = Math.max(0, excedenteSostenibleARS);
  const erosionCapitalMensualARS = Math.max(0, cleanMonto * (1 + infMensual) - (capital30dARS - retiroNominalARS));

  const toView30d = (arsVal) => {
    if (vistaResultados === 'USD_MEP') return mep30d > 0 ? arsVal / mep30d : 0;
    if (vistaResultados === 'REAL_ARS') return arsVal / (1 + infMensual);
    return arsVal;
  };

  return {
    retiroNominalARS,
    retiroNominalUSD: mep30d > 0 ? retiroNominalARS / mep30d : 0,
    retiroNominalVista: toView30d(retiroNominalARS),
    retiroSostenibleARS,
    retiroSostenibleUSD: mep30d > 0 ? retiroSostenibleARS / mep30d : 0,
    retiroSostenibleVista: toView30d(retiroSostenibleARS),
    tasaNominalMensualPct: (retiroNominalARS / cleanMonto) * 100,
    tasaSostenibleMensualPct: (retiroSostenibleARS / cleanMonto) * 100,
    erosionCapitalMensualARS
  };
}

function buildRentaMensualSummary({
  mode,
  instrument,
  rawLegs,
  montoBrutoARS,
  monedaInput,
  vistaResultados,
  assumptions,
  gastoMensualObjetivoInput = 0,
  modoRetiro = 'nominal' // 'nominal' | 'sostenible'
}) {
  const dolarMEP = Number(assumptions.dolarMEP) || 1661.9;
  const infMensual = (Number(assumptions.inflacionMensualPct) || 0) / 100;
  const portfolioAssumptions = {
    ...assumptions,
    tnaOverride: null,
    tirOverride: null,
    temOverride: null,
    retornoUSDOverride: null
  };

  const evalForBaseAndScenario = (baseARS, sc) => {
    if (baseARS <= 0) {
      return {
        retiroNominalARS: 0,
        retiroNominalUSD: 0,
        retiroNominalVista: 0,
        retiroSostenibleARS: 0,
        retiroSostenibleUSD: 0,
        retiroSostenibleVista: 0
      };
    }

    if (mode === 'mix' || mode === 'custom') {
      const legs = Array.isArray(rawLegs) ? rawLegs : [];
      const sumWeights = legs.reduce((acc, l) => acc + (l.peso || 0), 0);
      if (!legs.length) {
        return {
          retiroNominalARS: 0,
          retiroNominalUSD: 0,
          retiroNominalVista: 0,
          retiroSostenibleARS: 0,
          retiroSostenibleUSD: 0,
          retiroSostenibleVista: 0
        };
      }
      return legs.reduce(
        (acc, leg) => {
          const w = sumWeights > 0 ? leg.peso / sumWeights : 1 / legs.length;
          const m = computeLegMonthlyCashflow(
            leg.instrument,
            baseARS * w,
            vistaResultados,
            portfolioAssumptions,
            sc
          );
          acc.retiroNominalARS += m.retiroNominalARS;
          acc.retiroNominalUSD += m.retiroNominalUSD;
          acc.retiroNominalVista += m.retiroNominalVista;
          acc.retiroSostenibleARS += m.retiroSostenibleARS;
          acc.retiroSostenibleUSD += m.retiroSostenibleUSD;
          acc.retiroSostenibleVista += m.retiroSostenibleVista;
          return acc;
        },
        {
          retiroNominalARS: 0,
          retiroNominalUSD: 0,
          retiroNominalUSD_mep: 0,
          retiroNominalVista: 0,
          retiroSostenibleARS: 0,
          retiroSostenibleUSD: 0,
          retiroSostenibleVista: 0
        }
      );
    }

    return computeLegMonthlyCashflow(instrument, baseARS, vistaResultados, assumptions, sc);
  };

  const porEscenario = {
    conservador: evalForBaseAndScenario(montoBrutoARS, 'conservador'),
    esperado: evalForBaseAndScenario(montoBrutoARS, 'esperado'),
    optimista: evalForBaseAndScenario(montoBrutoARS, 'optimista')
  };

  const esp = porEscenario.esperado;
  const esSostenible = modoRetiro === 'sostenible';
  const retiroElegidoARS = esSostenible ? esp.retiroSostenibleARS : esp.retiroNominalARS;
  const retiroElegidoUSD = esSostenible ? esp.retiroSostenibleUSD : esp.retiroNominalUSD;
  const retiroElegidoVista = esSostenible ? esp.retiroSostenibleVista : esp.retiroNominalVista;

  // Referencia sobre $10M ARS para poder estimar el capital necesario aun si el usuario puso $0 o un monto chico
  const refCapitalARS = montoBrutoARS >= 500_000 ? montoBrutoARS : 10_000_000;
  const refEval = montoBrutoARS >= 500_000 ? esp : evalForBaseAndScenario(refCapitalARS, 'esperado');
  const tasaNominalRef = refCapitalARS > 0 ? refEval.retiroNominalARS / refCapitalARS : 0;
  const tasaSostenibleRef = refCapitalARS > 0 ? refEval.retiroSostenibleARS / refCapitalARS : 0;
  const tasaActivaRef = esSostenible ? tasaSostenibleRef : tasaNominalRef;

  const gastoObjetivoClean = Math.max(0, Number(gastoMensualObjetivoInput) || 0);
  const gastoObjetivoARS = normalizeInputToARS(gastoObjetivoClean, monedaInput, dolarMEP);
  const gastoObjetivoVista = convertOutputDisplay(gastoObjetivoARS, 0, vistaResultados, assumptions);

  const coberturaPct =
    gastoObjetivoARS > 0 ? Math.min(999, (retiroElegidoARS / gastoObjetivoARS) * 100) : null;
  const faltanteMensualARS = Math.max(0, gastoObjetivoARS - retiroElegidoARS);
  const faltanteMensualVista = Math.max(0, gastoObjetivoVista - retiroElegidoVista);

  const capitalNecesarioARS =
    gastoObjetivoARS > 0 && tasaActivaRef > 0.0001 ? gastoObjetivoARS / tasaActivaRef : null;
  const capitalNecesarioInput =
    capitalNecesarioARS !== null
      ? monedaInput === 'USD'
        ? Math.ceil(capitalNecesarioARS / dolarMEP)
        : Math.ceil(capitalNecesarioARS / 1000) * 1000
      : null;

  // Poder adquisitivo del capital al cabo de 12 meses si se retira todo lo nominal cada mes
  const poderCompraCapital12mNominalPct = (1 / Math.pow(1 + infMensual, 12)) * 100;
  const perdidaPoderCompra12mPct = Math.max(0, 100 - poderCompraCapital12mNominalPct);

  return {
    modoRetiro,
    retiroElegidoARS,
    retiroElegidoUSD,
    retiroElegidoVista,
    porDiaARS: retiroElegidoARS / 30,
    porDiaVista: retiroElegidoVista / 30,
    porSemanaVista: retiroElegidoVista / (30 / 7),
    retiroNominalARS: esp.retiroNominalARS,
    retiroNominalUSD: esp.retiroNominalUSD,
    retiroNominalVista: esp.retiroNominalVista,
    retiroSostenibleARS: esp.retiroSostenibleARS,
    retiroSostenibleUSD: esp.retiroSostenibleUSD,
    retiroSostenibleVista: esp.retiroSostenibleVista,
    tasaMensualNominalPct: tasaNominalRef * 100,
    tasaMensualSosteniblePct: tasaSostenibleRef * 100,
    poderCompraCapital12mNominalPct,
    perdidaPoderCompra12mPct,
    porEscenario,
    metaGastos: {
      gastoObjetivoInput: gastoObjetivoClean,
      gastoObjetivoARS,
      gastoObjetivoVista,
      coberturaPct,
      faltanteMensualARS,
      faltanteMensualVista,
      capitalNecesarioARS,
      capitalNecesarioInput
    }
  };
}

/**
 * Construye la simulación multi-activo compartida para `mode: 'mix'` y `mode: 'custom'`,
 * incluyendo `compraHoyMix` enriquecido (desglose 1 año y mensual por pata), `carteraResumen` y `rentaMensual`.
 */
function runPortfolioSimulation({
  mode,
  tituloActivo,
  subtituloActivo,
  rawLegs,
  sumaMontoInput,
  sumaMontoBrutoARS,
  montoObjetivoInput,
  montoObjetivoARS,
  monedaInput,
  vistaResultados,
  assumptions,
  gastoMensualObjetivoInput = 0,
  modoRetiro = 'nominal'
}) {
  const portfolioAssumptions = {
    ...assumptions,
    tnaOverride: null,
    tirOverride: null,
    temOverride: null,
    retornoUSDOverride: null
  };

  const horizon1y = HORIZONS.find((h) => h.key === '1y') || { key: '1y', etiqueta: '1 año', dias: 365, meses: 12 };

  const legsToday = rawLegs.map((leg) => {
    const compra = getPurchaseTodaySummary(leg.instrument, leg.montoAsignadoARS, portfolioAssumptions);
    const capitalInicialVista = convertOutputDisplay(leg.montoAsignadoARS, 0, vistaResultados, assumptions);
    const rentaMensualPata = computeLegMonthlyCashflow(
      leg.instrument,
      leg.montoAsignadoARS,
      vistaResultados,
      portfolioAssumptions
    );

    const sim1y = simulateSingleInstrumentHorizon(
      leg.instrument,
      leg.montoAsignadoARS,
      leg.aporteBrutoARS,
      horizon1y,
      'esperado',
      portfolioAssumptions
    );
    const aportado1yVista = computeContributedInView(
      leg.montoAsignadoARS,
      leg.aporteBrutoARS,
      horizon1y.meses,
      vistaResultados,
      assumptions
    );
    const proyeccion1yVista = convertOutputDisplay(
      sim1y.capitalFinalNominalARS,
      horizon1y.dias,
      vistaResultados,
      assumptions
    );
    const ganancia1yVista = proyeccion1yVista - aportado1yVista;
    const rendimiento1yPct = aportado1yVista > 0 ? (ganancia1yVista / aportado1yVista) * 100 : 0;

    return {
      ...leg.extraProps,
      instrumentId: leg.instrumentId,
      peso: leg.peso,
      pesoPct: leg.peso * 100,
      etiqueta: leg.etiqueta,
      montoAsignadoInput: leg.montoAsignadoInput,
      montoAsignadoARS: leg.montoAsignadoARS,
      aporteBrutoARS: leg.aporteBrutoARS,
      capitalInicialVista,
      aportado1yVista,
      proyeccion1yVista,
      ganancia1yVista,
      rendimiento1yPct,
      rentaMensualPata,
      instrument: leg.instrument,
      compra
    };
  });

  const comisionTotalARS = legsToday.reduce((acc, l) => acc + l.compra.comisionARS, 0);
  const sobranteTotalARS = legsToday.reduce((acc, l) => acc + l.compra.sobranteARS, 0);
  const invertidoTotalARS = legsToday.reduce((acc, l) => acc + l.compra.montoInvertidoARS, 0);
  const portfolioAporteBrutoARS = rawLegs.reduce((acc, l) => acc + l.aporteBrutoARS, 0);

  const rawDiffInput = montoObjetivoInput - sumaMontoInput;
  const diferenciaPresupuestoInput = Math.abs(rawDiffInput) < 1e-9 ? 0 : rawDiffInput;
  const rawDiffARS = montoObjetivoARS - sumaMontoBrutoARS;
  const diferenciaPresupuestoARS = Math.abs(rawDiffARS) < 1e-7 ? 0 : rawDiffARS;

  const cantidadActivos = legsToday.filter((l) => l.montoAsignadoARS > 0).length;
  const exposicionARS_Pct =
    sumaMontoBrutoARS > 0
      ? legsToday.reduce(
          (acc, l) => acc + (ARS_FIXED_FAMILIES.has(l.instrument.familia) ? l.peso * 100 : 0),
          0
        )
      : 0;
  const exposicionDolarizada_Pct =
    sumaMontoBrutoARS > 0
      ? legsToday.reduce(
          (acc, l) => acc + (DOLLARIZED_FAMILIES.has(l.instrument.familia) ? l.peso * 100 : 0),
          0
        )
      : 0;
  const riesgoScore =
    sumaMontoBrutoARS > 0
      ? legsToday.reduce((acc, l) => acc + l.peso * (RISK_SCORE_MAP[l.instrument.riesgo] ?? 55), 0)
      : 0;
  const riesgoEtiqueta = getRiskLabelFromScore(riesgoScore);

  const carteraResumen = {
    cantidadActivos,
    montoTotalAsignadoInput: sumaMontoInput,
    montoTotalAsignadoARS: sumaMontoBrutoARS,
    diferenciaPresupuestoInput,
    diferenciaPresupuestoARS,
    exposicionARS_Pct,
    exposicionDolarizada_Pct,
    riesgoScore,
    riesgoEtiqueta
  };

  const proyecciones = HORIZONS.map((horizon) => {
    const escenarios = {};
    const aportadoEnVista = computeContributedInView(
      sumaMontoBrutoARS,
      portfolioAporteBrutoARS,
      horizon.meses,
      vistaResultados,
      assumptions
    );

    for (const sc of SCENARIOS) {
      let sumaFinalARS = 0;
      let sumaAportadoARS = 0;

      for (const leg of rawLegs) {
        const resLeg = simulateSingleInstrumentHorizon(
          leg.instrument,
          leg.montoAsignadoARS,
          leg.aporteBrutoARS,
          horizon,
          sc,
          portfolioAssumptions
        );
        sumaFinalARS += resLeg.capitalFinalNominalARS;
        sumaAportadoARS += resLeg.capitalAportadoBrutoARS;
      }

      const capitalFinalVista = convertOutputDisplay(sumaFinalARS, horizon.dias, vistaResultados, assumptions);
      const gananciaVista = capitalFinalVista - aportadoEnVista;
      const rendimientoPct = aportadoEnVista > 0 ? (gananciaVista / aportadoEnVista) * 100 : 0;

      escenarios[sc] = {
        capitalFinalNominalARS: sumaFinalARS,
        capitalAportadoBrutoARS: sumaAportadoARS,
        capitalFinalVista,
        aportadoVista: aportadoEnVista,
        gananciaVista,
        rendimientoPct
      };
    }

    return {
      ...horizon,
      escenarios
    };
  });

  const serieMensual = buildMonthlyChartSeries({
    mode,
    portfolioLegs: rawLegs,
    montoBrutoARS: sumaMontoBrutoARS,
    aporteBrutoARS: portfolioAporteBrutoARS,
    vistaResultados,
    assumptions
  });

  const finalTitulo =
    tituloActivo ||
    (cantidadActivos > 0
      ? `Cartera Personalizada (${cantidadActivos} ${cantidadActivos === 1 ? 'activo' : 'activos'})`
      : 'Cartera Personalizada');
  const finalSubtitulo =
    subtituloActivo ||
    (cantidadActivos > 0
      ? `Perfil ${riesgoEtiqueta} · ${exposicionARS_Pct.toFixed(0)}% ARS / ${exposicionDolarizada_Pct.toFixed(0)}% Dolarizado`
      : 'Asigná montos a uno o más instrumentos para simular tu cartera a medida.');

  const rentaMensual = buildRentaMensualSummary({
    mode,
    rawLegs,
    montoBrutoARS: sumaMontoBrutoARS,
    monedaInput,
    vistaResultados,
    assumptions,
    gastoMensualObjetivoInput,
    modoRetiro
  });

  return {
    mode,
    tituloActivo: finalTitulo,
    subtituloActivo: finalSubtitulo,
    montoBrutoARS: sumaMontoBrutoARS,
    aporteBrutoARS: portfolioAporteBrutoARS,
    diferenciaPresupuestoInput,
    diferenciaPresupuestoARS,
    capitalInicialVista: convertOutputDisplay(sumaMontoBrutoARS, 0, vistaResultados, assumptions),
    compraHoyMix: {
      comisionTotalARS,
      sobranteTotalARS,
      invertidoTotalARS,
      patas: legsToday
    },
    carteraResumen,
    rentaMensual,
    proyecciones,
    serieMensual
  };
}

/**
 * Ejecuta la simulación completa (Compra Hoy + Renta Mensual para Gastos + 3 Plazos x 3 Escenarios + Serie mensual)
 * soportando instrumento individual ('single'), Mix Automático ('mix') y Cartera Personalizada ('custom').
 */
export function runFullSimulation({
  mode, // 'single' | 'mix' | 'custom'
  instrument,
  mixProfile,
  customAllocations,
  catalogMap,
  montoInput,
  monedaInput,
  aporteMensualInput,
  gastoMensualObjetivoInput = 0,
  modoRetiro = 'nominal', // 'nominal' | 'sostenible'
  vistaResultados, // 'ARS' | 'USD_MEP' | 'REAL_ARS'
  assumptions
}) {
  const dolarMEP = Number(assumptions.dolarMEP) || 1661.9;
  const montoObjetivoInput = Number(montoInput) || 0;
  const montoBrutoARS = normalizeInputToARS(montoInput, monedaInput, dolarMEP);
  const aporteBrutoARS = normalizeInputToARS(aporteMensualInput, monedaInput, dolarMEP);

  const convertBaseToday = (arsValue) =>
    convertOutputDisplay(arsValue, 0, vistaResultados, assumptions);

  if (mode === 'custom') {
    const rawList = Array.isArray(customAllocations) ? customAllocations : [];
    const validItems = rawList.filter(
      (item) =>
        item &&
        typeof item.instrumentId === 'string' &&
        catalogMap?.has(item.instrumentId) &&
        item.montoInput !== null &&
        item.montoInput !== undefined &&
        Number.isFinite(Number(item.montoInput)) &&
        Number(item.montoInput) >= 0
    );

    const sumaMontoInput = validItems.reduce((acc, item) => acc + Number(item.montoInput), 0);
    const sumaMontoBrutoARS = normalizeInputToARS(sumaMontoInput, monedaInput, dolarMEP);

    const rawLegs = validItems.map((item) => {
      const inst = catalogMap.get(item.instrumentId);
      const legMontoInput = Number(item.montoInput);
      const legMontoBrutoARS = normalizeInputToARS(legMontoInput, monedaInput, dolarMEP);
      const peso = sumaMontoBrutoARS > 0 ? legMontoBrutoARS / sumaMontoBrutoARS : 0;
      const legAporteBrutoARS =
        item.aporteInput !== undefined && item.aporteInput !== null
          ? normalizeInputToARS(item.aporteInput, monedaInput, dolarMEP)
          : aporteBrutoARS * peso;

      return {
        instrumentId: item.instrumentId,
        instrument: inst,
        peso,
        etiqueta: item.etiqueta || `${(peso * 100).toFixed(1)}% ${inst.nombre}`,
        montoAsignadoInput: legMontoInput,
        montoAsignadoARS: legMontoBrutoARS,
        aporteBrutoARS: legAporteBrutoARS,
        extraProps: {
          ...(item.aporteInput !== undefined && item.aporteInput !== null
            ? { aporteInput: Number(item.aporteInput) || 0 }
            : {})
        }
      };
    });

    return runPortfolioSimulation({
      mode: 'custom',
      tituloActivo: null,
      subtituloActivo: null,
      rawLegs,
      sumaMontoInput,
      sumaMontoBrutoARS,
      montoObjetivoInput,
      montoObjetivoARS: montoBrutoARS,
      monedaInput,
      vistaResultados,
      assumptions,
      gastoMensualObjetivoInput,
      modoRetiro
    });
  }

  if (mode === 'mix' && mixProfile) {
    const baseInputClean = Math.max(0, montoObjetivoInput);
    const validComp = mixProfile.composicion.filter((leg) => catalogMap?.has(leg.instrumentId));

    const rawLegs = validComp.map((leg) => {
      const inst = catalogMap.get(leg.instrumentId);
      const legMontoInput = baseInputClean * leg.peso;
      const legMontoARS = montoBrutoARS * leg.peso;
      const legAporteARS = aporteBrutoARS * leg.peso;
      return {
        instrumentId: leg.instrumentId,
        instrument: inst,
        peso: leg.peso,
        etiqueta: leg.etiqueta,
        montoAsignadoInput: legMontoInput,
        montoAsignadoARS: legMontoARS,
        aporteBrutoARS: legAporteARS,
        extraProps: { ...leg }
      };
    });

    const sumaMontoInput = rawLegs.reduce((acc, l) => acc + l.montoAsignadoInput, 0);
    const sumaMontoBrutoARS = rawLegs.reduce((acc, l) => acc + l.montoAsignadoARS, 0);

    return runPortfolioSimulation({
      mode: 'mix',
      tituloActivo: mixProfile.nombre,
      subtituloActivo: mixProfile.descripcion,
      rawLegs,
      sumaMontoInput,
      sumaMontoBrutoARS,
      montoObjetivoInput,
      montoObjetivoARS: montoBrutoARS,
      monedaInput,
      vistaResultados,
      assumptions,
      gastoMensualObjetivoInput,
      modoRetiro
    });
  }

  // Modo instrumento único
  const compraHoy = getPurchaseTodaySummary(instrument, montoBrutoARS, assumptions);
  const rentaMensual = buildRentaMensualSummary({
    mode: 'single',
    instrument,
    montoBrutoARS,
    monedaInput,
    vistaResultados,
    assumptions,
    gastoMensualObjetivoInput,
    modoRetiro
  });

  const proyecciones = HORIZONS.map((horizon) => {
    const escenarios = {};
    const aportadoEnVista = computeContributedInView(
      montoBrutoARS,
      aporteBrutoARS,
      horizon.meses,
      vistaResultados,
      assumptions
    );

    for (const sc of SCENARIOS) {
      const sim = simulateSingleInstrumentHorizon(
        instrument,
        montoBrutoARS,
        aporteBrutoARS,
        horizon,
        sc,
        assumptions
      );

      const capitalFinalVista = convertOutputDisplay(
        sim.capitalFinalNominalARS,
        horizon.dias,
        vistaResultados,
        assumptions
      );
      const gananciaVista = capitalFinalVista - aportadoEnVista;
      const rendimientoPct = aportadoEnVista > 0 ? (gananciaVista / aportadoEnVista) * 100 : 0;

      escenarios[sc] = {
        ...sim,
        capitalFinalVista,
        aportadoVista: aportadoEnVista,
        gananciaVista,
        rendimientoPct
      };
    }

    return {
      ...horizon,
      escenarios
    };
  });

  const serieMensual = buildMonthlyChartSeries({
    mode: 'single',
    instrument,
    montoBrutoARS,
    aporteBrutoARS,
    vistaResultados,
    assumptions
  });

  return {
    mode: 'single',
    instrument,
    tituloActivo: instrument.nombre,
    subtituloActivo: instrument.descripcionCorta,
    montoBrutoARS,
    aporteBrutoARS,
    capitalInicialVista: convertBaseToday(montoBrutoARS),
    compraHoy,
    rentaMensual,
    proyecciones,
    serieMensual
  };
}

function buildMonthlyChartSeries({
  mode,
  instrument,
  portfolioLegs,
  montoBrutoARS,
  aporteBrutoARS,
  vistaResultados,
  assumptions
}) {
  const checkpoints = [
    { label: 'Hoy', dias: 0, meses: 0 },
    { label: '1M', dias: 30, meses: 1 },
    { label: '3M', dias: 90, meses: 3 },
    { label: '6M', dias: 180, meses: 6 },
    { label: '9M', dias: 270, meses: 9 },
    { label: '12M', dias: 365, meses: 12 }
  ];

  const portfolioAssumptions = {
    ...assumptions,
    tnaOverride: null,
    tirOverride: null,
    temOverride: null,
    retornoUSDOverride: null
  };

  const labels = checkpoints.map((c) => c.label);
  const dataConservador = [];
  const dataEsperado = [];
  const dataOptimista = [];
  const dataAportado = [];

  for (const cp of checkpoints) {
    if (cp.dias === 0) {
      const inicialVista = convertOutputDisplay(montoBrutoARS, 0, vistaResultados, assumptions);
      dataConservador.push(inicialVista);
      dataEsperado.push(inicialVista);
      dataOptimista.push(inicialVista);
      dataAportado.push(inicialVista);
      continue;
    }

    dataAportado.push(
      computeContributedInView(montoBrutoARS, aporteBrutoARS, cp.meses, vistaResultados, assumptions)
    );

    for (const [sc, arr] of [
      ['conservador', dataConservador],
      ['esperado', dataEsperado],
      ['optimista', dataOptimista]
    ]) {
      let totalARS = 0;
      if ((mode === 'mix' || mode === 'custom') && Array.isArray(portfolioLegs)) {
        for (const leg of portfolioLegs) {
          const r = simulateSingleInstrumentHorizon(
            leg.instrument,
            leg.montoAsignadoARS,
            leg.aporteBrutoARS,
            cp,
            sc,
            portfolioAssumptions
          );
          totalARS += r.capitalFinalNominalARS;
        }
      } else {
        const r = simulateSingleInstrumentHorizon(instrument, montoBrutoARS, aporteBrutoARS, cp, sc, assumptions);
        totalARS = r.capitalFinalNominalARS;
      }
      arr.push(convertOutputDisplay(totalARS, cp.dias, vistaResultados, assumptions));
    }
  }

  return {
    labels,
    conservador: dataConservador,
    esperado: dataEsperado,
    optimista: dataOptimista,
    aportado: dataAportado
  };
}
