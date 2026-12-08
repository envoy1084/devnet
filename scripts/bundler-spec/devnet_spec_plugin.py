"""
A pytest plugin for running eth-infinitism's bundler-spec-tests against devnet's dev bundler, written for devnet
(Apache-2.0). `node scripts/bin.ts bundler-spec run` loads it with `-p devnet_spec_plugin`.

- The suite installs solc from solc-bin.ethereum.org, which no longer resolves: the runner downloads solc into
  SOLCX_BINARY_PATH, and installing becomes a no-op.
- DEVNET_SPEC_EXPECTATIONS names a JSON file of known outcomes: {"skip": {id: reason}, "xfail": {id: reason}}, where an
  id is a test's node id or a prefix of it (a module, or a test without its parameters). An xfail is strict: a test
  that starts passing fails the run until its entry is removed.
- DEVNET_SPEC_RESULTS names a JSON file the plugin writes: every test's node id and outcome.
"""

import json
import os

import pytest
import solcx

solcx.install_solc = lambda *args, **kwargs: None


def _expectations():
    path = os.environ.get("DEVNET_SPEC_EXPECTATIONS")
    if not path:
        return {"skip": {}, "xfail": {}}
    with open(path, encoding="utf-8") as file:
        loaded = json.load(file)
    return {"skip": loaded.get("skip", {}), "xfail": loaded.get("xfail", {})}


def _match(entries, nodeid):
    for key, reason in entries.items():
        if nodeid == key or nodeid.startswith(key + "[") or nodeid.startswith(key + "::"):
            return reason
    return None


def pytest_collection_modifyitems(config, items):
    expectations = _expectations()
    for item in items:
        skip = _match(expectations["skip"], item.nodeid)
        if skip is not None:
            item.add_marker(pytest.mark.skip(reason=skip))
            continue
        xfail = _match(expectations["xfail"], item.nodeid)
        if xfail is not None:
            item.add_marker(pytest.mark.xfail(reason=xfail, strict=True))


_results = {}


def pytest_runtest_logreport(report):
    outcome = report.outcome
    if hasattr(report, "wasxfail"):
        outcome = "xfailed" if report.skipped else "xpassed"
    if report.when == "call" or (report.when == "setup" and report.outcome != "passed"):
        _results[report.nodeid] = outcome
    elif report.when == "teardown" and report.outcome == "failed":
        _results[report.nodeid] = "error"


def pytest_sessionfinish(session):
    path = os.environ.get("DEVNET_SPEC_RESULTS")
    if path:
        with open(path, "w", encoding="utf-8") as file:
            json.dump(_results, file, indent=1, sort_keys=True)
