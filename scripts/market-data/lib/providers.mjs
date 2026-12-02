/**
 * Adaptadores de proveedores de precios diarios para el generador de seeds.
 *
 * A row carries the market date separately from the epoch milliseconds when
 * the price became available: { date, timestamp, price, quality }.
 */

const DAY_MS = 86_400_000;
const REQUEST_TIMEOUT_MS = 30_000;
const USER_AGENT = 'millete-market-data-seed/1.0 (+https://github.com/puntomartinez/millete)';

const COINGECKO_PUBLIC_WINDOW_DAYS = 365;
const COINGECKO_MIN_INTERVAL_MS = 11_000;
let lastCoinGeckoRequestAt = 0;

export class ProviderError extends Error {
    constructor(message, { retryable = false } = {}) {
        super(message);
        this.name = 'ProviderError';
        this.retryable = retryable;
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toEpochMs(date) {
    return Date.parse(`${date}T00:00:00Z`);
}

function toDateKey(epochMs) {
    return new Date(epochMs).toISOString().slice(0, 10);
}

function addDays(date, days) {
    return toDateKey(toEpochMs(date) + days * DAY_MS);
}

const zoneFormatters = new Map();
const quality = Object.freeze({ INTRADAY: 1, ADJUSTED_CLOSE: 2, CLOSE: 3 });

function marketDate(timestamp, zone) {
    if (!zoneFormatters.has(zone)) {
        zoneFormatters.set(zone, new Intl.DateTimeFormat('en-CA', {
            timeZone: zone, calendar: 'gregory', numberingSystem: 'latn',
            year: 'numeric', month: '2-digit', day: '2-digit',
        }));
    }
    const parts = Object.fromEntries(zoneFormatters.get(zone).formatToParts(timestamp)
        .map(({ type, value }) => [type, value]));
    return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

function startOfMarketDate(date, zone) {
    const utc = toEpochMs(date);
    let low = utc - DAY_MS;
    let high = utc + DAY_MS;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (marketDate(mid, zone) < date) low = mid + 1;
        else high = mid;
    }
    return low;
}

export function comparePricePriority(a, b) {
    return a.quality - b.quality || a.timestamp - b.timestamp;
}

function normaliseRows(rows, from, to) {
    const byDate = new Map();

    for (const row of rows) {
        if (!Number.isFinite(row.price) || row.price <= 0
            || !Number.isFinite(row.timestamp) || row.timestamp > Date.now()) {
            continue;
        }

        if (row.date < from || row.date > to) {
            continue;
        }

        const current = byDate.get(row.date);
        if (!current || comparePricePriority(row, current) > 0) byDate.set(row.date, row);
    }

    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function candle(start, open, close, availableAt = start + DAY_MS) {
    if (!Number.isFinite(start)) return [];
    const date = toDateKey(start);
    if (!Number.isFinite(availableAt) || availableAt <= start) availableAt = start + DAY_MS;
    return [
        { date, timestamp: start, price: Number(open), quality: quality.INTRADAY },
        { date, timestamp: availableAt, price: Number(close), quality: quality.CLOSE },
    ];
}

function diagnostic(text, headers) {
    let detail = text;
    for (const [name, value] of Object.entries(headers)) {
        if (!value || !/authorization|key|token/i.test(name)) continue;
        for (const secret of new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)])) {
            detail = detail.replaceAll(secret, '[redacted]');
        }
    }
    return detail.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 240);
}

async function requestJsonOnce(url, headers) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'application/json',
                ...headers,
            },
            signal: controller.signal,
        });
        const body = await response.text();

        if (!response.ok) {
            throw new ProviderError(
                `HTTP ${response.status}: ${diagnostic(body, headers)}`,
                { retryable: response.status === 429 || response.status >= 500 },
            );
        }

        try {
            return JSON.parse(body);
        } catch {
            throw new ProviderError(`Respuesta no JSON: ${diagnostic(body, headers)}`);
        }
    } catch (error) {
        if (error instanceof ProviderError) {
            throw error;
        }

        throw new ProviderError(
            `Error de red: ${diagnostic(error?.message ?? String(error), headers)}`,
            { retryable: true },
        );
    } finally {
        clearTimeout(timeout);
    }
}

