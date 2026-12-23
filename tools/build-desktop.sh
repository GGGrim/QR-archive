#!/bin/sh
# Builds the desktop versions into desktop/build: sh tools/build-desktop.sh [launcher|tauri]
# launcher needs Go; the icon of the Windows program also needs windres (MinGW).
# tauri needs Rust and WebKitGTK; the Windows version also needs MinGW and the Rust target
# x86_64-pc-windows-gnu, and is skipped without them.
set -eu
cd "$(dirname "$0")/.."
root=$PWD
part=${1:-all}
case $part in all | launcher | tauri) ;; *) echo "usage: $0 [launcher|tauri]" >&2; exit 2 ;; esac
version=$(node -p "require('./package.json').version")
out=$root/desktop/build
name=QR-archive
sh tools/dropbox-ignore.sh
mkdir -p "$out"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

# pack FORMAT ARCHIVE FILE...: also adds the licence. Tar keeps the permission to execute.
pack() {
  format=$1 archive=$out/$2
  shift 2
  dir=$(mktemp -d "$stage/XXXXXX")
  cp "$@" LICENSE "$dir/"
  rm -f "$archive"
  if [ "$format" = zip ]; then
    (cd "$dir" && python3 -m zipfile -c "$archive" ./*)
  else
    tar -C "$dir" --owner=0 --group=0 --numeric-owner -czf "$archive" $(ls "$dir")
  fi
}

if [ "$part" != tauri ]; then
  npx tsc --noEmit
  npx vite build --outDir desktop/launcher/web --emptyOutDir --logLevel warn
  if command -v x86_64-w64-mingw32-windres >/dev/null; then
    echo '1 ICON "desktop/tauri/icons/icon.ico"' | x86_64-w64-mingw32-windres -O coff -o desktop/launcher/icon_windows_amd64.syso
  fi
  (
    cd desktop/launcher
    go vet ./...
    go test ./...
    export CGO_ENABLED=0 GOARCH=amd64
    GOOS=linux go build -trimpath -ldflags "-s -w -X main.version=$version" -o "$stage/qr-archive" .
    GOOS=windows go build -trimpath -ldflags "-s -w -H windowsgui -X main.version=$version" -o "$stage/$name.exe" .
  )
  pack tar "$name-$version-launcher-linux-x64.tar.gz" "$stage/qr-archive"
  pack zip "$name-$version-launcher-windows-x64.zip" "$stage/$name.exe"
fi

if [ "$part" != launcher ]; then
  target=desktop/tauri/target
  # Otherwise the programs contain the paths of this computer, including the user name.
  export RUSTFLAGS="--remap-path-prefix=$root=/src --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$HOME=/home"
  npx tauri build
  pack tar "$name-$version-tauri-linux-x64.tar.gz" $target/release/qr-archive
  cp $target/release/bundle/deb/*_"$version"_amd64.deb "$out/$name-$version-tauri-linux-x64.deb"
  windows=x86_64-pc-windows-gnu
  if [ -d "$(rustc --print target-libdir --target $windows)" ] && command -v x86_64-w64-mingw32-gcc >/dev/null; then
    npx tauri build --target $windows --no-bundle
    cp $target/$windows/release/qr-archive.exe "$stage/$name-tauri.exe"
    pack zip "$name-$version-tauri-windows-x64.zip" "$stage/$name-tauri.exe" $target/$windows/release/WebView2Loader.dll
  else
    echo "Skipped the Tauri version for Windows: Rust target $windows or MinGW is missing."
  fi
fi
ls -l "$out"
