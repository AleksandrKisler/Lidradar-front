#!/usr/bin/env python3
"""Forced SSH command for frontend-only staging releases. Install outside Git checkout."""

from datetime import datetime, timezone
import os
from pathlib import Path
import re
import subprocess
import sys

BACKEND = Path('/opt/lidradar/Lidradar')
FRONTEND = Path('/opt/lidradar/Lidradar-front')
CONFIG = BACKEND / 'deploy/production/.env'
LOGS = Path.home() / 'lidradar-releases'
SHA = re.compile(r'[0-9a-f]{40}')
DOCKER_ID = re.compile(r'[0-9a-f]{64}')
NOOP_PATH = re.compile(
    r'tests/e2e/[^/]+\.spec\.ts|scripts/(?:stage-deploy\.py|tests/test_stage_deploy\.py)'
)
OCI = 'org.opencontainers.image.'
PROJECT = 'lidradar-staging'


class DeployError(Exception):
    pass


def command(*args):
    result = subprocess.run(args, text=True, capture_output=True, check=False)
    if result.returncode:
        raise DeployError(f'Command failed: {args[0]} (exit {result.returncode})')
    return result.stdout.strip()


def public_config(path):
    allowed = {'LIDRADAR_ENV', 'LIDRADAR_DOMAIN', 'COMPOSE_PROJECT_NAME', 'LIDRADAR_VERSION'}
    values = {}
    for line in path.read_text().splitlines():
        key, sep, value = line.partition('=')
        if sep and key in allowed:
            values[key] = value.strip().strip('"\'')
    return values


def running_revision(service, expected_version=None):
    # Inspect the stage service and the immutable image it actually runs.
    labels = {'com.docker.compose.project': PROJECT, 'com.docker.compose.service': service}
    filters = [f'--filter=label={key}={value}' for key, value in labels.items()]
    container = command('docker', 'ps', '--quiet', '--no-trunc', *filters)
    if not DOCKER_ID.fullmatch(container):
        raise DeployError(f'Expected exactly one running stage {service} container')
    state = command(
        'docker', 'container', 'inspect', '--format',
        '{{.State.Status}} {{.State.OOMKilled}} '
        '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} '
        '{{.Image}} {{.Config.Image}} '
        '{{index .Config.Labels "com.docker.compose.project"}} '
        '{{index .Config.Labels "com.docker.compose.service"}}',
        container,
    ).split()
    # The stock worker has no Docker healthcheck (only running-state evidence).
    allowed_health = {'healthy', 'none'} if service == 'worker' else {'healthy'}
    if (len(state) != 7 or state[:2] != ['running', 'false'] or state[2] not in allowed_health
            or state[-2:] != [PROJECT, service] or not state[3].startswith('sha256:')
            or not DOCKER_ID.fullmatch(state[3][7:])):
        raise DeployError(f'Stage {service} health or container identity is unverified')

    title = f'lidradar-{service}'
    image = command(
        'docker', 'image', 'inspect', '--format',
        ' '.join(f'{{{{index .Config.Labels "{OCI}{label}"}}}}'
                 for label in ('title', 'version', 'revision')),
        state[3],
    ).split()
    if len(image) != 3:
        raise DeployError(f'Stage {service} image labels are incomplete')
    image_title, version, revision = image
    if (image_title != title or state[4] != f'{title}:{version}' or not SHA.fullmatch(revision)
            or (expected_version is not None and version != expected_version)):
        raise DeployError(f'Stage {service} image does not match its release metadata')
    if service == 'web':
        if '-w' in version and not version.endswith(f'-w{revision[:8]}'):
            raise DeployError('Stage web revision does not match its release tag')
    elif not re.fullmatch(re.escape(revision[:12]) + r'(?:-w[0-9a-f]{8})?', version):
        raise DeployError(f'Stage {service} revision does not match its release tag')
    return revision


def require_backend(backend):
    for service in ('api', 'worker'):
        if running_revision(service) != backend:
            raise DeployError(f'Running stage {service} revision differs from backend HEAD; release refused')


