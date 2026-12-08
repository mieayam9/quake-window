# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }
"""USGS earthquake window snapshots with reproducible GenLayer consensus."""
import hashlib
import json
import math
from datetime import date
import genlayer as gl
from genlayer import Address, u256
from genlayer.storage import TreeMap

REGIONS = {
    "taiwan": (21, 27, 119, 124),
    "japan": (30, 46, 128, 146),
    "indonesia": (-12, 6, 94, 142),
}
LIMIT = 50
CATALOG = "https://earthquake.usgs.gov/fdsnws/event/1/query"
EPOCH = date(1970, 1, 1)

def _dump(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"))

def _window(region, day):
    if region not in REGIONS or len(day) != 10:
        raise ValueError("Use a supported region and YYYY-MM-DD")
    d = date.fromisoformat(day)
    # Intentionally bounded to completed historical days for this edition.
    if str(d) != day or not date(2000, 1, 1) <= d <= date(2025, 12, 31):
        raise ValueError("Supported historical range: 2000 through 2025")
    low_lat, high_lat, low_lon, high_lon = REGIONS[region]
    url = (
        f"{CATALOG}?format=geojson&eventtype=earthquake"
        f"&starttime={day}T00:00:00.000Z&endtime={day}T23:59:59.999Z"
        f"&minlatitude={low_lat}&maxlatitude={high_lat}"
        f"&minlongitude={low_lon}&maxlongitude={high_lon}"
        f"&minmagnitude=5&orderby=time-asc&limit={LIMIT + 1}"
    )
    return url, (d - EPOCH).days * 86_400_000

def _normalize(payload, start_ms, bounds):
    if not isinstance(payload, dict) or payload.get("type") != "FeatureCollection":
        raise ValueError("Invalid catalog response")
    features = payload.get("features")
    if not isinstance(features, list) or len(features) > LIMIT:
        raise ValueError("Incomplete or oversized catalog window")
    if "count" in payload.get("metadata", {}) and payload["metadata"]["count"] != len(features):
        raise ValueError("Catalog count mismatch")
    rows, seen = [], set()
    low_lat, high_lat, low_lon, high_lon = bounds
    for feature in features:
        event_id = feature["id"]
        if (not isinstance(event_id, str) or not event_id or len(event_id) > 48
                or not all(c in "abcdefghijklmnopqrstuvwxyz0123456789_-" for c in event_id)
                or event_id in seen):
            raise ValueError("Invalid or duplicate event ID")
        p = feature["properties"]
        time, mag = p["time"], p["mag"]
        lon, lat, _depth = feature["geometry"]["coordinates"]
        if (feature.get("type") != "Feature" or feature["geometry"].get("type") != "Point"
                or p.get("type") != "earthquake" or type(time) is not int
                or not start_ms <= time < start_ms + 86_400_000
                or type(mag) not in (float, int) or not math.isfinite(mag)
                or not 5 <= mag <= 10
                or type(lat) not in (float, int) or type(lon) not in (float, int)
                or not low_lat <= lat <= high_lat or not low_lon <= lon <= high_lon):
            raise ValueError("Catalog event outside verification rules")
        seen.add(event_id)
        rows.append([event_id, time, int(round(mag * 1000))])
    # Ignore transport metadata and order. Preserve facts used for comparison.
    return sorted(rows, key=lambda row: (row[1], row[0]))

class QuakeWindow(gl.contract.Contract):
    owner: Address
    reports: TreeMap[str, str]
    counts: TreeMap[str, u256]

    def __init__(self):
        self.owner = gl.message.sender_address

    @gl.public.view
    def latest_revision(self, region: str, day: str) -> u256:
        _window(region, day)
        key = region + "/" + day
        return self.counts[key] if key in self.counts else u256(0)

    @gl.public.view
    def report(self, region: str, day: str, revision: u256) -> str:
        _window(region, day)
        key = f"{region}/{day}/{int(revision)}"
        return self.reports[key] if key in self.reports else ""

    @gl.public.write
    def record(self, region: str, day: str, expected_revision: u256) -> None:
        if gl.message.sender_address != self.owner:
            raise gl.vm.UserError("Only the desk operator may record")
        url, start = _window(region, day)
        bounds = REGIONS[region]
        key = region + "/" + day
        previous = int(self.counts[key]) if key in self.counts else 0
        if previous != int(expected_revision):
            raise gl.vm.UserError("Revision changed; refresh before recording")
        def observe():
            response = gl.nondet.web.get(url)
            if response.status != 200 or len(response.body) > 262_144:
                raise ValueError("Catalog did not return a usable snapshot")
            return _dump(_normalize(json.loads(response.body), start, bounds))
        def validator(proposal):
            return (isinstance(proposal, gl.vm.Return)
                    and type(proposal.calldata) is str
                    and proposal.calldata == observe())
        agreed = gl.vm.run_nondet(observe, validator)
        if not agreed:
            raise gl.vm.UserError("No agreed catalog snapshot")
        digest = hashlib.sha256(agreed.encode()).hexdigest()
        if previous and json.loads(self.reports[f"{key}/{previous}"])["digest"] == digest:
            raise gl.vm.UserError("Catalog unchanged; no new revision needed")
        rows = json.loads(agreed)
        rev = previous + 1
        self.reports[f"{key}/{rev}"] = _dump({
            "revision": rev, "region": region, "day": day,
            "count": len(rows), "m6_plus": sum(r[2] >= 6000 for r in rows),
            "peak_milli": max((r[2] for r in rows), default=0),
            "events": rows, "digest": digest, "source": url,
        })
        self.counts[key] = u256(rev)
