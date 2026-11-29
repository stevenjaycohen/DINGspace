# SPDX-FileCopyrightText: 2026 Sergio Costas <rastersoft@gmail.com>
#
# SPDX-License-Identifier: GPL-2.0-or-later

prefix = get_option('prefix')
extension_uuid = get_option('extension_uuid')

application_code_dir = join_paths(application_dir, 'app')

install_data([
    'askRenamePopup.js',
    'autoAr.js',
    'dbusInterfaces.js',
    'dbusUtils.js',
    'desktopGrid.js',
    'desktopIconItem.js',
    'desktopIconsIntegration.js',
    'desktopIconsUtil.js',
    'desktopManager.js',
    'desktopMenu.js',
    'dndClipboardUtils.js',
    'enums.js',
    'fileItem.js',
    'fileItemMenu.js',
    'fileUtils.js',
    'menuHelper.js',
    'notifyX11UnderWayland.js',
    'overviewBackground.js',
    'preferences.js',
    'prefswindow.js',
    'promiseUtils.js',
    'showErrorPopup.js',
    'signalManager.js',
    'stackItem.js',
    'stylesheet.css',
    'templatesScriptsManager.js',
    'thumbnails.js',
    'icons/hicolor/icon-theme.cache',
    'icons/hicolor/index.theme',
    'icons/hicolor/scalable/emblems/close-stack.svg',
    'icons/hicolor/scalable/emblems/open-stack.svg',
  ],
  install_dir: application_code_dir,
  preserve_path: true
)

install_data(['ding.js', 'createThumbnail.js'], install_dir: application_code_dir,
  install_mode: 'rwxr-xr-x')
