// SPDX-License-Identifier: GPL-3.0-only
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const DESKTOP_FILE = 'com.stevenjaycohen.dingspace.desktop';

function isIoError(error, code) {
    return error.matches?.(Gio.io_error_quark(), code);
}

// Use async Gio operations so registration cannot block the Shell main thread.
function fileOperation(file, start, finish, ...args) {
    return new Promise((resolve, reject) => {
        try {
            file[start](...args, (_file, result) => {
                try {
                    resolve(file[finish](result));
                } catch (error) {
                    reject(error);
                }
            });
        } catch (error) {
            reject(error);
        }
    });
}

async function ensureDirectory(directory) {
    try {
        await fileOperation(directory, 'make_directory_async', 'make_directory_finish',
            GLib.PRIORITY_DEFAULT, null);
    } catch (error) {
        if (isIoError(error, Gio.IOErrorEnum.EXISTS))
            return;
        if (!isIoError(error, Gio.IOErrorEnum.NOT_FOUND))
            throw error;

        await ensureDirectory(directory.get_parent());
        try {
            await fileOperation(directory, 'make_directory_async', 'make_directory_finish',
                GLib.PRIORITY_DEFAULT, null);
        } catch (retryError) {
            if (!isIoError(retryError, Gio.IOErrorEnum.EXISTS))
                throw retryError;
        }
    }
}

function sameBytes(a, b) {
    if (a.length !== b.length)
        return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i])
            return false;
    }
    return true;
}

// Register the bundled application identity for EGO installations. A local
// Meson installation already installs the same descriptor in applications/.
export class DesktopEntryRegistration {
    constructor(extensionPath) {
        this._source = Gio.File.new_for_path(GLib.build_filenamev([extensionPath, DESKTOP_FILE]));
        this._target = Gio.File.new_for_path(GLib.build_filenamev([
            GLib.get_user_data_dir(), 'applications', DESKTOP_FILE,
        ]));
        this._created = false;
        this._installedContents = null;
        this._pending = Promise.resolve();
    }

    enable() {
        this._pending = this._pending.then(() => this._install()).catch(error => {
            console.warn(`DINGspace: unable to register Desktop application: ${error.message}`);
        });
        return this._pending;
    }

    disable() {
        // Serializing operations prevents an in-flight installation from
        // recreating a file after disable(), or racing a quick re-enable.
        this._pending = this._pending.then(() => this._uninstall()).catch(error => {
            console.warn(`DINGspace: unable to unregister Desktop application: ${error.message}`);
        });
        return this._pending;
    }

    ready() {
        return this._pending;
    }

    async _install() {
        if (this._created)
            return;

        const [, sourceContents] = await fileOperation(
            this._source, 'load_contents_async', 'load_contents_finish', null);
        await ensureDirectory(this._target.get_parent());

        try {
            // No OVERWRITE flag: preserve even a different or user-modified entry.
            await fileOperation(this._source, 'copy_async', 'copy_finish',
                this._target, Gio.FileCopyFlags.NONE, GLib.PRIORITY_DEFAULT, null, null);
        } catch (error) {
            if (isIoError(error, Gio.IOErrorEnum.EXISTS))
                return;
            throw error;
        }

        this._created = true;
        this._installedContents = sourceContents;
    }

    async _uninstall() {
        if (!this._created)
            return;

        this._created = false;
        const installedContents = this._installedContents;
        this._installedContents = null;

        try {
            const [, contents] = await fileOperation(
                this._target, 'load_contents_async', 'load_contents_finish', null);
            if (!sameBytes(contents, installedContents)) {
                console.warn('DINGspace: Desktop application entry was modified; leaving it intact');
                return;
            }
            await fileOperation(this._target, 'delete_async', 'delete_finish',
                GLib.PRIORITY_DEFAULT, null);
        } catch (error) {
            if (!isIoError(error, Gio.IOErrorEnum.NOT_FOUND))
                throw error;
        }
    }
}
