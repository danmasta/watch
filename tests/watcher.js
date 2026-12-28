import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { watch } from '../index.js';

const DEBOUNCE = 50;

function wait (ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Resolves with the change event args, or undefined if nothing fires in time
function change (watcher, ms=DEBOUNCE * 4) {
    return Promise.race([
        once(watcher, 'change'),
        wait(ms)
    ]);
}

// Resolves after watchers have been created
function ready () {
    return wait(DEBOUNCE);
}

describe('Watcher', () => {

    let dir, watcher;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'watch-'));
        mkdirSync(join(dir, 'src/deep'), { recursive: true });
        mkdirSync(join(dir, 'lib'), { recursive: true });
        mkdirSync(join(dir, 'tests'), { recursive: true });
        writeFileSync(join(dir, 'src/a.js'), '');
        writeFileSync(join(dir, 'src/a.txt'), '');
        writeFileSync(join(dir, 'src/deep/b.js'), '');
        writeFileSync(join(dir, 'lib/c.js'), '');
        writeFileSync(join(dir, 'tests/d.js'), '');
    });

    afterEach(() => {
        watcher?.close();
        watcher = undefined;
        rmSync(dir, { recursive: true, force: true });
    });

    it('should match nested paths under a positive glob', async () => {
        watcher = watch('src/**', { cwd: dir, debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'src/deep/b.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['src/deep/b.js']);
    });

    it('should emit cwd relative paths', async () => {
        watcher = watch('src/**', { cwd: dir, debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'src/a.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['src/a.js']);
    });

    it('should watch a single file', async () => {
        watcher = watch('src/a.js', { cwd: dir, debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'src/a.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['src/a.js']);
    });

    it('should watch a plain directory recursively', async () => {
        watcher = watch('src', { cwd: dir, debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'src/deep/b.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['src/deep/b.js']);
    });

    it('should expand plain directories when mixed with globs', async () => {
        watcher = watch(['src', 'lib/**'], { cwd: dir, debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'src/deep/b.js'), 'x');
        writeFileSync(join(dir, 'lib/c.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.have.members(['src/deep/b.js', 'lib/c.js']);
    });

    it('should filter by extension', async () => {
        watcher = watch('src/**', { cwd: dir, exts: ['js'], debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'src/a.txt'), 'x');
        writeFileSync(join(dir, 'src/a.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['src/a.js']);
    });

    it('should ignore paths matching ignore globs', async () => {
        watcher = watch('**', { cwd: dir, ignore: 'tests/**', debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'tests/d.js'), 'x');
        let res = await change(watcher);
        expect(res).to.equal(undefined);
    });

    it('should expand plain directories passed as src', () => {
        watcher = watch({ src: ['src', 'lib/**'], cwd: dir, debounce: DEBOUNCE });
        expect(watcher.match('src/deep/b.js')).to.equal(true);
        expect(watcher.match('lib/c.js')).to.equal(true);
        expect(watcher.match('tests/d.js')).to.equal(false);
    });

    it('should match absolute file paths', () => {
        watcher = watch(join(dir, 'src/a.js'), { cwd: dir, debounce: DEBOUNCE });
        expect(watcher.match('src/a.js')).to.equal(true);
        expect(watcher.match('src/a.txt')).to.equal(false);
    });

    it('should watch each base of a brace pattern', () => {
        watcher = watch('{src,lib}/**/*.js', { cwd: dir, debounce: DEBOUNCE });
        expect(watcher.watchers).to.have.length(2);
        expect(watcher.match('src/deep/b.js')).to.equal(true);
        expect(watcher.match('lib/c.js')).to.equal(true);
        expect(watcher.match('tests/d.js')).to.equal(false);
    });

    it('should exclude negated patterns', () => {
        watcher = watch(['src/**', '!src/deep/**'], { cwd: dir, debounce: DEBOUNCE });
        expect(watcher.watchers).to.have.length(1);
        expect(watcher.match('src/a.js')).to.equal(true);
        expect(watcher.match('src/deep/b.js')).to.equal(false);
        expect(watcher.ignored('src/deep')).to.equal(true);
    });

    it('should ignore paths below an ignored directory', () => {
        watcher = watch('**', { cwd: dir, ignore: 'tests', debounce: DEBOUNCE });
        expect(watcher.ignored('tests')).to.equal(true);
        expect(watcher.ignored('tests/d.js')).to.equal(true);
        expect(watcher.ignored('node_modules/pkg/index.js')).to.equal(true);
        expect(watcher.ignored('src/tests.js')).to.equal(false);
        expect(watcher.match('tests/d.js')).to.equal(false);
    });

    it('should match multiple extensions', () => {
        watcher = watch('**', { cwd: dir, exts: ['js', 'json'], debounce: DEBOUNCE });
        expect(watcher.match('src/a.js')).to.equal(true);
        expect(watcher.match('package.json')).to.equal(true);
        expect(watcher.match('.eslintrc.js')).to.equal(true);
        expect(watcher.match('src/a.txt')).to.equal(false);
        expect(watcher.match('src/a.jsx')).to.equal(false);
    });

    it('should ignore case with nocase', () => {
        watcher = watch('src/**', { cwd: dir, exts: 'js', nocase: true, debounce: DEBOUNCE });
        expect(watcher.match('SRC/A.JS')).to.equal(true);
    });

    it('should use custom include and exclude functions', () => {
        watcher = watch('**', {
            cwd: dir,
            include: path => path.endsWith('.js'),
            exclude: path => path.startsWith('lib'),
            debounce: DEBOUNCE
        });
        expect(watcher.match('src/a.js')).to.equal(true);
        expect(watcher.match('src/a.txt')).to.equal(false);
        expect(watcher.match('lib/c.js')).to.equal(false);
        expect(watcher.match('node_modules/x.js')).to.equal(true);
    });

    it('should watch the nearest parent when a glob base is missing', async () => {
        watcher = watch('{src,build}/**/*.js', { cwd: dir, debounce: DEBOUNCE });
        expect(watcher.watchers).to.have.length(1);
        expect(watcher.watched[0].base).to.equal(dir);
        await ready();
        mkdirSync(join(dir, 'build'));
        await ready();
        writeFileSync(join(dir, 'build/e.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['build/e.js']);
    });

    it('should throw when a plain path is missing', () => {
        expect(() => watch('missing', { cwd: dir })).to.throw();
    });

    it('should prune paths that can not match', () => {
        watcher = watch(['src/**/*.js', 'lib/*.js'], { cwd: dir, debounce: DEBOUNCE });
        expect(watcher.prune('src')).to.equal(false);
        expect(watcher.prune('src/deep')).to.equal(false);
        expect(watcher.prune('lib/c.js')).to.equal(false);
        expect(watcher.prune('lib/sub')).to.equal(true);
        expect(watcher.prune('tests')).to.equal(true);
        expect(watcher.prune('src/node_modules')).to.equal(true);
    });

    it('should only prune ignored paths with a custom include function', () => {
        watcher = watch('src/**', { cwd: dir, include: () => true, debounce: DEBOUNCE });
        expect(watcher.prune('tests')).to.equal(false);
        expect(watcher.prune('node_modules')).to.equal(true);
    });

    it('should emit a single path string when debounce is disabled', async () => {
        watcher = watch('src/**', { cwd: dir, debounce: 0 });
        await ready();
        writeFileSync(join(dir, 'src/a.js'), 'x');
        let [path, event] = await change(watcher);
        expect(path).to.equal('src/a.js');
        expect(event).to.be.a('string');
    });

    it('should collapse bases nested inside another base', async () => {
        watcher = watch(['src', 'src/deep/**'], { cwd: dir, debounce: DEBOUNCE });
        expect(watcher.watchers).to.have.length(1);
        await ready();
        writeFileSync(join(dir, 'src/deep/b.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['src/deep/b.js']);
    });

    it('should ignore null filenames', () => {
        watcher = watch('src/**', { cwd: dir, debounce: 0 });
        let called = false;
        watcher.on('change', () => called = true);
        expect(() => watcher.handle('change', null)).to.not.throw();
        expect(called).to.equal(false);
    });

    it('should stop emitting after close', async () => {
        watcher = watch('src/**', { cwd: dir, debounce: DEBOUNCE });
        await ready();
        watcher.close();
        writeFileSync(join(dir, 'src/a.js'), 'x');
        let res = await change(watcher);
        expect(res).to.equal(undefined);
    });

    it('should call the callback argument on change', async () => {
        let args = new Promise(resolve => {
            watcher = watch('src/**', { cwd: dir, debounce: DEBOUNCE }, (...a) => resolve(a));
        });
        await ready();
        writeFileSync(join(dir, 'src/a.js'), 'x');
        let [paths] = await args;
        expect(paths).to.deep.equal(['src/a.js']);
    });

    it('should ignore node_modules and .git in addition to ignore patterns', async () => {
        mkdirSync(join(dir, 'node_modules'));
        mkdirSync(join(dir, '.git'));
        writeFileSync(join(dir, 'node_modules/x.js'), '');
        writeFileSync(join(dir, '.git/HEAD'), '');
        watcher = watch('**', { cwd: dir, ignore: 'tests/**', debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'node_modules/x.js'), 'x');
        writeFileSync(join(dir, '.git/HEAD'), 'x');
        writeFileSync(join(dir, 'tests/d.js'), 'x');
        let res = await change(watcher);
        expect(res).to.equal(undefined);
        writeFileSync(join(dir, 'src/a.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['src/a.js']);
    });

    it('should watch node_modules when defaultIgnore is false', async () => {
        mkdirSync(join(dir, 'node_modules'));
        writeFileSync(join(dir, 'node_modules/x.js'), '');
        watcher = watch('**', { cwd: dir, defaultIgnore: false, debounce: DEBOUNCE });
        await ready();
        writeFileSync(join(dir, 'node_modules/x.js'), 'x');
        let [paths] = await change(watcher);
        expect(paths).to.deep.equal(['node_modules/x.js']);
    });

    it('should prune excluded directories from the walk', async function () {
        // Note: Only the js recursive watcher on linux consults the matcher while walking
        if (process.platform !== 'linux') {
            this.skip();
        }
        let seen = [];
        mkdirSync(join(dir, 'node_modules/pkg'), { recursive: true });
        writeFileSync(join(dir, 'node_modules/pkg/index.js'), '');
        watcher = watch('**', {
            cwd: dir,
            exclude: path => {
                seen.push(path);
                return path.startsWith('node_modules');
            },
            debounce: DEBOUNCE
        });
        await ready();
        expect(seen).to.include('node_modules');
        expect(seen).to.not.include('node_modules/pkg');
        expect(seen).to.not.include('node_modules/pkg/index.js');
    });

    it('should not walk directories that can not match', async function () {
        if (process.platform !== 'linux') {
            this.skip();
        }
        let seen = [];
        mkdirSync(join(dir, 'tests/deep'));
        // Note: The first walk runs in the constructor, exclude is used to record visited paths
        watcher = watch('{src,build}/**/*.js', {
            cwd: dir,
            exclude: path => {
                seen.push(path);
                return false;
            },
            debounce: DEBOUNCE
        });
        await ready();
        expect(seen).to.include.members(['src', 'src/deep', 'tests', 'lib']);
        expect(seen).to.not.include('tests/deep');
        expect(seen).to.not.include('lib/c.js');
    });

});
