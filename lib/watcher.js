import { concat, defaults, each, Glob, isFunction, isObject, map, noop, resolve } from 'lo';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import { dirname, relative, sep } from 'node:path';
import process from 'node:process';

// Return true if path exists and is a directory
function isDir (path) {
    return !!fs.statSync(path, { throwIfNoEntry: false })?.isDirectory();
}

// Convert path to forward slashes (Glob)
function toPosix (path) {
    return sep === '/' ? path : path.split(sep).join('/');
}

// Default exclude list
const IGNORE = ['**/.git', '**/node_modules'];

const defs = {
    src: undefined,
    ignore: undefined,
    defaultIgnore: true,
    exts: undefined,
    include: undefined,
    exclude: undefined,
    cwd: process.cwd(),
    dot: true,
    nocase: false,
    events: ['rename', 'change'],
    recursive: true,
    persistent: true,
    debounce: 256
};

// Note: Fs.watch emits two events: rename and change
// rename = create/delete
// change = everything else (including renaming)
export class Watcher extends EventEmitter {

    constructor (paths, opts, fn) {

        super();

        if (isFunction(opts)) {
            [opts, fn] = [fn, opts];
        }

        if (isFunction(paths)) {
            [paths, fn] = [undefined, paths];
        }

        if (isObject(paths)) {
            [paths, opts] = [opts, paths];
        }

        this.opts = opts = defaults(opts, defs);

        let { src, ignore, defaultIgnore, include, exclude, exts, cwd, dot, nocase, persistent, recursive } = opts;

        let ext, ignored, watched = [], patterns = [];

        if (!paths) {
            paths = src || cwd || defs.cwd;
        }

        each(paths, path => {
            // Note: Negated patterns only exclude, there is nothing to watch
            if (path[0] === '!') {
                return patterns.push(path);
            }
            each(new Glob(path).include, ({ pattern, base, glob }) => {
                base = resolve(base, cwd);
                // Note: Glob bases that don't exist fall back to the nearest existing parent
                while (glob && !isDir(base)) {
                    base = dirname(base);
                }
                let dir = base;
                // Note: Plain directories match everything below them, plain files only match themselves
                if (!glob) {
                    let rel = Glob.escape(toPosix(relative(cwd, base)));
                    if (isDir(base)) {
                        pattern = rel ? rel + '/**' : '**';
                    } else {
                        pattern = rel;
                        dir = dirname(base);
                    }
                }
                patterns.push(pattern);
                watched.push({ base, dir });
            });
        });

        // Note: Recursive watching already covers bases nested inside another base
        if (recursive) {
            watched = watched.filter(({ base }) => {
                return !watched.some(other => other.base !== base && base.startsWith(other.base + sep));
            });
        }

        // Note: Ignore patterns extend the default list (custom exclude fn replaces both)
        if (!exclude && (ignore || defaultIgnore)) {
            ignored = defaultIgnore ? concat(IGNORE, ignore || []) : ignore;
        }

        if (exts) {
            ext = new Glob(map(concat(exts), ext => `**/*.${ext}`), { dot, nocase });
        }

        this.paths = paths;
        this.watched = watched;
        this.glob = new Glob(patterns, { dot, nocase, ignore: ignored });
        this.include = include;
        this.exclude = exclude;
        this.ext = ext;
        this.ac = new AbortController();

        this.watchers = map(watched, ({ base, dir }) => {
            // Note: Fs.watch reports paths relative to base, matchers and callers expect cwd relative
            let rebase = filename => toPosix(relative(cwd, resolve(filename, dir)));
            let watcher = fs.watch(base, {
                persistent,
                recursive,
                signal: this.ac.signal,
                // Note: Node walks the tree in js on linux, pruning dirs avoids a watcher per file below them
                ignore: filename => this.prune(rebase(filename))
            }, (event, filename) => {
                if (filename) {
                    this.handle(event, rebase(filename));
                }
            });
            watcher.on('error', err => {
                this.emit('error', err, base);
            });
            return watcher;
        });

        if (isFunction(fn) && fn !== noop) {
            this.on('change', fn);
        }

        this.changed = new Set();
        this.trigger = Watcher.trigger.call(this, opts.debounce);

    }

    // Return true if path is excluded, or is below an excluded path
    ignored (path) {
        return this.exclude ? !!this.exclude(path) : this.glob.ignored(path);
    }

    // Return true if path can be skipped while walking
    // Note: Keeps paths that match, and dirs that could have a match below them
    prune (path) {
        if (this.ignored(path)) {
            return true;
        }
        return !this.include && !this.glob.partial(path) && !this.glob.match(path);
    }

    // Return true if path should trigger a change
    match (path) {
        if (this.ignored(path)) {
            return false;
        }
        if (this.include ? !this.include(path) : !this.glob.match(path)) {
            return false;
        }
        return !this.ext || this.ext.match(path);
    }

    close () {
        this.ac.abort('close');
    }

    handle (event, path) {
        if (path && this.match(path)) {
            this.trigger(event, path);
        }
    }

    static trigger (debounce) {
        let timer;
        return (event, path) => {
            if (debounce) {
                this.changed.add(path);
                if (timer) {
                    clearTimeout(timer);
                }
                timer = setTimeout(() => {
                    let paths = Array.from(this.changed);
                    this.changed.clear();
                    this.emit('change', paths, event);
                }, debounce);
            } else {
                this.emit('change', path, event);
            }
        };
    }

    static factory () {
        return function factory (...args) {
            return new Watcher(...args);
        };
    }

}

export const watcher = Watcher.factory();

export {
    watcher as watch
};
