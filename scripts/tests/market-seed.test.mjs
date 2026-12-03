import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fetchSource } from '../market-data/lib/providers.mjs';
import { mergeAssetPrices, renderSeedSql } from '../market-data/lib/seed-builder.mjs';

const date = '2026-01-02';
const next = '2026-01-03';
const at = (day, time = '00:00:00') => Date.parse(`${day}T${time}Z`);
const range = { from: date, to: date };
const asset = {
    stableCatalogId: 'CRYPTO:fixture', symbol: 'FIX', name: 'Fixture',
    type: 'CRYPTO', sectorCode: 'CRYPTO', sectorDisplayName: 'Crypto',
    currency: 'USD', sectorCustom: false,
};

test('a crypto close is stored on the session date, using its availability timestamp', async (t) => {
    const source = { provider: 'binance', pair: 'FIXUSDT', quoteCurrency: 'USDT' };
    const closedAt = at(next) - 1;
    t.mock.method(globalThis, 'fetch', async () => Response.json([
        [at(date), '10', '13', '9', '12', '100', closedAt],
    ]));
    const rows = await fetchSource(source, range);
    const result = mergeAssetPrices(asset, [{ source, rows }]);
    assert.deepEqual(result.rows, [
        { date, timestamp: closedAt, price: 12, quality: 3, source: 'SEED_BINANCE_USDT' },
    ]);
    const sql = renderSeedSql({
        manifest: { baseCurrency: 'USD', assets: [asset] },
        range, results: [{ asset, ...result }], fetchedAt: `${next}T00:00:00Z`, generatedBy: 'test',
    });
    assert.match(sql, /\('2026-01-02'::date, '2026-01-02T23:59:59\.999Z'::timestamptz, 12\.000000000000, 3,/);
    assert.doesNotMatch(sql, /AS date\) - 1/);
});

test('an unfinished Gate candle is only a provisional observation', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => Response.json([
        [String(at(date) / 1000), '50', '31', '32', '19', '20', '7', 'false'],
    ]));
    const [row] = await fetchSource({
        provider: 'gate', pair: 'FIX_USDT', quoteCurrency: 'USDT',
    }, range);
    assert.deepEqual(row, { date, timestamp: at(date), price: 20, quality: 1 });
});

test('adjusted closes outrank older fallbacks and a real close wins across sources', async (t) => {
    const source = { provider: 'yahoo', ticker: 'FIX-USD', quoteCurrency: 'USD' };
    t.mock.method(globalThis, 'fetch', async () => Response.json({
        chart: { result: [{
            timestamp: [at(date, '14:30:00') / 1000],
            meta: { exchangeTimezoneName: 'America/New_York' },
            indicators: { quote: [{ open: [10], close: [null] }], adjclose: [{ adjclose: [15] }] },
        }] },
    }));
    const rows = await fetchSource(source, range);
    const sample = { date, timestamp: at(date, '23:59:00'), price: 11, quality: 1 };
    const fallback = { source: { provider: 'coingecko', quoteCurrency: 'USD' }, rows: [sample] };
    const adjusted = mergeAssetPrices(asset, [fallback, { source, rows }]).rows[0];
    assert.equal(adjusted.price, 15);
    assert.equal(adjusted.quality, 2);
    assert.equal(adjusted.timestamp, at(next, '05:00:00'));
    const real = { ...sample, price: 16, quality: 3 };
    assert.equal(mergeAssetPrices(asset, [fallback, { source, rows: [real] }]).rows[0].price, 16);
});

test('CoinGecko includes the final cutoff and picks the latest genuine intraday sample', async (t) => {
    const source = { provider: 'coingecko', id: 'fixture', quoteCurrency: 'USD' };
    const yesterday = new Date(Date.now() - 86400000 * 2).toISOString().slice(0, 10);
    const following = at(yesterday) + 86400000;
    let responseMode = 'fallback';
    const realSetTimeout = globalThis.setTimeout;
    t.mock.method(globalThis, 'setTimeout', (fn, delay, ...args) =>
        realSetTimeout(fn, delay === 30000 ? delay : 0, ...args));
    t.mock.method(globalThis, 'fetch', async (url) => {
        const upper = Number(url.searchParams.get('to')) * 1000;
        const prices = [[at(yesterday, '10:00:00'), 11], [at(yesterday, '22:00:00'), 13]];
        if (responseMode === 'close') prices.push([following, 14]);
        return Response.json({ prices: prices.filter(([timestamp]) => timestamp < upper) });
    });
    const singleDay = { from: yesterday, to: yesterday };
    const before = (await fetchSource(source, singleDay))[0];
    assert.equal(before.price, 13);
    assert.equal(before.quality, 1);
    responseMode = 'close';
    const after = (await fetchSource(source, singleDay))[0];
    assert.equal(after.price, 14);
    assert.equal(after.quality, 3);
    assert.equal(after.date, yesterday);
    assert.equal(after.timestamp, following);
});

