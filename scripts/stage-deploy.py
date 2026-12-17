#!/usr/bin/env python3
"""Restricted SSH command that releases only the frontend of LidRadar staging."""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path('/opt/lidradar')
FRONTEND = ROOT / 'Lidradar-front'
COMPOSE_DIR = ROOT / 'Lidradar/deploy/production'
CONFIG = COMPOSE_DIR / '.env'
MANAGED = ROOT / 'stage-web.compose.json'
LOGS = Path.home() / 'lidradar-releases'
PROJECT = 'lidradar-staging'
DOMAIN = 'stage.app-lid-radar.ru'
DOCKER = ('docker', '--host', 'unix:///var/run/docker.sock')
SHA = re.compile(r'[0-9a-f]{40}')
IMAGE_ID = re.compile(r'sha256:[0-9a-f]{64}')
WEB_IMAGE = re.compile(r'lidradar-web:([a-z0-9][a-z0-9._-]{0,127})')
NOOP_PATH = re.compile(r'tests/e2e/[^/]+\.spec\.ts|scripts/(?:stage-deploy\.py|tests/test_stage_deploy\.py)')
OCI = 'org.opencontainers.image.'


class DeployError(Exception):
    pass


def command(*args):
    result = subprocess.run(args, cwd=COMPOSE_DIR, text=True, capture_output=True, timeout=40)
    if result.returncode:
        raise DeployError(f'Command failed: {args[0]} (exit {result.returncode})')
    return result.stdout.strip()


def execute(*args, timeout):
    result = subprocess.run(args, cwd=COMPOSE_DIR, stdin=subprocess.DEVNULL, timeout=timeout)
    if result.returncode:
        raise DeployError(f'Command failed: {args[0]} (exit {result.returncode})')


def require(condition, message):
    if not condition:
        raise DeployError(message)


def parse_request(request):
    match = re.fullmatch(r'deploy-web ([0-9a-f]{40})', request)
    require(match, 'Only deploy-web <sha40> is accepted')
    return match.group(1)


def public_config(path):
    allowed = {'LIDRADAR_ENV', 'LIDRADAR_DOMAIN', 'COMPOSE_PROJECT_NAME', 'COMPOSE_FILE',
               'COMPOSE_PATH_SEPARATOR', 'LIDRADAR_VERSION'}
    values = {}
    for line in path.read_text().splitlines():
        key, sep, value = line.partition('=')
        if sep and key in allowed:
            values[key] = value.strip().strip('"' + "'")
    return values


def stage_config():
    config = public_config(CONFIG)
    require(config.get('LIDRADAR_ENV') == 'staging'
            and config.get('COMPOSE_PROJECT_NAME') == PROJECT
            and config.get('LIDRADAR_DOMAIN') == DOMAIN, 'Not the LidRadar staging environment')
    require(config.get('COMPOSE_PATH_SEPARATOR', ':') == ':', 'Unexpected Compose path separator')
    require(set(command(*DOCKER, 'ps', '--format', '{{.Label "com.docker.compose.project"}}').splitlines())
            == {PROJECT}, 'Unexpected running Compose project on the staging Docker daemon')
    return config


def require_origin_stage(sha):
    command('git', '-C', str(FRONTEND), 'fetch', '--quiet', '--no-tags', 'origin',
            'refs/heads/stage:refs/remotes/origin/stage')
    current = command('git', '-C', str(FRONTEND), 'rev-parse', 'origin/stage')
    require(current == sha, 'Superseded CI: requested SHA is not current origin/stage')


