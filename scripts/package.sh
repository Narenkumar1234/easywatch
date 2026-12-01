#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
EXT_DIR="${ROOT_DIR}/extension"
OUT_DIR="${ROOT_DIR}/dist-pkg"

VERSION="$(node -e "const m=require('${EXT_DIR}/manifest.json'); if (m.host_permissions) { console.error('ERROR: manifest.json must not contain host_permissions'); process.exit(1); } process.stdout.write(m.version);")"
OUT_ZIP="${OUT_DIR}/easywatch-v${VERSION}.zip"

mkdir -p "${OUT_DIR}"
rm -f "${OUT_ZIP}"

python3 - "${EXT_DIR}" "${OUT_ZIP}" <<'PYEOF'
import os
import sys
import zipfile

ext_dir = os.path.abspath(sys.argv[1])
out_zip = os.path.abspath(sys.argv[2])

EXCLUDE_NAMES = {'.DS_Store', 'Thumbs.db', '__MACOSX'}

def should_exclude(rel_path):
    parts = rel_path.split('/')
    for part in parts:
        if part in EXCLUDE_NAMES or part.startswith('.'):
            return True
    base = os.path.basename(rel_path).lower()
    if base.endswith('.map') or '.test.' in base or 'test-hook' in base or 'testhook' in base:
        return True
    return False

with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for dirpath, dirnames, filenames in os.walk(ext_dir):
        dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDE_NAMES and not d.startswith('.'))
        for fname in sorted(filenames):
            full = os.path.join(dirpath, fname)
            rel = os.path.relpath(full, ext_dir).replace(os.sep, '/')
            if should_exclude(rel):
                continue
            zf.write(full, rel)
PYEOF

# Verify manifest.json is at zip root and contains no host_permissions
python3 - "${OUT_ZIP}" <<'PYEOF'
import json
import sys
import zipfile

zip_path = sys.argv[1]
with zipfile.ZipFile(zip_path, 'r') as zf:
    names = zf.namelist()
    assert 'manifest.json' in names, 'manifest.json missing at zip root'
    manifest = json.loads(zf.read('manifest.json').decode('utf-8'))
    assert 'host_permissions' not in manifest, 'host_permissions found in zipped manifest.json'
    print(f"Verified {zip_path}: {len(names)} files, version={manifest['version']}, host_permissions=absent")
PYEOF

unzip -l "${OUT_ZIP}"