test('both generators preserve the previous SQL and report on zero coverage', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'millete-seed-test-'));
    try {
        const sql = join(tmp, 'seed.sql');
        const report = join(tmp, 'seed-coverage.md');
        const manifest = join(tmp, 'manifest.json');
        writeFileSync(sql, 'prior SQL');
        writeFileSync(report, 'prior report');
        const mock = Buffer.from(`globalThis.fetch = async (url) => Response.json(
            String(url).includes('finance.yahoo.com')
                ? {chart:{result:[{timestamp:[], indicators:{quote:[{}]}}]}}
                : []);
            globalThis.setTimeout = (fn, delay, ...args) =>
                globalThis.fixtureSetTimeout(fn, Math.min(delay, 1), ...args);`)
            .toString('base64');
        const setup = 'data:text/javascript,globalThis.fixtureSetTimeout=globalThis.setTimeout';
        for (const [kind, data, missing] of [
            ['crypto', { baseCurrency: 'USD', assets: [{ ...asset, sources: [
                { provider: 'binance', pair: 'FIXUSDT', quoteCurrency: 'USDT' },
            ] }] }, 'ERROR: sin precios para FIX'],
            ['fx', { pairs: [{ base: 'EUR', quote: 'USD', sources: [
                { provider: 'yahoo', ticker: 'EURUSD=X' },
            ] }] }, 'ERROR: sin tipos de cambio para EUR/USD'],
        ]) {
            writeFileSync(manifest, JSON.stringify(data));
            const script = fileURLToPath(new URL(`../market-data/generate-${kind}-seed.mjs`, import.meta.url));
            const result = spawnSync(process.execPath, [
                '--import', setup, '--import', `data:text/javascript;base64,${mock}`, script,
                '--manifest', manifest, '--from', date, '--to', date, '--out', sql,
            ], { encoding: 'utf8', timeout: 5000 });
            assert.equal(result.status, 1, result.stderr);
            assert.equal(result.stderr.replace(/\r\n/g, '\n'), `\n${missing}\n`);
            assert.equal(readFileSync(sql, 'utf8'), 'prior SQL');
            assert.equal(readFileSync(report, 'utf8'), 'prior report');
        }
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
});

test('daily updater publishes complete batches only and resumes from the last successful date', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'millete-update-test-'));
    try {
        const fixture = `const day=Date.parse('2026-11-04T00:00:00Z');
            const timer=globalThis.setTimeout;
            globalThis.setTimeout=(fn, delay, ...args)=>timer(fn,Math.min(delay,1),...args);
            globalThis.fetch=async (input)=>{
                const url=new URL(input);
                const candle=[day,10,14,9,13,100,day+86399999];
                if(url.hostname.includes('yahoo')) return Response.json({chart:{result:[{
                    timestamp:[day/1000],indicators:{quote:[{open:[10],close:[13]}]}
                }]}});
                if(url.hostname.includes('coingecko')) return Response.json({prices:[[day+86400000,13]]});
                if(url.hostname.includes('bybit')) return Response.json({result:{list:[candle]}});
                if(url.hostname.includes('gateio')) return Response.json([[day/1000,100,13,14,9,10,100]]);
                return Response.json([candle]);
            };`;
        const preload = `--import=data:text/javascript;base64,${Buffer.from(fixture).toString('base64')}`;
        const updater = fileURLToPath(new URL('../market-data/update-daily-seed.mjs', import.meta.url));
        const run = (to) => spawnSync(process.execPath, [updater, '--out-dir', tmp, '--to', to], {
            env: { ...process.env, NODE_OPTIONS: preload, COINGECKO_API_KEY: '' },
            encoding: 'utf8', timeout: 10000,
        });
        const first = run('2026-11-04');
        assert.equal(first.status, 0, first.stderr);
        const batch = '2026-11-04_2026-11-04';
        assert.deepEqual(readdirSync(tmp), [batch]);
        const sql = join(tmp, batch, 'crypto.sql');
        const original = readFileSync(sql, 'utf8');
        assert.match(original, /-- Precios: 50/);
        assert.match(readFileSync(join(tmp, batch, 'fx.sql'), 'utf8'), /No FX/);
        assert.equal(run('2026-11-04').status, 0);
        const failed = run('2026-11-05');
        assert.equal(failed.status, 1, failed.stderr);
        assert.match(failed.stderr, /sin precios/);
        assert.deepEqual(readdirSync(tmp), [batch]);
        assert.equal(readFileSync(sql, 'utf8'), original);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
});

