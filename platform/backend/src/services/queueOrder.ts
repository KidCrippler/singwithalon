import type { GroupedQueue, QueueEntry } from '../types/index.js';

/**
 * Group queue entries by requester (name + session) and put the groups in line.
 *
 * The queue works like a real line: sing one song, then go to the back.
 * - Requesters with waiting songs come first, by when they joined the line: their
 *   last played song or their oldest waiting request, whichever is later. So adding
 *   songs while waiting keeps their place, and coming back after finishing
 *   everything puts them behind whoever is already waiting.
 * - Requesters whose songs were all played come last, most recently played first.
 *
 * Timestamps are SQLite "YYYY-MM-DD HH:MM:SS" strings, so they compare as text.
 */
export function groupAndOrderQueue(entries: QueueEntry[]): GroupedQueue[] {
  const byRequest = [...entries].sort((a, b) =>
    compare(a.created_at, b.created_at) || a.id - b.id);

  const groups = new Map<string, GroupedQueue>();
  for (const entry of byRequest) {
    const key = `${entry.requester_name}|${entry.session_id}`;
    const group = groups.get(key);
    if (group) {
      group.entries.push(entry);
    } else {
      groups.set(key, {
        requesterName: entry.requester_name,
        sessionId: entry.session_id,
        entries: [entry],
        firstRequestTime: entry.created_at,
      });
    }
  }

  const waiting: { group: GroupedQueue; time: string }[] = [];
  const done: { group: GroupedQueue; time: string }[] = [];
  for (const group of groups.values()) {
    const pending = group.entries.filter(e => e.status === 'pending');
    const played = group.entries.filter(e => e.status === 'played');
    const lastPlayed = played.reduce((latest, e) => max(latest, e.played_at ?? ''), '');
    group.entries = [...pending, ...played];

    if (pending.length > 0) {
      waiting.push({ group, time: max(lastPlayed, pending[0].created_at) });
    } else {
      done.push({ group, time: lastPlayed });
    }
  }

  // Equal times keep the order of each requester's first request (sort is stable)
  waiting.sort((a, b) => compare(a.time, b.time));
  done.sort((a, b) => compare(b.time, a.time));
  return [...waiting, ...done].map(({ group }) => group);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function max(a: string, b: string): string {
  return a > b ? a : b;
}
