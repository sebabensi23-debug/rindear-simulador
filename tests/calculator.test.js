import assert from 'node:assert/strict';
import { buildInstrumentsCatalog, AUTO_MIX_PROFILES, CEDEARS_DICTIONARY } from '../data/instruments.js';
import { cloneInitialMarketState, loadLiveMarketData } from '../services/marketService.js';
import {
  HORIZONS,
  SCENARIOS,
  computeBrokerCommissionRate,
  normalizeInputToARS,
  convertOutputDisplay,
  calculateLecapToday,
  calculateCedearToday,
  calculateDailyCompoundToday,
  calculateUsdTirToday,
  calculateMervalToday,
  calculateCryptoToday,
  simulateSingleInstrumentHorizon,
  getPurchaseTodaySummary,
  distributeBudgetFromWeights,
  rebalanceRemainingAmount,
  runFullSimulation
} from '../engine/calculator.js';

const market = cloneInitialMarketState();
const catalog = buildInstrumentsCatalog(market);
const catalogMap = new Map(catalog.map((i) => [i.id, i]));

const baseAssumptions = {
  dolarMEP: 1661.9,
  dolarCCL: 1751.3,
  inflacionMensualPct: 2.3,
  variacionAnualCCLPct: 22.0,
  variacionAnualMEPPct: 21.0,
  incluirComisionBroker: false,
  comisionBrokerPct: 0.5,
  ivaComisionPct: 21.0,
  remunerarSobranteFci: false,
  tnaFciSobrante: 0.285,
  tnaOverride: null,
  tirOverride: null,
  temOverride: null,
  retornoUSDOverride: null
};

// 0. Verificar que todos los exports requeridos existan
assert.equal(HORIZONS.length, 3);
assert.equal(SCENARIOS.length, 3);
for (const fn of [
  computeBrokerCommissionRate,
  normalizeInputToARS,
  convertOutputDisplay,
  calculateLecapToday,
  calculateCedearToday,
  calculateDailyCompoundToday,
  calculateUsdTirToday,
  calculateMervalToday,
  calculateCryptoToday,
  simulateSingleInstrumentHorizon,
  getPurchaseTodaySummary,
  distributeBudgetFromWeights,
  rebalanceRemainingAmount,
  runFullSimulation
]) {
  assert.equal(typeof fn, 'function');
}

// 1. Verificar diccionario completo de CEDEARs (ratios oficiales)
const expectedRatios = { SPY: 20, QQQ: 20, KO: 5, AAPL: 20, MSFT: 30, NVDA: 24, TSLA: 15, MELI: 120 };
for (const [ticker, ratio] of Object.entries(expectedRatios)) {
  assert.equal(CEDEARS_DICTIONARY[ticker].ratio, ratio, `Ratio incorrecto para ${ticker}`);
}

// 2. Verificar fórmula exacta de Lecaps
const lecapRes = calculateLecapToday(1_000_000, { precioActual: 107.27, pagoFinal: 112.75, diasAlVencimiento: 64 });
assert.ok(Math.abs((lecapRes.nominales ?? lecapRes.cantidad) - (1_000_000 / 107.27) * 100) < 1e-6);
assert.ok(Math.abs(lecapRes.tasaDirecta - (112.75 / 107.27 - 1)) < 1e-9);
assert.ok(Math.abs(lecapRes.tem - (Math.pow(112.75 / 107.27, 30 / 64) - 1)) < 1e-9);

// 3. Verificar fórmula exacta de CEDEARs (cantidad entera + sobrante en pesos)
const spy = catalogMap.get('CEDEAR_SPY');
const spyToday = calculateCedearToday(100_000, spy.params, 1751.3);
const expectedPrecioARS = (spy.params.precioUSD / 20) * 1751.3;
const expectedEnteros = Math.floor(100_000 / expectedPrecioARS);
assert.equal(spyToday.cantidad, expectedEnteros);
assert.ok(Math.abs(spyToday.sobranteARS - (100_000 - expectedEnteros * expectedPrecioARS)) < 1e-6);

