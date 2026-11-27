// Waiting that a Stop button can cancel.

const INTERVALS = [0, 20, 50, 100, 100, 250];

export class TimeoutError extends Error {
	name = "TimeoutError";
}

export function throwIfAborted(signal) {
	if (signal?.aborted) {
		throw signal.reason ?? new DOMException("Stopped", "AbortError");
	}
}

export function sleep(ms, signal) {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			return reject(signal.reason);
		}
		const done = () => {
			signal?.removeEventListener("abort", abort);
			resolve();
		};
		const timer = setTimeout(done, ms);
		const abort = () => {
			clearTimeout(timer);
			reject(signal.reason);
		};
		signal?.addEventListener("abort", abort, { once: true });
	});
}

/**
 * Calls `check` until it returns { done: true, value }, at Playwright's polling intervals.
 * @returns {Promise<{ ok: true, value: any } | { ok: false }>}  ok: false after the timeout
 */
export async function poll(check, { timeout, signal }) {
	const deadline = performance.now() + timeout;
	for (let i = 0; ; i++) {
		throwIfAborted(signal);
		const outcome = await check();
		if (outcome?.done) {
			return { ok: true, value: outcome.value };
		}
		const left = deadline - performance.now();
		if (left <= 0) {
			return { ok: false };
		}
		await sleep(Math.min(INTERVALS[Math.min(i, INTERVALS.length - 1)], left), signal);
	}
}