def snapshot():
    filters = ['--filter', f'label=com.docker.compose.project={PROJECT}']
    ids = command(*DOCKER, 'ps', '--quiet', '--no-trunc', *filters).splitlines()
    require(ids, 'No running staging services')
    fields = (
        '{{index .Config.Labels "com.docker.compose.service"}} {{.Id}} {{.Image}} {{.Config.Image}} '
        '{{with index .State "Health"}}{{.Status}}{{else}}none{{end}}'
    )
    services = {}
    for line in command(*DOCKER, 'inspect', '--format', fields, *ids).splitlines():
        service, container, image, tag, health = line.split()
        require(service not in services and IMAGE_ID.fullmatch(image) and health in {'healthy', 'none'},
                f'Unverified staging service: {service}')
        services[service] = dict(container=container, image=image, tag=tag, health=health)
    for service in ('api', 'web', 'edge', 'postgres', 'backup'):
        require(services.get(service, {}).get('health') == 'healthy', f'Stage {service} is not healthy')
    for service in ('worker', 'scheduler'):
        require(service in services, f'Stage {service} is not running')
    ready = json.loads(command(*DOCKER, 'exec', services['api']['container'], 'wget', '-T', '10', '-qO-',
                               'http://127.0.0.1:8080/health/ready'))
    revision = ready['build']['revision']
    migrations = ready['migrations']
    require(ready['status'] == 'ready' and SHA.fullmatch(revision) and not ready['build']['modified']
            and revision == image_label(services['api']['image'], 'revision')
            and migrations.get('applied') and migrations['applied'] == migrations.get('latest'),
            'Stage API readiness, revision or migration could not be verified')
    return dict(services=services, ready=dict(revision=revision, migration=migrations['applied']))


def image_label(image, field):
    return command(*DOCKER, 'image', 'inspect', '--format',
                   '{{index .Config.Labels "' + OCI + field + '"}}', image)


def web_revision(web):
    match = WEB_IMAGE.fullmatch(web['tag'])
    revision = image_label(web['image'], 'revision')
    require(match and SHA.fullmatch(revision) and image_label(web['image'], 'title') == 'lidradar-web'
            and image_label(web['image'], 'version') == match.group(1)
            and ('-w' not in match.group(1) or match.group(1).endswith(f'-w{revision[:8]}')),
            'Stage web image identity does not match its release metadata')
    return revision


def verify_non_web(before, after):
    def pinned(state):
        return {key: value for key, value in state['services'].items() if key != 'web'}

    require(before['ready'] == after['ready'] and pinned(before) == pinned(after),
            'Non-web services or API readiness changed during web release')


def compose_files(config):
    files = [(COMPOSE_DIR / item).resolve() for item in config.get('COMPOSE_FILE', 'compose.yaml').split(':')]
    require(len(files) == len(set(files)) and files[0] == COMPOSE_DIR / 'compose.yaml'
            and all(file.is_relative_to(ROOT) and file.is_file() for file in files),
            'Unexpected staging Compose file list')
    require(MANAGED not in files or files[-1] == MANAGED, 'Managed web Compose file must be last')
    return files


def compose_command(files):
    return (*DOCKER, 'compose', '--project-name', PROJECT, '--project-directory', str(COMPOSE_DIR),
            '--env-file', str(CONFIG), *(arg for path in files for arg in ('-f', str(path))))


def compose_model(compose):
    config = json.loads(command(*compose, 'config', '--format', 'json'))
    require(config.get('name') == PROJECT, 'Unexpected resolved Compose project')
    return config


def atomic_text(path, text):
    require(not path.is_symlink(), f'Refusing to replace symlink: {path.name}')
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix=f'.{path.name}-')
    try:
        if path.exists():
            os.fchmod(fd, stat.S_IMODE(path.stat().st_mode))
        with os.fdopen(fd, 'w') as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        Path(temp).unlink(missing_ok=True)


def write_web_image(image):
    require(WEB_IMAGE.fullmatch(image), 'Invalid managed web image')
    atomic_text(MANAGED, json.dumps({'services': {'web': {'image': image}}}, indent=2) + '\n')


