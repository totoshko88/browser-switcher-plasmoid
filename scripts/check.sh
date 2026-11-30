#!/usr/bin/env bash
# Local + CI validation. Needs: python3, xmllint, zip/unzip, qmllint (Qt 6).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== Package structure"
for f in package/metadata.json package/contents/ui/main.qml package/contents/config/main.xml package/contents/config/config.qml; do
  [ -f "$f" ] || { echo "Missing: $f"; exit 1; }
done

echo "== metadata.json"
python3 - <<'PY'
import json, sys
d = json.load(open('package/metadata.json'))
errs = []
kp = d.get('KPlugin', {})
for k in ('Name', 'Description', 'Icon', 'Id', 'Version', 'License'):
    if not kp.get(k):
        errs.append(f"KPlugin.{k} missing")
if not d.get('X-Plasma-API-Minimum-Version'):
    errs.append("X-Plasma-API-Minimum-Version missing")
if d.get('KPackageStructure') != 'Plasma/Applet':
    errs.append("KPackageStructure must be Plasma/Applet")
main = d.get('X-Plasma-MainScript')
if not main:
    errs.append("X-Plasma-MainScript missing")
else:
    import os
    if not os.path.isfile(os.path.join('package/contents', main)):
        errs.append(f"X-Plasma-MainScript target not found: {main}")
if errs:
    print("\n".join(errs)); sys.exit(1)
print("ok:", kp['Id'], kp['Version'])
PY

echo "== xmllint"
xmllint --noout package/contents/config/main.xml

echo "== qmllint"
QMLLINT="${QMLLINT:-$(command -v qmllint6 || command -v qmllint || ls /usr/lib/qt6/bin/qmllint 2>/dev/null || true)}"
[ -n "$QMLLINT" ] || { echo "qmllint not found"; exit 1; }
# Plasma/KDE QML modules (org.kde.*) are not installed in CI, so qmllint reports
# them as import warnings; qmllint exits non-zero only on real errors (syntax etc.).
# Set QML_IMPORT_PATH to the Qt QML dir if Qt modules are not found.
IMP=(); [ -n "${QML_IMPORT_PATH:-}" ] && IMP=(-I "$QML_IMPORT_PATH")
"$QMLLINT" "${IMP[@]}" package/contents/ui/*.qml package/contents/config/*.qml

echo "== Test package build"
out="$(mktemp -d)/test.plasmoid"
(cd package && zip -qr "$out" . -x "*.git*")
unzip -tq "$out"
echo "All checks passed"
