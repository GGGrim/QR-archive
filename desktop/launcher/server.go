package main

import (
	"bytes"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"sync"
	"time"
)

const (
	pingPath   = "/launcher/ping"
	alivePath  = "/launcher/alive"
	scriptPath = "/launcher/alive.js"
	// Every page keeps this request open; it ends when the page is closed. The browser reconnects by itself.
	aliveScript = "new EventSource('" + alivePath + "');\n"
)

// Windows takes types from the registry, where other programs may have changed them.
var types = map[string]string{
	".css":   "text/css; charset=utf-8",
	".html":  "text/html; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".svg":   "image/svg+xml",
	".ttf":   "font/ttf",
	".wasm":  "application/wasm",
	".woff2": "font/woff2",
}

// newServer answers only requests addressed to host. Otherwise a website could reach the server through
// a DNS name that points to this computer. windows may be nil.
func newServer(web fs.FS, host string, windows *windows) http.Handler {
	files := http.FileServerFS(web)
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+pingPath, func(w http.ResponseWriter, _ *http.Request) {
		if windows != nil {
			windows.expect()
		}
		w.Header().Set("Content-Type", "text/plain")
		w.Write([]byte(identity()))
	})
	if windows != nil {
		mux.HandleFunc("GET "+alivePath, windows.serve)
		mux.HandleFunc("GET "+scriptPath, func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", types[".js"])
			w.Write([]byte(aliveScript))
		})
	}
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		page, err := fs.ReadFile(web, "index.html")
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if windows != nil {
			page = bytes.Replace(page, []byte("</head>"), []byte(`<script src="`+scriptPath+`"></script></head>`), 1)
		}
		w.Header().Set("Content-Type", types[".html"])
		w.Write(page)
	})
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		ext := path.Ext(r.URL.Path)
		if t := types[ext]; t != "" {
			w.Header().Set("Content-Type", t)
		} else if t := mime.TypeByExtension(ext); t != "" {
			w.Header().Set("Content-Type", t)
		}
		files.ServeHTTP(w, r)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.Error(w, "unknown host", http.StatusForbidden)
			return
		}
		// The address stays the same after an update, so nothing may come from the cache.
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	})
}

// windows counts the open pages and closes the channel once there have been none for a while.
type windows struct {
	mu     sync.Mutex
	open   int
	timer  *time.Timer
	start  time.Duration
	grace  time.Duration
	closed chan struct{}
}

func newWindows(start, grace time.Duration) *windows {
	w := &windows{start: start, grace: grace, closed: make(chan struct{})}
	w.timer = time.AfterFunc(start, w.expire)
	return w
}

func (w *windows) expire() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.open > 0 {
		return
	}
	select {
	case <-w.closed:
	default:
		close(w.closed)
	}
}

// expect waits for another window: a second start asks for the running program before it opens one.
func (w *windows) expect() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.open == 0 && w.timer.Stop() {
		w.timer.Reset(w.start)
	}
}

func (w *windows) change(by int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.open += by
	w.timer.Stop()
	if w.open == 0 {
		w.timer.Reset(w.grace)
	}
}

func (w *windows) serve(res http.ResponseWriter, req *http.Request) {
	res.Header().Set("Content-Type", "text/event-stream")
	res.WriteHeader(http.StatusOK)
	http.NewResponseController(res).Flush()
	w.change(1)
	defer w.change(-1)
	<-req.Context().Done()
}
