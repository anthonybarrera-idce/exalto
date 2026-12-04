#!/usr/bin/env bash
# Set Exalto's App Store age rating answers from store-assets/age-rating.json.
# Only the age rating questionnaire changes: no screenshots, text or build.
#
# Answers (edit age-rating.json if any are wrong):
#   - Every content question (violence, profanity, mature themes, medical, alcohol, gambling,
#     contests, horror, weapons, sexual content): NONE.
#   - No ads, chat, social media feed, loot boxes, unrestricted web browsing, parental controls
#     or age checks.
#   - userGeneratedContent: true. Approved composers publish hymns that everyone sees.
#     Apple guideline 1.2 then expects a way to report content and block users, plus contact
#     info; the app has none of these yet (see report).
#   - ageRatingOverrideV2: NONE (use Apple's computed rating).
#
# Uses the same API key variables as push-app-store.sh:
#   export ASC_KEY_ID=… ASC_ISSUER_ID=… ASC_KEY_PATH=~/Keys/AuthKey_….p8
#   ./store-assets/set-age-rating.sh
set -euo pipefail

APP_ID="com.iglesiadecristoenelgin.idchimnos"
VERSION="3.0.0"
HERE="$(cd "$(dirname "$0")" && pwd)"
RATING="$HERE/age-rating.json"

command -v fastlane >/dev/null || { echo "fastlane is not installed. Run: brew install fastlane"; exit 1; }
: "${ASC_KEY_ID:?Set ASC_KEY_ID}"
: "${ASC_ISSUER_ID:?Set ASC_ISSUER_ID}"
: "${ASC_KEY_PATH:?Set ASC_KEY_PATH to the .p8 file}"
KEY_FILE="${ASC_KEY_PATH/#\~/$HOME}"
[[ -f "$KEY_FILE" ]] || { echo "Key file not found: $KEY_FILE"; exit 1; }
python3 -m json.tool "$RATING" >/dev/null || { echo "age-rating.json is not valid JSON"; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
umask 077
python3 - "$KEY_FILE" "$ASC_KEY_ID" "$ASC_ISSUER_ID" > "$WORK/api_key.json" <<'PY'
import json, sys
path, key_id, issuer = sys.argv[1:4]
print(json.dumps({"key_id": key_id, "issuer_id": issuer, "key": open(path).read(), "in_house": False}))
PY

echo "Age rating answers to apply:"
python3 -c 'import json,sys; [print(f"  {k}: {v}") for k,v in json.load(open(sys.argv[1])).items()]' "$RATING"

# deliver only applies the age rating as part of its metadata step, so give it an empty
# metadata folder (nothing else is sent) and skip screenshots. An empty Deliverfile stops
# the "set up deliver?" prompt.
mkdir -p "$WORK/metadata" "$WORK/run" && : > "$WORK/run/Deliverfile" && cd "$WORK/run"
export FASTLANE_SKIP_UPDATE_CHECK=1 FASTLANE_HIDE_CHANGELOG=1
fastlane deliver \
  --api_key_path "$WORK/api_key.json" \
  --app_identifier "$APP_ID" --platform ios \
  --app_version "$VERSION" --skip_app_version_update true \
  --metadata_path "$WORK/metadata" \
  --app_rating_config_path "$RATING" \
  --skip_screenshots true --skip_binary_upload true \
  --submit_for_review false --run_precheck_before_submit false \
  --force

echo
echo "Done. Check the resulting rating in App Store Connect → App Information → Age Rating."
