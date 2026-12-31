import unittest
from unittest.mock import patch
import storm_alert as app
from verify import verify


class Tests(unittest.TestCase):
    def test_dedup(self):
        st = dict(t=100, direction=350, level="Very high")
        self.assertFalse(app.should_notify(st, 4000, "Very high", 10, False))
        self.assertTrue(app.should_notify(st, 4000, "Very high", 90, False))
        self.assertTrue(app.should_notify(st, 200, "Extreme", None, False))
        self.assertTrue(app.should_notify(st, 200, "Very high", None, True))

    def test_missing(self):
        self.assertIsNone(app.risk(None, None, None, None))

    def test_inhibition(self):
        self.assertLess(app.risk(0, 3000, -6, 100, 150), app.risk(0, 3000, -6, 100, 0))
        self.assertEqual(app.risk(99, 3000, -6, 100, 150), .92)

    def test_towns(self):
        self.assertEqual(len(set(t["slug"] for t in app.TOWNS)), len(app.TOWNS))

    @patch("storm_alert.urllib.request.urlopen", side_effect=TimeoutError)
    def test_failure(self, mock):
        self.assertFalse(app.ping("test", "test", "test", "https://example.com"))

    def test_history(self):
        row = dict(station="s", lead_hours=1, valid_hour="2026-01-01T00",
                   forecast_mm={"a": 2, "b": 0}, observed_mm=2)
        self.assertIsNone(verify([row])[0]["candidate_weight"])
        with self.assertRaises(ValueError):
            verify([row, row])
        rows = [dict(row, valid_hour=f"2026-{i//672+1:02}-{i//24%28+1:02}T{i%24:02}") for i in range(2400)]
        a, b = verify(rows)
        self.assertGreater(a["candidate_weight"], b["candidate_weight"])
        self.assertAlmostEqual(a["candidate_weight"] + b["candidate_weight"], 1)
