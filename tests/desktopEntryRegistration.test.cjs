// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for Gio-based .desktop registration; no live GNOME session required.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const ENTRY = 'com.stevenjaycohen.dingspace.desktop';
const SOURCE = `/repo/${ENTRY}`;
const TARGET = `/home/test/.local/share/applications/${ENTRY}`;
const ORIGINAL = '[Desktop Entry]\\nName=Desktop\\nNoDisplay=true\\n';

function fixture(existing = undefined) {
    const files = new Map([[SOURCE, ORIGINAL]]);
    if (existing !== undefined)
        files.set(TARGET, existing);
    const directories = new Set(['/', '/home', '/home/test']);
    const warnings = [];
    const Gio = {
        FileCopyFlags: {NONE: 0},
        IOErrorEnum: {EXISTS: 'EXISTS', NOT_FOUND: 'NOT_FOUND', CANCELLED: 'CANCELLED'},
        io_error_quark: () => 'io',
    };
    function ioError(code) {
        const error = new Error(code);
        error.matches = (domain, candidate) => domain === 'io' && candidate === code;
        return error;
    }
    class File {
        constructor(name) { this.name = name; }
        get_parent() {
            const parent = this.name.slice(0, this.name.lastIndexOf('/')) || '/';
            return new File(parent);
        }
        _async(callback, work, cancellable) {
            queueMicrotask(() => {
                let result;
                try {
                    if (cancellable && cancellable.is_cancelled()) throw ioError('CANCELLED');
                    result = {value: work()};
                } catch (error) { result = {error}; }
                callback(this, result);
            });
        }
        _finish(result) {
            if (result.error)
                throw result.error;
            return result.value;
        }
        make_directory_async(_priority, cancellable, callback) {
            this._async(callback, () => {
                if (directories.has(this.name))
                    throw ioError('EXISTS');
                if (!directories.has(this.get_parent().name))
                    throw ioError('NOT_FOUND');
                directories.add(this.name);
                return true;
            }, cancellable);
        }
        make_directory_finish(result) { return this._finish(result); }
        copy_async(destination, flags, _priority, cancellable, _progress, callback) {
            this._async(callback, () => {
                assert.equal(flags, Gio.FileCopyFlags.NONE, 'never replace existing files');
                if (!files.has(this.name))
                    throw ioError('NOT_FOUND');
                if (files.has(destination.name))
                    throw ioError('EXISTS');
                if (!directories.has(destination.get_parent().name))
                    throw ioError('NOT_FOUND');
                files.set(destination.name, files.get(this.name));
                return true;
            }, cancellable);
        }
        copy_finish(result) { return this._finish(result); }
    }
    Gio.File = {new_for_path: name => new File(name)};
    const GLib = {
        PRIORITY_DEFAULT: 0,
        build_filenamev: parts => parts.join('/'),
        get_user_data_dir: () => '/home/test/.local/share',
    };
    const context = vm.createContext({console: {warn: text => warnings.push(text)}});
    const module = new vm.SourceTextModule(
        readFileSync(path.resolve(__dirname, '..', 'desktopEntryRegistration.js'), 'utf8'),
        {context});
    const ready = (async () => {
        await module.link(specifier => {
            const value = specifier === 'gi://Gio' ? Gio : GLib;
            return new vm.SyntheticModule(['default'], function () {
                this.setExport('default', value);
            }, {context});
        });
        await module.evaluate();
        return new module.namespace.DesktopEntryRegistration('/repo');
    })();
    return {ready, files, directories, warnings};
}

test('installs before use and retains its entry after disable', async () => {
    const f = fixture();
    const registration = await f.ready;
    await registration.enable();
    assert.equal(f.files.get(TARGET), ORIGINAL);
    assert.ok(f.directories.has('/home/test/.local/share/applications'));
    await registration.disable();
    assert.equal(f.files.get(TARGET), ORIGINAL);
    assert.deepEqual(f.warnings, []);
});

test('never replaces or removes an existing desktop entry', async () => {
    for (const existing of [ORIGINAL, '[Desktop Entry]\\nName=Custom Desktop\\n']) {
        const f = fixture(existing);
        const registration = await f.ready;
        await registration.enable();
        await registration.disable();
        assert.equal(f.files.get(TARGET), existing);
    }
});

test('leaves an entry intact if the user changes it after registration', async () => {
    const f = fixture();
    const registration = await f.ready;
    await registration.enable();
    f.files.set(TARGET, 'Custom contents');
    await registration.disable();
    assert.equal(f.files.get(TARGET), 'Custom contents');
    await registration.enable();
    assert.equal(f.files.get(TARGET), 'Custom contents');
    assert.deepEqual(f.warnings, []);
});

test('disable during pending registration retains the descriptor across re-enable', async () => {
    const f = fixture();
    const registration = await f.ready;
    const enable = registration.enable();
    const disable = registration.disable();
    await Promise.all([enable, disable]);
    assert.equal(f.files.get(TARGET), ORIGINAL);
    await registration.enable();
    assert.equal(f.files.get(TARGET), ORIGINAL);
    await registration.disable();
    assert.equal(f.files.get(TARGET), ORIGINAL);
    assert.deepEqual(f.warnings, []);
});

test('registers again if the retained entry was manually removed', async () => {
    const f = fixture();
    const registration = await f.ready;
    await registration.enable();
    await registration.disable();
    f.files.delete(TARGET);
    await registration.enable();
    assert.equal(f.files.get(TARGET), ORIGINAL);
});

test('registration errors do not prevent startup', async () => {
    const f = fixture();
    const registration = await f.ready;
    f.files.delete(SOURCE);
    await registration.enable();
    assert.equal(f.files.has(TARGET), false);
    assert.ok(f.warnings.some(message => message.includes('unable to register')));
    await registration.disable();
});


test('cancelled registration stops filesystem work and allows a fresh enable', async () => {
    const f = fixture();
    const registration = await f.ready;
    const cancellable = {is_cancelled: () => true};
    await registration.enable(cancellable);
    assert.equal(f.files.has(TARGET), false);
    assert.deepEqual(f.warnings, []);
    await registration.enable();
    assert.equal(f.files.get(TARGET), ORIGINAL);
});
