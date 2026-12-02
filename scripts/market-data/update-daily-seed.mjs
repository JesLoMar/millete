import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDays, validateDate } from './lib/seed-builder.mjs';
import { fxTradingDates } from './lib/fx-seed-builder.mjs';

// The bundled crypto file has timestamps through Nov 4, attributed to Nov 3.
const firstCryptoDate = '2026-11-04';
const firstFxDate = '2026-11-07';
const defaultOutput = fileURLToPath(new URL('./seeds/daily', import.meta.url));

function runGenerator(kind, dir, from, to, flags = []) {
    const generator = fileURLToPath(new URL(`./generate-${kind}-seed.mjs`, import.meta.url));
    const result = spawnSync(process.execPath, [
        generator, '--from', from, '--to', to, '--out', join(dir, `${kind}.sql`), ...flags,
    ], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`${kind}: batch ${from}–${to} not saved`);
}

async function batchState(root) {
    let next = firstCryptoDate;
    const appliedClosures = new Set();
    const entries = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => /^\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}$/.test(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
        const [from, to] = entry.name.split('_');
        validateDate(from, 'Batch start');
        validateDate(to, 'Batch end');
        if (!entry.isDirectory() || from !== next || from > to) {
            throw new Error(`Non-contiguous seed batch: ${entry.name}; expected start ${next}`);
        }
        for (const name of ['crypto.sql', 'fx.sql']) {
            if (!(await stat(join(root, entry.name, name))).isFile()) {
                throw new Error(`Missing batch file: ${entry.name}/${name}`);
            }
        }
        try {
            const dates = JSON.parse(await readFile(join(root, entry.name, 'fx-closed.json'), 'utf8'));
            if (!Array.isArray(dates) || dates.some((date) => typeof date !== 'string'
                || date < from || date > to || !fxTradingDates(date, date).length)) {
                throw new Error(`Invalid FX holiday metadata: ${entry.name}`);
            }
            dates.forEach((date) => appliedClosures.add(date));
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        next = addDays(to, 1);
    }
    return { next, appliedClosures };
}

async function main(args) {
    const yesterday = addDays(new Date().toISOString().slice(0, 10), -1);
    let to = yesterday;
    let root = defaultOutput;
    const options = new Set();
    const closed = new Set();
    for (let i = 0; i < args.length; i++) {
        const flag = args[i];
        if (flag === '--help' || flag === '-h') {
            console.log('Usage: node scripts/market-data/update-daily-seed.mjs [--to YYYY-MM-DD] [--out-dir PATH] [--fx-closed YYYY-MM-DD ...]');
            console.log('Adds complete date batches through yesterday (UTC). Run this after markets publish their closes.');
            return;
        }
        if (!['--to', '--out-dir', '--fx-closed'].includes(flag) || !args[i + 1] || args[i + 1].startsWith('--')) {
            throw new Error(`Unknown option or missing value: ${flag}`);
        }
        const value = args[++i];
        if (flag === '--fx-closed') {
            validateDate(value, flag);
            if (closed.has(value)) throw new Error(`Duplicate --fx-closed date: ${value}`);
            closed.add(value);
        } else {
            if (options.has(flag)) throw new Error(`Duplicate option: ${flag}`);
            options.add(flag);
            if (flag === '--to') to = value;
            else root = resolve(value);
        }
    }
    validateDate(to, '--to');
    if (to > yesterday) throw new Error(`--to must not be later than ${yesterday}`);
    await mkdir(root, { recursive: true });
    const lock = join(root, '.update-lock');
    try {
        await mkdir(lock);
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        throw new Error(`Another update is running (or left ${lock}).`);
    }
    try {
        const { next, appliedClosures } = await batchState(root);
        let from = next;
        for (const date of closed) {
            if (date < firstFxDate || date > to || !fxTradingDates(date, date).length
                || (date < from && !appliedClosures.has(date))) {
                throw new Error(`--fx-closed must be a weekday in the pending FX range: ${date}`);
            }
        }
        if (from > to) console.log(`Seed already covers the requested dates through ${to}.`);
        while (from <= to) {
            const limit = addDays(from, 30);
            const end = limit < to ? limit : to;
            const fxFrom = firstFxDate > from ? firstFxDate : from;
            const stage = await mkdtemp(join(root, '.batch-'));
            try {
                runGenerator('crypto', stage, from, end, ['--require-full']);
                const batchClosed = [...closed].filter((date) => date >= fxFrom && date <= end);
                if (fxTradingDates(fxFrom, end, closed).length) {
                    runGenerator('fx', stage, fxFrom, end, [
                        '--require-full', ...batchClosed.flatMap((date) => ['--closed', date]),
                    ]);
                } else {
                    const note = 'No FX sessions to fetch: bundled coverage, weekend or confirmed holiday.';
                    await writeFile(join(stage, 'fx.sql'), `-- ${note}\n`);
                    await writeFile(join(stage, 'fx-coverage.md'), `${note}\n`);
                }
                if (batchClosed.length) await writeFile(join(stage, 'fx-closed.json'), JSON.stringify(batchClosed) + '\n');
                const batch = join(root, `${from}_${end}`);
                await rename(stage, batch);
                console.log(`Saved ${batch}`);
            } finally {
                await rm(stage, { recursive: true, force: true });
            }
            from = addDays(end, 1);
        }
    } finally {
        await rm(lock, { recursive: true, force: true });
    }
}

main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
