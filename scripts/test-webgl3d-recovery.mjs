import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createWebgl3dRecovery,
  DEFAULT_WEBGL3D_RETRY_DELAYS_MS,
} from '../src/webgl3dRecovery.ts';

test('webgl3d recovery: schedules bounded backoff retries and stops after exhausting budget', () => {
  const rec = createWebgl3dRecovery([1200, 3000, 6000]);
  assert.equal(rec.isUnavailable(), false);
  assert.equal(rec.getFailureCount(), 0);

  // 1st failure (e.g. macOS boot GPUProcess timeout) -> falls back to 2D and schedules retry #1
  assert.equal(rec.recordFailure(), 1200);
  assert.equal(rec.isUnavailable(), true);
  assert.equal(rec.getFailureCount(), 1);

  // Retry #1 begins -> unblocks wants3DNow() while preserving failure count
  rec.beginRetry();
  assert.equal(rec.isUnavailable(), false);
  assert.equal(rec.getFailureCount(), 1);

  // Retry #1 fails -> schedules retry #2
  assert.equal(rec.recordFailure(), 3000);
  assert.equal(rec.isUnavailable(), true);
  assert.equal(rec.getFailureCount(), 2);

  // Retry #2 fails -> schedules retry #3
  rec.beginRetry();
  assert.equal(rec.recordFailure(), 6000);
  assert.equal(rec.isUnavailable(), true);
  assert.equal(rec.getFailureCount(), 3);

  // Retry #3 fails -> budget exhausted, stays in 2D with no further automatic timers
  rec.beginRetry();
  assert.equal(rec.recordFailure(), null);
  assert.equal(rec.isUnavailable(), true);
  assert.equal(rec.getFailureCount(), 4);
});

test('webgl3d recovery: success or manual reset clears unavailable flag and restores retry budget', () => {
  const rec = createWebgl3dRecovery([1000, 2000]);

  assert.equal(rec.recordFailure(), 1000);
  assert.equal(rec.recordFailure(), 2000);
  assert.equal(rec.recordFailure(), null);
  assert.equal(rec.isUnavailable(), true);

  // Explicit user retry / display wake resets full budget
  rec.reset();
  assert.equal(rec.isUnavailable(), false);
  assert.equal(rec.getFailureCount(), 0);
  assert.equal(rec.recordFailure(), 1000);

  // Successful 3D initialization clears state cleanly
  rec.beginRetry();
  rec.recordSuccess();
  assert.equal(rec.isUnavailable(), false);
  assert.equal(rec.getFailureCount(), 0);
  assert.equal(rec.recordFailure(), 1000);
});

test('webgl3d recovery: default schedule covers macOS GPUProcess watchdog respawn window', () => {
  assert.ok(DEFAULT_WEBGL3D_RETRY_DELAYS_MS.length >= 3);
  assert.ok(DEFAULT_WEBGL3D_RETRY_DELAYS_MS[0] >= 500 && DEFAULT_WEBGL3D_RETRY_DELAYS_MS[0] <= 2000);
  const totalMs = DEFAULT_WEBGL3D_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);
  assert.ok(totalMs >= 15000, `expected >= 15s total backoff window, got ${totalMs}ms`);
});
