import type { RouteRiskLevel } from '../types/route';

export function getRiskLevel(score: number | null): RouteRiskLevel {
  if (
    score === null ||
    !Number.isFinite(score) ||
    score < 0 ||
    score > 100
  ) {
    return 'UNKNOWN';
  }

  if (score >= 80) {
    return 'LOWER';
  }

  if (score >= 60) {
    return 'MODERATE';
  }

  if (score >= 40) {
    return 'ELEVATED';
  }

  return 'HIGH';
}

export function getRiskLabel(score: number | null): string {
  switch (getRiskLevel(score)) {
    case 'LOWER':
      return 'Lower assessed risk';
    case 'MODERATE':
      return 'Moderate assessed risk';
    case 'ELEVATED':
      return 'Elevated assessed risk';
    case 'HIGH':
      return 'Higher assessed risk';
    default:
      return 'Insufficient safety data';
  }
}
