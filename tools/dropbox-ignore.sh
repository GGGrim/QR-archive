#!/bin/sh
# Keeps generated Android and desktop folders out of Dropbox sync. Capacitor deletes and recreates some of them
# on every sync, which drops the attribute, so package.json runs this after "cap copy" and "cap update".
# Does nothing where setfattr is not available.
command -v setfattr >/dev/null 2>&1 || exit 0
cd "$(dirname "$0")/.." || exit 0
for dir in android/.gradle android/.idea android/.kotlin android/build android/app/build android/app/src/main/assets/public \
  android/capacitor-cordova-android-plugins desktop/build desktop/launcher/web desktop/tauri/web desktop/tauri/target desktop/tauri/gen; do
  mkdir -p "$dir" && setfattr -n user.com.dropbox.ignored -v 1 "$dir"
done
exit 0
