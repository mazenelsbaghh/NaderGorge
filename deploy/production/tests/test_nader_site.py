from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "deploy/production/scripts"))
import manage_nader_site as site  # noqa: E402

HOST = "nader.massar-academy.net"


def read(path: str) -> str:
    return (ROOT / "deploy/production" / path).read_text(encoding="utf-8")


def test_site_is_separate_from_massar_but_uses_its_backend() -> None:
    compose = read("compose/compose.nader.yml")
    assert compose.count("name: massar_nader\n") == 1
    assert "INTERNAL_API_URL: http://backend:5245/api" in compose
    assert "image: ${NADER_IMAGE:?" in compose
    for blocked in ("db:", "postgres", "redis:"):
        assert blocked not in compose
    # A shared project would let a Massar release remove it as an orphan.
    assert "compose.nader" not in read("scripts/deploy_release.py")


def test_gateway_starts_without_the_site_and_streams_its_video() -> None:
    server = read("config/nginx/massar-node.conf.template").split(f"server_name {HOST};")[1].split("\nserver {")[0]
    assert "resolver 127.0.0.11" in server
    assert "proxy_pass http://nader-site" not in server
    hls = server.split("location ^~ /api/video/hls {")[1].split("}")[0]
    assert "proxy_buffering off;" in hls


def test_browser_calls_from_the_site_are_allowed() -> None:
    backend = read("compose/compose.app.yml").split("\n  backend:\n")[1].split("\n  worker:\n")[0]
    line = next(line for line in backend.splitlines() if "Cors__AllowedOrigins:" in line)
    assert line.split(": ", 1)[1].split(",") == [
        f"https://{prefix}massar-academy.net"
        for prefix in ("", "app.", "admin.", "teacher.", "staff.", "nader.")
    ]


def test_deploy_accepts_only_a_digest_from_the_private_registry(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(site, "published", lambda commit: commit)
    evidence = tmp_path / "image.json"
    evidence.write_text(json.dumps({"commit": "a" * 40, "image": "massar/frontend:latest"}))
    with pytest.raises(SystemExit, match="private registry"):
        site.deploy(None, SimpleNamespace(nodes=()), SimpleNamespace(evidence=evidence, yes=True))
