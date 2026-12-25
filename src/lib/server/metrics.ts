/**
 * Lightweight, bounded in-process observability metrics (Blueprint §15.6).
 * Designed for Hostinger shared hosting: zero external APM/Prometheus/Redis,
 * zero extra DB writes per request, fixed ~4 KB memory ceiling.
 *
 * Trade-off: metrics are scoped to the current Node.js worker process and reset
 * on restart/redeploy. Durable multi-worker alerts require external APM/webhooks.
 */

const MAX_SAMPLES = 200;

interface LatencyBuffer {
  samples: number[];
  nextIdx: number;
}

const apiLatency: LatencyBuffer = { samples: [], nextIdx: 0 };
const dbLatency: LatencyBuffer = { samples: [], nextIdx: 0 };

let otpAttempts = 0;
let otpDelivered = 0;
let otpFailed = 0;

function pushSample(buf: LatencyBuffer, valueMs: number): void {
  if (!Number.isFinite(valueMs) || valueMs < 0) return;
  if (buf.samples.length < MAX_SAMPLES) {
    buf.samples.push(valueMs);
  } else {
    buf.samples[buf.nextIdx] = valueMs;
    buf.nextIdx = (buf.nextIdx + 1) % MAX_SAMPLES;
  }
}

export interface LatencyStats {
  samples: number;
  avg_ms: number | null;
  p95_ms: number | null;
  max_ms: number | null;
}

function summarize(buf: LatencyBuffer): LatencyStats {
  const n = buf.samples.length;
  if (n === 0) return { samples: 0, avg_ms: null, p95_ms: null, max_ms: null };
  const sorted = [...buf.samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const p95Idx = Math.min(n - 1, Math.ceil(n * 0.95) - 1);
  return {
    samples: n,
    avg_ms: Math.round((sum / n) * 10) / 10,
    p95_ms: Math.round(sorted[p95Idx] * 10) / 10,
    max_ms: Math.round(sorted[n - 1] * 10) / 10,
  };
}

export function recordApiLatency(ms: number): void {
  pushSample(apiLatency, ms);
}

export function recordDbLatency(ms: number): void {
  pushSample(dbLatency, ms);
}

export function getApiLatencyStats(): LatencyStats {
  return summarize(apiLatency);
}

export function getDbLatencyStats(): LatencyStats {
  return summarize(dbLatency);
}

export function recordOtpDelivery(delivered: boolean): void {
  otpAttempts += 1;
  if (delivered) otpDelivered += 1;
  else otpFailed += 1;
}

export function getOtpDeliveryStats() {
  return {
    attempts: otpAttempts,
    delivered: otpDelivered,
    failed: otpFailed,
    success_rate_pct:
      otpAttempts > 0 ? Math.round((otpDelivered / otpAttempts) * 1000) / 10 : null,
  };
}

export function resetRuntimeMetrics(): void {
  apiLatency.samples = [];
  apiLatency.nextIdx = 0;
  dbLatency.samples = [];
  dbLatency.nextIdx = 0;
  otpAttempts = 0;
  otpDelivered = 0;
  otpFailed = 0;
}