def connect_managed_file(files, previous_image):
    original = CONFIG.read_text()
    if MANAGED in files:
        expected = {'services': {'web': {'image': previous_image}}}
        require(json.loads(MANAGED.read_text()) == expected, 'Managed Compose and running web differ')
        return files
    base = compose_model(compose_command(files))
    write_web_image(previous_image)
    managed_files = [*files, MANAGED]
    base['services']['web']['image'] = previous_image
    require(compose_model(compose_command(managed_files)) == base,
            'Managed Compose changes more than the web image')
    require(CONFIG.read_text() == original, 'Stage .env changed during planning')
    lines = original.splitlines(keepends=True)
    previous = next((i for i in reversed(range(len(lines))) if lines[i].startswith('COMPOSE_FILE=')), None)
    value = 'COMPOSE_FILE=' + ':'.join(map(str, managed_files)) + '\n'
    if previous is None:
        updated = original.rstrip('\n') + '\n' + value
    else:
        lines[previous] = value
        updated = ''.join(lines)
    atomic_text(CONFIG, updated)
    return managed_files


def preflight(before):
    root = command(*DOCKER, 'info', '--format', '{{.DockerRootDir}}')
    require(shutil.disk_usage(root).free >= 5 * 1024**3, 'Staging Docker has less than 5 GiB free')
    check_backup(before)


def check_backup(state):
    backup = json.loads(command(*DOCKER, 'exec', state['services']['backup']['container'],
                                'lidradar-backup', 'status', '--json'))
    require(backup.get('ok') is True and backup.get('ageSeconds') is not None
            and backup.get('consecutiveFailures', 0) < 2,
            'Staging off-host backup is unhealthy or has failed twice consecutively')


def image_exists(image):
    result = subprocess.run([*DOCKER, 'image', 'inspect', '--format', '{{.Id}}', image],
                            capture_output=True, timeout=20)
    return result.returncode == 0


def build_web(sha, api_revision):
    tag = f'{api_revision[:12]}-w{sha[:8]}'
    image = f'lidradar-web:{tag}'
    if not image_exists(image):
        with tempfile.TemporaryDirectory(prefix='lidradar-stage-web-') as source:
            archive_path = Path(source) / 'source.tar'
            with archive_path.open('wb') as archive:
                subprocess.run(['git', '-C', str(FRONTEND), 'archive', '--format=tar', sha],
                               stdout=archive, timeout=40, check=True)
            with tarfile.open(archive_path) as archive:
                archive.extractall(source, filter='data')
            archive_path.unlink()
            execute(*DOCKER, 'build', '--build-arg', 'APP_MODE=production',
                    '--label', OCI + 'title=lidradar-web', '--label', OCI + 'version=' + tag,
                    '--label', OCI + 'revision=' + sha, '-t', image, source, timeout=1200)
    require(image_label(image, 'revision') == sha and image_label(image, 'version') == tag
            and image_label(image, 'title') == 'lidradar-web', 'Unexpected stage web build labels')
    return image


def restart_web(compose):
    execute(*compose, 'up', '-d', '--no-deps', '--wait', '--wait-timeout', '90', 'web', timeout=120)


def smoke_stage():
    origin = f'https://{DOMAIN}'
    live = json.loads(command('curl', '--disable', '-fsS', '--max-time', '12', origin + '/health/live'))
    require(live.get('status') == 'ok', 'Stage public health failed')
    headers = command('curl', '--disable', '-sS', '-D', '-', '-o', '/dev/null', '--max-time', '12', origin + '/')
    require(re.search(r'^HTTP/\S+ 401\b', headers, re.M)
            and re.search(r'^www-authenticate: Basic\b', headers, re.M | re.I),
            'Stage Basic Auth is not intact')


