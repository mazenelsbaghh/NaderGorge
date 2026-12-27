#!/usr/bin/env python3
"""Build and run Nader George's own site beside Massar on the three nodes.

build    build its image on node-3 from a commit published to the shared source
ingress  let HAProxy accept its hostname, keeping every other live rule
deploy   run one image digest, node by node; a failed node returns to its previous image
status   show what each node runs

Rollback is a deploy of the previous build evidence.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
import uuid
from pathlib import Path

from clusterctl import load_inventory, operator_transport, target
from deploy_release import RolloutLock
from optimized_builder import FRONTEND_ARGS

ROOT = Path(__file__).resolve().parents[3]
COMPOSE = ROOT / "deploy/production/compose/compose.nader.yml"
HOST = "nader.massar-academy.net"
REGISTRY = "10.77.0.13:5443"
REPOSITORY = f"{REGISTRY}/massar/nader-site"
IMAGE = re.compile(re.escape(REPOSITORY) + r"@sha256:[0-9a-f]{64}")
COMMIT = re.compile(r"[0-9a-f]{40}")
HAPROXY = "/etc/haproxy/haproxy.cfg"

PREPARE_INGRESS = r'''
import hashlib,json,os,re,subprocess
from pathlib import Path
old=Path('/etc/haproxy/haproxy.cfg').read_text()
lines=[l for l in old.splitlines() if l.startswith('    acl approved_host hdr(host),lower,field(1,:) -m str ')]
if len(lines)!=1: raise SystemExit('Unexpected approved host rule; inspect before replacement')
new=old if HOST in lines[0].split() else old.replace(lines[0],lines[0]+' '+HOST)
sha=lambda text:hashlib.sha256(text.encode()).hexdigest()
paths={}
for name,content in (('next',new),('previous',old)):
    path=Path('/tmp/massar-nader-ingress-'+RUN+'.'+name)
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'w') as output:output.write(content)
    paths[name]=str(path)
if subprocess.run(['/usr/sbin/haproxy','-c','-f',paths['next']],capture_output=True,timeout=10).returncode:
    raise SystemExit('HAProxy candidate validation failed')
print(json.dumps({**paths,'old':sha(old),'new':sha(new),'changed':new!=old}))
'''


def git(*arguments: str) -> str:
    return subprocess.check_output(["git", *arguments], cwd=ROOT, text=True).strip()


def published(commit: str) -> str:
    """Only source that the shared production branch already holds may be built."""
    if not COMMIT.fullmatch(commit):
        raise SystemExit("--commit must be a full commit id")
    git("fetch", "--quiet", "origin", "codex/production")
    if subprocess.run(["git", "merge-base", "--is-ancestor", commit, "FETCH_HEAD"], cwd=ROOT).returncode:
        raise SystemExit("commit is not in the published production source")
    return commit


def build(transport, inventory, args) -> None:
    commit = published(args.commit)
    node = target(inventory, inventory.nodes[2])
    print(json.dumps({"action": "build", "node": node.node_id, "commit": commit, "repository": REPOSITORY}))
    if not args.yes:
        return
    run = uuid.uuid4().hex
    stage = f"/tmp/massar-nader-build-{run}"
    build_args = {**FRONTEND_ARGS, "NEXT_PUBLIC_APP_URL": f"https://{HOST}",
                  "NEXT_PUBLIC_RELEASE_ID": f"nader-{commit}"}
    flags = " ".join(f"--build-arg {key}={value}" for key, value in build_args.items())
    with tempfile.TemporaryDirectory() as directory:
        archive = Path(directory) / "source.tar.gz"
        with archive.open("wb") as output:
            subprocess.run(["git", "archive", "--format=tar.gz", commit, "frontend"], cwd=ROOT, stdout=output, check=True)
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        transport.copy(node, archive, f"{stage}.tar.gz", timeout_seconds=300)
    script = f"""
set -euo pipefail
trap 'rm -rf -- {stage} {stage}.tar.gz' EXIT
printf '%s  %s\\n' {digest} {stage}.tar.gz | sha256sum -c - >/dev/null
mkdir -m 0700 {stage}
tar -xzf {stage}.tar.gz -C {stage}
sudo -n /usr/bin/docker buildx build --load --platform linux/amd64 {flags} \\
  --tag {REPOSITORY}:{commit} {stage}/frontend >{stage}/build.log 2>&1 || {{ tail -n 60 {stage}/build.log >&2; exit 1; }}
sudo -n /usr/bin/docker push --quiet {REPOSITORY}:{commit} >/dev/null
sudo -n /usr/bin/docker image inspect {REPOSITORY}:{commit} --format '{{{{join .RepoDigests "\\n"}}}}' | grep '^{REPOSITORY}@'
"""
    image = transport.run(node, ["bash", "-lc", script], timeout_seconds=1500).stdout.strip()
    if not IMAGE.fullmatch(image):
        raise SystemExit("the registry did not return one image digest")
    args.evidence.parent.mkdir(parents=True, exist_ok=True)
    args.evidence.write_text(json.dumps({"commit": commit, "image": image}, indent=2) + "\n")
    print(args.evidence.read_text(), end="")


def ingress(transport, inventory, args) -> None:
    for node in reversed(inventory.nodes):
        remote = target(inventory, node)
        run = uuid.uuid4().hex
        try:
            plan = json.loads(transport.run(remote, ["python3", "-c", f"RUN={run!r}\nHOST={HOST!r}\n{PREPARE_INGRESS}"],
                                            timeout_seconds=40).stdout)
            print(json.dumps({"action": "ingress", "node": node.id, "changed": plan["changed"]}), flush=True)
            if not args.yes or not plan["changed"]:
                continue
            script = f"""