def runtime_equivalent(deployed, target):
    # No pathspec: inspect the entire tree, including type, mode and rename information.
    diff = command('git', '-C', str(FRONTEND), 'diff', '--raw', '-z', '--no-abbrev',
                   '--no-ext-diff', '--ignore-submodules=none', '--find-renames', '-l0',
                   deployed, target, '--')
    records = iter(diff.split('\0'))
    regular = {'100644', '100755'}
    for header in records:
        if not header:
            return not list(records)
        path = next(records, '')
        fields = header.split()
        if len(fields) != 5 or not NOOP_PATH.fullmatch(path):
            return False
        old_mode, new_mode, _, _, status = fields
        if (old_mode.lstrip(':') not in (regular if status != 'A' else {'000000'})
                or new_mode not in (regular if status != 'D' else {'000000'})
                or status not in {'A', 'M', 'D'}):
            return False
    return False


def prepare(request):
    match = re.fullmatch(r'deploy-web ([0-9a-f]{40})', request)
    if not match:
        raise DeployError('Only deploy-web <sha40> is accepted')
    sha = match.group(1)
    config = public_config(CONFIG)
    if (config.get('LIDRADAR_ENV') != 'staging'
            or config.get('COMPOSE_PROJECT_NAME') != PROJECT
            or config.get('LIDRADAR_DOMAIN') != 'stage.app-lid-radar.ru'):
        raise DeployError('Not the LidRadar staging environment')
    for repo in (BACKEND, FRONTEND):
        if command('git', '-C', str(repo), 'status', '--untracked-files=all', '--porcelain'):
            raise DeployError('Release checkout has uncommitted changes')
    backend = command('git', '-C', str(BACKEND), 'rev-parse', 'HEAD')
    if not SHA.fullmatch(backend):
        raise DeployError('Invalid current backend revision')
    # A frontend push never advances the backend or its migrations.
    version = config.get('LIDRADAR_VERSION', '')
    if not re.fullmatch(re.escape(backend[:12]) + r'(?:-w[0-9a-f]{8})?', version):
        raise DeployError('Backend checkout does not match the deployed release tag')
    command('git', '-C', str(FRONTEND), 'fetch', '--quiet', 'origin')
    current_stage = command('git', '-C', str(FRONTEND), 'rev-parse', 'origin/stage')
    if current_stage != sha:
        raise DeployError('Superseded CI: requested SHA is not the current origin/stage')
    command('git', '-C', str(FRONTEND), 'merge-base', '--is-ancestor', 'HEAD', sha)
    deployed = running_revision('web', version)
    command('git', '-C', str(FRONTEND), 'merge-base', '--is-ancestor', deployed, sha)
    if runtime_equivalent(deployed, sha):
        for service in ('api', 'worker'):
            running_revision(service)
        print(f'Stage web runtime-equivalent: requested={sha}; running={deployed}. '
              'No rebuild or deployment; web UI revision is unchanged.', flush=True)
        return None

    require_backend(backend)
    tag = f'{backend[:12]}-w{sha[:8]}'
    common = [str(BACKEND / 'scripts/release.sh'), '--web-dir', str(FRONTEND),
              '--branch', 'stage', '--commit', backend, '--web-commit', sha,
              '--expect-tag', tag]
    return common


def deploy(request):
    args = prepare(request)
    if args is None:
        return 0
    LOGS.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    log_path = LOGS / f'stage-web-{stamp}-{args[-1]}.log'
    # O_EXCL prevents following existing paths; no credentials are passed to argv.
    fd = os.open(log_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as log:
        planned = subprocess.run(args + ['--dry-run'], stdin=subprocess.DEVNULL,
                                 stdout=log, stderr=subprocess.STDOUT, check=False)
        if planned.returncode:
            code = planned.returncode
        else:
            # Do not start a release if the running backend changed during planning.
            require_backend(args[args.index('--commit') + 1])
            # Keep the release alive if the SSH connection or Actions runner ends.
            child = subprocess.Popen(args + ['--yes'], stdin=subprocess.DEVNULL,
                                     stdout=log, stderr=subprocess.STDOUT,
                                     start_new_session=True)
            code = child.wait()
    print(log_path.read_text(), end='', flush=True)
    print(f'Stage release exit={code}; log={log_path}', flush=True)
    return code


def main():
    if len(sys.argv) != 1:
        print('No CLI arguments accepted', file=sys.stderr)
        return 2
    try:
        return deploy(os.environ.get('SSH_ORIGINAL_COMMAND', ''))
    except (DeployError, OSError) as error:
        print(f'Stage deployment refused: {error}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
