"""Minimal independent publisher backend, Python 3.10+, no third-party packages."""
import http.client
import json
import os
import socket
import ssl
import sys
import uuid
from urllib.parse import urlsplit


class Publisher:
    def __init__(self):
        self.endpoint = urlsplit(os.environ["ECO_API"])
        self.site = os.environ["ECO_SITE"]
        self.slot = os.environ["ECO_SLOT"]
        self.environment = os.getenv("ECO_ENV", "sandbox")
        self.key = os.environ["ECO_KEY"]
        url = self.endpoint
        if (url.scheme != "https" or not url.hostname or url.username or url.password
                or url.query or url.fragment or url.path.rstrip("/") != "/ads/api"):
            raise ValueError("ECO_API must be an HTTPS origin followed by /ads/api")
        if self.environment not in ("live", "sandbox"):
            raise ValueError("Invalid environment")
        self.tls = ssl.create_default_context(cafile=os.getenv("ECO_CA_FILE"))

    def send(self, operation, **fields):
        address = self.endpoint
        connection = http.client.HTTPSConnection(address.hostname, address.port or 443,
                                                timeout=5, context=self.tls)
        body = dict(slot=self.slot, environment=self.environment, **fields)
        try:
            # The local test harness uses a private resolver only for ads.test.
            # Preserve normal certificate and hostname verification.
            if address.hostname == "ads.test" and os.getenv("ECO_TEST_LOOPBACK") == "1":
                raw = socket.create_connection(("127.0.0.1", address.port or 443), timeout=5)
                connection.sock = self.tls.wrap_socket(raw, server_hostname=address.hostname)
            connection.request("POST", "/ads/api/v3/" + operation, json.dumps(body),
                               {"Content-Type": "application/json", "X-Site": self.site,
                                "X-Key": self.key})
            response = connection.getresponse()
            trace = response.getheader("X-Trace-Id", "-")
            print(operation, response.status, trace, file=sys.stderr)
            if response.status == 204:
                return None
            if response.status != 200:
                raise RuntimeError(f"{operation} failed, HTTP {response.status}, trace {trace}")
            return json.loads(response.read(3_000_000))
        finally:
            connection.close()

    def request(self, category, request_id=None):
        return self.send("ad-requests", requestId=request_id or uuid.uuid4().hex,
                         context={"category": category})

    def event(self, token, kind, event_id=None):
        return self.send("ad-events", eventId=event_id or uuid.uuid4().hex,
                         eventToken=token, type=kind)


if __name__ == "__main__":
    client = Publisher()
    checked = client.send("check")
    result = {"slot": checked["slot"], "environment": client.environment}
    if client.environment == "sandbox":
        ad = client.request("audio")
        result["filled"] = bool(ad)
        if ad:
            result["receipt"] = client.event(ad["eventToken"], "DISPLAY")
    print(json.dumps(result))
