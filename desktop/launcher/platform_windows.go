package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func findBrowsers() []string {
	var found []string
	for _, browser := range []string{
		`Microsoft\Edge\Application\msedge.exe`,
		`Google\Chrome\Application\chrome.exe`,
		`BraveSoftware\Brave-Browser\Application\brave.exe`,
		`Vivaldi\Application\vivaldi.exe`,
		`Chromium\Application\chrome.exe`,
	} {
		for _, base := range []string{"ProgramFiles", "ProgramFiles(x86)", "LocalAppData"} {
			dir := os.Getenv(base)
			if dir == "" {
				continue
			}
			path := filepath.Join(dir, browser)
			if info, err := os.Stat(path); err == nil && !info.IsDir() {
				found = append(found, path)
			}
		}
	}
	return found
}

func dataDir() (string, error) {
	dir := os.Getenv("LocalAppData")
	if dir == "" {
		return "", errors.New("LocalAppData is not set")
	}
	return filepath.Join(dir, "QR-archive"), nil
}

func startDetached(path string, args ...string) error { return exec.Command(path, args...).Start() }

func openDefault(url string) error {
	return startDetached("rundll32.exe", "url.dll,FileProtocolHandler", url)
}

// showError opens a message box, because the program has no console.
func showError(text string) {
	message, err := syscall.UTF16PtrFromString(text)
	if err != nil {
		return
	}
	title, _ := syscall.UTF16PtrFromString("QR-archive")
	const iconError = 0x10
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(title)), iconError)
}
