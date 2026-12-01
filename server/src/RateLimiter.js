/**
 * Token bucket: allows short bursts up to `capacity`, then a steady
 * `refillPerSec`. Used for chat (anti-spam) and drawing ops (anti-flood).
 */
export class TokenBucket {
  constructor(capacity, refillPerSec) {
    this.capacity = capacity;
    this.rate = refillPerSec;
    this.tokens = capacity;
    this.last = Date.now();
  }

  #refill(now) {
    const elapsed = (now - this.last) / 1000;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.rate);
      this.last = now;
    }
  }

  take(n = 1, now = Date.now()) {
    this.#refill(now);
    if (this.tokens >= n) {
      this.tokens -= n;
      return true;
    }
    return false;
  }

  /** Milliseconds until `n` tokens will be available. */
  msUntil(n = 1, now = Date.now()) {
    this.#refill(now);
    return this.tokens >= n ? 0 : Math.ceil(((n - this.tokens) / this.rate) * 1000);
  }
}
