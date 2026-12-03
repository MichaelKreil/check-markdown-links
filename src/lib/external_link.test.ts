import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { checkLink, parseRetryAfter, requestHeaders } from './external_link.js';

describe('checkLink with real URLs', () => {
	const urls = [
		'https://en.wikipedia.org/wiki/Main_Page',
		'https://github.com/',
		'https://versatiles.org/',
		'https://www.github.com/',
		'https://www.google.com/',
		'https://www.leaseweb.com/en/',
		'https://www.ovhcloud.com/en-gb/network/cdn/',
	];

	for (const url of urls) {
		const name = url.replace(/^https?:\/\/(www\.)?|\/+$/g, '');
		test(
			'test ' + name,
			async () => {
				const result = await checkLink(url);
				expect(result).toBe('ok');
			},
			3000
		);
	}
});

describe('checkLink with a local server', () => {
	let server: Server;
	let base: string;
	// The responses the server gives, one per request; the last one repeats.
	let responses: { status: number; headers?: Record<string, string> }[];
	let requests: number;

	beforeAll(async () => {
		server = createServer((_req, res) => {
			const response = responses[Math.min(requests, responses.length - 1)];
			requests++;
			res.writeHead(response.status, response.headers);
			res.end();
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
	});

	afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

	beforeEach(() => {
		requests = 0;
	});

	const fast = { retries: 3, retryDelay: 1 };

	test('a 200 is ok', async () => {
		responses = [{ status: 200 }];
		expect(await checkLink(base, fast)).toBe('ok');
		expect(requests).toBe(1);
	});

	test('a 404 fails after all attempts', async () => {
		responses = [{ status: 404 }];
		await expect(checkLink(base, fast)).rejects.toThrow('after 3 attempts: got status code: 404');
		expect(requests).toBe(3);
	});

	test('a 429 on every attempt is rate-limited, not broken', async () => {
		responses = [{ status: 429 }];
		expect(await checkLink(base, fast)).toBe('rate-limited');
		expect(requests).toBe(3);
	});

	test('a 429 that clears up is ok', async () => {
		responses = [{ status: 429, headers: { 'Retry-After': '0' } }, { status: 200 }];
		expect(await checkLink(base, fast)).toBe('ok');
		expect(requests).toBe(2);
	});

	test('a Retry-After longer than allowed is not waited for', async () => {
		responses = [{ status: 429, headers: { 'Retry-After': '3600' } }, { status: 200 }];
		expect(await checkLink(base, fast)).toBe('rate-limited');
		expect(requests).toBe(1);
	});
});

describe('parseRetryAfter', () => {
	test('seconds', () => {
		expect(parseRetryAfter('120')).toBe(120000);
	});

	test('an HTTP date', () => {
		const now = Date.parse('Wed, 02 Dec 2026 12:00:00 GMT');
		expect(parseRetryAfter('Wed, 02 Dec 2026 12:00:30 GMT', now)).toBe(30000);
		expect(parseRetryAfter('Wed, 02 Dec 2026 11:00:00 GMT', now)).toBe(0);
	});

	test('missing or invalid', () => {
		expect(parseRetryAfter(undefined)).toBeUndefined();
		expect(parseRetryAfter('soon')).toBeUndefined();
	});
});

describe('requestHeaders', () => {
	test('Wikimedia sites get a User-Agent that names this action', () => {
		for (const url of [
			'https://en.wikipedia.org/wiki/Brotli',
			'https://upload.wikimedia.org/x.png',
			'https://www.wikidata.org/wiki/Q1',
		]) {
			expect(requestHeaders(url)['User-Agent']).toMatch(/^check-markdown-links \(\+https:\/\/github\.com\//);
		}
	});

	test('other sites get a browser User-Agent', () => {
		for (const url of ['https://github.com/', 'https://notwikipedia.org/', 'https://wikipedia.org.example.com/']) {
			expect(requestHeaders(url)['User-Agent']).toMatch(/^Mozilla\/5\.0/);
		}
	});
});
