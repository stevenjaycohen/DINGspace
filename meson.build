project('deskspace',
  version: '50',
  license: 'GPL3',
  meson_version: '>=1.1'
)

gnome = import ('gnome')
i18n = import('i18n')

prefix = get_option('prefix')
datadir = join_paths (prefix, get_option('datadir'))
extension_uuid = get_option('extension_uuid')
extension_name = get_option('extension_name')
extensions_dir = join_paths(datadir, 'gnome-shell', 'extensions', extension_uuid)

install_data([
    'emulateX11WindowType.js',
    'desktopApplication.js',
    'filesMetadataWindow.js',
    'backendProtocol.js',
    'BACKEND_INTERFACE.md',
    'backend.json',
    'com.stevenjaycohen.deskspace.desktop',
    'COPYING',
    'README.md',
    'desktopDock.js',
    'desktopFade.js',
    'maximizeWorkspace.js',
    'workspaceBehaviors.js',
    'windowAttentionBell.js',
    'overviewStyle.js',
    'extension.js',
    'metadata.json',
    'prefs.js',
    'visibleArea.js'
  ],
  install_dir: extensions_dir
)

subdir('app')
subdir('po')
subdir('schemas')

meson.add_install_script('meson_post_install.py', extension_uuid, extension_name, extensions_dir)
