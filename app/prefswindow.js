/* DING: Desktop Icons New Generation for GNOME Shell
 *
 * Copyright (C) 2020 Sergio Costas (rastersoft@gmail.com)
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3 of the License.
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
import GObject from 'gi://GObject';
const Gettext = imports.gettext;
import Gio from 'gi://Gio';
const GioSSS = Gio.SettingsSchemaSource;
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

var _ = Gettext.domain('ding').gettext;

/**
 *
 * @param {string} path
 * @param {string} schema
 */
export function getSchema(path, schema) {
    // check if this extension was built with "make zip-file", and thus
    // has the schema files in a subfolder
    // otherwise assume that extension has been installed in the
    // same prefix as gnome-shell (and therefore schemas are available
    // in the standard folders)
    let schemaSource;
    let schemaFile = Gio.File.new_for_path(GLib.build_filenamev([path, 'schemas', 'gschemas.compiled']));
    if (schemaFile.query_exists(null)) {
        schemaSource = GioSSS.new_from_directory(GLib.build_filenamev([path, 'schemas']), GioSSS.get_default(), false);
    } else {
        schemaFile = Gio.File.new_for_path(GLib.build_filenamev([path, '..', 'schemas', 'gschemas.compiled']));
        if (schemaFile.query_exists(null))
            schemaSource = GioSSS.new_from_directory(GLib.build_filenamev([path, '..', 'schemas']), GioSSS.get_default(), false);
        else
            schemaSource = GioSSS.get_default();
    }
    const schemaObj = schemaSource.lookup(schema, true);
    if (!schemaObj)
        throw new Error(`Schema ${schema} could not be found for extension. Please check your installation.`);


    return new Gio.Settings({settings_schema: schemaObj});
}

/**
 *
 * @param {GLib.Schema} desktopSettings
 * @param {GLib.Schema} nautilusSettings
 * @param {GLib.Schema} gtkSettings
 */
export function preferencesFrame(desktopSettings, nautilusSettings, gtkSettings) {
    const frame = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 24,
        margin_top: 10,
        margin_bottom: 10,
        margin_start: 10,
        margin_end: 10,
    });
    const workspaces = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL, spacing: 10, valign: Gtk.Align.START,
    });
    const icons = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL, spacing: 10, valign: Gtk.Align.START,
    });
    workspaces.add = workspaces.append;
    icons.add = icons.append;
    frame.append(workspaces);
    frame.append(icons);
    workspaces.add(new Gtk.Label({label: _('Desktop and workspaces'), xalign: 0, css_classes: ['heading']}));
    icons.add(new Gtk.Label({label: _('Desktop icons and Files'), xalign: 0, css_classes: ['heading']}));

    workspaces.add(buildSwitcher(desktopSettings, 'start-on-desktop', _('Start on Desktop')));
    workspaces.add(new Gtk.Label({
        label: _('When off, start in Overview. Applies at the next login or extension enable.'),
        xalign: 0,
        wrap: true,
        max_width_chars: 60,
        css_classes: ['dim-label'],
    }));
    workspaces.add(buildSwitcher(desktopSettings, 'hide-desktop-from-dock', _('Hide Desktop from the dock')));
    workspaces.add(buildDesktopFadeSlider(desktopSettings));
    workspaces.add(buildSwitcher(desktopSettings, 'open-files-on-desktop', _('Open Files on Desktop')));
    workspaces.add(new Gtk.Separator({orientation: Gtk.Orientation.HORIZONTAL}));
    workspaces.add(buildSwitcher(desktopSettings, 'keep-files-on-workspace', _('Keep Files on its current workspace')));
    workspaces.add(buildSwitcher(desktopSettings, 'overview-on-empty-workspace', _('Show Overview on empty workspaces')));
    workspaces.add(buildSwitcher(desktopSettings, 'maximize-windows-to-workspace', _('Move maximized and fullscreen windows to workspaces')));
    workspaces.add(new Gtk.Separator({orientation: Gtk.Orientation.HORIZONTAL}));
    workspaces.add(buildSwitcher(desktopSettings, 'window-attention-system-bell', _('Use system bell for “Window is ready” alerts')));
    workspaces.add(new Gtk.Label({
        label: _('Play the system bell instead of showing a banner. Keep the notification in the notification list.'),
        xalign: 0,
        wrap: true,
        max_width_chars: 60,
        css_classes: ['dim-label'],
    }));

    icons.add(buildSelector(desktopSettings, 'icon-size', _('Size for the desktop icons'), {'tiny': _('Tiny'), 'small': _('Small'), 'standard': _('Standard'), 'large': _('Large')}));
    icons.add(buildSwitcher(desktopSettings, 'show-home', _('Show the personal folder in the desktop')));
    icons.add(buildSwitcher(desktopSettings, 'show-trash', _('Show the trash icon in the desktop')));
    icons.add(buildSwitcher(desktopSettings, 'show-volumes', _('Show external drives in the desktop')));
    icons.add(buildSwitcher(desktopSettings, 'show-network-volumes', _('Show network drives in the desktop')));
    icons.add(buildSelector(desktopSettings,
        'start-corner',
        _('New icons alignment'),
        {
            'top-left': _('Top-left corner'),
            'top-right': _('Top-right corner'),
            'bottom-left': _('Bottom-left corner'),
            'bottom-right': _('Bottom-right corner'),
        }));
    icons.add(buildSwitcher(desktopSettings, 'add-volumes-opposite', _('Add new drives to the opposite side of the screen')));
    icons.add(buildSwitcher(desktopSettings, 'show-drop-place', _("Highlight the drop place during Drag'n'Drop")));

    icons.add(buildSwitcher(desktopSettings, 'show-link-emblem', _('Add an emblem to soft links')));

    icons.add(buildSwitcher(desktopSettings, 'dark-text-in-labels', _('Use dark text in icon labels')));

    icons.add(new Gtk.Separator({orientation: Gtk.Orientation.HORIZONTAL}));


    // Nautilus options
    const frameLabel = new Gtk.Label({
        label: `<b>${_('Settings shared with Nautilus')}</b>`,
        use_markup: true,
    });
    const nautilusFrame = new Gtk.Frame({label_widget: frameLabel});
    const nautilusBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        margin_top: 5,
        margin_bottom: 5,
        margin_start: 5,
        margin_end: 5,
        spacing: 10,
    });
    if (nautilusFrame.add)
        nautilusFrame.add(nautilusBox);
    else
        nautilusFrame.set_child(nautilusBox);

    icons.add(nautilusFrame);

    if (!nautilusBox.add)
        nautilusBox.add = nautilusBox.append;

    nautilusBox.add(buildSelector(nautilusSettings, 'click-policy', _('Click type for open files'), {'single': _('Single click'), 'double': _('Double click')}));
    nautilusBox.add(buildSwitcher(gtkSettings, 'show-hidden', _('Show hidden files')));
    nautilusBox.add(buildSwitcher(nautilusSettings, 'show-delete-permanently', _('Show a context menu item to delete permanently')));
    // Gnome Shell 40 removed this option
    try {
        nautilusBox.add(buildSelector(nautilusSettings,
            'executable-text-activation',
            _('Action to do when launching a program from the desktop'), {
                'display': _('Display the content of the file'),
                'launch': _('Launch the file'),
                'ask': _('Ask what to do'),
            }));
    } catch {
    }
    nautilusBox.add(buildSelector(nautilusSettings,
        'show-image-thumbnails',
        _('Show image thumbnails'), {
            'never': _('Never'),
            'local-only': _('Local files only'),
            'always': _('Always'),
        }));
    return frame;
}

