package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"tailscale.com/tsnet"
)

var authURLPattern = regexp.MustCompile(`https://login\.tailscale\.com/\S+`)

func defaultStateDir(hostname string) string {
	home := os.Getenv("BODO_HOME")
	if home == "" {
		userHome, err := os.UserHomeDir()
		if err != nil {
			userHome = "."
		}
		home = filepath.Join(userHome, ".bodo")
	}
	return filepath.Join(home, "tsnet", hostname)
}

func main() {
	hostname := flag.String("hostname", "bodo", "Tailscale MagicDNS hostname")
	stateDir := flag.String("dir", "", "tsnet state directory (default ~/.bodo/tsnet/<hostname>)")
	target := flag.String("target", "http://127.0.0.1:3333", "Local upstream URL to proxy")
	flag.Parse()

	cleanHost := strings.TrimSpace(*hostname)
	if cleanHost == "" {
		fmt.Fprintln(os.Stderr, "error: --hostname cannot be empty")
		os.Exit(1)
	}

	dir := strings.TrimSpace(*stateDir)
	if dir == "" {
		dir = defaultStateDir(cleanHost)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		fmt.Fprintf(os.Stderr, "error: failed to create state dir %s: %v\n", dir, err)
		os.Exit(1)
	}

	targetURL, err := url.Parse(*target)
	if err != nil || targetURL.Scheme == "" || targetURL.Host == "" {
		fmt.Fprintf(os.Stderr, "error: invalid --target URL %q\n", *target)
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	var lastAuthURL string
	srv := &tsnet.Server{
		Hostname: cleanHost,
		Dir:      dir,
		Logf:     func(string, ...any) {},
		UserLogf: func(format string, args ...any) {
			msg := fmt.Sprintf(format, args...)
			if match := authURLPattern.FindString(msg); match != "" {
				if match != lastAuthURL {
					lastAuthURL = match
					fmt.Printf("AUTH_URL %s\n", match)
				}
				return
			}
			if strings.Contains(msg, "error") || strings.Contains(msg, "Error") {
				fmt.Fprintf(os.Stderr, "%s\n", strings.TrimSpace(msg))
			}
		},
	}
	defer srv.Close()

	status, err := srv.Up(ctx)
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return
		}
		fmt.Fprintf(os.Stderr, "error: tsnet failed to come up: %v\n", err)
		os.Exit(1)
	}

	if status.Self == nil || status.Self.DNSName == "" {
		fmt.Fprintln(os.Stderr, "error: Tailscale MagicDNS is not enabled on this tailnet.")
		os.Exit(1)
	}
	if len(status.CertDomains) == 0 {
		fmt.Fprintln(os.Stderr, "error: Tailscale HTTPS certificates are not enabled on this tailnet (enable HTTPS in Tailscale Admin -> DNS).")
		os.Exit(1)
	}

	fqdn := strings.TrimSuffix(status.Self.DNSName, ".")

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.FlushInterval = -1 // flush SSE events immediately
	origDirector := proxy.Director
	proxy.Director = func(req *http.Request) {
		origHost := req.Host
		origDirector(req)
		req.Header.Set("X-Forwarded-Proto", "https")
		if origHost != "" {
			req.Header.Set("X-Forwarded-Host", origHost)
		}
	}
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		if errors.Is(err, context.Canceled) {
			return
		}
		http.Error(w, "Bodo upstream unavailable", http.StatusBadGateway)
	}

	tlsLn, err := srv.ListenTLS("tcp", ":443")
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: failed to listen on :443: %v\n", err)
		os.Exit(1)
	}
	defer tlsLn.Close()

	httpsSrv := &http.Server{
		Handler:           proxy,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// Best-effort HTTP -> HTTPS redirect so http://bodo lands on https://bodo.<tailnet>.ts.net
	var httpSrv *http.Server
	if httpLn, err := srv.Listen("tcp", ":80"); err == nil {
		httpSrv = &http.Server{
			ReadHeaderTimeout: 10 * time.Second,
			Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				dest := "https://" + fqdn + r.URL.RequestURI()
				http.Redirect(w, r, dest, http.StatusMovedPermanently)
			}),
		}
		go func() {
			_ = httpSrv.Serve(httpLn)
		}()
	}

	fmt.Printf("READY https://%s\n", fqdn)

	errCh := make(chan error, 1)
	go func() {
		errCh <- httpsSrv.Serve(tlsLn)
	}()

	select {
	case <-ctx.Done():
		shutCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = httpsSrv.Shutdown(shutCtx)
		if httpSrv != nil {
			_ = httpSrv.Shutdown(shutCtx)
		}
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			fmt.Fprintf(os.Stderr, "error: https server failed: %v\n", err)
			os.Exit(1)
		}
	}
}