test('duplicate daily limits fail before creating output', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'daily-duplicate-'));
    try {
        const script = fileURLToPath(new URL('../market-data/update-daily-seed.mjs', import.meta.url));
        const result = spawnSync(process.execPath, [
            script, '--to', '2026-11-06', '--to', '2026-11-03', '--out-dir', join(tmp, 'output'),
        ], { encoding: 'utf8' });
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, /--to/);
        assert.deepEqual(readdirSync(tmp), []);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
});

test('a missing weekday FX quote prevents publishing and the next run retries it', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'daily-fx-gap-'));
    try {
        const fixture = `const length=86400000;
            const days=Array.from({length:7},(_,i)=>Date.parse('2026-11-04T00:00:00Z')+i*length);
            const timer=globalThis.setTimeout;
            globalThis.setTimeout=(fn, delay, ...args)=>timer(fn,Math.min(delay,1),...args);
            globalThis.fetch=async (input)=>{
                const url=new URL(input);
                const candles=days.map(day=>[day,10,14,9,13,100,day+length-1]);
                if(url.hostname.includes('yahoo')) {
                    const selected=process.env.FX_GAP==='1' && decodeURIComponent(url.pathname).endsWith('/EURUSD=X')
                        ? days.filter(day=>day!==Date.parse('2026-11-09T00:00:00Z')) : days;
                    return Response.json({chart:{result:[{timestamp:selected.map(day=>day/1000),
                        indicators:{quote:[{open:selected.map(()=>10),close:selected.map(()=>13)}]}}]}});
                }
                if(url.hostname.includes('coingecko')) return Response.json({prices:days.map(day=>[day+length,13])});
                if(url.hostname.includes('bybit')) return Response.json({result:{list:candles}});
                if(url.hostname.includes('gateio')) return Response.json(days.map(day=>[day/1000,100,13,14,9,10,100,'true']));
                return Response.json(candles);
            };`;
        const preload = `--import=data:text/javascript;base64,${Buffer.from(fixture).toString('base64')}`;
        const updater = fileURLToPath(new URL('../market-data/update-daily-seed.mjs', import.meta.url));
        const run = (gap, extra = [], output = tmp) => spawnSync(process.execPath, [
            updater, '--out-dir', output, '--to', '2026-11-10', ...extra,
        ], { env: { ...process.env, NODE_OPTIONS: preload, COINGECKO_API_KEY: '', FX_GAP: gap },
            encoding: 'utf8', timeout: 10000 });
        const rejected = run('1');
        assert.equal(rejected.status, 1, rejected.stderr);
        assert.match(rejected.stderr, /EUR\/USD.*2026-11-09/);
        assert.deepEqual(readdirSync(tmp), []);
        const accepted = run('0');
        assert.equal(accepted.status, 0, accepted.stderr);
        assert.deepEqual(readdirSync(tmp), ['2026-11-04_2026-11-10']);
        const holiday = join(tmp, 'holiday');
        const optedOut = run('0', ['--fx-closed', '2026-11-09'], holiday);
        assert.equal(optedOut.status, 0, optedOut.stderr);
        const file = join(holiday, '2026-11-04_2026-11-10', 'fx.sql');
        const generated = readFileSync(file, 'utf8');
        assert.doesNotMatch(generated, /\('2026-11-10T00:00:00\.000Z'/);
        assert.equal(run('0', ['--fx-closed', '2026-11-09'], holiday).status, 0);
        assert.equal(readFileSync(file, 'utf8'), generated);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
});