// Verificar doble efecto USD + CCL a 1 año (sin DCA) y sobrante líquido a 0% por defecto
const spySim = runFullSimulation({
  mode: 'single',
  instrument: spy,
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: baseAssumptions
});
const p1y = spySim.proyecciones.find((p) => p.key === '1y').escenarios.esperado;
const expectedActivos1y =
  spySim.compraHoy.cantidad *
  spySim.compraHoy.precioUnitarioARS *
  Math.pow(1 + 0.09, 365 / 365) *
  (1 + 0.22);
assert.ok(Math.abs(p1y.valorActivosARS - expectedActivos1y) < 1e-4, 'Fórmula CEDEAR 1 año debe ser exacta');
assert.ok(
  Math.abs(p1y.sobranteFinalARS - spySim.compraHoy.sobranteARS) < 1e-6,
  'Con remunerarSobranteFci=false el sobrante debe quedar en efectivo a 0%'
);

// 3b. Verificar remunerarSobranteFci = true en CEDEAR y Acción Merval (lump sum y DCA)
const spySimSobranteFci = runFullSimulation({
  mode: 'single',
  instrument: spy,
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: { ...baseAssumptions, remunerarSobranteFci: true, tnaFciSobrante: 0.285 }
});
const p1ySobranteFci = spySimSobranteFci.proyecciones.find((p) => p.key === '1y').escenarios.esperado;
const expectedSobranteCompuesto1y = spySim.compraHoy.sobranteARS * Math.pow(1 + 0.285 / 365, 365);
assert.ok(
  Math.abs(p1ySobranteFci.sobranteFinalARS - expectedSobranteCompuesto1y) < 1e-6,
  'Con remunerarSobranteFci=true el sobrante CEDEAR debe capitalizar diariamente a TNA FCI'
);
assert.ok(
  Math.abs(p1ySobranteFci.capitalFinalNominalARS - (expectedActivos1y + expectedSobranteCompuesto1y)) < 1e-4
);

const ggal = catalogMap.get('ACCION_GGAL');
const ggalSim0 = runFullSimulation({
  mode: 'single',
  instrument: ggal,
  catalogMap,
  montoInput: 100_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: { ...baseAssumptions, remunerarSobranteFci: false }
});
const ggalSimFci = runFullSimulation({
  mode: 'single',
  instrument: ggal,
  catalogMap,
  montoInput: 100_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: { ...baseAssumptions, remunerarSobranteFci: true, tnaFciSobrante: 0.30 }
});
const ggalSobranteHoy = ggalSim0.compraHoy.sobranteARS;
assert.ok(ggalSobranteHoy > 0, 'GGAL con $100.000 debe dejar sobrante positivo para testear FCI');
const ggal180_0 = ggalSim0.proyecciones.find((p) => p.key === '6m').escenarios.esperado;
const ggal180_Fci = ggalSimFci.proyecciones.find((p) => p.key === '6m').escenarios.esperado;
assert.ok(
  Math.abs(ggal180_Fci.sobranteFinalARS - ggalSobranteHoy * Math.pow(1 + 0.30 / 365, 180)) < 1e-6,
  'Sobrante en Merval debe capitalizar a tnaFciSobrante personalizada'
);
assert.ok(ggal180_Fci.capitalFinalNominalARS > ggal180_0.capitalFinalNominalARS);

// 4. Verificar FCI Money Market capitalización diaria y 0% comisión aun con toggle de bróker activo
const fci = catalogMap.get('FCI_MM');
const fciSim = runFullSimulation({
  mode: 'single',
  instrument: fci,
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: { ...baseAssumptions, incluirComisionBroker: true }
});
assert.equal(fciSim.compraHoy.comisionARS, 0, 'FCI no cobra comisión de compra de bróker');
const expectedFci30d = 1_000_000 * Math.pow(1 + 0.285 / 365, 30);
assert.ok(Math.abs(fciSim.proyecciones[0].escenarios.esperado.capitalFinalVista - expectedFci30d) < 1e-4);

