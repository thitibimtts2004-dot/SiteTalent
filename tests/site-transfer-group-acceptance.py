"""Route acceptance against an isolated, empty OPS memory-mode server. Uses fictional records only."""
from concurrent.futures import ThreadPoolExecutor
import os
from importlib import import_module

assert os.environ.get("SITETALENT_OPS_TEST_MODE") == "memory"
qa = import_module("site-operations-acceptance")
assert qa.BASE.startswith("http://127.0.0.1:")

admin = qa.session()
qa.login(admin, qa.ADMIN)
for ident in ("site-a", "site-b", "outside"):
    qa.identity(admin, "project-save", dict(id=ident, name="Synthetic " + ident, active="yes"), "/accounts")
a = qa.provision(admin, "site-a", "group-a@example.invalid")
b = qa.provision(admin, "site-b", "group-b@example.invalid")
outside = qa.provision(admin, "outside", "group-outside@example.invalid")
company = qa.add(a, "GROUP-001")
contractor = qa.add(a, "GROUP-001", kind="CONTRACTOR")
members = [
    dict(kind=w["kind"], workerId=w["id"], expectedRevision=w["revision"])
    for w in (company, contractor)
]
payload = dict(sourceProjectId="site-a", destinationProjectId="site-b", reason="Synthetic group job", workers=members)
qa.post(qa.session(), "transfer-group-create", payload, 401)
cross = a.post(qa.BASE + "/api/workforce/transfer-group-create", json=payload,
               headers={"Origin": "http://different.invalid"}, timeout=10)
assert cross.status_code == 403
qa.post(b, "transfer-group-create", payload, 403)
qa.post(a, "transfer-group-create", {**payload, "workers": [members[0], {**members[1], "expectedRevision": None}]}, 400)
qa.post(a, "transfer-group-create", {**payload, "workers": [members[0], members[0]]}, 400)
qa.post(a, "transfer-group-create", {**payload, "workers": [members[0], {**members[1], "expectedRevision": 2}]}, 409)
assert qa.get(a, "transfers", {"projectId": "site-a"}) == []

created = qa.post(a, "transfer-group-create", payload, 201)
tid = created["id"]
assert created["status"] == "PENDING_RECEIPT"
assert [(m["kind"], m["workerId"]) for m in created["members"]] == [(m["kind"], m["workerId"]) for m in members]
for kind in ["COMPANY", "CONTRACTOR"]:
    [source] = qa.workers(a, kind=kind)
    assert source["pendingTransferId"] == tid
    assert qa.workers(b, project="site-b", kind=kind) == []
assert [r["id"] for r in qa.get(a, "transfers", {"projectId": "site-a"})] == [tid]
assert [r["id"] for r in qa.get(b, "transfers", {"projectId": "site-b"})] == [tid]
assert qa.get(outside, "transfers", {"projectId": "outside"}) == []
qa.get(outside, "transfers", {"projectId": "site-b"}, 403)
qa.post(a, "transfer-decide", dict(transferId=tid, decision="ACCEPT"), 403)
qa.post(outside, "transfer-decide", dict(transferId=tid, decision="ACCEPT"), 404)

def accept(_i):
    client = qa.session()
    client.cookies.update(b.cookies)
    return client.post(qa.BASE + "/api/workforce/transfer-decide", json=dict(transferId=tid, decision="ACCEPT"),
                       headers={"Origin": qa.BASE}, timeout=10)

with ThreadPoolExecutor(max_workers=2) as pool:
    responses = list(pool.map(accept, range(2)))
assert sorted(r.status_code for r in responses) == [200, 409]
for w in (company, contractor):
    assert qa.workers(a, kind=w["kind"]) == []
    [dest] = qa.workers(b, project="site-b", kind=w["kind"])
    assert dest["id"] == w["id"] and dest["pendingTransferId"] is None and dest["assignmentGeneration"] == 1
    assert qa.audit(b, w, "TRANSFER_RECEIVE")[0]["details"]["transferId"] == tid
assert qa.get(b, "transfers", {"projectId": "site-b"})[0]["status"] == "ACCEPTED"

for action, client, expected in [("REJECT", b, "REJECTED"), ("CANCEL", a, "CANCELLED")]:
    w1, w2 = qa.add(a, "OTHER-" + action), qa.add(a, "OTHER-" + action + "-2")
    data = {**payload, "workers": [dict(kind=w["kind"], workerId=w["id"], expectedRevision=w["revision"]) for w in (w1, w2)]}
    group = qa.post(a, "transfer-group-create", data, 201)
    decision = dict(transferId=group["id"], decision=action)
    qa.post(client, "transfer-decide", decision, 400)
    applied = qa.post(client, "transfer-decide", {**decision, "reason": "Synthetic confirmation"})
    assert applied["status"] == expected
    at_source = {w["id"]: w for w in qa.workers(a)}
    assert all(at_source[w["id"]]["pendingTransferId"] is None for w in (w1, w2))
    assert len(qa.workers(b, project="site-b")) == 1
print("PASS transfer-group HTTP: mixed categories, permission and Origin, stale/duplicate, one order, atomic accept/retry/decline/cancel")
