package main

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

// findBrowsers skips Snap and Flatpak: sandboxed browsers cannot use the separate profile.
func findBrowsers() []string {
	var found []string
	for _, name := range []string{
		"google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge-stable", "microsoft-edge",
		"brave", "brave-browser", "vivaldi-stable", "vivaldi",
	} {
		path, err := exec.LookPath(name)
		if err == nil && !isSandboxed(path) {
			found = append(found, path)
		}
	}
	return found
}

func isSandboxed(path string) bool {
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		return true
	}
	if strings.Contains(path, "/snap/") || strings.Contains(real, "/snap") || strings.Contains(path, "/flatpak/") {
		return true
	}
	// Ubuntu's chromium-browser is a script that starts the Snap.
	f, err := os.Open(real)
	if err != nil {
		return false
	}
	defer f.Close()
	head := make([]byte, 4096)
	n, _ := f.Read(head)
	return bytes.HasPrefix(head[:n], []byte("#!")) && bytes.Contains(head[:n], []byte("/snap/"))
}

func dataDir() (string, error) {
	if dir := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(dir) {
		return filepath.Join(dir, "qr-archive"), nil
	}
	home, err := os.UserHomeDir()
	return filepath.Join(home, ".local", "share", "qr-archive"), err
}

// startDetached keeps the browser running when the terminal is closed.
func startDetached(path string, args ...string) error {
	cmd := exec.Command(path, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	go cmd.Wait()
	return nil
}

func openDefault(url string) error { return startDetached("xdg-open", url) }

// showError also notifies the desktop, for a start without a terminal.
func showError(text string) {
	fmt.Fprintln(os.Stderr, text)
	exec.Command("notify-send", "QR-archive", text).Run()
}
