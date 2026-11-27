// Fictional profiles for this isolated lab. Not verified against laboratories or clinical guidelines.
export const LAB_CAPABILITIES = Object.freeze({
  meridian: Object.freeze(['routine', 'molecular']),
  summit: Object.freeze(['routine', 'cold-chain']),
});
export const SPECIMENS = Object.freeze({
  'illustrative-blood': Object.freeze({ label: 'Illustrative blood sample', sampleType: 'Blood sample', minTempC: 2, maxTempC: 8, maxVibrationG: 1.5, requiredCapability: 'none', deadlineMin: null }),
  'illustrative-swab': Object.freeze({ label: 'Illustrative swab', sampleType: 'Swab sample', minTempC: 4, maxTempC: 22, maxVibrationG: 2, requiredCapability: 'molecular', deadlineMin: 18 }),
  'illustrative-cold': Object.freeze({ label: 'Illustrative chilled specimen', sampleType: 'Other sample', minTempC: 2, maxTempC: 8, maxVibrationG: 1, requiredCapability: 'cold-chain', deadlineMin: 12 }),
});
export const DEFAULT_STRESS_CONFIG = Object.freeze({
  mode: 'manual', initialBatteryPct: 86, reservePct: 30, weightKg: .8, drainPct: 14.1, incidentSeconds: 5,
  originalAvailable: true, alternateAvailable: true, temperatureIncident: false, vibrationIncident: false,
  specimen: 'illustrative-blood', requiredCapability: 'none', deadlineMin: null, minTempC: 2, maxTempC: 8, maxVibrationG: 1.5,
});
const capabilities = ['none', 'routine', 'cold-chain', 'molecular'];
const within = (value, from, through) => Number.isFinite(value) && from <= value && value <= through;
const flagNames = ['originalAvailable', 'alternateAvailable', 'temperatureIncident', 'vibrationIncident'];
const number = (key, name, source, min, max) => {
  if (!within(source[key], min, max)) throw new Error(`${name} must be between ${min} and ${max}.`);
};

export function laboratoryCapabilityMatches(destinationId, requiredCapability) {
  const lab = Object.hasOwn(LAB_CAPABILITIES, destinationId) ? LAB_CAPABILITIES[destinationId] : null;
  return !!lab && (requiredCapability === 'none' || lab.includes(requiredCapability));
}

export function validateExperimentSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Invalid experiment settings.');
  const { initialBatteryPct, reservePct, requiredCapability, deadlineMin, unavailableDestinationIds } = settings;
  number('initialBatteryPct', 'Initial battery (%)', settings, 0, 100);
  number('reservePct', 'Reserve (%)', settings, 0, 100);
  if (!capabilities.includes(requiredCapability)) throw new Error('Choose a configured laboratory capability.');
  if (deadlineMin !== null) number('deadlineMin', 'Modeled deadline (minutes)', settings, .1, 240);
  if (!Array.isArray(unavailableDestinationIds) || new Set(unavailableDestinationIds).size !== unavailableDestinationIds.length ||
      unavailableDestinationIds.some(id => !Object.hasOwn(LAB_CAPABILITIES, id))) throw new Error('Laboratory availability is invalid.');
  return { initialBatteryPct, reservePct, requiredCapability, deadlineMin, unavailableDestinationIds: [...unavailableDestinationIds] };
}

export function validateStressConfig(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(DEFAULT_STRESS_CONFIG, key))) throw new Error('Unknown experiment setting.');
  const config = { ...DEFAULT_STRESS_CONFIG, ...input };
  if (!['manual', 'scripted'].includes(config.mode)) throw new Error('Choose manual or scripted approval.');
  if (flagNames.some(key => typeof config[key] !== 'boolean')) throw new Error('Availability and incident settings must be true or false.');
  if (!Object.hasOwn(SPECIMENS, config.specimen)) throw new Error('Choose an illustrative specimen.');
  number('weightKg', 'Payload (kg)', config, .01, 20);
  number('drainPct', 'Battery drain (percentage points)', config, 0, 100);
  number('incidentSeconds', 'Incident time (simulator seconds)', config, 0, 44.999);
  number('minTempC', 'Minimum temperature (°C)', config, -30, 50);
  number('maxTempC', 'Maximum temperature (°C)', config, -30, 50);
  number('maxVibrationG', 'Vibration limit (g)', config, .01, 20);
  if (config.minTempC >= config.maxTempC) throw new Error('Minimum temperature must be lower than maximum temperature.');
  validateExperimentSettings(stressSettings(config));
  return config;
}

export function stressSettings(config) {
  return {
    initialBatteryPct: config.initialBatteryPct, reservePct: config.reservePct, requiredCapability: config.requiredCapability, deadlineMin: config.deadlineMin,
    unavailableDestinationIds: [!config.originalAvailable && 'meridian', !config.alternateAvailable && 'summit'].filter(Boolean),
  };
}
