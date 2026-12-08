"""Contract business logic and two-observer replay; not a network finality test."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import types
import unittest

source = Path(__file__).resolve().parents[1] / "contracts" / "quake_window.py"
fixture = json.loads((Path(__file__).parent / "fixtures" / "taiwan-2024-04-03.json").read_text())
simple = types.SimpleNamespace
namespace = types.ModuleType("genlayer")
namespace.Address = str
namespace.u256 = int
namespace.gl = simple(Contract=object, public=simple(view=lambda f: f, write=lambda f: f),
                      message=simple(sender_address="owner"), nondet=simple(web=simple(get=None)),
                      eq_principle=simple(strict_eq=lambda f: f()))
namespace.__dict__.update(vars(namespace.gl))
namespace.contract = simple(Contract=object)
class VMReturn:
    def __init__(self, calldata): self.calldata = calldata
namespace.vm = simple(Return=VMReturn, UserError=ValueError, run_nondet=None)
storage = types.ModuleType("genlayer.storage")
storage.TreeMap = dict
sys.modules["genlayer"], sys.modules["genlayer.storage"] = namespace, storage
spec = importlib.util.spec_from_file_location("contract_under_test", source)
contract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(contract)

class Windows(unittest.TestCase):
    def setUp(self):
        self.d = "2024-04-03"
        self.r = "taiwan"
        self.url, self.start = contract._window(self.r, self.d)
        self.docs = [copy.deepcopy(fixture), copy.deepcopy(fixture)]
        self.calls = 0
        namespace.gl.message.sender_address = "owner"
        namespace.gl.nondet.web.get = self.fetch
        namespace.vm.run_nondet = self.replay
        self.instance = contract.QuakeWindow()
        self.instance.reports, self.instance.counts = {}, {}
    def fetch(self, url):
        self.assertEqual(url, self.url)
        value = self.docs[self.calls % 2]
        self.calls += 1
        return simple(status=200, body=json.dumps(value).encode())
    def replay(self, leader_fn, validator_fn):
        leader = leader_fn()
        if not validator_fn(VMReturn(leader)):
            raise ValueError("No observer agreement")
        return leader
    def record(self, rev=0):
        self.instance.record(self.r, self.d, rev)
    def report(self, rev=1):
        return json.loads(self.instance.report(self.r, self.d, rev))
    def test_real_taiwan_snapshot(self):
        self.record()
        d = self.report()
        self.assertEqual((d["count"], d["m6_plus"], d["peak_milli"]), (20, 1, 6400))
        self.assertEqual(self.calls, 2)
    def test_order_and_fetch_time_do_not_affect_consensus(self):
        self.docs[1]["features"].reverse()
        self.docs[1]["metadata"]["generated"] += 1200
        self.record()
        self.assertEqual(self.report()["count"], 20)
    def test_changed_fact_cannot_be_committed_on_disagreement(self):
        self.docs[1]["features"][1]["properties"]["mag"] = 6.5
        with self.assertRaisesRegex(ValueError, "agreement"):
            self.record()
        self.assertEqual(self.instance.latest_revision(self.r, self.d), 0)
    def test_update_preserves_prior_revision(self):
        self.record()
        digest = self.report()["digest"]
        for d in self.docs:
            d["features"][1]["properties"]["mag"] = 6.5
        self.record(1)
        self.assertEqual(self.report()["digest"], digest)
        self.assertNotEqual(self.report(2)["digest"], digest)
        self.assertEqual(self.report(2)["peak_milli"], 6500)
    def test_unchanged_does_not_create_revision(self):
        self.record()
        with self.assertRaisesRegex(ValueError, "unchanged"):
            self.record(1)
        self.assertEqual(self.instance.latest_revision(self.r, self.d), 1)
    def test_stale_wallet_action_fails_before_network(self):
        self.record()
        with self.assertRaisesRegex(ValueError, "Revision changed"):
            self.record(0)
        self.assertEqual(self.calls, 2)
    def test_unauthorized_write_fails_before_network(self):
        namespace.gl.message.sender_address = "viewer"
        with self.assertRaisesRegex(ValueError, "operator"):
            self.record()
        self.assertEqual(self.calls, 0)
    def test_empty_catalog_is_not_an_error(self):
        for doc in self.docs:
            doc["features"] = []
            doc["metadata"]["count"] = 0
        self.record()
        self.assertEqual(self.report()["count"], 0)
    def test_overflow_fails_closed(self):
        self.docs[0]["features"] = self.docs[0]["features"] * 3
        with self.assertRaisesRegex(ValueError, "oversized"):
            self.record()
    def test_duplicate_catalog_event_rejected(self):
        self.docs[0]["features"][1]["id"] = self.docs[0]["features"][0]["id"]
        with self.assertRaisesRegex(ValueError, "duplicate"):
            self.record()
    def test_http_error_is_not_a_zero_report(self):
        namespace.gl.nondet.web.get = lambda _: simple(status=503, body=b"")
        with self.assertRaisesRegex(ValueError, "usable snapshot"):
            self.record()
        self.assertEqual(self.instance.latest_revision(self.r, self.d), 0)
    def test_out_of_day_event_rejected(self):
        self.docs[0]["features"][1]["properties"]["time"] = self.start + 86_400_000
        with self.assertRaisesRegex(ValueError, "outside"):
            self.record()
    def test_no_input_can_change_host(self):
        with self.assertRaises(ValueError):
            contract._window("taiwan&target=https://example.com", self.d)
        with self.assertRaises(ValueError):
            contract._window("taiwan", "2024-02-30")
    def test_source_count_mismatch_rejected(self):
        self.docs[0]["metadata"]["count"] = len(self.docs[0]["features"]) - 1
        with self.assertRaisesRegex(ValueError, "count mismatch"):
            self.record()

if __name__ == "__main__":
    unittest.main()
