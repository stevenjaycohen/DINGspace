#!/usr/bin/env bash

# Export extension as zip file for extensions.gnome.org
# ----------------------------------------------------
#
# Usage:
# ./export-zip.sh [--replace] - builds extension & creates ZIP inside repository

set -e

REPLACE_ZIP=0
if [ "${1:-}" = "--replace" ] && [ "$#" -eq 1 ]; then
  REPLACE_ZIP=1
elif [ "$#" -ne 0 ]; then
  echo "Usage: $0 [--replace]" >&2
  exit 2
fi

REPO_DIR="$(pwd)"
BUILD_DIR="${REPO_DIR}/builddir"
UUID="dingspace@stevenjaycohen.com"
LOCAL_PREFIX="${REPO_DIR}/${UUID}"
EXTENSIONS_DIR="${LOCAL_PREFIX}/share/gnome-shell/extensions/${UUID}"
SCHEMADIR="${LOCAL_PREFIX}/share/glib-2.0/schemas"

# Check old builddir
if [ -e "${BUILD_DIR}" ] || [ -e "${LOCAL_PREFIX}" ]; then
  echo "Build or staging directory already exists; move it aside first." >&2
  exit 1
fi
if [ -e "${REPO_DIR}/${UUID}.zip" ] && [ "${REPLACE_ZIP}" -ne 1 ]; then
  echo "DINGspace ZIP already exists; use --replace to rebuild it." >&2
  exit 1
fi

# Meson build
echo "# -------------------"
echo "# Buiding with meson"
echo "# -------------------"
meson setup --prefix="${LOCAL_PREFIX}" --localedir=locale "${BUILD_DIR}" "${REPO_DIR}"
ninja -C "${BUILD_DIR}" install

# Create distribution ZIP file
echo -e "\\n# --------------------------"
echo "# Create extension ZIP file"
echo "# --------------------------"
cd "${LOCAL_PREFIX}" || exit
mkdir schemas
cp "${SCHEMADIR}"/*.xml schemas/
cp -r "${EXTENSIONS_DIR}"/* .
# Keep upstream licensing and user documentation in the distributable archive.
cp "${REPO_DIR}/COPYING" "${REPO_DIR}/README.md" "${REPO_DIR}/CONTRIBUTING.md" .
# Ship schema sources only; omit the compiled cache copied by the local installer.
zip -qr "${UUID}.zip" ./*.js ./*.json ./*.desktop ./COPYING ./README.md ./CONTRIBUTING.md ./locale ./schemas/*.xml ./app
mv -f "${UUID}.zip" "${REPO_DIR}/"
cd "${REPO_DIR}" || exit

# Clean
rm -rf "${BUILD_DIR}" "${LOCAL_PREFIX}"
