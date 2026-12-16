#!/usr/bin/env bash
# Update Exalto's Google Play Console store listing from store-assets/play/<locale>/.
# Uploads title, short description, full description, 512x512 icon, feature graphic,
# up to 8 phone screenshots, and up to 8 tablet screenshots (play/<locale>/tablet/, used for
# both 7" and 10" tablets). It does NOT upload an AAB/APK or release notes/changelogs.
#
# Needs:
#   fastlane 2.242+ (`brew install fastlane`) and gcloud.
#   A service account with NO key, invited in Play Console with only
#   "Edit store listing, pricing & distribution" for Exalto. You sign in as yourself
#   and impersonate it (your Google account needs roles/iam.serviceAccountTokenCreator on it).
#
# Run (keyless, default):
#   export CLOUDSDK_CONFIG=$HOME/.config/gcloud-idce
#   gcloud auth application-default login \
#     --impersonate-service-account=play-store-publisher@exalto-fe127.iam.gserviceaccount.com
#   ./store-assets/push-play-store.sh
#
#   The login saves your own sign-in (no service account key) to
#   $CLOUDSDK_CONFIG/application_default_credentials.json; on each run fastlane trades it
#   for a short-lived token for the service account.
#
# Fallback (JSON key file, not recommended):
#   export GOOGLE_PLAY_KEY_PATH=~/Keys/google-play-service-account.json
#
# Options (env vars):
#   LOCALES        Space-separated Play locale codes (default: "en-US es-419").
#   PHONE_SHOTS    Space-separated screenshot basenames to upload, max 8
#                  (default: first 8 sorted files in phone/).
#                  Example: PHONE_SHOTS="01.png 02.png 03.png 04.png 05.png 06.png 07.png 08.png"
#   SKIP_IMAGES=1  Upload only text metadata (skip icon, feature graphic, screenshots).
#   VALIDATE_ONLY=1 Send the changes to Google Play for validation only (no commit).
#   DRY_RUN=1      Build the fastlane supply folder, validate limits, check the auth setup
#                  locally, and exit; no network calls.
#   PLAY_SERVICE_ACCOUNT  Service account to impersonate
#                  (default: play-store-publisher@exalto-fe127.iam.gserviceaccount.com).
#   CLOUDSDK_CONFIG       gcloud config folder holding that login (default: ~/.config/gcloud-idce).
#   PLAY_ADC_FILE  Credentials file to use (default: $CLOUDSDK_CONFIG/application_default_credentials.json).
#   GOOGLE_PLAY_KEY_PATH  If set, use this JSON key instead of impersonation.
set -euo pipefail

APP_ID="com.iglesiadecristoenelgin.idchimnos"
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/play"
MAX_PHONE_SHOTS=8

