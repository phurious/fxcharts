import type { Logical } from 'lightweight-charts';

type HorizontalScale = { logicalToCoordinate: (logical: Logical) => number | null; coordinateToLogical: (x: number) => number | null };

// Lightweight Charts 5.3 snaps coordinateToLogical to an integer and rejects
// fractional logicalToCoordinate inputs. Interpolate between real bar centers
// instead of assuming the two public methods are continuous inverses.
export function logicalCoordinate(scale: HorizontalScale, logical: number) {
  const index = Math.floor(logical), a = scale.logicalToCoordinate(index as Logical);
  if (a === null || index === logical) return a;
  const b = scale.logicalToCoordinate((index + 1) as Logical);
  return b === null ? null : a + (b - a) * (logical - index);
}
export function coordinateLogical(scale: HorizontalScale, x: number) {
  const index = scale.coordinateToLogical(x);
  if (index === null) return null;
  const a = scale.logicalToCoordinate(index as Logical), b = scale.logicalToCoordinate((index + 1) as Logical);
  return a === null || b === null || a === b ? null : index + (x - a) / (b - a);
}
