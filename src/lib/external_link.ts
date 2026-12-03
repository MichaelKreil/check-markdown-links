import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';

/**
 * `ok`: the link works.
 * `rate-limited`: the server answered 429 Too Many Requests on every attempt,
 * which says nothing about the link itself.
 */
export type LinkStatus = 'ok' | 'rate-limited';

export interface CheckLinkOptions {
	/** Requests per link, at most. */
	retries?: number;
	/** Milliseconds between attempts; doubled after each 429 without Retry-After. */
	retryDelay?: number;
	/** A 429 whose Retry-After asks for more milliseconds than this isn't retried. */
	maxRetryAfter?: number;
}

const BROWSER_HEADERS = {
	Accept:
		'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
	'Accept-Encoding': 'gzip, deflate, br, zstd',
	'Accept-Language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
	'User-Agent':
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
	'sec-ch-ua': '"Google Chrome";v="129", "Not=A?Brand";v="8", "Chromium";v="129"',
	'sec-ch-ua-mobile': '?0',
	'sec-ch-ua-platform': '"macOS"',
};

// Wikimedia rate-limits clients that claim to be a browser but come from a
// data centre, such as GitHub's runners, and asks bots to name themselves
// with a way to contact them: https://foundation.wikimedia.org/wiki/Policy:User-Agent_policy
const HONEST_HEADERS = {
	Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
	'Accept-Encoding': 'gzip, deflate, br',
	'User-Agent': `check-markdown-links (+https://github.com/MichaelKreil/check-markdown-links) Node.js/${process.versions.node}`,
};

const WIKIMEDIA_HOST =
	/(^|\.)(wikipedia|wikimedia|wikidata|wiktionary|wikibooks|wikinews|wikiquote|wikisource|wikiversity|wikivoyage|wikifunctions|mediawiki)\.org$/;

/** The request headers for a URL: a browser's, except for hosts that want bots to say who they are. */
export function requestHeaders(url: string): Record<string, string> {
	return WIKIMEDIA_HOST.test(new URL(url).hostname) ? HONEST_HEADERS : BROWSER_HEADERS;
}

/** Milliseconds a Retry-After header asks to wait (seconds or an HTTP date), or undefined. */
export function parseRetryAfter(value: string | undefined, now: number = Date.now()): number | undefined {
	if (!value) return undefined;
	if (/^\d+$/.test(value.trim())) return parseInt(value, 10) * 1000;
	const date = Date.parse(value);
	if (Number.isNaN(date)) return undefined;
	return Math.max(0, date - now);
}

type Failure = { ok: false; error: string; rateLimited: boolean; retryAfter?: number };
type Attempt = { ok: true } | Failure;

export async function checkLink(url: string, options: CheckLinkOptions = {}): Promise<LinkStatus> {
	const { retries = 3, retryDelay = 1000, maxRetryAfter = 30000 } = options;
	const parsedUrl = new URL(url);
	const request = parsedUrl.protocol === 'https:' ? httpsRequest : httpRequest;
	const requestOptions = { timeout: 10000, headers: requestHeaders(url) };

	function tryRequest(): Promise<Attempt> {
		return new Promise<Attempt>((resolve) => {
			const req = request(url, requestOptions, (res) => {
				res.resume(); // drain response body to free the socket
				switch (res.statusCode) {
					case 200:
					case 301:
					case 302:
					case 303:
					case 307:
					case 308:
						resolve({ ok: true });
						break;
					case 429:
						resolve({
							ok: false,
							error: 'got status code: 429',
							rateLimited: true,
							retryAfter: parseRetryAfter(res.headers['retry-after']),
						});
						break;
					default:
						resolve({ ok: false, error: `got status code: ${res.statusCode}`, rateLimited: false });
				}
			});

			req.on('timeout', () => {
				req.destroy(new Error('Request timed out'));
			});

			req.on('error', (e) => {
				resolve({ ok: false, error: `Request failed: ${e.message}`, rateLimited: false });
			});

			req.end();
		});
	}

	let failure: Failure = { ok: false, error: 'Unknown error', rateLimited: false };
	let backoff = retryDelay;
	for (let i = 0; i < retries; i++) {
		const attempt = await tryRequest();
		if (attempt.ok) return 'ok';
		failure = attempt;
		if (i === retries - 1) break;

		let wait = retryDelay;
		if (failure.rateLimited) {
			if (failure.retryAfter !== undefined) {
				if (failure.retryAfter > maxRetryAfter) break;
				wait = failure.retryAfter;
			} else {
				wait = backoff;
				backoff *= 2;
			}
		}
		await new Promise((res) => setTimeout(res, wait));
	}

	if (failure.rateLimited) return 'rate-limited';
	throw new Error(`Link check failed for ${url} after ${retries} attempts: ${failure.error}`);
}
