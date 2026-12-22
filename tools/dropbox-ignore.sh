#!/bin/sh
# Keeps generated Android folders out of Dropbox sync. Capacitor deletes and recreates some of them
# on every sync, which drops the attribute, so package.json runs this after "cap copy" and "cap update".
# Does nothing where setfattr is not available.
command -v setfattr >/dev/null 2>&1 || exit 0
cd "$(dirname "$0")/../android" 2>/dev/null || exit 0
for dir in .gradle .idea .kotlin build app/build app/src/main/assets/public capacitor-cordova-android-plugins; do
  mkdir -p "$dir" && setfattr -n user.com.dropbox.ignored -v 1 "$dir"
done
exit 0
