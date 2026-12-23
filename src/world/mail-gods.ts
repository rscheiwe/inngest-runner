import { keys, logLine, redis, type Letter } from "./redis";

/**
 * The Mail Gods: an ancient, flaky mail server. A stand-in for any third-party
 * API in our real apps (email provider, payment API, partner webhook...).
 *
 * It fails MAIL_GODS_FAILURE_RATE of the time (default 20%).
 *
 * IMPORTANT for M1: it has a side effect (writes to an inbox) and is NOT
 * idempotent. Call it twice with the same letter and the recipient gets two
 * copies. Real email APIs behave the same way.
 */
export class MailGodsError extends Error {
  name = "MailGodsError";
}

/**
 * M6: the Mail Gods' own rate limit, like any real email/SMS/payment API.
 * More than MAIL_GODS_RATE_LIMIT calls in one 10-second window → 429.
 * Our throttle (5 per 10s) stays under it, leaving headroom for retries.
 */
export const MAIL_GODS_RATE_LIMIT = Number(process.env.MAIL_GODS_RATE_LIMIT ?? 10);

/** M6 measurements, so we can SEE what concurrency and throttling do. */
export const meter = {
  maxInflight: "doom:stats:max-inflight", // sorted set: member = inbox (or "*all*"), score = max seen at once
  rateLimited: "doom:stats:429s",
  window: (w: number) => `doom:stats:window:${w}`, // calls in one 10s window
  windows: "doom:stats:windows", // set of window numbers seen
};

export async function deliver(letter: Omit<Letter, "deliveredAt">): Promise<Letter> {
  await redis.incr(keys.mailGodsCalls);

  // Rate limit check: count this call in the current 10s window.
  const w = Math.floor(Date.now() / 10_000);
  const inWindow = await redis.incr(meter.window(w));
  await redis.expire(meter.window(w), 3600);
  await redis.sadd(meter.windows, w);
  if (inWindow > MAIL_GODS_RATE_LIMIT) {
    await redis.incr(meter.rateLimited);
    await logLine(`🚦 The Mail Gods are overwhelmed (${inWindow} calls this window). 429 for ${letter.to}.`);
    throw new MailGodsError(`429 Too Many Requests: the Mail Gods allow ${MAIL_GODS_RATE_LIMIT} per 10s`);
  }

  // In-flight tracking: how many deliveries are happening AT THIS MOMENT,
  // overall and for this inbox. ZADD GT keeps the highest value ever seen.
  const inboxNow = await redis.incr(`doom:inflight:${letter.to}`);
  const allNow = await redis.incr("doom:inflight:*all*");
  await redis.zadd(meter.maxInflight, "GT", inboxNow, letter.to);
  await redis.zadd(meter.maxInflight, "GT", allNow, "*all*");

  try {
    const failureRate = Number(process.env.MAIL_GODS_FAILURE_RATE ?? 0.2);
    // Simulate network latency. Slow on purpose, so overlaps are visible.
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));

    if (Math.random() < failureRate) {
      await logLine(`⚡ The Mail Gods are displeased. Delivery to ${letter.to} failed.`);
      throw new MailGodsError(`The Mail Gods smote the delivery to ${letter.to} (503)`);
    }

    const delivered: Letter = { ...letter, deliveredAt: new Date().toISOString() };
    await redis.lpush(keys.inbox(letter.to), JSON.stringify(delivered));
    return delivered;
  } finally {
    await redis.decr(`doom:inflight:${letter.to}`);
    await redis.decr("doom:inflight:*all*");
  }
}

/**
 * The Bureau of Records files a delivery receipt AFTER the letter is
 * delivered. It's also flaky. This is the classic "the email went out, then
 * the DB write after it crashed" situation. What happens on retry depends
 * entirely on where your step boundaries are.
 */
export async function fileReceipt(letterId: string) {
  await new Promise((r) => setTimeout(r, 50));
  const failureRate = Number(process.env.MAIL_GODS_FAILURE_RATE ?? 0.2);
  if (Math.random() < failureRate) {
    throw new MailGodsError(`The Bureau of Records lost the receipt for ${letterId}`);
  }
  await redis.sadd("doom:receipts", letterId);
}
