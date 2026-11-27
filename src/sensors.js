export const SENSOR_ISSUES = Object.freeze({
  TEMPERATURE_LOW: ['temperature', 'Simulated temperature fell below the requested range.', true, false],
  TEMPERATURE_HIGH: ['temperature', 'Simulated temperature exceeded the requested range.', true, false],
  VIBRATION_HIGH: ['vibration', 'Simulated vibration exceeded the requested limit.', true, false],
  SAMPLE_TELEMETRY_INVALID: ['telemetry', 'Sample telemetry is missing or invalid.', true, true],
  BATTERY_TELEMETRY_INVALID: ['telemetry', 'Battery telemetry is missing or invalid.', false, true],
  BATTERY_LOW: ['battery', 'Simulated battery fell below reserve.', false, true],
});

export const validSensor = (key, value) => Number.isFinite(value) &&
  (key === 'batteryPct' ? value >= 0 && value <= 100 : key !== 'vibrationG' || value >= 0);

export function assessSensors(reading, request, reservePct) {
  const { temperatureC, vibrationG, batteryPct } = reading ?? {};
  const codes = [];
  if (!validSensor('temperatureC', temperatureC) || !validSensor('vibrationG', vibrationG)) codes.push('SAMPLE_TELEMETRY_INVALID');
  if (validSensor('temperatureC', temperatureC)) {
    if (temperatureC < request.minTempC) codes.push('TEMPERATURE_LOW');
    if (temperatureC > request.maxTempC) codes.push('TEMPERATURE_HIGH');
  }
  if (validSensor('vibrationG', vibrationG) && vibrationG > request.maxVibrationG) codes.push('VIBRATION_HIGH');
  if (!validSensor('batteryPct', batteryPct)) codes.push('BATTERY_TELEMETRY_INVALID');
  else if (batteryPct < reservePct) codes.push('BATTERY_LOW');
  return codes.map(code => {
    const [kind, message, medical, operator] = SENSOR_ISSUES[code];
    return { code, kind, message, medical, operator };
  });
}