set -euo pipefail
test "$(sha256sum {HAPROXY} | cut -d' ' -f1)" = {plan['old']}
restore() {{ sudo -n /usr/bin/install -m 0644 -o root -g root {plan['previous']} {HAPROXY}; sudo -n /usr/bin/systemctl reload haproxy; exit 1; }}
sudo -n /usr/bin/install -m 0644 -o root -g root {plan['next']} {HAPROXY}
sudo -n /usr/bin/systemctl reload haproxy || restore
systemctl is-active --quiet haproxy || restore
curl -fsS --max-time 10 -H 'Host: massar-academy.net' http://127.0.0.1:8088/__node_ready >/dev/null || restore
"""
            transport.run(remote, ["bash", "-lc", script], timeout_seconds=60)
        finally:
            transport.run(remote, ["bash", "-lc", f"rm -f /tmp/massar-nader-ingress-{run}.next /tmp/massar-nader-ingress-{run}.previous"],
                          timeout_seconds=15)


def deploy(transport, inventory, args) -> None:
    evidence = json.loads(args.evidence.read_text())
    image, commit = evidence["image"], published(evidence["commit"])
    if not IMAGE.fullmatch(image):
        raise SystemExit("evidence does not name an image digest from the private registry")
    compose_digest = hashlib.sha256(COMPOSE.read_bytes()).hexdigest()
    for node in reversed(inventory.nodes):
        remote = target(inventory, node)
        print(json.dumps({"action": "deploy", "node": node.id, "image": image, "commit": commit}), flush=True)
        if not args.yes:
            continue
        stage = f"/tmp/massar-nader-{uuid.uuid4().hex}.yml"
        transport.copy(remote, COMPOSE, stage)
        script = f"""
set -euo pipefail
trap 'rm -f {stage}' EXIT
test "$(cat /etc/massar/cluster-id)" = massar-production
printf '%s  %s\\n' {compose_digest} {stage} | sha256sum -c - >/dev/null
root=/opt/massar-nader
next=$root/{commit}-{image[-12:]}
sudo -n /usr/bin/docker pull --quiet {image} >/dev/null
sudo -n /usr/bin/install -d -m 0755 $root $next
sudo -n /usr/bin/install -m 0644 {stage} $next/compose.yml
printf 'NADER_IMAGE=%s\\nNADER_SOURCE_COMMIT=%s\\n' {image} {commit} | sudo -n /usr/bin/tee $next/site.env >/dev/null
start() {{
  sudo -n /usr/bin/docker compose --env-file "$1/site.env" -f "$1/compose.yml" up -d --no-build --wait --wait-timeout 120 &&
  curl -fsS --max-time 15 -o /dev/null -H 'Host: {HOST}' http://{node.overlay_address}:8080/login
}}
previous=$(cat $root/current 2>/dev/null || true)
if ! start "$next"; then
  sudo -n /usr/bin/docker logs --tail 30 massar_nader-site-1 >&2 || true
  test -z "$previous" || start "$previous"
  exit 1
fi
printf '%s\\n' "$next" | sudo -n /usr/bin/tee $root/current >/dev/null
"""
        transport.run(remote, ["bash", "-lc", script], timeout_seconds=600)
        print(json.dumps({"node": node.id, "status": "healthy"}), flush=True)


def status(transport, inventory, _args) -> None:
    script = (
        "sudo -n /usr/bin/docker ps -a --filter name=^massar_nader-site-1$ "
        "--format '{{.Image}} {{.Status}}'; "
        f"curl -s -o /dev/null -w '%{{http_code}}\\n' --max-time 15 -H 'Host: {HOST}' http://127.0.0.1:8088/login"
    )
    for node in inventory.nodes:
        lines = transport.run(target(inventory, node), ["bash", "-lc", script], timeout_seconds=40).stdout.split("\n")
        print(json.dumps({"node": node.id, "container": lines[0] if len(lines) > 2 else None, "login": lines[-2]}))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", choices=("build", "ingress", "deploy", "status"))
    parser.add_argument("--commit", help="published source commit to build")
    parser.add_argument("--evidence", type=Path, help="build result: written by build, read by deploy")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--yes", action="store_true")
    args = parser.parse_args()
    if args.action != "status" and args.dry_run == args.yes:
        parser.error("choose exactly one of --dry-run or --yes")
    if args.action == "build" and not (args.commit and args.evidence):
        parser.error("build needs --commit and --evidence")
    if args.action == "deploy" and not args.evidence:
        parser.error("deploy needs --evidence")
    inventory = load_inventory(ROOT / "deploy/production/inventory/production.yml", require_operator_files=True)
    transport = operator_transport(inventory)
    lock = RolloutLock(transport, target(inventory, inventory.nodes[0]), str(uuid.uuid4()))
    if args.yes and args.action != "status":
        lock.acquire()
    try:
        {"build": build, "ingress": ingress, "deploy": deploy, "status": status}[args.action](transport, inventory, args)
    finally:
        lock.release()


if __name__ == "__main__":
    main()
