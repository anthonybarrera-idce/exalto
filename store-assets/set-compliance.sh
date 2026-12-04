#!/usr/bin/env bash
# App Store compliance settings for Exalto:
#   1. App Privacy ("nutrition label") from store-assets/app-privacy.json.
#      Apple only allows this with an Apple ID sign-in (not the API key), so fastlane asks for
#      the Apple ID password and a 2-factor code in this terminal.
#   2. Content rights ("Does your app contain, show, or access third-party content?"), with the
#      API key. You must choose the answer: CONTENT_RIGHTS=yes or CONTENT_RIGHTS=no.
#
# Export compliance needs nothing: app.json sets ITSAppUsesNonExemptEncryption=false.
# The EU Digital Services Act trader status isn't in Apple's API; set it in App Store Connect.
#
# App Privacy answers (edit app-privacy.json if any are wrong). All "linked to the user",
# not used for tracking, purpose App Functionality:
#   NAME, EMAIL_ADDRESS, USER_ID (account + @handle), PHOTOS_OR_VIDEOS (profile photo, hymnal
#   covers), OTHER_USER_CONTENT (liked hymns, playlists, church, composer profile/request).
#
# Privacy labels belong to the app, not to a version: once published they show on the live
# listing straight away. By default this script saves them WITHOUT publishing; run again with
# PUBLISH=1 when 3.0.0 is about to go live (or click Publish in App Store Connect).
#
# Run:
#   export APPLE_ID=you@example.com          # Apple ID with App Manager or Admin access
#   CONTENT_RIGHTS=yes ./store-assets/set-compliance.sh
# Options: SKIP_PRIVACY=1, SKIP_CONTENT_RIGHTS=1, PUBLISH=1
set -euo pipefail

APP_ID="com.iglesiadecristoenelgin.idchimnos"
HERE="$(cd "$(dirname "$0")" && pwd)"
PRIVACY="$HERE/app-privacy.json"

command -v fastlane >/dev/null || { echo "fastlane is not installed. Run: brew install fastlane"; exit 1; }
python3 -m json.tool "$PRIVACY" >/dev/null || { echo "app-privacy.json is not valid JSON"; exit 1; }

if [[ "${SKIP_CONTENT_RIGHTS:-0}" != "1" ]]; then
  case "${CONTENT_RIGHTS:-}" in
    yes) RIGHTS=USES_THIRD_PARTY_CONTENT ;;
    no)  RIGHTS=DOES_NOT_USE_THIRD_PARTY_CONTENT ;;
    *) echo "Set CONTENT_RIGHTS=yes (the app shows third-party content and you have the rights to it)"
       echo "or CONTENT_RIGHTS=no. Or skip this part with SKIP_CONTENT_RIGHTS=1."; exit 1 ;;
  esac
  : "${ASC_KEY_ID:?Set ASC_KEY_ID}"; : "${ASC_ISSUER_ID:?Set ASC_ISSUER_ID}"; : "${ASC_KEY_PATH:?Set ASC_KEY_PATH}"
  export KEY_FILE="${ASC_KEY_PATH/#\~/$HOME}"
  [[ -f "$KEY_FILE" ]] || { echo "Key file not found: $KEY_FILE"; exit 1; }
else
  RIGHTS=""
fi
if [[ "${SKIP_PRIVACY:-0}" != "1" ]]; then : "${APPLE_ID:?Set APPLE_ID to the Apple ID email that signs in to App Store Connect}"; fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/fastlane"
export APP_ID RIGHTS PRIVACY SKIP_PRIVACY="${SKIP_PRIVACY:-0}" PUBLISH="${PUBLISH:-0}"
cat > "$WORK/fastlane/Fastfile" <<'RUBY'
default_platform(:ios)
platform :ios do
  lane :compliance do
    unless ENV['RIGHTS'].to_s.empty?
      app_store_connect_api_key(key_id: ENV['ASC_KEY_ID'], issuer_id: ENV['ASC_ISSUER_ID'], key_filepath: ENV['KEY_FILE'])
      app = Spaceship::ConnectAPI::App.find(ENV['APP_ID'])
      UI.user_error!("App #{ENV['APP_ID']} not found") unless app
      app.update(attributes: { contentRightsDeclaration: ENV['RIGHTS'] })
      UI.success("Content rights set to #{ENV['RIGHTS']}")
    end
    unless ENV['SKIP_PRIVACY'] == '1'
      upload_app_privacy_details_to_app_store(
        username: ENV['APPLE_ID'],
        app_identifier: ENV['APP_ID'],
        json_path: ENV['PRIVACY'],
        skip_json_file_saving: true,
        skip_publish: ENV['PUBLISH'] != '1'
      )
      UI.success(ENV['PUBLISH'] == '1' ? "App Privacy saved and published" : "App Privacy saved (not published yet)")
    end
  end
end
RUBY

echo "App Privacy answers:"; python3 -c 'import json,sys;[print("  "+c["category"]+": "+", ".join(c["purposes"])+" · "+", ".join(c["data_protections"])) for c in json.load(open(sys.argv[1]))]' "$PRIVACY"
[[ -n "$RIGHTS" ]] && echo "Content rights: $RIGHTS"
cd "$WORK"
FASTLANE_SKIP_UPDATE_CHECK=1 FASTLANE_HIDE_CHANGELOG=1 fastlane compliance
