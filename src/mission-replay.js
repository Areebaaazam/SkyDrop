import { validateMissionStore } from './mission-record.js';
import { flightDestination } from './flight.js';

const incidentTitles = new Set(['Prepared incident', 'Recovery incident', 'Sensor event']);

export function replaySummary(mission) {
  const reached = ['arrived', 'delivered', 'returned'].includes(mission.status);
  return {
    originalId: mission.request.destinationId,
    revisedId: mission.recovery?.leg?.destinationId ?? null,
    reachedId: reached ? flightDestination(mission) : null,
    status: mission.status,
    receipt: reached && mission.status === 'delivered' ? mission.handover ?? null : null,
    planned: mission.plan?.route?.points ?? [],
    approved: mission.recovery?.leg?.route?.points ?? [],
  };
}

export function readReplayMissions(storage) {
  const value = storage.getItem('skydrop.missions.v1');
  if (value === null) return [];
  return validateMissionStore(JSON.parse(value));
}

export function replayTimeline(mission) {
  const events = mission.events;
  const dispatchedIndex = events.findIndex(event => event.title === 'Dispatched');
  let reading = -1;
  return events.map((event, index) => {
    const eventTime = Date.parse(event.at);
    if (dispatchedIndex >= 0 && index >= dispatchedIndex) {
      while (reading + 1 < mission.readings.length && Date.parse(mission.readings[reading + 1].at) <= eventTime) reading++;
    }
    // Equal-time events share the latest reading at that stored timestamp; no intermediate samples exist.
    return { event, sample: reading < 0 ? null : mission.readings[reading], index, incident: incidentTitles.has(event.title) };
  });
}
