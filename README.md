# RindeAR · Simulador y Armador de Cartera de Inversiones en Argentina

Aplicación web minimalista, rápida y **mobile-first** para simular inversiones en el mercado argentino en tiempo real, tanto en **un único instrumento** como **distribuyendo distintos montos en múltiples activos**.

## Características principales
- **Cotizaciones automáticas en tiempo real:** Dólar MEP y CCL vía `DolarAPI`, precios BYMA/CEDEARs/Bonos/Lecaps vía `Data912` y Bitcoin vía `CriptoYa` (con caché inteligente y respaldo instantáneo offline).
- **Constructor de Cartera Multi-Inversión:** Asigná distintos montos (`ARS` o `USD`) a múltiples activos a la vez, con barra inteligente de presupuesto, plantillas editables, barrido automático de sobrantes a FCI Money Market y atribución de ganancia a 1 año.
- **Vistas al instante:** Pesos nominales (`ARS`), Dólares `MEP` y poder adquisitivo `Ajustado por Inflación`.
- **Motor matemático exacto:** Lecaps (`TEM`), CEDEARs con ratios oficiales + doble efecto `USD + CCL`, FCI/Caución a capitalización diaria, ONs/AL30 por `TIR` en USD, Acciones Merval, Bitcoin y aportes mensuales escalonados (`DCA`).
