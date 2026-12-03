#!/usr/bin/env python3
"""Push local working-tree file changes to GitHub via the Git Data API.

Reads the changed files from the local clone, builds a new tree on top of
the latest remote commit, creates a commit, and fast-forwards the default
branch ref. Uses the stored custom.github credential via authd surrogates;
the raw token is never printed or persisted.
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import (  # noqa: E402
    add_surrogate_to_request,
    read_json_response,
)

API = "https://api.github.com"
ALLOWED = ["api.github.com"]
CRED = "custom.github"
REPO = "bc878vu/Submeter"
WORKDIR = "/home/hatch/workspace/submeter-billing"
FILES = [
    "icons/icon-192.png",
    "icons/icon-512.png",
    "icons/icon-512-maskable.png",
]
# Optional override: space-separated repo-relative paths via PUSH_FILES env var,
# so future pushes don't require editing this list.
_ENV_FILES = os.environ.get("PUSH_FILES", "").split()
if _ENV_FILES:
    FILES = _ENV_FILES
# Optional: space-separated repo-relative paths to DELETE via DELETE_FILES env var.
# Deleted paths are sent with sha=null in the tree update.
_DELETE_FILES = os.environ.get("DELETE_FILES", "").split()
# Optional override for the commit message via COMMIT_MSG env var.
_ENV_MSG = os.environ.get("COMMIT_MSG", "")
COMMIT_MESSAGE = _ENV_MSG or "PWA: add app icons (192/512 + maskable)"


def api(method, path, payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method=method,
        headers={
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json",
        },
    )
    add_surrogate_to_request(req, CRED, allowed_hosts=ALLOWED)
    try:
        with urllib.request.urlopen(req) as resp:
            return read_json_response(resp)
    except urllib.error.HTTPError as exc:
        try:
            body = exc.read().decode("utf-8", errors="replace")
        except Exception:
            body = "<unreadable>"
        raise SystemExit(f"GitHub API {method} {path} -> HTTP {exc.code}: {body}")


def main():
    repo = api("GET", f"/repos/{REPO}")
    branch = repo["default_branch"]
    ref = api("GET", f"/repos/{REPO}/git/ref/heads/{branch}")
    base_sha = ref["object"]["sha"]
    base_tree = api("GET", f"/repos/{REPO}/git/commits/{base_sha}")["tree"]["sha"]

    tree_items = []
    for path in FILES:
        with open(f"{WORKDIR}/{path}", "rb") as fh:
            content = base64.b64encode(fh.read()).decode("ascii")
        blob = api(
            "POST",
            f"/repos/{REPO}/git/blobs",
            {"content": content, "encoding": "base64"},
        )
        tree_items.append(
            {"path": path, "mode": "100644", "type": "blob", "sha": blob["sha"]}
        )
    for path in _DELETE_FILES:
        tree_items.append(
            {"path": path, "mode": "100644", "type": "blob", "sha": None}
        )

    new_tree = api(
        "POST",
        f"/repos/{REPO}/git/trees",
        {"base_tree": base_tree, "tree": tree_items},
    )
    new_commit = api(
        "POST",
        f"/repos/{REPO}/git/commits",
        {
            "message": COMMIT_MESSAGE,
            "tree": new_tree["sha"],
            "parents": [base_sha],
        },
    )
    updated = api(
        "PATCH",
        f"/repos/{REPO}/git/refs/heads/{branch}",
        {"sha": new_commit["sha"]},
    )
    print(
        json.dumps(
            {
                "ok": True,
                "repo": REPO,
                "branch": branch,
                "old_commit": base_sha,
                "new_commit": new_commit["sha"],
                "ref": updated.get("ref"),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
