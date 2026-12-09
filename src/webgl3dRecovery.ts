export const DEFAULT_WEBGL3D_RETRY_DELAYS_MS = [1200, 3000, 6000, 12000] as const;

export interface Webgl3dRecoveryController {
  isUnavailable(): boolean;
  getFailureCount(): number;
  recordFailure(): number | null;
  beginRetry(): void;
  recordSuccess(): void;
  reset(): void;
}

/**
 * Bounded backoff state machine for transient WebGL / GPUProcess initialization failures
 * (e.g. macOS LaunchAgent autostart before WindowServer/display finishes bringing up GPU,
 * where WebKit terminates the hung GPUProcess and respawns a healthy one seconds later).
 */
export function createWebgl3dRecovery(
  retryDelaysMs: readonly number[] = DEFAULT_WEBGL3D_RETRY_DELAYS_MS,
): Webgl3dRecoveryController {
  let unavailable = false;
  let failureCount = 0;

  return {
    isUnavailable(): boolean {
      return unavailable;
    },
    getFailureCount(): number {
      return failureCount;
    },
    recordFailure(): number | null {
      unavailable = true;
      const delay = retryDelaysMs[failureCount] ?? null;
      failureCount += 1;
      return delay;
    },
    beginRetry(): void {
      unavailable = false;
    },
    recordSuccess(): void {
      unavailable = false;
      failureCount = 0;
    },
    reset(): void {
      unavailable = false;
      failureCount = 0;
    },
  };
}
