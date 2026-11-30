
/* Desktop Icons GNOME Shell extension
 *
 * Copyright (C) 2019 Sergio Costas (rastersoft@gmail.com)
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
// SPDX-License-Identifier: GPL-3.0-only
'use strict';
import Gio from 'gi://Gio';
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';
import Gettext from 'gettext';
import {findDesktopApplication} from './desktopApplication.js';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

/**
 * Load the shared GTK settings UI in the preferences process, without starting
 * the desktop. Closing the window cancels discovery; checks after dynamic imports
 * also prevent late UI updates, since imports themselves cannot be cancelled.
 */
export default class DeskspacePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        window.set_title('Deskspace Settings');
        window.set_default_size(980, 760);
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup();
        const content = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 12});
        const status = new Gtk.Label({label: 'Loading Deskspace Settings…', wrap: true, xalign: 0});
        content.append(status);
        group.add(content);
        page.add(group);
        window.add(page);
        const cancellable = new Gio.Cancellable();
        window.connect('close-request', () => {
            cancellable.cancel();
            return false;
        });
        window.connect('destroy', () => cancellable.cancel());
        findDesktopApplication(this.path, cancellable).then(async application => {
            if (cancellable.is_cancelled())
                return;
            const appFile = name => Gio.File.new_for_path(GLib.build_filenamev([application.codePath, name])).get_uri();
            Gettext.bindtextdomain('deskspace', GLib.build_filenamev([application.codePath, '..', 'locale']));
            const [ui, enums] = await Promise.all([import(appFile('prefswindow.js')), import(appFile('enums.js'))]);
            if (cancellable.is_cancelled())
                return;
            const source = Gio.SettingsSchemaSource.get_default();
            const sharedSettings = id => {
                const schema = source.lookup(id, true);
                return schema ? new Gio.Settings({settings_schema: schema}) : null;
            };
            const frame = ui.preferencesFrame(this.getSettings(),
                sharedSettings(enums.SCHEMA_NAUTILUS), sharedSettings(enums.SCHEMA_GTK));
            content.remove(status);
            content.append(frame);
        }).catch(error => {
            if (!cancellable.is_cancelled())
                status.set_label(`Deskspace Settings could not be opened.\n\n${error.message}`);
        });
    }
}
