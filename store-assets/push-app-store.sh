#!/usr/bin/env bash
# Prepare Exalto 3.0.0 in App Store Connect: create (or update) the version, upload the
# "What's New" text and the 6.9" screenshots. It does NOT upload a build, submit for review,
# or touch App Privacy, description, keywords or pricing.
#
# Needs:
#   brew install fastlane
#   An App Store Connect API key (Users and Access → Integrations → App Store Connect API,
#   role "App Manager"). Download the .p8 once and keep it outside the repo.
#
# Run:
#   export ASC_KEY_ID=XXXXXXXXXX
#   export ASC_ISSUER_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
#   export ASC_KEY_PATH=~/Keys/AuthKey_XXXXXXXXXX.p8
#   ./store-assets/push-app-store.sh
#
# Options (env vars):
#   LOCALE_ES / LOCALE_EN  App Store locale codes to fill (default es-MX / en-US). The script
#                          checks they already exist on the listing and stops if not.
#   DRY_RUN=1              Only build the upload folders and print them; no network calls.
set -euo pipefail

APP_ID="com.iglesiadecristoenelgin.idchimnos"
VERSION="3.0.0"
LOCALE_ES="${LOCALE_ES:-es-MX}"
LOCALE_EN="${LOCALE_EN:-en-US}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SHOTS="$HERE/app-store/6.9in"
NOTES="$HERE/release-notes"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# --- Build the folders fastlane deliver expects -------------------------------------------
for pair in "$LOCALE_ES:es" "$LOCALE_EN:en"; do
  loc="${pair%%:*}"; src="${pair##*:}"
  mkdir -p "$WORK/metadata/$loc" "$WORK/screenshots/$loc"
  cp "$NOTES/$src.txt" "$WORK/metadata/$loc/release_notes.txt"
  for f in "$SHOTS/$src"/0*.jpg; do
    cp "$f" "$WORK/screenshots/$loc/$(basename "$f")"
  done
done
echo "Prepared for $APP_ID $VERSION:"
(cd "$WORK" && find metadata screenshots -type f | sort | sed 's/^/  /')

if [[ "${DRY_RUN:-0}" == "1" ]]; then
  echo "DRY_RUN=1: stopping before contacting App Store Connect."
  exit 0
fi

# --- Checks ---------------------------------------------------------------------------------
command -v fastlane >/dev/null || { echo "fastlane is not installed. Run: brew install fastlane"; exit 1; }
: "${ASC_KEY_ID:?Set ASC_KEY_ID}"
: "${ASC_ISSUER_ID:?Set ASC_ISSUER_ID}"
: "${ASC_KEY_PATH:?Set ASC_KEY_PATH to the .p8 file}"
KEY_FILE="${ASC_KEY_PATH/#\~/$HOME}"
[[ -f "$KEY_FILE" ]] || { echo "Key file not found: $KEY_FILE"; exit 1; }

# fastlane reads the key from a JSON file; write it to the temp folder only (deleted on exit).
umask 077
python3 - "$KEY_FILE" "$ASC_KEY_ID" "$ASC_ISSUER_ID" > "$WORK/api_key.json" <<'PY'
import json, sys
path, key_id, issuer = sys.argv[1:4]
print(json.dumps({"key_id": key_id, "issuer_id": issuer, "key": open(path).read(), "in_house": False}))
PY

export FASTLANE_SKIP_UPDATE_CHECK=1 FASTLANE_HIDE_CHANGELOG=1

# --- Make sure both locales already exist on the listing --------------------------------------
echo "Checking the listing's languages…"
fastlane deliver download_metadata \
  --api_key_path "$WORK/api_key.json" --app_identifier "$APP_ID" --platform ios \
  --metadata_path "$WORK/current" --force >/dev/null
found="$(cd "$WORK/current" && for d in */; do d="${d%/}"; [[ "$d" == review_information || "$d" == trade_representative_contact_information ]] || echo "$d"; done)"
for loc in "$LOCALE_ES" "$LOCALE_EN"; do
  if ! grep -qx "$loc" <<<"$found"; then
    echo "The listing has no '$loc' language. Languages found:"; sed 's/^/  /' <<<"$found"
    echo "Re-run with LOCALE_ES=… / LOCALE_EN=… set to codes from that list."
    exit 1
  fi
done

# --- Upload ---------------------------------------------------------------------------------
# deliver shows an HTML preview and asks you to confirm before it changes anything.
# overwrite_screenshots replaces the existing screenshots in these two languages.
fastlane deliver \
  --api_key_path "$WORK/api_key.json" \
  --app_identifier "$APP_ID" --platform ios \
  --app_version "$VERSION" --skip_app_version_update false \
  --metadata_path "$WORK/metadata" \
  --screenshots_path "$WORK/screenshots" --overwrite_screenshots true \
  --skip_binary_upload true \
  --submit_for_review false --automatic_release false \
  --run_precheck_before_submit false

echo
echo "Done. In App Store Connect, still do by hand: App Privacy, privacy policy URL,"
echo "App Review notes, and attach the build once 'eas submit' has finished processing."
