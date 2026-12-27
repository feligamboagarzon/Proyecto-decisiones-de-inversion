/**
 * Motor de Simulación Monte Carlo para evaluación de proyectos de inversión.
 *
 * Genera N simulaciones del VPN de un proyecto, donde cada variable de entrada
 * puede ser un valor fijo o una variable aleatoria con una de las 5 distribuciones.
 *
 * Distribuciones soportadas:
 *   - 'fixed': Valor determinista.
 *   - 'normal': Distribución Normal (μ, σ).
 *   - 'uniform': Distribución Uniforme [mín, máx].
 *   - 'triangular': Distribución Triangular (mín, moda, máx).
 *   - 'lognormal': Distribución Lognormal (media, desv. estándar).
 *   - 'exponential': Distribución Exponencial (media).
 */

/**
 * Genera un número aleatorio con distribución normal (media 0, desv. estándar 1)
 * usando el método Box-Muller.
 */
export function boxMullerRandom() {
  let u1 = 0;
  let u2 = 0;
  while (u1 === 0) u1 = Math.random();
  while (u2 === 0) u2 = Math.random();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Muestrea un valor de una especificación de distribución.
 * @param {object} spec - { type, value?, mean?, stdDev?, min?, max?, mode? }
 * @returns {number}
 */
export function sampleFromSpec(spec) {
  if (!spec || spec.type === 'fixed') {
    return spec?.value ?? 0;
  }

  const u = Math.random();

  switch (spec.type) {
    case 'normal': {
      const mean = spec.mean ?? 0;
      const stdDev = spec.stdDev ?? 1;
      return mean + stdDev * boxMullerRandom();
    }
    case 'uniform': {
      const min = spec.min ?? 0;
      const max = spec.max ?? 1;
      return min + (max - min) * u;
    }
    case 'triangular': {
      const a = spec.min ?? 0;
      const b = spec.max ?? 1;
      const c = spec.mode ?? 0.5;
      if (b - a === 0) return a;
      if (u < (c - a) / (b - a)) {
        return a + Math.sqrt(u * (b - a) * (c - a));
      } else {
        return b - Math.sqrt((1 - u) * (b - a) * (b - c));
      }
    }
    case 'lognormal': {
      const m = spec.mean ?? 1;
      const v = spec.stdDev ?? 0;
      if (m <= 0) return 0; // Evitar indeterminaciones de log
      const m2 = m * m;
      const v2 = v * v;
      // Parámetros de la normal subyacente (μ_log, σ_log)
      // para que la variable lognormal final tenga la media (m) y varianza (v2) especificadas.
      const sigma2 = Math.log(1 + v2 / m2);
      const sigma = Math.sqrt(sigma2);
      const mu = Math.log(m2 / Math.sqrt(v2 + m2));
      const z = boxMullerRandom();
      return Math.exp(mu + sigma * z);
    }
    case 'exponential': {
      const mean = spec.mean ?? 1;
      if (mean <= 0) return 0;
      // Muestreo por transformación inversa
      return -Math.log(1 - u) * mean;
    }
    default:
      return spec?.value ?? 0;
  }
}

/**
 * Calcula el Valor Presente Neto dados flujos de caja y una tasa de descuento.
 * @param {number} initialInvestment - Inversión inicial (valor positivo, se resta).
 * @param {number[]} cashFlows - Array de flujos de caja por periodo.
 * @param {number} discountRate - Tasa de descuento decimal (ej. 0.10 para 10%).
 * @returns {number}
 */
function calculateNPV(initialInvestment, cashFlows, discountRate) {
  let npv = -initialInvestment;
  for (let t = 0; t < cashFlows.length; t++) {
    npv += cashFlows[t] / Math.pow(1 + discountRate, t + 1);
  }
  return npv;
}

/**
 * VPN para la búsqueda de la TIR, sin Math.pow siempre que es posible.
 *
 * Coincide con calculateNPV en el signo y en la comparación con tolerance, que es lo
 * único que usa calculateIRR. Si el redondeo pudiera cambiar esa decisión, devuelve
 * calculateNPV. El margen acota el redondeo de ambas evaluaciones: suman (3n + 2)·2^-53
 * más el error de Math.pow, y se reservan (8n + 32)·2^-53 sobre la suma de magnitudes.
 * ECMAScript no fija la precisión de Math.pow; aquí se admite hasta (5n + 30)·2^-53.
 */
function evaluateNPV(initialInvestment, cashFlows, discountRate, tolerance) {
  const n = cashFlows.length;
  const discount = 1 / (1 + discountRate);
  let factor = 1;
  let npv = -initialInvestment;
  let magnitude = Math.abs(initialInvestment);
  for (let t = 0; t < n; t++) {
    factor *= discount;
    const presentValue = cashFlows[t] * factor;
    npv += presentValue;
    magnitude += Math.abs(presentValue);
  }

  const margin = tolerance + magnitude * (n + 4) * 2 ** -50;
  if (Math.abs(npv) > margin) return npv;
  return calculateNPV(initialInvestment, cashFlows, discountRate);
}

/**
 * Aproxima la TIR (Tasa Interna de Retorno) usando el método de bisección.
 * @param {number} initialInvestment
 * @param {number[]} cashFlows
 * @returns {number} TIR como decimal, o NaN si no converge.
 */
function calculateIRR(initialInvestment, cashFlows) {
  let low = -0.99;
  let high = 5.0;
  const maxIter = 100;
  const tolerance = 1e-9;
  // Con más de 128 periodos, (1 + r)^n podría desbordar en las tasas que se exploran.
  const canEstimate = cashFlows.length <= 128;

  for (let i = 0; i < maxIter; i++) {
    const mid = (low + high) / 2;
    // Sin más números entre low y high, todas las iteraciones restantes darían mid.
    if (mid === low || mid === high) return mid;

    const npv = canEstimate
      ? evaluateNPV(initialInvestment, cashFlows, mid, tolerance)
      : calculateNPV(initialInvestment, cashFlows, mid);
    if (Math.abs(npv) < tolerance) return mid;
    if (npv > 0) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return (low + high) / 2;
}

/**
 * Cuenta en una sola pasada cuántos valores caen en cada bin de un histograma.
 *
 * Cada bin i abarca [binStart, binStart + binWidth), con binStart = minValue + i *
 * binWidth, y el último incluye su extremo. Como el redondeo puede desplazar esos
 * límites, se comprueban el bin estimado y sus dos vecinos. Si binWidth es del orden
 * de la resolución numérica, o hay valores no finitos, se comprueban todos.
 *
 * @returns {number[]} Cantidad de valores por bin.
 */
export function countByBin(values, minValue, maxValue, binWidth, numBins) {
  const counts = new Array(numBins).fill(0);
  const scale = Math.max(Math.abs(minValue), Math.abs(maxValue));
  const canEstimate = binWidth > 8 * Number.EPSILON * scale;

  for (let k = 0; k < values.length; k++) {
    const v = values[k];
    let first = 0;
    let last = numBins - 1;
    if (canEstimate) {
      const estimate = Math.floor((v - minValue) / binWidth);
      first = Math.max(first, estimate - 1);
      last = Math.min(last, estimate + 1);
    }

    for (let i = first; i <= last; i++) {
      const binStart = minValue + i * binWidth;
      const binEnd = binStart + binWidth;
      if (v >= binStart && (i === numBins - 1 ? v <= binEnd : v < binEnd)) {
        counts[i]++;
      }
    }
  }
  return counts;
}

/**
 * Ejecuta la simulación Monte Carlo completa.
 *
 * @param {object} params
 * @param {number}   params.initialInvestment - Inversión inicial (fija).
 * @param {object[]} params.cashFlowSpecs     - Array de specs de distribución por periodo.
 * @param {object}   params.discountRateSpec  - Spec de distribución de la TIO (en %).
 * @param {number}   params.numSimulations    - Cantidad de simulaciones.
 *
 * @returns {object} Resultados
 */
export function runMonteCarloSimulation({
  initialInvestment,
  cashFlowSpecs,
  discountRateSpec,
  numSimulations,
}) {
  const npvArray = [];
  const irrArray = [];

  for (let sim = 0; sim < numSimulations; sim++) {
    // Muestrear la tasa de descuento (TIO) y convertir a decimal
    const discountRatePercent = sampleFromSpec(discountRateSpec);
    const discountRate = discountRatePercent / 100;

    // Muestrear cada flujo de caja desde su distribución
    const sampledFlows = cashFlowSpecs.map((spec) => sampleFromSpec(spec));

    const npv = calculateNPV(initialInvestment, sampledFlows, discountRate);
    npvArray.push(npv);

    // Calcular TIR de esta iteración
    const irr = calculateIRR(initialInvestment, sampledFlows);
    if (isFinite(irr) && !isNaN(irr)) {
      irrArray.push(irr);
    }
  }

  // Estadísticas descriptivas del VPN
  const n = npvArray.length;
  const expectedNPV = npvArray.reduce((a, b) => a + b, 0) / n;
  const variance =
    npvArray.reduce((acc, v) => acc + Math.pow(v - expectedNPV, 2), 0) / n;
  const stdDev = Math.sqrt(variance);

  // Probabilidad de pérdida = P(VPN < 0)
  const lossCount = npvArray.filter((v) => v < 0).length;
  const probLoss = lossCount / n;

  // TIR Esperada
  const expectedIRR =
    irrArray.length > 0
      ? irrArray.reduce((a, b) => a + b, 0) / irrArray.length
      : NaN;

  // Construir histograma (30 bins)
  const numBins = 30;
  const minNPV = Math.min(...npvArray);
  const maxNPV = Math.max(...npvArray);
  const binWidth = (maxNPV - minNPV) / numBins || 1;

  const counts = countByBin(npvArray, minNPV, maxNPV, binWidth, numBins);
  const histogram = Array.from({ length: numBins }, (_, i) => {
    const binStart = minNPV + i * binWidth;
    const binEnd = binStart + binWidth;
    const count = counts[i];
    return {
      range: `${binStart.toFixed(0)}`,
      rangeLabel: `${(binStart / 1000).toFixed(1)}k`,
      binStart,
      binEnd,
      count,
      frequency: count / n,
      isNegative: binEnd <= 0,
    };
  });

  return {
    npvArray,
    expectedNPV,
    variance,
    stdDev,
    probLoss,
    expectedIRR,
    histogram,
    numSimulations: n,
  };
}

/**
 * Calcula las estadísticas finales a partir de arrays de VPN y TIR.
 * Extraída para reutilización entre la versión síncrona y asíncrona.
 */
function computeResults(npvArray, irrArray) {
  const n = npvArray.length;
  const expectedNPV = npvArray.reduce((a, b) => a + b, 0) / n;
  const variance =
    npvArray.reduce((acc, v) => acc + Math.pow(v - expectedNPV, 2), 0) / n;
  const stdDev = Math.sqrt(variance);

  const lossCount = npvArray.filter((v) => v < 0).length;
  const probLoss = lossCount / n;

  const expectedIRR =
    irrArray.length > 0
      ? irrArray.reduce((a, b) => a + b, 0) / irrArray.length
      : NaN;

  const numBins = 30;
  const minNPV = Math.min(...npvArray);
  const maxNPV = Math.max(...npvArray);
  const binWidth = (maxNPV - minNPV) / numBins || 1;

  const counts = countByBin(npvArray, minNPV, maxNPV, binWidth, numBins);
  const histogram = Array.from({ length: numBins }, (_, i) => {
    const binStart = minNPV + i * binWidth;
    const binEnd = binStart + binWidth;
    const count = counts[i];
    return {
      range: `${binStart.toFixed(0)}`,
      rangeLabel: `${(binStart / 1000).toFixed(1)}k`,
      binStart,
      binEnd,
      count,
      frequency: count / n,
      isNegative: binEnd <= 0,
    };
  });

  return {
    npvArray,
    expectedNPV,
    variance,
    stdDev,
    probLoss,
    expectedIRR,
    histogram,
    numSimulations: n,
  };
}

/**
 * Programa un lote de una simulación en una tarea nueva, para que el navegador pueda
 * pintar y atender eventos entre lotes.
 *
 * Usa un mensaje porque los setTimeout encadenados esperan al menos 4 ms. El último lote
 * conserva setTimeout: calcula los resultados con Math.min(...array), que ocupa pila en
 * proporción a las simulaciones, y desde un mensaje queda menos pila libre.
 *
 * @param {function} runBatch - Función que ejecuta el lote.
 * @param {boolean} isLast - Si el lote completa la simulación.
 */
export function scheduleBatch(runBatch, isLast) {
  if (isLast) {
    setTimeout(runBatch, 0);
    return;
  }
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    runBatch();
  };
  port2.postMessage(null);
}

/**
 * Versión asíncrona de la simulación Monte Carlo que reporta progreso.
 * Ejecuta las iteraciones en lotes (batches), cediendo el hilo principal
 * entre cada lote para permitir que la UI se actualice.
 *
 * @param {object}   params           - Mismos parámetros que runMonteCarloSimulation.
 * @param {function} onProgress       - Callback: (completadas, total) => void
 * @param {number}   batchSize        - Iteraciones por lote (defecto: 500).
 * @returns {Promise<object>}         - Resultados finales.
 */
export function runMonteCarloAsync({
  initialInvestment,
  cashFlowSpecs,
  discountRateSpec,
  numSimulations,
  onProgress = () => {},
  batchSize = 500,
}) {
  return new Promise((resolve) => {
    const npvArray = [];
    const irrArray = [];
    let completed = 0;

    function runBatch() {
      const end = Math.min(completed + batchSize, numSimulations);

      for (let sim = completed; sim < end; sim++) {
        const discountRatePercent = sampleFromSpec(discountRateSpec);
        const discountRate = discountRatePercent / 100;
        const sampledFlows = cashFlowSpecs.map((spec) => sampleFromSpec(spec));

        const npv = calculateNPV(initialInvestment, sampledFlows, discountRate);
        npvArray.push(npv);

        const irr = calculateIRR(initialInvestment, sampledFlows);
        if (isFinite(irr) && !isNaN(irr)) {
          irrArray.push(irr);
        }
      }

      completed = end;
      onProgress(completed, numSimulations);

      if (completed < numSimulations) {
        // Ceder control al hilo principal para actualizar la UI
        scheduleNext();
      } else {
        // Simulación completa — calcular estadísticas finales
        resolve(computeResults(npvArray, irrArray));
      }
    }

    const scheduleNext = () => scheduleBatch(runBatch, completed + batchSize >= numSimulations);

    // Arrancar primer lote
    onProgress(0, numSimulations);
    scheduleNext();
  });
}