async function requestJson(url, { headers = {}, retries = 2 } = {}) {
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await requestJsonOnce(url, headers);
        } catch (error) {
            const canRetry = error instanceof ProviderError && error.retryable;

            if (!canRetry || attempt >= retries) {
                throw error;
            }

            await sleep(1_500 * (attempt + 1));
        }
    }
}

async function fetchBinance({ pair, from, to }) {
    const url = new URL('https://api.binance.com/api/v3/klines');
    url.search = new URLSearchParams({
        symbol: pair,
        interval: '1d',
        startTime: String(toEpochMs(from)),
        endTime: String(toEpochMs(to) + DAY_MS - 1),
        limit: '1000',
    });

    const data = await requestJson(url);

    if (!Array.isArray(data)) {
        throw new ProviderError(`Binance devolvió una respuesta inesperada para ${pair}`);
    }

    return normaliseRows(
        data.flatMap((row) => candle(Number(row[0]), row[1], row[4], row[6] == null ? undefined : Number(row[6]))),
        from,
        to,
    );
}

async function fetchYahoo({ ticker, from, to, fx = false }) {
    const period1 = Math.floor(toEpochMs(addDays(from, -1)) / 1000);
    const period2 = Math.floor(toEpochMs(addDays(to, 2)) / 1000);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}`
        + `?period1=${period1}&period2=${period2}&interval=1d`;

    const json = await requestJson(url);
    const result = json?.chart?.result?.[0];

    if (!result) {
        const detail = JSON.stringify(json?.chart?.error ?? {});
        throw new ProviderError(`Yahoo no devolvió datos para ${ticker}: ${detail}`);
    }

    const timestamps = result.timestamp ?? [];
    const quote = result.indicators?.quote?.[0] ?? {};
    const adjusted = result.indicators?.adjclose?.[0]?.adjclose ?? [];
    const zone = result.meta?.exchangeTimezoneName ?? 'UTC';
    const regular = result.meta?.currentTradingPeriod?.regular;
    const session = Number.isFinite(regular?.start) && regular.end > regular.start
        ? marketDate(regular.start * 1000, zone) : null;

    return normaliseRows(
        timestamps.flatMap((seconds, index) => {
            if (!Number.isFinite(seconds)) return [];
            const timestamp = seconds * 1000;
            const date = marketDate(timestamp, zone);
            const availableAt = date === session
                ? regular.end * 1000 : startOfMarketDate(addDays(date, 1), zone);
            if (fx) return [{ date, timestamp: availableAt, price: quote.close?.[index], quality: quality.CLOSE }];
            return [
                { date, timestamp, price: quote.open?.[index], quality: quality.INTRADAY },
                { date, timestamp: availableAt, price: adjusted[index], quality: quality.ADJUSTED_CLOSE },
                { date, timestamp: availableAt, price: quote.close?.[index], quality: quality.CLOSE },
            ];
        }),
        from,
        to,
    );
}

async function fetchBybit({ pair, from, to }) {
    const url = new URL('https://api.bybit.com/v5/market/kline');
    url.search = new URLSearchParams({
        category: 'spot',
        symbol: pair,
        interval: 'D',
        start: String(toEpochMs(from)),
        end: String(toEpochMs(to) + DAY_MS - 1000),
        limit: '1000',
    });

    const json = await requestJson(url);
    const list = json?.result?.list;

    if (!Array.isArray(list)) {
        throw new ProviderError(`Bybit devolvió una respuesta inesperada para ${pair}`);
    }

    return normaliseRows(
        list.flatMap((row) => candle(Number(row[0]), row[1], row[4])),
        from,
        to,
    );
}

async function fetchGate({ pair, from, to }) {
    const url = new URL('https://api.gateio.ws/api/v4/spot/candlesticks');
    url.search = new URLSearchParams({
        currency_pair: pair,
        from: String(Math.floor(toEpochMs(from) / 1000)),
        to: String(Math.floor((toEpochMs(to) + DAY_MS) / 1000)),
        interval: '1d',
    });

    const data = await requestJson(url);

    if (!Array.isArray(data)) {
        throw new ProviderError(`Gate devolvió una respuesta inesperada para ${pair}`);
    }

    return normaliseRows(
        data.flatMap((row) => candle(
            Number(row[0]) * 1000, row[5], row[7] === false || row[7] === 'false' ? undefined : row[2],
        )),
        from,
        to,
    );
}

async function fetchMexc({ pair, from, to }) {
    const url = new URL('https://api.mexc.com/api/v3/klines');
    url.search = new URLSearchParams({
        symbol: pair,
        interval: '1d',
        startTime: String(toEpochMs(from)),
        endTime: String(toEpochMs(to) + DAY_MS - 1),
    });

    const data = await requestJson(url);

    if (!Array.isArray(data)) {
        throw new ProviderError(`MEXC devolvió una respuesta inesperada para ${pair}`);
    }

    return normaliseRows(
        data.flatMap((row) => candle(Number(row[0]), row[1], row[4], row[6] == null ? undefined : Number(row[6]))),
        from,
        to,
    );
}

async function fetchCoinGecko({ id, quoteCurrency, from, to }) {
    const vsCurrency = (quoteCurrency ?? 'usd').toLowerCase();

    if (!/^[a-z]{3,5}$/.test(vsCurrency)) {
        throw new ProviderError(`CoinGecko: divisa no válida ${quoteCurrency}`);
    }

    const apiKey = process.env.COINGECKO_API_KEY;
    const today = new Date().toISOString().slice(0, 10);
    const publicLimit = addDays(today, -(COINGECKO_PUBLIC_WINDOW_DAYS - 1));

    if (!apiKey && to < publicLimit) {
        throw new ProviderError(
            `CoinGecko público no permite fechas anteriores a ${publicLimit}; `
            + 'configura COINGECKO_API_KEY para consultar rangos más antiguos',
        );
    }

    const effectiveFrom = apiKey
        ? from
        : (from > publicLimit ? from : publicLimit);

    if (effectiveFrom > to) {
        return [];
    }

    const minInterval = apiKey ? 2_500 : COINGECKO_MIN_INTERVAL_MS;
    const wait = minInterval - (Date.now() - lastCoinGeckoRequestAt);

    if (wait > 0) {
        await sleep(wait);
    }

    try {
        const url = new URL(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart/range`);
        url.search = new URLSearchParams({
            vs_currency: vsCurrency,
            from: String(Math.floor(toEpochMs(effectiveFrom) / 1000)),
            to: String(Math.floor(toEpochMs(addDays(to, 1)) / 1000) + 1),
        });

        const headers = apiKey ? { 'x-cg-demo-api-key': apiKey } : {};
        const json = await requestJson(url, { headers });

        if (!Array.isArray(json?.prices)) {
            throw new ProviderError(`CoinGecko devolvió una respuesta inesperada para ${id}`);
        }

        return normaliseRows(
            json.prices.flatMap(([timestamp, price]) => {
                if (!Number.isFinite(timestamp)) return [];
                const utcDate = toDateKey(timestamp);
                const atCutoff = timestamp === toEpochMs(utcDate);
                return [{
                    date: atCutoff ? addDays(utcDate, -1) : utcDate,
                    timestamp, price, quality: atCutoff ? quality.CLOSE : quality.INTRADAY,
                }];
            }),
            from,
            to,
        );
    } finally {
        lastCoinGeckoRequestAt = Date.now();
    }
}

export async function fetchSource(source, { from, to }) {
    switch (source.provider) {
        case 'binance':
            return fetchBinance({ ...source, from, to });
        case 'yahoo':
            return fetchYahoo({ ...source, from, to });
        case 'bybit':
            return fetchBybit({ ...source, from, to });
        case 'gate':
            return fetchGate({ ...source, from, to });
        case 'mexc':
            return fetchMexc({ ...source, from, to });
        case 'coingecko':
            return fetchCoinGecko({ ...source, from, to });
        default:
            throw new ProviderError(`Proveedor desconocido: ${source.provider}`);
    }
}

export function sourceLabel(source) {
    return `SEED_${source.provider.toUpperCase()}_${source.quoteCurrency.toUpperCase()}`;
}
