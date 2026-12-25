export interface DeliveryResult {
  delivered: boolean;
  provider: string;
  error?: string;
}

/** Execute an async provider call with bounded retries (never infinite loops). */
export async function withProviderRetry<T extends DeliveryResult>(
  fn: () => Promise<T>,
  maxRetries = 1,
  delayMs = 200
): Promise<T> {
  let lastResult = await fn();
  for (let i = 0; i < maxRetries && !lastResult.delivered; i++) {
    await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
    lastResult = await fn();
  }
  return lastResult;
}
