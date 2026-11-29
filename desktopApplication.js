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

export async function findDesktopApplication(cancellable) {
    const directories = [GLib.get_user_data_dir(), ...GLib.get_system_data_dirs()];
    for (const directory of directories) {
        const root = GLib.build_filenamev([directory, 'deskspace']);
        const manifestFile = Gio.File.new_for_path(GLib.build_filenamev([root, 'backend.json']));
        let manifest;
        try {
            manifest = await readManifest(manifestFile, cancellable);
        } catch (error) {
            if (error.matches && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                continue;
            throw new Error(`Cannot read the Deskspace application manifest in ${root}. ` +
                `Reinstall the desktop application. ${error.message}`);
        }
        if (!manifest || manifest.interface_version !== BACKEND_INTERFACE_VERSION ||
            manifest.application_id !== BACKEND_APPLICATION_ID || manifest.entry_point !== 'app/deskspace.js') {
            throw new Error(`The Deskspace desktop application in ${root} is incompatible. ` +
                `Install an application supporting interface ${BACKEND_INTERFACE_VERSION}, then turn Deskspace off and on.`);
        }
        const codePath = GLib.build_filenamev([root, 'app']);
        const executable = Gio.File.new_for_path(GLib.build_filenamev([codePath, 'deskspace.js']));
        let info;
        try {
            info = await executableInfo(executable, cancellable);
        } catch (error) {
            throw new Error(`The Deskspace desktop application in ${root} is incomplete or inaccessible. ` +
                `Reinstall the desktop application. ${error.message}`);
        }
        if (info.get_file_type() !== Gio.FileType.REGULAR || !info.get_attribute_boolean('access::can-execute'))
            throw new Error(`The Deskspace desktop application in ${root} is not executable. Reinstall the desktop application.`);
        return {
            codePath,
            argv: [executable.get_path(), '-E', '-P', codePath,
                '--extension-interface', `${BACKEND_INTERFACE_VERSION}`],
        };
    }
    throw new Error('Install the separate Deskspace desktop application, then turn Deskspace off and on. ' +
        'Installation: https://github.com/stevenjaycohen/deskspace/blob/master/BACKEND_INTERFACE.md');
}