// 5. Verificar ONs en USD MEP (conversión MEP + TIR 8%)
const on = catalogMap.get('ON_CORP');
const onSimUSD = runFullSimulation({
  mode: 'single',
  instrument: on,
  catalogMap,
  montoInput: 1000,
  monedaInput: 'USD',
  aporteMensualInput: 0,
  vistaResultados: 'USD_MEP',
  assumptions: baseAssumptions
});
assert.ok(Math.abs(onSimUSD.proyecciones[2].escenarios.esperado.capitalFinalVista - 1080) < 1e-6);

// 6. Verificar Mix Automático Equilibrado + carteraResumen enriquecido
const mixSim = runFullSimulation({
  mode: 'mix',
  mixProfile: AUTO_MIX_PROFILES.equilibrado,
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 100_000,
  vistaResultados: 'REAL_ARS',
  assumptions: { ...baseAssumptions, incluirComisionBroker: true }
});
assert.equal(mixSim.compraHoyMix.patas.length, 3);
assert.ok(
  mixSim.proyecciones[2].escenarios.optimista.capitalFinalVista >
    mixSim.proyecciones[2].escenarios.conservador.capitalFinalVista
);
assert.equal(mixSim.carteraResumen.cantidadActivos, 3);
assert.equal(mixSim.carteraResumen.diferenciaPresupuestoInput, 0);
assert.ok(Math.abs(mixSim.carteraResumen.exposicionARS_Pct - 50) < 1e-9);
assert.ok(Math.abs(mixSim.carteraResumen.exposicionDolarizada_Pct - 50) < 1e-9);
assert.ok(Math.abs(mixSim.carteraResumen.riesgoScore - (0.5 * 22 + 0.5 * 55)) < 1e-9);
assert.equal(mixSim.carteraResumen.riesgoEtiqueta, 'Moderado');

// 7. Verificar mode: 'custom' con 3 inversiones de distintos montos en ARS
const custom3ARS = runFullSimulation({
  mode: 'custom',
  customAllocations: [
    { instrumentId: 'LECAP_S31E7', montoInput: 500_000 },
    { instrumentId: 'CEDEAR_SPY', montoInput: 350_000 },
    { instrumentId: 'CRIPTO_BTC', montoInput: 150_000 }
  ],
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: baseAssumptions
});
assert.equal(custom3ARS.mode, 'custom');
assert.equal(custom3ARS.compraHoyMix.patas.length, 3);
assert.equal(custom3ARS.carteraResumen.cantidadActivos, 3);
assert.equal(custom3ARS.carteraResumen.montoTotalAsignadoInput, 1_000_000);
assert.equal(custom3ARS.carteraResumen.montoTotalAsignadoARS, 1_000_000);
assert.equal(custom3ARS.diferenciaPresupuestoInput, 0);
assert.equal(custom3ARS.diferenciaPresupuestoARS, 0);
assert.ok(Math.abs(custom3ARS.carteraResumen.exposicionARS_Pct - 50) < 1e-9);
assert.ok(Math.abs(custom3ARS.carteraResumen.exposicionDolarizada_Pct - 50) < 1e-9);
// Score: 0.50*22 + 0.35*55 + 0.15*88 = 11 + 19.25 + 13.2 = 43.45 -> Moderado
assert.ok(Math.abs(custom3ARS.carteraResumen.riesgoScore - 43.45) < 1e-9);
assert.equal(custom3ARS.carteraResumen.riesgoEtiqueta, 'Moderado');

// Verificar desglose individual a 1 año por pata y aditividad exacta con el total de cartera
const sumaProy1yPatas = custom3ARS.compraHoyMix.patas.reduce((acc, p) => acc + p.proyeccion1yVista, 0);
const sumaGan1yPatas = custom3ARS.compraHoyMix.patas.reduce((acc, p) => acc + p.ganancia1yVista, 0);
const total1yEsperado = custom3ARS.proyecciones.find((p) => p.key === '1y').escenarios.esperado;
assert.ok(Math.abs(sumaProy1yPatas - total1yEsperado.capitalFinalVista) < 1e-6);
assert.ok(Math.abs(sumaGan1yPatas - total1yEsperado.gananciaVista) < 1e-6);
assert.ok(Math.abs(custom3ARS.compraHoyMix.patas[0].pesoPct - 50) < 1e-9);
assert.ok(Math.abs(custom3ARS.compraHoyMix.patas[1].pesoPct - 35) < 1e-9);
assert.ok(Math.abs(custom3ARS.compraHoyMix.patas[2].pesoPct - 15) < 1e-9);

