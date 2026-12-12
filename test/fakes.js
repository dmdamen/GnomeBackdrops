// Stand-ins for Gio.Settings and the GLib timer, shared by the tests.
import {expect} from './harness.js';

export class FakeSettings {
    constructor(values) {
        this.values = {...values};
    }

    get_string(k) {
        return this.values[k];
    }

    set_string(k, v) {
        this.values[k] = v;
    }

    get_boolean(k) {
        return this.values[k];
    }

    get_uint(k) {
        return this.values[k];
    }

    set_uint(k, v) {
        this._set(k, v);
    }

    set_boolean(k, v) {
        this._set(k, v);
    }

    get_int64(k) {
        return this.values[k];
    }

    set_int64(k, v) {
        this._set(k, v);
    }

    get_strv(k) {
        return this.values[k];
    }

    set_strv(k, v) {
        this._set(k, v);
    }

    _set(k, v) {
        this.values[k] = v;
        for (const {signal, fn} of this.handlers?.values() ?? []) {
            if (signal === `changed::${k}`)
                fn();
        }
    }

    connect(signal, fn) {
        this.handlers ??= new Map();
        this.nextId = (this.nextId ?? 0) + 1;
        this.handlers.set(this.nextId, {signal, fn});
        return this.nextId;
    }

    disconnect(id) {
        expect(this.handlers.delete(id)).toBeTruthy();
    }
}

export class FakeTimer {
    constructor() {
        this.pending = new Map();
        this.next = 1;
    }

    add(ms, fn) {
        this.pending.set(this.next, {ms, fn});
        return this.next++;
    }

    remove(id) {
        expect(this.pending.delete(id)).toBeTruthy();
    }

    // Fires the only pending timer, or the one with the given delay.
    fire(ms) {
        const matching = [...this.pending].filter(([, t]) => ms === undefined || t.ms === ms);
        expect(matching.length).toBe(1);
        const [[id, {fn}]] = matching;
        this.pending.delete(id);
        return fn();
    }

    delays() {
        return [...this.pending.values()].map(t => t.ms).sort((a, b) => a - b);
    }
}

export function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return {promise, resolve, reject};
}
