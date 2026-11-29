gnome.compile_schemas()

if install_app
install_data(
  'org.gnome.shell.extensions.dingspace.gschema.xml',
  install_dir : schema_dir,
)
install_data('org.gnome.shell.extensions.dingspace.gschema.xml',
  install_dir: join_paths(application_dir, 'schemas'))
endif

# Extension-local schemas also work with a user prefix and ZIP installations.
if install_extension
install_data(
  'org.gnome.shell.extensions.dingspace.gschema.xml',
  install_dir: join_paths(prefix, 'share', 'gnome-shell', 'extensions', get_option('extension_uuid'), 'schemas'),
)
endif