read -r -a LOCALE_LIST <<< "${LOCALES:-en-US es-419}"
SKIP_IMAGES="${SKIP_IMAGES:-0}"
VALIDATE_ONLY="${VALIDATE_ONLY:-0}"
DRY_RUN="${DRY_RUN:-0}"
PLAY_SERVICE_ACCOUNT="${PLAY_SERVICE_ACCOUNT:-play-store-publisher@exalto-fe127.iam.gserviceaccount.com}"
CLOUDSDK_CONFIG_DIR="${CLOUDSDK_CONFIG:-$HOME/.config/gcloud-idce}"
ADC_FILE="${PLAY_ADC_FILE:-$CLOUDSDK_CONFIG_DIR/application_default_credentials.json}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# --- Build the folders fastlane supply expects ----------------------------------------------
for loc in "${LOCALE_LIST[@]}"; do
  src_dir="$SRC/$loc"
  [[ -d "$src_dir" ]] || { echo "Missing source folder: $src_dir"; exit 1; }

  dest_dir="$WORK/metadata/android/$loc"
  mkdir -p "$dest_dir"

  for f in title.txt short_description.txt full_description.txt; do
    [[ -f "$src_dir/$f" ]] || { echo "Missing $src_dir/$f"; exit 1; }
    cp "$src_dir/$f" "$dest_dir/$f"
  done

  if [[ "$SKIP_IMAGES" != "1" ]]; then
    mkdir -p "$dest_dir/images/phoneScreenshots"
    [[ -f "$src_dir/app-icon-512.png" ]] && cp "$src_dir/app-icon-512.png" "$dest_dir/images/icon.png"
    [[ -f "$src_dir/feature-graphic.png" ]] && cp "$src_dir/feature-graphic.png" "$dest_dir/images/featureGraphic.png"

    if [[ -n "${PHONE_SHOTS:-}" ]]; then
      read -r -a shot_names <<< "$PHONE_SHOTS"
      shot_files=()
      for name in "${shot_names[@]}"; do
        [[ -f "$src_dir/phone/$name" ]] || { echo "Missing screenshot: $src_dir/phone/$name"; exit 1; }
        shot_files+=("$src_dir/phone/$name")
      done
    else
      all_shots=()
      while IFS= read -r line; do all_shots+=("$line"); done < <(find "$src_dir/phone" -maxdepth 1 -type f \( -name '*.png' -o -name '*.jpg' \) | sort)
      if (( ${#all_shots[@]} > MAX_PHONE_SHOTS )); then
        echo "Note ($loc): found ${#all_shots[@]} phone screenshots; Google Play allows max $MAX_PHONE_SHOTS."
        echo "  Using the first $MAX_PHONE_SHOTS. Override with PHONE_SHOTS=\"...\" to pick specific ones."
      fi
      shot_files=("${all_shots[@]:0:$MAX_PHONE_SHOTS}")
    fi

    if (( ${#shot_files[@]} > MAX_PHONE_SHOTS )); then
      echo "Error ($loc): ${#shot_files[@]} phone screenshots selected; Google Play allows at most $MAX_PHONE_SHOTS."
      exit 1
    fi

    for sf in "${shot_files[@]}"; do
      cp "$sf" "$dest_dir/images/phoneScreenshots/$(basename "$sf")"
    done

    # Tablet set (from the 13" iPad shots): Play shows the same images for 7" and 10" tablets.
    if [[ -d "$src_dir/tablet" ]]; then
      mkdir -p "$dest_dir/images/sevenInchScreenshots" "$dest_dir/images/tenInchScreenshots"
      n=0
      while IFS= read -r tf; do
        (( n++ < MAX_PHONE_SHOTS )) || break
        cp "$tf" "$dest_dir/images/sevenInchScreenshots/$(basename "$tf")"
        cp "$tf" "$dest_dir/images/tenInchScreenshots/$(basename "$tf")"
      done < <(find "$src_dir/tablet" -maxdepth 1 -type f \( -name '*.png' -o -name '*.jpg' \) | sort)
    fi
  fi
done

echo "Prepared for $APP_ID (${LOCALE_LIST[*]}):"
(cd "$WORK" && find metadata -type f | sort | sed 's/^/  /')

# --- Quick character-limit checks ------------------------------------------------------------
python3 - "$WORK/metadata/android" "${LOCALE_LIST[@]}" <<'PY'
import pathlib, sys
root = pathlib.Path(sys.argv[1])
limits = {"title.txt": 30, "short_description.txt": 80, "full_description.txt": 4000}
ok = True
for loc in sys.argv[2:]:
    for name, limit in limits.items():
        text = (root / loc / name).read_text(encoding="utf-8").strip()
        length = len(text)
        status = "OK" if length <= limit else "TOO LONG"
        if length > limit:
            ok = False
        print(f"  [{status}] {loc}/{name}: {length}/{limit} chars")
if not ok:
    sys.exit(1)
PY

# --- Auth (local checks only; no network calls) ---------------------------------------------
LOGIN_HINT="CLOUDSDK_CONFIG=$CLOUDSDK_CONFIG_DIR gcloud auth application-default login --impersonate-service-account=$PLAY_SERVICE_ACCOUNT"
auth_problem=""
if [[ -n "${GOOGLE_PLAY_KEY_PATH:-}" ]]; then
  AUTH_MODE="key"
  KEY_FILE="${GOOGLE_PLAY_KEY_PATH/#\~/$HOME}"
  [[ -f "$KEY_FILE" ]] || auth_problem="Service account key file not found: $KEY_FILE"
  echo "Auth: JSON key file (GOOGLE_PLAY_KEY_PATH)."
else
  AUTH_MODE="impersonate"
  echo "Auth: impersonating $PLAY_SERVICE_ACCOUNT"
  echo "      with $ADC_FILE"
  if [[ ! -f "$ADC_FILE" ]]; then
    auth_problem="No credentials at $ADC_FILE. Run: $LOGIN_HINT"
  # Reads only the credential type and target account; never prints tokens.
  elif ! adc_check="$(python3 -c '
import json, sys
data = json.load(open(sys.argv[1], encoding="utf-8"))
kind = data.get("type", "")
url = data.get("service_account_impersonation_url", "")
if kind != "impersonated_service_account":
    sys.exit("credentials are type \"%s\", not an impersonated service account" % kind)
if "/serviceAccounts/%s:" % sys.argv[2] not in url:
    sys.exit("credentials impersonate a different service account")
' "$ADC_FILE" "$PLAY_SERVICE_ACCOUNT" 2>&1)"; then
    auth_problem="$adc_check. Run: $LOGIN_HINT"
  fi
fi

if [[ "$DRY_RUN" == "1" ]]; then
  if [[ -n "$auth_problem" ]]; then
    echo "Auth not ready: $auth_problem"
  else
    echo "Auth looks ready (not tested against Google; run with VALIDATE_ONLY=1 for that)."
  fi
  echo "DRY_RUN=1: stopping before contacting Google Play Console."
  exit 0
fi

# --- Checks ----------------------------------------------------------------------------------
command -v fastlane >/dev/null || { echo "fastlane is not installed. Run: brew install fastlane"; exit 1; }
[[ -z "$auth_problem" ]] || { echo "$auth_problem"; exit 1; }

export FASTLANE_SKIP_UPDATE_CHECK=1 FASTLANE_HIDE_CHANGELOG=1

# --- Upload ----------------------------------------------------------------------------------
# Run from a clean temp dir so fastlane doesn't look for a Fastfile in the repo.
mkdir -p "$WORK/run" && cd "$WORK/run"

SUPPLY_ARGS=(
  --package_name "$APP_ID"
  --metadata_path "$WORK/metadata/android"
  --skip_upload_apk true
  --skip_upload_aab true
  --skip_upload_changelogs true
  --skip_upload_metadata false
)

if [[ "$SKIP_IMAGES" == "1" ]]; then
  SUPPLY_ARGS+=(--skip_upload_images true --skip_upload_screenshots true)
else
  SUPPLY_ARGS+=(--skip_upload_images false --skip_upload_screenshots false)
fi

if [[ "$VALIDATE_ONLY" == "1" ]]; then
  SUPPLY_ARGS+=(--validate_only true)
fi

# Don't let stray fastlane env vars pick a different credential.
unset SUPPLY_JSON_KEY SUPPLY_JSON_KEY_DATA
if [[ "$AUTH_MODE" == "key" ]]; then
  SUPPLY_ARGS+=(--json_key "$KEY_FILE")
else
  # With no json_key, fastlane uses Application Default Credentials: here, the impersonated
  # service account (short-lived tokens, no key file).
  export GOOGLE_APPLICATION_CREDENTIALS="$ADC_FILE"
fi

echo "Uploading store listing via fastlane supply..."
fastlane supply "${SUPPLY_ARGS[@]}"

echo
if [[ "$VALIDATE_ONLY" == "1" ]]; then
  echo "Validation succeeded (no changes were committed to Play Console)."
else
  echo "Done. Check Google Play Console → Store presence → Main store listing to review"
  echo "and send the changes for review (if managed publishing or manual review is on)."
fi
