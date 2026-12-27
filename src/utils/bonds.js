/**
 * Motor Matemático para la Valoración y Riesgo de Bonos
 * Modificado para soportar arrays de flujos de caja variables.
 */

/**
 * Calcula los factores (1 + r)^t para t = 0..n, comunes a todas las métricas.
 *
 * @param {number} n - Cantidad de periodos.
 * @param {number} ytm - Rendimiento al vencimiento (YTM) anual en decimal.
 * @param {number} frequency - Frecuencia de pagos por año (1, 2, 4, 12).
 * @param {number[]} [target] - Array que se rellena, para reutilizarlo entre llamadas.
 * @returns {number[]} Factores indexados por periodo.
 */
export function calculateDiscountFactors(n, ytm, frequency, target = []) {
  const r = ytm / frequency;

  for (let t = 0; t <= n; t++) {
    target[t] = Math.pow(1 + r, t);
  }
  return target;
}

/**
 * Calcula el Precio Limpio del bono dado un array de flujos de caja.
 *
 * @param {number} faceValue - Valor nominal del bono, pagado al final.
 * @param {number[]} cashFlows - Array de cupones por periodo.
 * @param {number} ytm - Rendimiento al vencimiento (YTM) anual en decimal.
 * @param {number} frequency - Frecuencia de pagos por año (1, 2, 4, 12).
 * @param {number[]} [factors] - Factores ya calculados con calculateDiscountFactors.
 * @returns {number} Precio del bono.
 */
export function calculateBondPrice(
  faceValue, cashFlows, ytm, frequency,
  factors = calculateDiscountFactors(cashFlows.length, ytm, frequency),
) {
  const n = cashFlows.length;

  let price = 0;
  for (let i = 0; i < n; i++) {
    // i es índice 0, pero el periodo es i+1
    price += cashFlows[i] / factors[i + 1];
  }
  price += faceValue / factors[n];

  return price;
}

/**
 * Calcula la Duration de Macaulay (en años) dado un array de flujos.
 * Acepta los factores y el precio ya calculados para no repetirlos.
 */
export function calculateMacaulayDuration(
  faceValue, cashFlows, ytm, frequency,
  factors = calculateDiscountFactors(cashFlows.length, ytm, frequency),
  price = calculateBondPrice(faceValue, cashFlows, ytm, frequency, factors),
) {
  if (price === 0) return 0;

  const n = cashFlows.length;

  let timeWeightedCashFlows = 0;
  for (let i = 0; i < n; i++) {
    const period = i + 1;
    timeWeightedCashFlows += (period * cashFlows[i]) / factors[period];
  }
  timeWeightedCashFlows += (n * faceValue) / factors[n];

  return (timeWeightedCashFlows / price) / frequency;
}

/**
 * Calcula la Duration Modificada (en años).
 */
export function calculateModifiedDuration(macaulayDuration, ytm, frequency) {
  const r = ytm / frequency;
  return macaulayDuration / (1 + r);
}

/**
 * Calcula la Convexidad Anualizada del bono dado un array de flujos.
 * Acepta los factores y el precio ya calculados para no repetirlos.
 */
export function calculateConvexity(
  faceValue, cashFlows, ytm, frequency,
  factors = calculateDiscountFactors(cashFlows.length, ytm, frequency),
  price = calculateBondPrice(faceValue, cashFlows, ytm, frequency, factors),
) {
  if (price === 0) return 0;

  const n = cashFlows.length;
  const r = ytm / frequency;

  let convexCashFlows = 0;
  for (let i = 0; i < n; i++) {
    const period = i + 1;
    convexCashFlows += (period * (period + 1) * cashFlows[i]) / factors[period];
  }
  convexCashFlows += (n * (n + 1) * faceValue) / factors[n];

  const multiplier = 1 / (price * Math.pow(1 + r, 2) * Math.pow(frequency, 2));
  return multiplier * convexCashFlows;
}
