import { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { FSWatcher } from 'node:fs';
import { Readable, Writable } from 'node:stream';

export type Paths = string | string[];
export type Matcher = (path: string) => boolean;
export type ExitCode = number | null;
export type ExitSignal = NodeJS.Signals | null;

// Note: Paths is a string when debounce is disabled, otherwise an array
export type ChangeFn = (paths: string | string[], event: string) => void;

export interface WatcherOptions {
    src?: Paths;
    ignore?: Paths;
    defaultIgnore?: boolean;
    exts?: Paths;
    include?: Matcher;
    exclude?: Matcher;
    cwd?: string;
    dot?: boolean;
    nocase?: boolean;
    recursive?: boolean;
    persistent?: boolean;
    debounce?: number;
}

export interface WatcherEvents {
    change: [paths: string | string[], event: string];
    error: [err: Error, base: string];
}

export interface Watched {
    base: string;
    dir: string;
}

export class Watcher extends EventEmitter<WatcherEvents> {
    constructor (paths?: Paths, opts?: WatcherOptions, fn?: ChangeFn);
    constructor (paths: Paths, fn: ChangeFn, opts?: WatcherOptions);
    constructor (opts: WatcherOptions, fn?: ChangeFn);
    constructor (fn: ChangeFn);
    opts: WatcherOptions;
    paths: Paths;
    watched: Watched[];
    watchers: FSWatcher[];
    match (path: string): boolean;
    ignored (path: string): boolean;
    prune (path: string): boolean;
    close (): void;
    static factory (): typeof watcher;
}

export function watcher (paths?: Paths, opts?: WatcherOptions, fn?: ChangeFn): Watcher;
export function watcher (paths: Paths, fn: ChangeFn, opts?: WatcherOptions): Watcher;
export function watcher (opts: WatcherOptions, fn?: ChangeFn): Watcher;
export function watcher (fn: ChangeFn): Watcher;

export { watcher as watch };

export interface WatchmonOptions {
    type?: 'fork' | 'spawn' | 'exec';
    cmd?: string;
    args?: string[];
    src?: Paths;
    ignore?: Paths;
    defaultIgnore?: boolean;
    exts?: Paths;
    cwd?: string;
    uid?: number;
    gid?: number;
    env?: NodeJS.ProcessEnv;
    shell?: string | boolean;
    killSignal?: NodeJS.Signals | number;
    killTimeout?: number;
    signals?: NodeJS.Signals | NodeJS.Signals[] | false;
    exitCode?: boolean;
    stdin?: Readable;
    stdout?: Writable;
    stderr?: Writable;
    execPath?: string;
    execArgv?: string[];
    // Note: Alias for execArgv
    execArgs?: string[];
    debounce?: number;
    watch?: boolean;
    start?: boolean;
    restart?: boolean;
}

export interface WatchmonEvents {
    spawn: [proc: ChildProcess];
    exit: [proc: ChildProcess, code: ExitCode, signal: ExitSignal];
    close: [proc: ChildProcess, code: ExitCode, signal: ExitSignal];
    error: [err: Error, proc?: ChildProcess, code?: ExitCode, signal?: ExitSignal];
    change: [paths: string | string[], event: string];
    done: [code?: ExitCode, signal?: ExitSignal];
}

export interface KillOptions {
    signal?: NodeJS.Signals | number;
    exit?: boolean;
}

export class Watchmon extends EventEmitter<WatchmonEvents> {
    constructor (opts?: WatchmonOptions);
    opts: WatchmonOptions;
    running: boolean;
    proc: ChildProcess | null;
    watcher?: Watcher;
    spawn (): void;
    start (): Promise<void>;
    restart (): Promise<void>;
    close (): Promise<void>;
    kill (opts?: KillOptions): Promise<void>;
    trigger (paths: string | string[], event: string): void;
    static factory (defs?: WatchmonOptions): typeof watchmon;
}

export function watchmon (opts?: WatchmonOptions): Watchmon;

export default watcher;