/**
 *
 * @param {Gio.Settings} settings
 */
export function buildDesktopFadeSlider(settings) {
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 4});
    const label = new Gtk.Label({label: _('Desktop fade (seconds)'), xalign: 0});
    const adjustment = new Gtk.Adjustment({lower: 0, upper: 5, step_increment: 0.1, page_increment: 0.5});
    const slider = new Gtk.Scale({
        orientation: Gtk.Orientation.HORIZONTAL, adjustment,
        digits: 1, round_digits: 1, draw_value: true, hexpand: true,
        tooltip_text: _('Set to 0 to turn the fade off.'),
    });
    slider.add_mark(0, Gtk.PositionType.BOTTOM, null);
    slider.add_mark(5, Gtk.PositionType.BOTTOM, null);
    const endpoints = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL});
    endpoints.append(new Gtk.Label({label: _('Off'), xalign: 0, css_classes: ['dim-label']}));
    endpoints.append(new Gtk.Label({label: _('5 secs'), xalign: 1, hexpand: true, css_classes: ['dim-label']}));
    label.set_mnemonic_widget(slider);
    settings.bind('desktop-fade-duration', adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    box.append(label);
    box.append(slider);
    box.append(endpoints);
    return box;
}

/**
 *
 * @param {GLib.Schema} settings
 * @param {string} key
 * @param {string} labelText
 */
export function buildSwitcher(settings, key, labelText) {
    const hbox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 10});
    const label = new Gtk.Label({label: labelText, xalign: 0});
    let status = false;
    if (settings)
        status = settings.get_boolean(key);

    const switcher = new Gtk.Switch({active: status});
    label.set_hexpand(true);
    switcher.set_hexpand(false);
    switcher.set_halign(Gtk.Align.END);
    if (settings)
        settings.bind(key, switcher, 'active', 3);
    else
        switcher.sensitive = false;

    if (hbox.pack_start) {
        hbox.pack_start(label, true, true, 0);
        hbox.add(switcher);
    } else {
        hbox.append(label);
        hbox.append(switcher);
    }
    return hbox;
}

/**
 *
 * @param {GLib.Schema} settings
 * @param {string} key
 * @param {string} labelText
 * @param {Dictionary} elements
 */
export function buildSelector(settings, key, labelText, elements) {
    const listStore = new Gtk.ListStore();
    listStore.set_column_types([GObject.TYPE_STRING, GObject.TYPE_STRING]);
    if (settings) {
        const schemaKey = settings.settings_schema.get_key(key);
        const values = schemaKey.get_range().get_child_value(1).get_child_value(0).get_strv();
        for (const val of values) {
            const iter = listStore.append();
            let visibleText = val;
            if (visibleText in elements)
                visibleText = elements[visibleText];

            listStore.set(iter, [0, 1], [visibleText, val]);
        }
    }
    const hbox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 10});
    const label = new Gtk.Label({label: labelText, xalign: 0});
    const combo = new Gtk.ComboBox({model: listStore});
    const rendererText = new Gtk.CellRendererText();
    combo.pack_start(rendererText, false);
    combo.add_attribute(rendererText, 'text', 0);
    combo.set_id_column(1);
    label.set_hexpand(true);
    combo.set_hexpand(false);
    combo.set_halign(Gtk.Align.END);
    if (settings)
        settings.bind(key, combo, 'active-id', 3);
    else
        combo.sensitive = false;

    if (hbox.pack_start) {
        hbox.pack_start(label, true, true, 0);
        hbox.add(combo);
    } else {
        hbox.append(label);
        hbox.append(combo);
    }
    return hbox;
}
