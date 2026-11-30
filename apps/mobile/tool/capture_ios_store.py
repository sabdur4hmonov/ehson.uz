"""Capture native simulator screens requested by the Flutter integration test."""

import re
import struct
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


def main():
    device, output, ready_file, width, height = sys.argv[1:]
    destination = Path(output)
    expected_size = (int(width), int(height))

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            match = re.fullmatch(
                r"/(uz-Latn|ru)/(01-home|02-prayer|03-charity|04-zakat)", self.path
            )
            if not match:
                self.send_error(404)
                return
            locale, screen = match.groups()
            path = destination / locale / f"{screen}.png"
            path.parent.mkdir(parents=True, exist_ok=True)
            try:
                subprocess.run(
                    ["xcrun", "simctl", "io", device, "screenshot", str(path)],
                    check=True,
                    timeout=20,
                )
                with path.open("rb") as result:
                    header = result.read(24)
                if header[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack(">II", header[16:24]) != expected_size:
                    raise ValueError(f"{path} did not have dimensions {expected_size}")
            except (OSError, ValueError, subprocess.SubprocessError) as error:
                print(error, file=sys.stderr, flush=True)
                self.send_error(500)
                return
            self.send_response(204)
            self.end_headers()

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        Path(ready_file).write_text(str(server.server_port), encoding="ascii")
        server.serve_forever()


if __name__ == "__main__":
    main()
