// QR-archive for the desktop: serves the embedded web app on this computer only and opens it in a
// browser window of its own. Ends by itself once the last window is closed.
package main

import (
	"embed"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// Copied from dist/ by tools/build-desktop.sh.
//
//go:embed all:web
var embedded embed.FS

// Set by the build script from package.json.
var version = "dev"

const (
	// The browser ties settings and camera permission to host and port, so the port should stay the same.
	// Below the ranges that Linux and Windows hand out to other programs.
	firstPort = 28717
	portCount = 10
	// Time for the browser to start, and for a page to come back after a reload.
	startTimeout = 2 * time.Minute
	closeTimeout = 10 * time.Second
)

// identity is what another QR-archive answers on pingPath.
func identity() string { return "QR-archive " + version }

// listen takes the first free port. If QR-archive is already running there, it returns only the address.
func listen(first, count int) (net.Listener, string, error) {
	var last error
	for port := first; port < first+count; port++ {
		addr := fmt.Sprintf("127.0.0.1:%d", port)
		l, err := net.Listen("tcp4", addr)
		if err == nil {
			return l, "http://" + addr + "/", nil
		}
		last = err
		if isRunning("http://" + addr) {
			return nil, "http://" + addr + "/", nil
		}
	}
	return nil, "", last
}

// isRunning is false for another version, so that an update never shows the old program.
func isRunning(url string) bool {
	client := http.Client{Timeout: time.Second}
	res, err := client.Get(url + pingPath)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 200))
	return err == nil && res.StatusCode == http.StatusOK && string(body) == identity()
}

func run() error {
	browser := flag.String("browser", "", "path of a Chromium-based browser to use")
	noBrowser := flag.Bool("no-browser", false, "only print the address and keep running until interrupted")
	showVersion := flag.Bool("version", false, "print the version")
	flag.Parse()
	if *showVersion {
		fmt.Println(identity())
		return nil
	}

	web, err := fs.Sub(embedded, "web")
	if err != nil {
		return err
	}
	listener, url, err := listen(firstPort, portCount)
	if err != nil {
		return fmt.Errorf("no free port: %w", err)
	}
	if *noBrowser {
		fmt.Println(url)
		if listener == nil {
			return nil
		}
		return http.Serve(listener, newServer(web, listener.Addr().String(), nil))
	}
	if listener == nil {
		return openWindow(*browser, url)
	}

	windows := newWindows(startTimeout, closeTimeout)
	failed := make(chan error, 1)
	go func() { failed <- http.Serve(listener, newServer(web, listener.Addr().String(), windows)) }()
	if err := openWindow(*browser, url); err != nil {
		return err
	}
	select {
	case err := <-failed:
		return err
	case <-windows.closed:
		return nil
	}
}

// openWindow prefers a window without address bar and falls back to a tab in the default browser.
func openWindow(browser, url string) error {
	candidates := findBrowsers()
	if browser != "" {
		candidates = []string{browser}
	}
	profile, err := profileDir()
	if err == nil {
		for _, path := range candidates {
			if startDetached(path, appArguments(profile, url)...) == nil {
				return nil
			}
		}
	}
	if browser != "" {
		return errors.Join(fmt.Errorf("cannot start %s", browser), err)
	}
	if err := openDefault(url); err != nil {
		return fmt.Errorf("no browser found, please open %s yourself: %w", url, err)
	}
	return nil
}

// appArguments uses a separate profile: extensions and sync of the normal browser stay out of it.
func appArguments(profile, url string) []string {
	return []string{
		"--app=" + url,
		"--user-data-dir=" + profile,
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-background-networking",
		"--disable-component-update",
		"--disable-sync",
	}
}

func profileDir() (string, error) {
	base, err := dataDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(base, "browser")
	return dir, os.MkdirAll(dir, 0o700)
}

func main() {
	if err := run(); err != nil {
		showError("QR-archive: " + err.Error())
		os.Exit(1)
	}
}
