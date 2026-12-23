package main

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

var web = fstest.MapFS{
	"index.html":      {Data: []byte("<html><head></head><body></body></html>")},
	"assets/app.js":   {Data: []byte("1")},
	"assets/app.mjs":  {Data: []byte("1")},
	"assets/app.wasm": {Data: []byte("1")},
}

func start(t *testing.T, w *windows) *httptest.Server {
	t.Helper()
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	s := &httptest.Server{Listener: l, Config: &http.Server{Handler: newServer(web, l.Addr().String(), w)}}
	s.Start()
	t.Cleanup(s.Close)
	return s
}

func get(t *testing.T, url, host string) (*http.Response, string) {
	t.Helper()
	req, _ := http.NewRequest("GET", url, nil)
	if host != "" {
		req.Host = host
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	return res, string(body)
}

func TestTypesDoNotDependOnTheSystem(t *testing.T) {
	s := start(t, nil)
	for file, want := range map[string]string{"/": "text/html", "/assets/app.js": "text/javascript", "/assets/app.mjs": "text/javascript", "/assets/app.wasm": "application/wasm"} {
		res, _ := get(t, s.URL+file, "")
		if got := res.Header.Get("Content-Type"); res.StatusCode != 200 || !strings.HasPrefix(got, want) {
			t.Errorf("%s: %d %q, want %q", file, res.StatusCode, got, want)
		}
	}
}

func TestRejectsOtherHostNames(t *testing.T) {
	s := start(t, nil)
	if res, _ := get(t, s.URL+"/", "evil.example"); res.StatusCode != http.StatusForbidden {
		t.Errorf("status %d", res.StatusCode)
	}
}

func TestPageKeepsTheProgramRunning(t *testing.T) {
	w := newWindows(time.Minute, 200*time.Millisecond)
	s := start(t, w)
	if _, page := get(t, s.URL+"/", ""); !strings.Contains(page, scriptPath) {
		t.Fatal("page does not load " + scriptPath)
	}
	open := func() context.CancelFunc {
		ctx, cancel := context.WithCancel(context.Background())
		req, _ := http.NewRequestWithContext(ctx, "GET", s.URL+alivePath, nil)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { cancel(); res.Body.Close() })
		return cancel
	}
	ended := func(after time.Duration) bool {
		select {
		case <-w.closed:
			return true
		case <-time.After(after):
			return false
		}
	}
	closeFirst := open()
	if ended(500 * time.Millisecond) {
		t.Fatal("ended with an open page")
	}
	closeFirst() // A reload closes the page and opens it again.
	time.Sleep(50 * time.Millisecond)
	closeSecond := open()
	if ended(500 * time.Millisecond) {
		t.Fatal("ended after a reload")
	}
	closeSecond()
	if !ended(3 * time.Second) {
		t.Fatal("still running without a page")
	}
}

func TestFindsRunningProgram(t *testing.T) {
	s := start(t, nil)
	port := s.Listener.Addr().(*net.TCPAddr).Port
	l, url, err := listen(port, 1)
	if err != nil || l != nil || url != s.URL+"/" {
		t.Errorf("got %v %q %v", l, url, err)
	}
}

func TestSkipsPortOfAnotherProgram(t *testing.T) {
	other := httptest.NewServer(http.NotFoundHandler())
	defer other.Close()
	port := other.Listener.Addr().(*net.TCPAddr).Port
	l, _, err := listen(port, 10)
	if err != nil || l == nil {
		t.Fatal(l, err)
	}
	defer l.Close()
	if l.Addr().(*net.TCPAddr).Port == port {
		t.Error("took the port in use")
	}
}
