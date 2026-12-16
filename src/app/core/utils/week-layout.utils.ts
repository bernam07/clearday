import type { CalendarEventOccurrence } from '../models/calendar.models';

export const WEEK_HOUR_HEIGHT = 46; // px per hour (calm, fits workday comfortably)
export const WEEK_DEFAULT_START_HOUR = 7;
export const WEEK_DEFAULT_END_HOUR = 22;
export const WEEK_HOURS = Array.from({ length: 24 }, (_, hour) => hour);

export interface PositionedWeekEvent {
  event: CalendarEventOccurrence;
  startMinutes: number;
  endMinutes: number;
  topPx: number;
  heightPx: number;
  columnIndex: number;
  columnCount: number;
  leftPercent: number;
  widthPercent: number;
  compact: boolean;
  showNotes: boolean;
}

export function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  return Math.max(0, Math.min(24 * 60, hours * 60 + minutes));
}

/**
 * Computes proportional vertical placement and side-by-side columns for overlapping timed events
 * on a single day (standard calendar collision clustering algorithm).
 */
export function layoutDayTimedEvents(
  occurrences: CalendarEventOccurrence[],
  hourHeight = WEEK_HOUR_HEIGHT,
  startHour = 0,
  endHour = 24,
): PositionedWeekEvent[] {
  const windowStart = startHour * 60;
  const windowEnd = endHour * 60;

  const timed = occurrences
    .filter((occ) => !occ.allDay && occ.displayDuration > 0 && occ.displayStart)
    .map((event) => {
      const rawStart = timeToMinutes(event.displayStart);
      const rawEnd = Math.min(24 * 60, rawStart + event.displayDuration);
      const startMinutes = Math.max(windowStart, rawStart);
      const endMinutes = Math.min(windowEnd, Math.max(rawStart + 1, rawEnd));
      return { event, startMinutes, endMinutes };
    })
    .filter((item) => item.endMinutes > item.startMinutes)
    .sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes);

  if (timed.length === 0) return [];

  // Partition into overlap clusters
  const clusters: Array<typeof timed> = [];
  let currentCluster: typeof timed = [];
  let clusterEnd = -1;

  for (const item of timed) {
    if (currentCluster.length === 0 || item.startMinutes < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMinutes);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.endMinutes;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const positioned: PositionedWeekEvent[] = [];

  for (const cluster of clusters) {
    // Greedy interval coloring: assign each event to the earliest free column
    const columnEnds: number[] = [];
    const assigned: Array<{ item: (typeof timed)[number]; col: number }> = [];

    for (const item of cluster) {
      let col = columnEnds.findIndex((end) => end <= item.startMinutes);
      if (col === -1) {
        col = columnEnds.length;
        columnEnds.push(item.endMinutes);
      } else {
        columnEnds[col] = item.endMinutes;
      }
      assigned.push({ item, col });
    }

    const columnCount = Math.max(1, columnEnds.length);
    const widthPercent = 100 / columnCount;

    const offsetMinutes = startHour * 60;

    for (const { item, col } of assigned) {
      const durationMinutes = item.endMinutes - item.startMinutes;
      const topPx = ((item.startMinutes - offsetMinutes) / 60) * hourHeight;
      const rawHeight = (durationMinutes / 60) * hourHeight;
      const heightPx = Math.max(22, rawHeight - 2);

      positioned.push({
        event: item.event,
        startMinutes: item.startMinutes,
        endMinutes: item.endMinutes,
        topPx,
        heightPx,
        columnIndex: col,
        columnCount,
        leftPercent: col * widthPercent,
        widthPercent,
        compact: durationMinutes <= 35,
        showNotes: durationMinutes >= 75 && Boolean(item.event.notes),
      });
    }
  }

  return positioned;
}