// 8. Verificar mode: 'custom' con 4 inversiones de distintos montos en USD + diferencia de presupuesto + riesgo Agresivo y Conservador
const custom4USD = runFullSimulation({
  mode: 'custom',
  customAllocations: [
    { instrumentId: 'CEDEAR_NVDA', montoInput: 500 }, // alto (88)
    { instrumentId: 'ACCION_GGAL', montoInput: 350 }, // alto (88)
    { instrumentId: 'ON_CORP', montoInput: 250 },     // medio (55)
    { instrumentId: 'FCI_MM', montoInput: 100 }       // bajo (22)
  ],
  catalogMap,
  montoInput: 1500, // Presupuesto objetivo mayor a lo asignado (1200 USD) -> faltan 300 USD
  monedaInput: 'USD',
  aporteMensualInput: 0,
  vistaResultados: 'USD_MEP',
  assumptions: { ...baseAssumptions, remunerarSobranteFci: true }
});
assert.equal(custom4USD.carteraResumen.cantidadActivos, 4);
assert.equal(custom4USD.carteraResumen.montoTotalAsignadoInput, 1200);
assert.ok(Math.abs(custom4USD.carteraResumen.montoTotalAsignadoARS - 1200 * baseAssumptions.dolarMEP) < 1e-6);
assert.equal(custom4USD.diferenciaPresupuestoInput, 300);
assert.ok(Math.abs(custom4USD.diferenciaPresupuestoARS - 300 * baseAssumptions.dolarMEP) < 1e-6);
assert.ok(Math.abs(custom4USD.capitalInicialVista - 1200) < 1e-6, 'La base simulada en custom debe ser la suma real asignada (1200 USD)');
assert.ok(Math.abs(custom4USD.carteraResumen.exposicionARS_Pct - (100 / 1200) * 100) < 1e-9);
assert.ok(Math.abs(custom4USD.carteraResumen.exposicionDolarizada_Pct - (1100 / 1200) * 100) < 1e-9);
// Score: (850*88 + 250*55 + 100*22) / 1200 = (74800 + 13750 + 2200)/1200 = 75.625 > 68 -> Agresivo
assert.ok(Math.abs(custom4USD.carteraResumen.riesgoScore - 75.625) < 1e-9);
assert.equal(custom4USD.carteraResumen.riesgoEtiqueta, 'Agresivo');

// Verificar etiqueta Conservador (< 38) y exceso de presupuesto (diferencia negativa)
const customConservadorExceso = runFullSimulation({
  mode: 'custom',
  customAllocations: [
    { instrumentId: 'LECAP_S31E7', montoInput: 600_000 },
    { instrumentId: 'CAUCION', montoInput: 400_000 },
    { instrumentId: 'ON_CORP', montoInput: 200_000 }
  ],
  catalogMap,
  montoInput: 1_000_000, // Asignó 1.2M sobre objetivo de 1M -> diferencia -200k
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: baseAssumptions
});
assert.equal(customConservadorExceso.diferenciaPresupuestoInput, -200_000);
assert.ok(customConservadorExceso.carteraResumen.riesgoScore < 38);
assert.equal(customConservadorExceso.carteraResumen.riesgoEtiqueta, 'Conservador');

// 9. Verificar DCA multi-activo en mode: 'custom' (proporcional y con aporteInput por pata)
const customDcaPorPata = runFullSimulation({
  mode: 'custom',
  customAllocations: [
    { instrumentId: 'LECAP_S31E7', montoInput: 400_000, aporteInput: 50_000 },
    { instrumentId: 'FCI_MM', montoInput: 300_000, aporteInput: 30_000 },
    { instrumentId: 'ON_CORP', montoInput: 300_000, aporteInput: 20_000 }
  ],
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0, // El DCA viene definido individualmente en cada pata (suma 100k/mes)
  vistaResultados: 'ARS',
  assumptions: baseAssumptions
});
const p1yDca = customDcaPorPata.proyecciones.find((p) => p.key === '1y').escenarios.esperado;
assert.equal(customDcaPorPata.aporteBrutoARS, 100_000);
assert.equal(p1yDca.capitalAportadoBrutoARS, 1_000_000 + 100_000 * 12);
assert.equal(p1yDca.aportadoVista, 2_200_000);
assert.ok(p1yDca.gananciaVista > 0);

