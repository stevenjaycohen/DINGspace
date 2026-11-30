// SPDX-License-Identifier: GPL-3.0-only
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {BACKEND_APPLICATION_ID, BACKEND_INTERFACE_VERSION} from './backendProtocol.js';

function readManifest(file, cancellable) {
    return new Promise((resolve, reject) => {
        file.load_contents_async(cancellable, (source, result) => {
            try {
                const [, contents] = source.load_contents_finish(result);
                resolve(JSON.parse(new TextDecoder().decode(contents)));
            } catch (error) {
                reject(error);
            }
        });
    });
}

function executableInfo(file, cancellable) {
    return new Promise((resolve, reject) => {
        file.query_info_async('standard::type,access::can-execute', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
                try {
                    resolve(source.query_info_finish(result));
                } catch (error) {
                    reject(error);
                }
            });
    });
}

function makeDirectory(directory, cancellable) {
    return new Promise((resolve, reject) => {
        directory.make_directory_async(GLib.PRIORITY_DEFAULT, cancellable, (file, result) => {
            try {
                file.make_directory_finish(result);
                resolve();
            } catch (error) {
                if (error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                    resolve();
                else
                    reject(error);
            }
        });
    });
}

async function makeDirectoryWithParents(directory, cancellable) {
    try {
        await makeDirectory(directory, cancellable);
    } catch (error) {
        const parent = directory.get_parent();
        if (!error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) || !parent)
            throw error;
        await makeDirectoryWithParents(parent, cancellable);
        // Retry this directory once after creating its parent, not indefinitely
        // if another process keeps removing directories during registration.
        await makeDirectory(directory, cancellable);
    }
}

// Resolve only this extension's payload. Old XDG installations are never candidates.
export async function findDesktopApplication(extensionPath, cancellable) {
    const root = extensionPath;
    const manifestFile = Gio.File.new_for_path(GLib.build_filenamev([root, 'backend.json']));
    let manifest;
    try {
        manifest = await readManifest(manifestFile, cancellable);
    } catch (error) {
        throw new Error(`Cannot read the bundled Deskspace application manifest in ${root}. ` +
            `Reinstall the Deskspace extension. ${error.message}`);
    }
    if (!manifest || manifest.interface_version !== BACKEND_INTERFACE_VERSION ||
        manifest.application_id !== BACKEND_APPLICATION_ID || manifest.entry_point !== 'app/deskspace.js') {
        throw new Error(`The bundled Deskspace application in ${root} is incompatible. ` +
            'Reinstall the Deskspace extension, then turn it off and on.');
    }
    const codePath = GLib.build_filenamev([root, 'app']);
    const executable = Gio.File.new_for_path(GLib.build_filenamev([codePath, 'deskspace.js']));
    let info;
    try {
        info = await executableInfo(executable, cancellable);
    } catch (error) {
        throw new Error(`The bundled Deskspace application in ${root} is incomplete or inaccessible. ` +
            `Reinstall the Deskspace extension. ${error.message}`);
    }
    if (info.get_file_type() !== Gio.FileType.REGULAR || !info.get_attribute_boolean('access::can-execute'))
        throw new Error(`The bundled Deskspace application in ${root} is not executable. Reinstall the Deskspace extension.`);
    return {
        codePath,
        argv: [executable.get_path(), '-E', '-P', codePath,
            '--extension-interface', `${BACKEND_INTERFACE_VERSION}`],
    };
}

// Shell needs a desktop ID for native app tracking. Never replace an existing
// user descriptor (including a customized descriptor from a standalone install).
export async function registerDesktopApplication(extensionPath, cancellable) {
    const directory = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'applications']));
    try {
        await makeDirectoryWithParents(directory, cancellable);
    } catch (error) {
        throw new Error(`Cannot create Deskspace's application directory ${directory.get_path()}. ${error.message}`);
    }
    const name = `${BACKEND_APPLICATION_ID}.desktop`;
    const source = Gio.File.new_for_path(GLib.build_filenamev([extensionPath, name]));
    const target = directory.get_child(name);
    return new Promise((resolve, reject) => {
        source.copy_async(target, Gio.FileCopyFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, null,
            (file, result) => {
                try {
                    file.copy_finish(result);
                    resolve();
                } catch (error) {
                    if (error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                        resolve();
                    else
                        reject(new Error(`Cannot register Deskspace's application identity. ${error.message}`));
                }
            });
    });
}
