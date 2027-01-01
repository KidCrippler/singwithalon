/**
 * Queue order test
 *
 * Run with: npx tsx src/tests/queue-order.test.ts
 */
import assert from 'node:assert/strict';
import { groupAndOrderQueue } from '../services/queueOrder.js';
import type { QueueEntry } from '../types/index.js';

// A queue with a clock: every action happens one minute after the previous one
function createQueue() {
  const entries: QueueEntry[] = [];
  let minute = 0;
  const now = () => `2027-01-01 20:${String(minute++).padStart(2, '0')}:00`;
  const find = (who: string, song: number) =>
    entries.find(e => e.requester_name === who && e.song_id === song)!;
  return {
    entries,
    add(who: string, song: number) {
      entries.push({
        id: entries.length + 1, admin_id: 1, song_id: song, requester_name: who, session_id: who,
        notes: null, status: 'pending', created_at: now(), played_at: null,
      });
    },
    play(who: string, song: number) {
      Object.assign(find(who, song), { status: 'played', played_at: now() });
    },
    order() {
      const groups = groupAndOrderQueue(entries);
      const isWaiting = (g: typeof groups[number]) => g.entries.some(e => e.status === 'pending');
      return [groups.filter(isWaiting), groups.filter(g => !isWaiting(g))]
        .map(part => part.map(g => g.requesterName).join(',')).join(' | ');
    },
  };
}

const tests: Record<string, () => void> = {
  'a whole evening: play, finish, come back'() {
    const q = createQueue();
    q.add('Dana', 1); q.add('Dana', 2); q.add('Yossi', 3); q.add('Yossi', 4); q.add('Noa', 5);
    assert.equal(q.order(), 'Dana,Yossi,Noa | ');
    q.play('Dana', 1);
    assert.equal(q.order(), 'Yossi,Noa,Dana | ');
    q.play('Yossi', 3);
    assert.equal(q.order(), 'Noa,Dana,Yossi | ');
    q.play('Noa', 5);
    assert.equal(q.order(), 'Dana,Yossi | Noa');
    q.play('Dana', 2);
    assert.equal(q.order(), 'Yossi | Dana,Noa');
    q.add('Noa', 6);
    assert.equal(q.order(), 'Yossi,Noa | Dana');
  },
  'adding songs while waiting keeps your place'() {
    const q = createQueue();
    q.add('Dana', 1); q.add('Yossi', 2); q.add('Dana', 3);
    assert.equal(q.order(), 'Dana,Yossi | ');
  },
  'a newcomer joins behind someone who was just played'() {
    const q = createQueue();
    q.add('Dana', 1); q.add('Dana', 2); q.play('Dana', 1); q.add('Yossi', 3);
    assert.equal(q.order(), 'Dana,Yossi | ');
  },
  'presenting a played song again counts as a turn'() {
    const q = createQueue();
    q.add('Dana', 1); q.add('Dana', 2); q.add('Yossi', 3); q.add('Yossi', 4);
    q.play('Dana', 1); q.play('Yossi', 3);
    assert.equal(q.order(), 'Dana,Yossi | ');
    q.play('Dana', 1);
    assert.equal(q.order(), 'Yossi,Dana | ');
  },
  'songs inside a group: waiting first, then played'() {
    const q = createQueue();
    q.add('Dana', 1); q.add('Dana', 2); q.add('Dana', 3); q.play('Dana', 1);
    assert.deepEqual(groupAndOrderQueue(q.entries)[0].entries.map(e => e.song_id), [2, 3, 1]);
  },
  'same name on two devices is two people; same-second requests keep their order'() {
    const q = createQueue();
    q.add('Dana', 1); q.add('Dana', 2);
    q.entries[1].session_id = 'other device';
    q.entries[1].created_at = q.entries[0].created_at;
    assert.deepEqual(groupAndOrderQueue(q.entries).map(g => g.sessionId), ['Dana', 'other device']);
  },
  'empty queue'() {
    assert.deepEqual(groupAndOrderQueue([]), []);
  },
};

for (const [name, run] of Object.entries(tests)) {
  run();
  console.log(`✅ ${name}`);
}
