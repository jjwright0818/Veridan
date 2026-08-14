import { describe, it, expect } from 'vitest';
import { filterStaleStruggles, pickPrimaryStruggle } from './memory';
import type { StudentStruggle } from './memorySchema';

function struggle(overrides: Partial<StudentStruggle> = {}): StudentStruggle {
  return {
    topic: 'quotient rule',
    severity: 'moderate',
    confidence: 'medium',
    trend: 'persisting',
    firstObserved: '2026-01-01',
    lastObserved: '2026-01-01',
    evidenceNote: 'dropped the negative sign',
    materialId: null,
    problemLabel: null,
    ...overrides,
  };
}

// Regression tests for the deterministic decay backstop (memory.ts):
// a struggle whose lastObserved is older than STRUGGLE_STALE_AFTER_DAYS
// (14) relative to the batch's own logical date must be dropped no
// matter what the LLM decided — this is what stops a struggle the class
// has simply moved past from sitting in `struggles` forever.
describe('filterStaleStruggles', () => {
  it('keeps a struggle observed today', () => {
    const struggles = [struggle({ lastObserved: '2026-02-01' })];
    expect(filterStaleStruggles(struggles, '2026-02-01')).toEqual(struggles);
  });

  it('keeps a struggle exactly at the 14-day boundary', () => {
    const struggles = [struggle({ lastObserved: '2026-01-18' })];
    // 2026-02-01 - 2026-01-18 = 14 days exactly -> still kept (<=)
    expect(filterStaleStruggles(struggles, '2026-02-01')).toEqual(struggles);
  });

  it('drops a struggle one day past the 14-day boundary', () => {
    const struggles = [struggle({ lastObserved: '2026-01-17' })];
    // 2026-02-01 - 2026-01-17 = 15 days -> dropped
    expect(filterStaleStruggles(struggles, '2026-02-01')).toEqual([]);
  });

  it('drops a struggle with a malformed lastObserved rather than keeping it unbounded', () => {
    const struggles = [struggle({ lastObserved: 'not-a-date' })];
    expect(filterStaleStruggles(struggles, '2026-02-01')).toEqual([]);
  });

  it('drops a struggle with a missing lastObserved', () => {
    const struggles = [struggle({ lastObserved: '' as unknown as string })];
    expect(filterStaleStruggles(struggles, '2026-02-01')).toEqual([]);
  });

  it('filters a mixed list, keeping only the non-stale entries', () => {
    const fresh = struggle({ topic: 'fresh', lastObserved: '2026-01-30' });
    const stale = struggle({ topic: 'stale', lastObserved: '2025-12-01' });
    const result = filterStaleStruggles([fresh, stale], '2026-02-01');
    expect(result).toEqual([fresh]);
  });
});

// pickPrimaryStruggle is shared verbatim between the teacher dashboard's
// primary-struggle pick and the student-facing starter-topics card (see
// memory.ts's header comment: "Don't let these two pickers drift apart")
// — worth a real test given how much both surfaces lean on this tie-break
// being right.
describe('pickPrimaryStruggle', () => {
  it('returns null for an empty list', () => {
    expect(pickPrimaryStruggle([])).toBeNull();
  });

  it('picks the highest severity first', () => {
    const mild = struggle({ topic: 'mild', severity: 'mild' });
    const severe = struggle({ topic: 'severe', severity: 'severe' });
    const moderate = struggle({ topic: 'moderate', severity: 'moderate' });
    expect(pickPrimaryStruggle([mild, severe, moderate])?.topic).toBe('severe');
  });

  it('breaks a severity tie by confidence', () => {
    const low = struggle({ topic: 'low', severity: 'severe', confidence: 'low' });
    const high = struggle({ topic: 'high', severity: 'severe', confidence: 'high' });
    expect(pickPrimaryStruggle([low, high])?.topic).toBe('high');
  });

  it('breaks a severity+confidence tie by most recent lastObserved', () => {
    const older = struggle({ topic: 'older', severity: 'severe', confidence: 'high', lastObserved: '2026-01-01' });
    const newer = struggle({ topic: 'newer', severity: 'severe', confidence: 'high', lastObserved: '2026-01-15' });
    expect(pickPrimaryStruggle([older, newer])?.topic).toBe('newer');
  });
});
