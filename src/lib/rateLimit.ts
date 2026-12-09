/**
 * In-memory sliding-window rate limiter for API endpoints.
 */

export const RATE_LIMIT_WINDOW_MS = 60 * 1000;
export const RATE_LIMIT_MAX_REQUESTS = 30;

interface Bucket {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(windowMs = RATE_LIMIT_WINDOW_MS, maxRequests = RATE_LIMIT_MAX_REQUESTS) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
  }

  /** Checks and records a request for the given client key. */
  public check(
    clientKey: string,
    now = Date.now()
  ): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const cutoff = now - this.windowMs;
    const bucket = this.buckets.get(clientKey) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= this.maxRequests) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      this.buckets.set(clientKey, bucket);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    bucket.timestamps.push(now);
    this.buckets.set(clientKey, bucket);
    return {
      allowed: true,
      remaining: this.maxRequests - bucket.timestamps.length,
      retryAfterSeconds: 0,
    };
  }

  /** Resets all tracked rate-limit buckets. */
  public reset(): void {
    this.buckets.clear();
  }
}
