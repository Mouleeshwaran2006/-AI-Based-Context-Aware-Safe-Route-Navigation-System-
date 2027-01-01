import type { AiStatus, Coordinate, RouteOption, TravelMode } from '../types/route';

/** What the map screen hands to the journey screen (kept in memory; not persisted). */
export type JourneySession = {
  travelMode: TravelMode;
  route: RouteOption;
  origin: Coordinate;
  destination: Coordinate;
  originLabel: string;
  destinationLabel: string;
  aiExplanation: string | null;
  aiStatus: AiStatus | null;
};

let current: JourneySession | null = null;

export const setJourneySession = (session: JourneySession | null) => {
  current = session;
};
export const getJourneySession = () => current;
