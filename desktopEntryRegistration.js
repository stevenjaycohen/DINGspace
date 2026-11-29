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

async function ensureDirectory(directory, cancellable) {
    try {
        await fileOperation(directory, 'make_directory_async', 'make_directory_finish',
            GLib.PRIORITY_DEFAULT, cancellable);
    } catch (error) {
        if (isIoError(error, Gio.IOErrorEnum.EXISTS))
            return;
        if (!isIoError(error, Gio.IOErrorEnum.NOT_FOUND))
            throw error;

        await ensureDirectory(directory.get_parent(), cancellable);
        try {
            await fileOperation(directory, 'make_directory_async', 'make_directory_finish',
                GLib.PRIORITY_DEFAULT, cancellable);
        } catch (retryError) {
            if (!isIoError(retryError, Gio.IOErrorEnum.EXISTS))
                throw retryError;
        }
    }
}

// Register the bundled application identity for EGO installations. A local
// Meson installation already installs the same descriptor in applications/.
export class DesktopEntryRegistration {
    constructor(extensionPath) {
        this._source = Gio.File.new_for_path(GLib.build_filenamev([extensionPath, DESKTOP_FILE]));
        this._target = Gio.File.new_for_path(GLib.build_filenamev([
            GLib.get_user_data_dir(), 'applications', DESKTOP_FILE,
        ]));
        this._pending = Promise.resolve();
    }

    enable(cancellable = null) {
        this._pending = this._pending.then(() => this._install(cancellable)).catch(error => {
            if (!isIoError(error, Gio.IOErrorEnum.CANCELLED))
                console.warn(`DINGspace: unable to register Desktop application: ${error.message}`);
        });
        return this._pending;
    }

    disable() {
        // Retain the application identity across disable and uninstall. Deleting
        // after checking contents could race a user edit or package installation.
        return this._pending;
    }

    ready() {
        return this._pending;
    }

    async _install(cancellable) {
        await ensureDirectory(this._target.get_parent(), cancellable);

        try {
            // No OVERWRITE flag: preserve even a different or user-modified entry.
            await fileOperation(this._source, 'copy_async', 'copy_finish',
                this._target, Gio.FileCopyFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, null);
        } catch (error) {
            if (isIoError(error, Gio.IOErrorEnum.EXISTS))
                return;
            throw error;
        }
    }
}
