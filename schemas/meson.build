gnome.compile_schemas()

install_data(
  'org.gnome.shell.extensions.dingspace.gschema.xml',
  install_dir : schema_dir,
)

# Extension-local schemas also work with a user prefix and ZIP installations.
install_data(
  'org.gnome.shell.extensions.dingspace.gschema.xml',
  install_dir: join_paths(prefix, 'share', 'gnome-shell', 'extensions', get_option('extension_uuid'), 'schemas'),
)
