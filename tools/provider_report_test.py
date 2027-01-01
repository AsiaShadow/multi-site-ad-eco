"""Offline contract checks for the authorized daily adapter. No submissions."""
import io
import unittest
from pathlib import Path
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "examples"))
from provider_report import read_totals


class ProviderReport(unittest.TestCase):
    def parse(self, rows, header="date,orders"):
        with patch("builtins.open", return_value=io.StringIO(header+"\n"+rows)):
            return read_totals("example.csv")

    def test_zero_and_missing_days_remain_distinct(self):
        self.assertEqual(self.parse("2026-01-01,0\n2026-01-03,5"),
                         {"2026-01-01": 0, "2026-01-03": 5})

    def test_extra_column_rejected(self):
        with self.assertRaises(ValueError):
            self.parse("2026-01-01,1,example", "date,orders,buyer")

    def test_duplicate_days_are_idempotent(self):
        self.assertEqual(self.parse("2026-01-01,2\n2026-01-01,2"), {"2026-01-01": 2})
        with self.assertRaises(ValueError):
            self.parse("2026-01-01,2\n2026-01-01,3")

    def test_invalid_days_or_totals(self):
        for bad in ["2026-02-29,1", "2026-01-01,-1", "2026-01-01,1.5", "2026-01-01,10000001", "20260101,4"]:
            with self.subTest(row=bad), self.assertRaises(ValueError):
                self.parse(bad)

    def test_window_size(self):
        full = "\n".join(f"2026-01-{i:02d},1" for i in range(1, 32))
        self.assertEqual(len(self.parse(full)), 31)
        for bad in ("", full+"\n2026-02-01,0"):
            with self.assertRaises(ValueError):
                self.parse(bad)


if __name__ == "__main__":
    unittest.main(verbosity=2)
