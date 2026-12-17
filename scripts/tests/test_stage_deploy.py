from copy import deepcopy
import importlib.util
from io import BytesIO
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location(
    'stage_deploy', Path(__file__).resolve().parents[1] / 'stage-deploy.py',
)
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)

BACK = 'a' * 40
WEB = 'b' * 40
DEPLOYED = 'c' * 40
PILOT = 'd' * 40
REQUEST = f'deploy-web {WEB}'
VALID = {
    'LIDRADAR_ENV': 'staging',
    'COMPOSE_PROJECT_NAME': 'lidradar-staging',
    'LIDRADAR_DOMAIN': 'stage.app-lid-radar.ru',
    'LIDRADAR_VERSION': BACK[:12],
    'COMPOSE_FILE': 'compose.yaml:../staging/compose.staging.yaml',
}


def change(path, status='M', old='100644', new='100644'):
    return f':{old} {new} {"1" * 40} {"2" * 40} {status}\0{path}\0'


class RequestAndConfigTests(unittest.TestCase):
    def test_request_is_sha_only(self):
        self.assertEqual(deploy.parse_request(REQUEST), WEB)
        for request in (
            '', 'status', f'{REQUEST}; id', f'{REQUEST}\n', 'deploy-web stage',
            f'deploy-web {WEB[:8]}', f'{REQUEST} extra', f'deploy-web {WEB.upper()}',
        ):
            with self.subTest(request=request), self.assertRaises(deploy.DeployError):
                deploy.parse_request(request)

    def test_only_named_staging_stack_is_accepted(self):
        for key, bad in (
            ('LIDRADAR_ENV', 'production'), ('COMPOSE_PROJECT_NAME', 'lidradar'),
            ('LIDRADAR_DOMAIN', 'app-lid-radar.ru'),
        ):
            with self.subTest(key=key), patch.object(deploy, 'public_config') as config:
                config.return_value = {**VALID, key: bad}
                with self.assertRaises(deploy.DeployError):
                    deploy.stage_config()

    def test_foreign_running_project_is_refused(self):
        with patch.object(deploy, 'public_config', return_value=VALID), patch.object(
            deploy, 'command', return_value=deploy.PROJECT + '\nlidradar-production',
        ):
            with self.assertRaisesRegex(deploy.DeployError, 'Unexpected running Compose project'):
                deploy.stage_config()

    def test_last_config_value_wins_and_secrets_are_not_returned(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'config'
            path.write_text(
                'LIDRADAR_ENV=production\nLIDRADAR_ENV="staging"\n'
                "COMPOSE_FILE='compose.yaml:compose.stage.yaml'\n"
                'TOKEN=not-a-real-secret\n',
            )
            self.assertEqual(deploy.public_config(path), {
                'LIDRADAR_ENV': 'staging',
                'COMPOSE_FILE': 'compose.yaml:compose.stage.yaml',
            })

    def test_superseded_ci_cannot_deploy_old_stage_sha(self):
        with patch.object(deploy, 'command', side_effect=['', WEB]) as command:
            with self.assertRaises(deploy.DeployError):
                deploy.require_origin_stage(DEPLOYED)
        fetch, revision = (call.args for call in command.call_args_list)
        self.assertIn('fetch', fetch)
        self.assertIn('origin', fetch)
        self.assertIn('refs/heads/stage:refs/remotes/origin/stage', fetch)
        self.assertEqual(revision[-2:], ('rev-parse', 'origin/stage'))

    def test_detached_helper_propagates_child_failure(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(deploy, 'LOGS', Path(tmp)), \
                patch.object(deploy.subprocess, 'Popen') as start, patch('builtins.print'):
            start.return_value.wait.return_value = 2
            self.assertEqual(deploy.start_release(REQUEST), 2)
            start.assert_called_once()
            self.assertEqual(start.call_args.args[0][-2:], ['--run', WEB])
            self.assertTrue(start.call_args.kwargs['start_new_session'])
            self.assertEqual(start.call_args.kwargs['stdin'], subprocess.DEVNULL)


class RuntimeEquivalenceTests(unittest.TestCase):
    def test_compares_entire_tree_from_the_running_web_revision(self):
        diff = (
            change('tests/e2e/onboarding.spec.ts')
            + change('scripts/stage-deploy.py')
            + change('scripts/tests/test_stage_deploy.py')
        )
        with patch.object(deploy, 'command', return_value=diff) as command:
            self.assertTrue(deploy.runtime_equivalent(DEPLOYED, WEB))
        command.assert_called_once()
        args = command.call_args.args
        self.assertEqual(args[-3:], (DEPLOYED, WEB, '--'))
        self.assertIn('--find-renames', args)
        self.assertIn('--ignore-submodules=none', args)

    def test_rejects_renames_non_regular_files_and_other_paths(self):
        for diff in (
            change('tests/e2e/old.spec.ts', 'R100') + 'tests/e2e/new.spec.ts\0',
            change('tests/e2e/test.spec.ts', 'T', new='120000'),
            change('tests/e2e/test.spec.ts', 'A', old='000000', new='120000'),
            change('tests/e2e/test.spec.ts', 'D', old='160000', new='000000'),
            change('tests/e2e/fixtures/test.spec.ts'),
            change('tests/e2e/helper.ts'),
            change('tests/e2e/test.spec.ts') + change('.github/workflows/ci.yml'),
            change('src/App.vue'),
        ):
            with self.subTest(diff=diff), patch.object(deploy, 'command', return_value=diff):
                self.assertFalse(deploy.runtime_equivalent(DEPLOYED, WEB))

    def test_allows_unchanged_tree_and_regular_test_additions_or_deletions(self):
        for diff in (
            '', change('tests/e2e/add.spec.ts', 'A', old='000000'),
            change('tests/e2e/delete.spec.ts', 'D', new='000000'),
        ):
            with self.subTest(diff=diff), patch.object(deploy, 'command', return_value=diff):
                self.assertTrue(deploy.runtime_equivalent(DEPLOYED, WEB))


class BackendPreservationTests(unittest.TestCase):
    def setUp(self):
        self.before = {
            'services': {
                'web': {
                    'container': '1' * 64, 'image': 'sha256:' + '2' * 64,
                    'tag': f'lidradar-web:{DEPLOYED[:12]}', 'health': 'healthy',
                },
                'api': {
                    'container': '3' * 64, 'image': 'sha256:' + '4' * 64,
                    'tag': f'lidradar-api:{PILOT[:12]}', 'health': 'healthy',
                },
                'worker': {
                    'container': '5' * 64, 'image': 'sha256:' + '6' * 64,
                    'tag': f'lidradar-worker:{PILOT[:12]}', 'health': 'none',
                },
            },
            'ready': {'revision': PILOT, 'migration': '000040'},
        }
        self.after = deepcopy(self.before)
        self.after['services']['web'].update(
            container='7' * 64, image='sha256:' + '8' * 64, tag=f'lidradar-web:{WEB[:12]}',
        )

    def test_allows_web_change_with_unchanged_running_pilot(self):
        deploy.verify_non_web(self.before, self.after)

    def test_refuses_changed_non_web_container_identity_or_image(self):
        for service in ('api', 'worker'):
            for field in ('container', 'image'):
                with self.subTest(service=service, field=field):
                    drifted = deepcopy(self.after)
                    drifted['services'][service][field] = 'changed'
                    with self.assertRaises(deploy.DeployError):
                        deploy.verify_non_web(self.before, drifted)

    def test_refuses_removed_and_added_non_web_containers(self):
        removed = deepcopy(self.after)
        del removed['services']['worker']
        added = deepcopy(self.after)
        added['services']['new-service'] = deepcopy(added['services']['worker'])
        for state in (removed, added):
            with self.assertRaises(deploy.DeployError):
                deploy.verify_non_web(self.before, state)

    def test_refuses_changed_api_readiness(self):
        self.after['ready']['migration'] = '000041'
        with self.assertRaises(deploy.DeployError):
            deploy.verify_non_web(self.before, self.after)


class StageDeployTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        compose_dir = root / 'backend/deploy/production'
        compose_dir.mkdir(parents=True)
        self.base = compose_dir / 'compose.yaml'
        self.staging = compose_dir.parent / 'staging/compose.staging.yaml'
        self.staging.parent.mkdir()
        for path in (self.base, self.staging):
            path.write_text('services: {}\n')
        self.config = compose_dir / '.env'
        self.managed = root / 'stage-web.compose.json'
        self.frontend = root / 'frontend'
        self.lock = compose_dir / '.release.lock'
        self.enterContext(patch.multiple(
            deploy, ROOT=root, COMPOSE_DIR=compose_dir, CONFIG=self.config,
            MANAGED=self.managed, FRONTEND=self.frontend,
        ))
        # A previous manual override is running web outside the configured release.
        self.previous_image = f'lidradar-web:{BACK[:12]}-w{DEPLOYED[:8]}'
        self.target_image = f'lidradar-web:{PILOT[:12]}-w{WEB[:8]}'
        self.baseline_config = ''.join(f'{key}={value}\n' for key, value in VALID.items())
        self.baseline_config += 'UNRELATED_SETTING=unchanged\n'
        self.config.write_text(self.baseline_config)
        self.services = {}
        for index, service in enumerate(('web', 'api', 'edge', 'postgres', 'backup', 'worker', 'scheduler'), 1):
            self.services[service] = {
                'container': f'{index:064x}',
                'image': f'sha256:{index + 16:064x}',
                'tag': self.previous_image if service == 'web' else f'lidradar-{service}:{PILOT[:12]}',
                'health': 'none' if service in {'worker', 'scheduler'} else 'healthy',
            }
        self.original = deepcopy(self.services)
        self.previous_id = self.services['web']['image']
        self.target_id = 'sha256:' + 'f' * 64
        self.labels = {
            self.previous_id: self.web_labels(self.previous_image, DEPLOYED),
            self.services['api']['image']: {'revision': PILOT},
        }
        self.tags = {self.previous_image: self.previous_id}
        self.ready = {
            'status': 'ready', 'build': {'revision': PILOT, 'modified': False},
            'migrations': {'applied': '000040', 'latest': '000040'},
        }
        self.disk = self.enterContext(patch.object(deploy.shutil, 'disk_usage'))
        self.disk.return_value.free = 9 * 1024**3
        self.remote = WEB
        self.is_ancestor = True
        self.backup_ok = True
        self.backup_failures = 0
        self.live = ['ok']
        self.restart_images = []
        self.archived = []
        self.builds = []
        self.post_build = Mock()
        self.post_restart = Mock()
        self.added_compose_service = None
        self.enterContext(patch.object(deploy.subprocess, 'run', side_effect=self.run_command))
        self.output = self.enterContext(patch('builtins.print'))

    @staticmethod
    def web_labels(image, revision):
        return {'title': 'lidradar-web', 'version': image.split(':')[1], 'revision': revision}

    def run_command(self, args, **kwargs):
        args = tuple(args)
        if args[:len(deploy.DOCKER)] == deploy.DOCKER:
            code, output = self.docker(args[len(deploy.DOCKER):])
        elif args[0] == 'git':
            code, output = self.git(args[3:], kwargs)
        elif args[0] == 'curl':
            if args[-1].endswith('/health/live'):
                status = self.live.pop(0) if len(self.live) > 1 else self.live[0]
                code, output = 0, json.dumps({'status': status})
            else:
                self.assertEqual(args[-1], f'https://{deploy.DOMAIN}/')
                code, output = 0, 'HTTP/2 401\r\nwww-authenticate: Basic realm="Stage"\r\n'
        else:
            self.fail(f'Unexpected process: {args}')
        return subprocess.CompletedProcess(args, code, stdout=output)

    def git(self, args, kwargs):
        if args[0] == 'fetch':
            return 0, ''
        if args[0] == 'merge-base':
            self.assertEqual(args[1:], ('--is-ancestor', DEPLOYED, WEB))
            return (0 if self.is_ancestor else 1), ''
        if args == ('rev-parse', 'origin/stage'):
            return 0, self.remote
        if args[0] == 'diff':
            self.assertEqual(args[-3:], (DEPLOYED, WEB, '--'))
            return 0, ''
        if args[0] == 'archive':
            self.archived.append(args)
            with tarfile.open(fileobj=kwargs['stdout'], mode='w') as archive:
                source = b'FROM scratch\n'
                info = tarfile.TarInfo('Dockerfile')
                info.size = len(source)
                archive.addfile(info, BytesIO(source))
            return 0, ''
        self.fail(f'Unexpected Git command: {args}')

    def docker(self, args):
        if args[:2] == ('ps', '--format'):
            return 0, deploy.PROJECT
        if args[:3] == ('ps', '--quiet', '--no-trunc'):
            return 0, '\n'.join(svc['container'] for svc in self.services.values())
        if args[0] == 'inspect':
            return 0, '\n'.join(
                ' '.join((name, svc['container'], svc['image'], svc['tag'], svc['health']))
                for name, svc in self.services.items()
            )
        if args[:2] == ('image', 'inspect'):
            ref = self.tags.get(args[-1], args[-1])
            if ref not in self.labels:
                return 1, ''
            if args[-2] == '{{.Id}}':
                return 0, ref
            field = args[-2].split(deploy.OCI)[-1].split('"')[0]
            return 0, self.labels[ref][field]
        if args[0] == 'exec':
            if args[1] == self.services['api']['container']:
                self.assertEqual(args[-1], 'http://127.0.0.1:8080/health/ready')
                return 0, json.dumps(self.ready)
            self.assertEqual(args[1:], (
                self.services['backup']['container'], 'lidradar-backup', 'status', '--json',
            ))
            return 0, json.dumps({
                'ok': self.backup_ok, 'ageSeconds': 180, 'consecutiveFailures': self.backup_failures,
            })
        if args[0] == 'info':
            return 0, '/docker-root'
        if args[0] == 'build':
            self.builds.append(args)
            self.assertEqual(Path(args[-1]).joinpath('Dockerfile').read_text(), 'FROM scratch\n')
            self.assertFalse(Path(args[-1]).joinpath('source.tar').exists())
            self.assertEqual(args[args.index('-t') + 1], self.target_image)
            self.tags[self.target_image] = self.target_id
            self.labels[self.target_id] = self.web_labels(self.target_image, WEB)
            self.post_build()
            return 0, ''
        if args[0] == 'compose':
            return self.compose(args)
        self.fail(f'Unexpected Docker command: {args}')

    def compose(self, args):
        files = [args[i + 1] for i, arg in enumerate(args) if arg == '-f']
        services = {
            'web': {'image': f'lidradar-web:{BACK[:12]}'},
            'api': {'image': f'lidradar-api:{BACK[:12]}'},
        }
        if str(self.managed) in files:
            services.update(json.loads(self.managed.read_text())['services'])
            if self.added_compose_service:
                services['foreign'] = {'image': self.added_compose_service}
        if args[-3:] == ('config', '--format', 'json'):
            return 0, json.dumps({'name': deploy.PROJECT, 'services': services})
        self.assertEqual(args[args.index('up'):], (
            'up', '-d', '--no-deps', '--wait', '--wait-timeout', '90', 'web',
        ))
        self.assertEqual(files, [str(self.base), str(self.staging), str(self.managed)])
        image = services['web']['image']
        self.restart_images.append(image)
        self.services['web'].update(
            container=f'{100 + len(self.restart_images):064x}', image=self.tags[image], tag=image,
        )
        self.post_restart(image)
        return 0, ''

    def already_managed(self):
        deploy.write_web_image(self.previous_image)
        original = VALID['COMPOSE_FILE']
        self.config.write_text(self.baseline_config.replace(original, f'{original}:{self.managed}'))

    def assert_no_switch(self):
        self.assertEqual(self.restart_images, [])
        self.assertEqual(self.services, self.original)
        self.assertFalse(self.lock.exists())

    def test_first_runtime_equivalent_release_builds_and_connects_only_web(self):
        self.assertEqual(deploy.deploy(REQUEST), 0)
        self.assertEqual(self.archived, [('archive', '--format=tar', WEB)])
        self.assertEqual(len(self.builds), 1)
        self.assertIn(deploy.OCI + 'revision=' + WEB, self.builds[0])
        self.assertEqual(self.restart_images, [self.target_image])
        self.assertEqual(
            self.config.read_text(),
            self.baseline_config.replace(VALID['COMPOSE_FILE'], f'{self.base}:{self.staging}:{self.managed}'),
        )
        self.assertEqual(json.loads(self.managed.read_text()), {'services': {'web': {'image': self.target_image}}})
        self.assertEqual(self.services['web']['image'], self.target_id)
        self.assertEqual(
            {name: svc for name, svc in self.services.items() if name != 'web'},
            {name: svc for name, svc in self.original.items() if name != 'web'},
        )
        self.assertFalse(self.lock.exists())

    def test_runtime_equivalent_managed_web_skips_build_and_switch(self):
        self.already_managed()
        config = self.config.read_bytes()
        managed = self.managed.read_bytes()
        self.assertEqual(deploy.deploy(REQUEST), 0)
        self.assertEqual(self.config.read_bytes(), config)
        self.assertEqual(self.managed.read_bytes(), managed)
        self.assertEqual(self.archived, [])
        self.assertEqual(self.builds, [])
        self.disk.assert_not_called()
        self.assert_no_switch()
        self.assertIn('runtime-equivalent', self.output.call_args.args[0])

    def test_invalid_readiness_health_or_web_revision_blocks_managed_noop(self):
        self.already_managed()
        for service in ('web', 'api', 'worker'):
            with self.subTest(service=service), patch.dict(self.services[service], health='unhealthy'):
                with self.assertRaises(deploy.DeployError):
                    deploy.deploy(REQUEST)
        with patch.dict(self.ready['migrations'], latest='000041'):
            with self.assertRaisesRegex(deploy.DeployError, 'readiness'):
                deploy.deploy(REQUEST)
        with patch.dict(self.labels[self.previous_id], revision=WEB):
            with self.assertRaisesRegex(deploy.DeployError, 'web image identity'):
                deploy.deploy(REQUEST)
        self.assertEqual(self.builds, [])
        self.assert_no_switch()

    def test_shared_release_lock_is_respected(self):
        self.lock.mkdir()
        with self.assertRaisesRegex(deploy.DeployError, 'shared lock'):
            deploy.deploy(REQUEST)
        self.assertTrue(self.lock.is_dir())
        self.assertEqual(self.builds, [])
        self.assertEqual(self.restart_images, [])

    def test_unrelated_running_web_revision_cannot_be_replaced(self):
        self.is_ancestor = False
        with self.assertRaises(deploy.DeployError):
            deploy.deploy(REQUEST)
        self.assertEqual(self.builds, [])
        self.assert_no_switch()

    def test_disk_or_backup_preflight_failure_never_builds_or_switches(self):
        self.disk.return_value.free = 1
        with self.assertRaisesRegex(deploy.DeployError, 'free'):
            deploy.deploy(REQUEST)
        self.disk.return_value.free = 9 * 1024**3
        self.backup_ok = False
        with self.assertRaisesRegex(deploy.DeployError, 'backup'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.builds, [])
        self.assert_no_switch()

    def test_two_consecutive_backup_failures_block_release_even_with_a_fresh_copy(self):
        self.backup_failures = 2
        with self.assertRaisesRegex(deploy.DeployError, 'backup'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.builds, [])
        self.assert_no_switch()

    def test_new_stage_commit_during_build_refuses_switch(self):
        self.post_build.side_effect = lambda: setattr(self, 'remote', 'e' * 40)
        with self.assertRaisesRegex(deploy.DeployError, 'Superseded CI'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.archived, [('archive', '--format=tar', WEB)])
        self.assert_no_switch()
        self.assertFalse(self.managed.exists())

    def test_non_web_container_change_during_build_refuses_switch(self):
        self.post_build.side_effect = lambda: self.services['api'].update(container='a' * 64)
        with self.assertRaisesRegex(deploy.DeployError, 'changed while the web image was building'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.restart_images, [])
        self.assertEqual(self.config.read_text(), self.baseline_config)
        self.assertFalse(self.managed.exists())
        self.assertFalse(self.lock.exists())

    def test_refuses_to_connect_compose_plan_with_non_web_changes(self):
        self.added_compose_service = 'foreign:latest'
        with self.assertRaisesRegex(deploy.DeployError, 'changes more than the web image'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.config.read_text(), self.baseline_config)
        self.assert_no_switch()

    def test_smoke_failure_restores_verified_previous_web_image(self):
        self.live = ['error', 'ok']
        with self.assertRaisesRegex(deploy.DeployError, 'public health'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.restart_images, [self.target_image, self.previous_image])
        self.assertEqual(json.loads(self.managed.read_text()), {'services': {'web': {'image': self.previous_image}}})
        self.assertEqual(self.services['web']['image'], self.previous_id)
        self.assertEqual(
            {name: svc for name, svc in self.services.items() if name != 'web'},
            {name: svc for name, svc in self.original.items() if name != 'web'},
        )
        self.assertFalse(self.lock.exists())

    def test_non_web_drift_after_switch_is_reported_and_web_is_restored(self):
        changed_container = 'a' * 64

        def change_api(image):
            if image == self.target_image:
                self.services['api']['container'] = changed_container

        self.post_restart.side_effect = change_api
        with self.assertRaisesRegex(deploy.DeployError, 'Non-web services'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.restart_images, [self.target_image, self.previous_image])
        self.assertEqual(self.services['web']['image'], self.previous_id)
        self.assertEqual(self.services['api']['container'], changed_container)
        self.assertFalse(self.lock.exists())

    def test_requested_tag_on_wrong_running_image_is_rolled_back(self):
        def substitute_image(image):
            if image == self.target_image:
                self.services['web']['image'] = 'sha256:' + 'e' * 64

        self.post_restart.side_effect = substitute_image
        with self.assertRaisesRegex(deploy.DeployError, 'New stage web image is not running'):
            deploy.deploy(REQUEST)
        self.assertEqual(self.restart_images, [self.target_image, self.previous_image])
        self.assertEqual(self.services['web']['image'], self.previous_id)
        self.assertFalse(self.lock.exists())


if __name__ == '__main__':
    unittest.main()