// Equivalencia exacta entre mode: 'mix' y mode: 'custom' con los mismos montos y DCA global
const customEquivMix = runFullSimulation({
  mode: 'custom',
  customAllocations: [
    { instrumentId: 'LECAP_S31E7', montoInput: 500_000 },
    { instrumentId: 'CEDEAR_SPY', montoInput: 300_000 },
    { instrumentId: 'ON_CORP', montoInput: 200_000 }
  ],
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 100_000,
  vistaResultados: 'REAL_ARS',
  assumptions: { ...baseAssumptions, incluirComisionBroker: true }
});
assert.ok(
  Math.abs(
    customEquivMix.proyecciones[2].escenarios.esperado.capitalFinalVista -
      mixSim.proyecciones[2].escenarios.esperado.capitalFinalVista
  ) < 1e-6,
  'mode: custom con los mismos pesos que Mix Equilibrado debe proyectar idéntico resultado'
);

// 10. Verificar funciones utilitarias distributeBudgetFromWeights y rebalanceRemainingAmount
const distARS = distributeBudgetFromWeights(
  1_000_000,
  [
    { instrumentId: 'LECAP_S31E7', peso: 1 / 3 },
    { instrumentId: 'CEDEAR_SPY', peso: 1 / 3 },
    { instrumentId: 'ON_CORP', peso: 1 / 3 }
  ],
  'ARS'
);
assert.equal(distARS.reduce((s, i) => s + i.montoInput, 0), 1_000_000);
assert.ok(distARS.every((i) => Number.isInteger(i.montoInput)));

const distUSD = distributeBudgetFromWeights(
  1000,
  [
    { instrumentId: 'LECAP_S31E7', pesoPct: 33.3333 },
    { instrumentId: 'CEDEAR_SPY', pesoPct: 33.3333 },
    { instrumentId: 'ON_CORP', pesoPct: 33.3333 }
  ],
  'USD'
);
assert.equal(Number(distUSD.reduce((s, i) => s + i.montoInput, 0).toFixed(2)), 1000);

// rebalanceRemainingAmount con targetInstrumentId puntual
const rebTarget = rebalanceRemainingAmount(
  1_000_000,
  [
    { instrumentId: 'LECAP_S31E7', montoInput: 450_000 },
    { instrumentId: 'CEDEAR_SPY', montoInput: 250_000 },
    { instrumentId: 'CRIPTO_BTC', montoInput: 0 }
  ],
  'CRIPTO_BTC'
);
assert.equal(rebTarget.montoAsignadoTarget, 300_000);
assert.equal(rebTarget.sumaFinal, 1_000_000);
assert.equal(rebTarget.remanenteFinal, 0);

// rebalanceRemainingAmount sin targetInstrumentId (repartiendo remanente en patas vacías y rebalanceo proporcional)
const rebZeros = rebalanceRemainingAmount(1_000_000, [
  { instrumentId: 'LECAP_S31E7', montoInput: 500_000 },
  { instrumentId: 'CEDEAR_SPY', montoInput: 0 },
  { instrumentId: 'ON_CORP', montoInput: 0 }
]);
assert.equal(rebZeros.allocations[0].montoInput, 500_000);
assert.equal(rebZeros.allocations[1].montoInput, 250_000);
assert.equal(rebZeros.allocations[2].montoInput, 250_000);
assert.equal(rebZeros.remanenteFinal, 0);

