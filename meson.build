project('dingspace',
  version: '50',
  license: 'GPL3',
  meson_version: '>=1.1'
)

gnome = import ('gnome')
i18n = import('i18n')

prefix = get_option('prefix')
datadir = join_paths (prefix, get_option('datadir'))
schema_dir = join_paths(datadir, 'glib-2.0', 'schemas')

extension_uuid = get_option('extension_uuid')
extension_name = get_option('extension_name')

extensions_dir = join_paths(prefix, 'share', 'gnome-shell', 'extensions', extension_uuid)
application_dir = join_paths(datadir, 'dingspace')
install_extension = get_option('install_extension')
install_app = get_option('install_app')
assert(install_extension or install_app, 'Select at least one DINGspace component')

# Shell uses the GApplication ID to display Desktop in the native app switcher.
if install_app
install_data('com.stevenjaycohen.dingspace.desktop',
  install_dir: join_paths(datadir, 'applications'))
install_data(['backend.json', 'backendProtocol.js', 'BACKEND_INTERFACE.md', 'COPYING'], install_dir: application_dir)
endif

if install_extension
install_data([
    'emulateX11WindowType.js',
    'desktopApplication.js',
    'backendProtocol.js',
    'BACKEND_INTERFACE.md',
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
endif

if install_app
subdir(
  'app'
)
subdir(
  'po'
)
endif
subdir(
  'schemas'
)
if install_app
  subdir('apparmor')
endif

meson.add_install_script('meson_post_install.py', extension_uuid, extension_name,
  install_app ? 'true' : 'false', install_extension ? 'true' : 'false',
  schema_dir, extensions_dir, application_dir)
