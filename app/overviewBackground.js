// SPDX-License-Identifier: GPL-3.0-only
import Gio from 'gi://Gio';
import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';

export function backgroundCss(uri, primaryColor, option) {
    const color = new Gdk.RGBA();
    if (!color.parse(primaryColor))
        color.parse('black');
    color.alpha = 1;
    const sizes = {zoom: 'cover', scaled: 'contain', stretched: '100% 100%',
        centered: 'auto', wallpaper: 'auto'};
    let image = 'none';
    if (uri && option in sizes) {
        const file = Gio.File.new_for_uri(uri);
        const path = file.get_path();
        // GTK loads static images directly. Slideshows and unsupported modes
        // fall back to the configured solid desktop background color.
        if (path && /\.(jpe?g|png|svg|webp|gif|bmp)$/i.test(path) && file.query_exists(null)) {
            const safeUri = file.get_uri().replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            image = `url("${safeUri}")`;
        }
    }
    return 'window.desktopwindow.overview-background { ' +
        'border-radius: 24px; ' +
        `background-color: ${color.to_string()}; background-image: ${image}; ` +
        `background-size: ${sizes[option] || 'cover'}; background-position: center; ` +
        `background-repeat: ${option === 'wallpaper' ? 'repeat' : 'no-repeat'}; }`;
}

export class OverviewBackground {
    constructor(styleManager) {
        this._styleManager = styleManager;
        this._settings = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._provider = new Gtk.CssProvider();
        this._display = Gdk.Display.get_default();
        Gtk.StyleContext.add_provider_for_display(this._display, this._provider,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        this._settingsId = this._settings.connect('changed', (_settings, key) => {
            if (['picture-uri', 'picture-uri-dark', 'picture-options', 'primary-color'].includes(key))
                this._update();
        });
        this._styleId = styleManager.connect('notify::dark', () => this._update());
        this._update();
    }

    _update() {
        const darkUri = this._settings.get_string('picture-uri-dark');
        const uri = this._styleManager.get_dark() && darkUri
            ? darkUri : this._settings.get_string('picture-uri');
        const css = backgroundCss(uri, this._settings.get_string('primary-color'),
            this._settings.get_string('picture-options'));
        if (css !== this._css) {
            this._provider.load_from_string(css);
            this._css = css;
        }
    }

    destroy() {
        this._settings.disconnect(this._settingsId);
        this._styleManager.disconnect(this._styleId);
        Gtk.StyleContext.remove_provider_for_display(this._display, this._provider);
    }
}
