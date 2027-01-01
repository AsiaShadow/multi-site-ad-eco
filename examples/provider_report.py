"""Send normalized daily totals from a reviewed source, without sharing orders or buyer data."""
import argparse
import csv
import datetime
import http.client
import json
import os
import re
import ssl
from urllib.parse import urlsplit


def read_totals(path):
    rows = {}
    with open(path, encoding="utf-8-sig", newline="") as source:
        reader = csv.reader(source)
        if next(reader, None) != ["date", "orders"]:
            raise ValueError("Expected exactly two columns: date,orders")
        for line in reader:
            if len(line) != 2 or not re.fullmatch("[0-9]{1,8}", line[1]):
                raise ValueError("Expected date and non-negative order count")
            date, count = line[0], int(line[1])
            if datetime.date.fromisoformat(date).isoformat() != date or count > 10_000_000:
                raise ValueError("Invalid date or count")
            if date in rows and rows[date] != count:
                raise ValueError("Conflicting totals for one date")
            rows[date] = count
    if not 1 <= len(rows) <= 31:
        raise ValueError("Provide 1 to 31 reporting days")
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("csv")
    ap.add_argument("--campaign", type=int, required=True)
    ap.add_argument("--reference", required=True)
    ap.add_argument("--submit", action="store_true")
    args = ap.parse_args()
    if args.campaign < 1 or not re.fullmatch("[A-Za-z0-9_-]{4,72}", args.reference):
        ap.error("Invalid campaign or reference")
    rows = read_totals(args.csv)
    if not args.submit:
        print("Local validation only:", len(rows), "daily rows. Nothing sent.")
        return
    dest = urlsplit(os.environ["ECO_REPORT_ORIGIN"])
    if (dest.scheme != "https" or not dest.hostname or dest.username is not None
            or dest.path not in ("", "/") or dest.query or dest.fragment):
        ap.error("Set ECO_REPORT_ORIGIN to your trusted HTTPS origin only")
    key = os.environ["ECO_REPORT_KEY"]
    if not re.fullmatch("[a-f0-9]{64}", key):
        ap.error("Invalid report key")
    tls = ssl.create_default_context(cafile=os.environ.get("ECO_CA_FILE") or None)
    for day, orders in sorted(rows.items()):
        conn = http.client.HTTPSConnection(dest.hostname, dest.port, timeout=12, context=tls)
        try:
            data = {"campaign": args.campaign, "referenceNo": args.reference, "date": day, "orders": orders}
            conn.request("POST", "/ads/api/v3/provider-report", json.dumps(data),
                         {"X-Report-Key": key, "Content-Type": "application/json"})
            result = conn.getresponse()
            if result.status != 200:
                raise SystemExit(f"{day} rejected: HTTP {result.status}. Stopped without following redirects.")
            reply = json.loads(result.read(2048))
            if reply.get("accepted") is not True:
                raise SystemExit(f"{day} missing acknowledgement")
            print(day, "already received" if reply.get("repeat") else "accepted")
        finally:
            conn.close()


if __name__ == "__main__":
    main()
