import type { AiStatus } from '../types/route';

/** Short label for the data behind the safety scores (shown next to the assessment). */
export function dataLabel(status: AiStatus | null): string {
  if (!status?.available) return 'Unavailable';
  switch (status.dataProvenance?.basis) {
    case 'sample':
      return 'Sample data';
    case 'media_reports':
      return 'Media reports';
    default:
      return status.dataProvenance?.kind === 'seed' ? 'Sample data' : 'Dataset';
  }
}

/** One honest sentence about the limits of that data, or null when nothing needs saying. */
export function dataNotice(status: AiStatus | null): string | null {
  if (!status?.available) return null;
  const basis = status.dataProvenance?.basis;
  if (basis === 'sample' || status.dataProvenance?.kind === 'seed') {
    return 'Scores use illustrative sample data, not official crime statistics, and are estimates rather than guarantees.';
  }
  if (basis === 'media_reports') {
    return 'Scores are estimated from incidents reported in local news. Most crime is never reported or covered, and locations are approximate, so treat scores as rough estimates, not guarantees.';
  }
  return null;
}
