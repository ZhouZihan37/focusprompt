#!/usr/bin/env python3
"""
Local static HTTP server for FocusPrompt Teleprompter.
Serving over http://localhost ensures persistent microphone & Web Speech API permissions.
"""
import argparse
import functools
import http.server
import os
import socket
import socketserver
import threading
import webbrowser


class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Prevent stale caching while developing / updating
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def log_message(self, format, *args):
        # Keep console tidy
        pass


def find_free_port(preferred: int) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    parser = argparse.ArgumentParser(description="Start FocusPrompt Teleprompter local server.")
    parser.add_argument("--port", type=int, default=8765, help="Preferred port (default: 8765)")
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open the browser")
    args = parser.parse_args()

    web_dir = os.path.dirname(os.path.abspath(__file__))
    port = find_free_port(args.port)
    url = f"http://localhost:{port}/"

    handler = functools.partial(QuietHandler, directory=web_dir)
    with ReusableTCPServer(("127.0.0.1", port), handler) as httpd:
        print(f"FocusPrompt Teleprompter running at: {url}")
        print("Press Ctrl+C to stop.")
        if not args.no_browser:
            threading.Timer(0.6, lambda: webbrowser.open(url)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer stopped.")


if __name__ == "__main__":
    main()