def apply_web(compose, image, previous_image, before):
    baseline = compose_model(compose)
    require(baseline['services']['web']['image'] == previous_image, 'Current web Compose image changed')
    baseline['services']['web']['image'] = image
    next_image_id = command(*DOCKER, 'image', 'inspect', '--format', '{{.Id}}', image)
    require(IMAGE_ID.fullmatch(next_image_id), 'Built stage web image has no immutable ID')
    require(command(*DOCKER, 'image', 'inspect', '--format', '{{.Id}}', previous_image)
            == before['services']['web']['image'], 'Rollback image is not the running web image')
    started = False
    write_web_image(image)
    try:
        require(compose_model(compose) == baseline, 'Compose plan changes more than the web image')
        started = True
        restart_web(compose)
        after = snapshot()
        verify_non_web(before, after)
        require(after['services']['web']['tag'] == image and after['services']['web']['image'] == next_image_id,
                'New stage web image is not running')
        check_backup(after)
        smoke_stage()
        return after
    except Exception:
        write_web_image(previous_image)
        if started:
            print(f'Restoring the previous web image {previous_image}', flush=True)
            restart_web(compose)
            restored = snapshot()
            require(restored['services']['web']['image'] == before['services']['web']['image'],
                    'Previous stage web image could not be restored')
            verify_non_web(before, restored)
            smoke_stage()
        raise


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


def deploy(request):
    sha = parse_request(request)
    stage_config()
    lock = COMPOSE_DIR / '.release.lock'
    try:
        lock.mkdir()
    except FileExistsError as exc:
        raise DeployError('Another staging release holds the shared lock') from exc
    try:
        config = stage_config()
        require_origin_stage(sha)
        before = snapshot()
        web = before['services']['web']
        deployed = web_revision(web)
        command('git', '-C', str(FRONTEND), 'merge-base', '--is-ancestor', deployed, sha)
        files = compose_files(config)
        if MANAGED in files and runtime_equivalent(deployed, sha):
            require(compose_model(compose_command(files))['services']['web']['image'] == web['tag'],
                    'Managed Compose and running web differ')
            smoke_stage()
            print(f'Stage web runtime-equivalent: requested={sha}; running={deployed}.', flush=True)
            return 0

        preflight(before)
        print(f'Stage web release: {deployed} -> {sha}; API stays at {before["ready"]["revision"]}', flush=True)
        image = build_web(sha, before['ready']['revision'])
        require_origin_stage(sha)
        require(snapshot() == before, 'Stage services changed while the web image was building')
        require(stage_config() == config, 'Stage Compose configuration changed during build')
        compose = compose_command(connect_managed_file(files, web['tag']))
        after = apply_web(compose, image, web['tag'], before)
        print(json.dumps(dict(event='stage_web_deployed', frontend=sha, image=image,
                              backend=after['ready'], unchanged_non_web=sorted(
                                  name for name in after['services'] if name != 'web'))), flush=True)
        return 0
    finally:
        lock.rmdir()


def start_release(request):
    sha = parse_request(request)
    LOGS.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    fd, filename = tempfile.mkstemp(prefix=f'stage-web-{stamp}-{sha[:8]}-', suffix='.log', dir=LOGS)
    with os.fdopen(fd, 'w') as log:
        child = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), '--run', sha],
                                 stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                 start_new_session=True)
        status = child.wait()
    print(Path(filename).read_text(), end='', flush=True)
    print(f'Stage web release exit={status}; log={filename}', flush=True)
    return status


def main():
    try:
        if len(sys.argv) == 3 and sys.argv[1] == '--run':
            # This argv is created by the installed helper, never by SSH_ORIGINAL_COMMAND.
            require(sys.argv[2] == parse_request(os.environ.get('SSH_ORIGINAL_COMMAND', '')),
                    'Invalid internal release invocation')
            return deploy(f'deploy-web {sys.argv[2]}')
        require(len(sys.argv) == 1, 'No CLI arguments accepted')
        return start_release(os.environ.get('SSH_ORIGINAL_COMMAND', ''))
    except (DeployError, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        print(f'Stage deployment refused: {error}', file=sys.stderr, flush=True)
        return 2


if __name__ == '__main__':
    sys.exit(main())