const rebProporcional = rebalanceRemainingAmount(1_000_000, [
  { instrumentId: 'LECAP_S31E7', montoInput: 300_000 },
  { instrumentId: 'ON_CORP', montoInput: 200_000 }
]);
assert.equal(rebProporcional.allocations[0].montoInput, 600_000);
assert.equal(rebProporcional.allocations[1].montoInput, 400_000);
assert.equal(rebProporcional.remanenteFinal, 0);

// 11. Casos borde: cartera vacía, montos en 0 e ítems inválidos/negativos
const emptyCustom = runFullSimulation({
  mode: 'custom',
  customAllocations: [],
  catalogMap,
  montoInput: 1_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 50_000,
  vistaResultados: 'ARS',
  assumptions: baseAssumptions
});
assert.equal(emptyCustom.carteraResumen.cantidadActivos, 0);
assert.equal(emptyCustom.carteraResumen.montoTotalAsignadoARS, 0);
assert.equal(emptyCustom.diferenciaPresupuestoInput, 1_000_000);
assert.equal(emptyCustom.proyecciones[2].escenarios.esperado.capitalFinalVista, 0);
assert.equal(emptyCustom.proyecciones[2].escenarios.esperado.rendimientoPct, 0);

const zeroAndInvalidCustom = runFullSimulation({
  mode: 'custom',
  customAllocations: [
    { instrumentId: 'INEXISTENTE_XYZ', montoInput: 500_000 },
    { instrumentId: 'LECAP_S31E7', montoInput: -100_000 },
    { instrumentId: 'CEDEAR_SPY', montoInput: 0 },
    { instrumentId: 'ON_CORP', montoInput: 0 }
  ],
  catalogMap,
  montoInput: 500_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  vistaResultados: 'ARS',
  assumptions: baseAssumptions
});
assert.equal(zeroAndInvalidCustom.compraHoyMix.patas.length, 2, 'Debe filtrar IDs inválidos y montos negativos');
assert.equal(zeroAndInvalidCustom.carteraResumen.cantidadActivos, 0, 'Patas con monto 0 no cuentan como activos asignados');
assert.ok(!Number.isNaN(zeroAndInvalidCustom.carteraResumen.riesgoScore));
assert.equal(zeroAndInvalidCustom.proyecciones[2].escenarios.esperado.capitalFinalVista, 0);

// 12. Verificar cálculo de renta mensual retirable para gastos mensuales (nominal, sostenible y capital requerido)
const rentaSim = runFullSimulation({
  mode: 'custom',
  customAllocations: [
    { instrumentId: 'LECAP_S31E7', montoInput: 6_000_000 },
    { instrumentId: 'ON_CORP', montoInput: 4_000_000 }
  ],
  catalogMap,
  montoInput: 10_000_000,
  monedaInput: 'ARS',
  aporteMensualInput: 0,
  gastoMensualObjetivoInput: 500_000,
  modoRetiro: 'nominal',
  vistaResultados: 'ARS',
  assumptions: baseAssumptions
});
assert.ok(rentaSim.rentaMensual.retiroNominalARS > 150_000, 'Debe generar renta mensual nominal positiva');
assert.ok(
  rentaSim.rentaMensual.retiroSostenibleARS < rentaSim.rentaMensual.retiroNominalARS,
  'El retiro sostenible cuidando capital debe ser menor al retiro total nominal'
);
assert.ok(rentaSim.rentaMensual.metaGastos.coberturaPct > 0 && rentaSim.rentaMensual.metaGastos.coberturaPct < 100);
assert.ok(rentaSim.rentaMensual.metaGastos.capitalNecesarioInput > 10_000_000);
assert.ok(rentaSim.compraHoyMix.patas[0].rentaMensualPata.retiroNominalARS > 0);

// 13. Verificar integración de servicio de mercado en vivo
const liveState = await loadLiveMarketData();
assert.ok(liveState.fx.dolarMEP > 0 && liveState.fx.dolarCCL > 0);
console.log('Tests matemáticos (single, mix, custom, renta mensual, FCI sobrante, DCA) y de API superados con éxito:', {
  dolarMEP: liveState.fx.dolarMEP,
  dolarCCL: liveState.fx.dolarCCL,
  fuente: liveState.status.fuenteResumen
});
