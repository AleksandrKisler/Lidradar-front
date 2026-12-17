import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch, Mock

spec = importlib.util.spec_from_file_location('stage_deploy', Path(__file__).resolve().parents[1] / 'stage-deploy.py')
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)
REAL_CONFIG = deploy.public_config
BACK = 'a' * 40
WEB = 'b' * 40
DEPLOYED = 'c' * 40
PILOT = 'd' * 40
CONTAINERS = {'web': '1' * 64, 'api': '2' * 64, 'worker': '3' * 64}
IMAGES = {service: 'sha256:' + ident for service, ident in CONTAINERS.items()}


def change(path, status='M', old='100644', new='100644'):
    return f':{old} {new} {"1" * 40} {"2" * 40} {status}\0{path}\0'

VALID = {'LIDRADAR_ENV': 'staging', 'COMPOSE_PROJECT_NAME': 'lidradar-staging',
         'LIDRADAR_DOMAIN': 'stage.app-lid-radar.ru', 'LIDRADAR_VERSION': BACK[:12]}


class StageDeployTests(unittest.TestCase):
    def setUp(self):
        self.cfg = patch.object(deploy, 'public_config', return_value=dict(VALID)).start()
        self.diff = change('src/App.vue')
        self.revisions = {'web': DEPLOYED, 'api': BACK, 'worker': BACK}
        self.health = {'web': 'healthy', 'api': 'healthy', 'worker': 'none'}
        self.cmd = patch.object(deploy, 'command', side_effect=self.command).start()
        self.addCleanup(patch.stopall)

    def command(self, *args):
        if args[-1] == '--porcelain':
            return ''
        if args[-2:] == ('rev-parse', 'HEAD'):
            return BACK
        if args[-2:] == ('rev-parse', 'origin/stage'):
            return WEB
        if 'diff' in args:
            return self.diff
        if args[:2] == ('docker', 'ps'):
            return CONTAINERS[args[-1].split('=')[-1]]
        if args[:3] == ('docker', 'container', 'inspect'):
            service = next(name for name, ident in CONTAINERS.items() if ident == args[-1])
            return (f'running false {self.health[service]} {IMAGES[service]} '
                    f'lidradar-{service}:{self.version(service)} lidradar-staging {service}')
        if args[:3] == ('docker', 'image', 'inspect'):
            service = next(name for name, ident in IMAGES.items() if ident == args[-1])
            return f'lidradar-{service} {self.version(service)} {self.revisions[service]}'
        return ''

    def version(self, service):
        if service == 'web':
            return self.cfg.return_value['LIDRADAR_VERSION']
        return self.revisions[service][:12]

    def test_request_is_sha_only_no_shell_or_extra_arguments(self):
        for request in ('', 'status', f'deploy-web {WEB}; id', f'deploy-web {WEB}\n',
                        'deploy-web stage', 'deploy-web ' + 'b' * 8, f'deploy-web {WEB} extra'):
            with self.subTest(request=request), self.assertRaises(deploy.DeployError):
                deploy.prepare(request)
        self.cmd.assert_not_called()
        self.cfg.assert_not_called()

    def test_only_named_staging_stack_is_accepted(self):
        for key, bad in [('LIDRADAR_ENV', 'production'), ('COMPOSE_PROJECT_NAME', 'lidradar'),
                         ('LIDRADAR_DOMAIN', 'app-lid-radar.ru')]:
            with self.subTest(key=key):
                self.cfg.return_value = {**VALID, key: bad}
                with self.assertRaises(deploy.DeployError):
                    deploy.prepare(f'deploy-web {WEB}')
        self.cmd.assert_not_called()

    def test_dirty_checkout_denied_before_fetch(self):
        self.cmd.side_effect = lambda *args: ' M source.ts' if args[-1] == '--porcelain' else ''
        with self.assertRaises(deploy.DeployError):
            deploy.prepare(f'deploy-web {WEB}')
        self.assertEqual(self.cmd.call_count, 1)

    def test_backend_is_pinned_and_must_match_running_tag(self):
        self.cfg.return_value = {**VALID, 'LIDRADAR_VERSION': 'c' * 12}
        with self.assertRaises(deploy.DeployError):
            deploy.prepare(f'deploy-web {WEB}')
        self.assertFalse(any('fetch' in call.args for call in self.cmd.call_args_list))

    def test_superseded_successful_ci_cannot_deploy_old_stage_sha(self):
        with self.assertRaises(deploy.DeployError):
            deploy.prepare('deploy-web ' + 'c' * 40)

    def test_non_fast_forward_denied(self):
        def fake(*args):
            if 'merge-base' in args:
                raise deploy.DeployError('not an ancestor')
            return self.command(*args)
        self.cmd.side_effect = fake
        with self.assertRaises(deploy.DeployError):
            deploy.prepare(f'deploy-web {WEB}')

    def test_exact_backend_and_frontend_commit_and_tag_are_released(self):
        self.cfg.return_value = {**VALID, 'LIDRADAR_VERSION': BACK[:12] + '-w' + 'c' * 8}
        args = deploy.prepare(f'deploy-web {WEB}')
        self.assertEqual(args[args.index('--branch') + 1], 'stage')
        self.assertEqual(args[args.index('--commit') + 1], BACK)
        self.assertEqual(args[args.index('--web-commit') + 1], WEB)
        self.assertEqual(args[args.index('--expect-tag') + 1], BACK[:12] + '-w' + WEB[:8])
        self.assertNotIn('--allow-dirty', args)

    def test_runtime_changes_cannot_replace_the_running_pilot(self):
        for service in ('api', 'worker'):
            with self.subTest(service=service), patch.object(deploy.subprocess, 'run') as release:
                self.revisions = {'web': DEPLOYED, 'api': BACK, 'worker': BACK, service: PILOT}
                with self.assertRaisesRegex(deploy.DeployError, f'stage {service} revision differs'):
                    deploy.deploy(f'deploy-web {WEB}')
                release.assert_not_called()

    def test_runtime_equivalent_compares_entire_tree_from_running_web_and_skips_release(self):
        self.diff = (change('tests/e2e/onboarding.spec.ts') + change('scripts/stage-deploy.py')
                     + change('scripts/tests/test_stage_deploy.py'))
        self.revisions.update(api=PILOT, worker=PILOT)
        with patch.object(deploy.subprocess, 'run') as plan, \
             patch.object(deploy.subprocess, 'Popen') as release, patch('builtins.print') as output:
            self.assertEqual(deploy.deploy(f'deploy-web {WEB}'), 0)
            plan.assert_not_called()
            release.assert_not_called()
        message = output.call_args.args[0]
        self.assertIn('runtime-equivalent', message)
        self.assertIn(f'requested={WEB}; running={DEPLOYED}', message)
        self.assertIn('No rebuild or deployment', message)
        diff_args, = (call.args for call in self.cmd.call_args_list if 'diff' in call.args)
        self.assertEqual(diff_args[-3:], (DEPLOYED, WEB, '--'))
        self.assertIn('--find-renames', diff_args)
        self.assertIn('--ignore-submodules=none', diff_args)

    def test_noop_rejects_renames_non_regular_files_and_all_other_paths(self):
        for diff in (
            change('tests/e2e/old.spec.ts', 'R100') + 'tests/e2e/new.spec.ts\0',
            change('tests/e2e/test.spec.ts', 'T', new='120000'),
            change('tests/e2e/test.spec.ts', 'A', old='000000', new='120000'),
            change('tests/e2e/test.spec.ts', 'D', old='160000', new='000000'),
            change('tests/e2e/fixtures/test.spec.ts'),
            change('tests/e2e/helper.ts'),
            change('tests/e2e/test.spec.ts') + change('.github/workflows/ci.yml'),
        ):
            with self.subTest(diff=diff):
                self.diff = diff
                self.revisions.update(api=PILOT, worker=PILOT)
                with self.assertRaisesRegex(deploy.DeployError, 'stage api revision differs'):
                    deploy.prepare(f'deploy-web {WEB}')

    def test_noop_allows_unchanged_tree_and_regular_test_additions_or_deletions(self):
        for diff in ('', change('tests/e2e/add.spec.ts', 'A', old='000000'),
                     change('tests/e2e/delete.spec.ts', 'D', new='000000')):
            with self.subTest(diff=diff), patch('builtins.print'):
                self.diff = diff
                self.assertIsNone(deploy.prepare(f'deploy-web {WEB}'))

    def test_noop_requires_verified_health_and_a_web_sha(self):
        self.diff = ''
        for service in ('web', 'api', 'worker'):
            with self.subTest(service=service), patch('builtins.print') as output:
                old = self.health[service]
                self.health[service] = 'unhealthy'
                with self.assertRaisesRegex(deploy.DeployError, f'Stage {service} health'):
                    deploy.prepare(f'deploy-web {WEB}')
                self.health[service] = old
                output.assert_not_called()
        self.revisions['web'] = 'unknown'
        with self.assertRaisesRegex(deploy.DeployError, 'web image does not match'):
            deploy.prepare(f'deploy-web {WEB}')

    def test_noop_rejects_mismatch_between_running_web_image_and_version(self):
        self.diff = ''
        self.cfg.return_value = {**VALID, 'LIDRADAR_VERSION': BACK[:12] + '-w' + WEB[:8]}
        with self.assertRaisesRegex(deploy.DeployError, 'web revision does not match'):
            deploy.prepare(f'deploy-web {WEB}')

    def test_noop_rejects_diff_from_unrelated_running_revision(self):
        self.diff = ''
        def fake(*args):
            if args[-3:] == ('--is-ancestor', DEPLOYED, WEB):
                raise deploy.DeployError('running web is not an ancestor')
            return self.command(*args)
        self.cmd.side_effect = fake
        with self.assertRaisesRegex(deploy.DeployError, 'running web is not an ancestor'):
            deploy.prepare(f'deploy-web {WEB}')

    def test_backend_is_rechecked_after_plan_before_starting_release(self):
        def successful_plan(*args, **kwargs):
            self.revisions.update(api=PILOT, worker=PILOT)
            return Mock(returncode=0)
        with tempfile.TemporaryDirectory() as tmp, patch.object(deploy, 'LOGS', Path(tmp)), \
             patch.object(deploy.subprocess, 'run', side_effect=successful_plan) as plan, \
             patch.object(deploy.subprocess, 'Popen') as start:
            with self.assertRaisesRegex(deploy.DeployError, 'stage api revision differs'):
                deploy.deploy(f'deploy-web {WEB}')
            self.assertIn('--dry-run', plan.call_args.args[0])
            start.assert_not_called()

    def test_last_config_value_wins_and_secrets_are_not_returned(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'config'
            p.write_text('LIDRADAR_ENV=production\nLIDRADAR_ENV="staging"\nTOKEN=not-a-real-secret\n')
            self.assertEqual(REAL_CONFIG(p), {'LIDRADAR_ENV': 'staging'})

    def test_failed_plan_never_starts_release(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(deploy, 'LOGS', Path(tmp)), \
             patch.object(deploy.subprocess, 'run', return_value=Mock(returncode=2)), \
             patch.object(deploy.subprocess, 'Popen') as start, patch('builtins.print'):
            self.assertEqual(deploy.deploy(f'deploy-web {WEB}'), 2)
            start.assert_not_called()

    def test_remote_release_survives_disconnect_and_propagates_smoke_failure(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(deploy, 'LOGS', Path(tmp)), \
             patch.object(deploy.subprocess, 'run', return_value=Mock(returncode=0)) as plan, \
             patch.object(deploy.subprocess, 'Popen') as start, patch('builtins.print'):
            start.return_value.wait.return_value = 1
            self.assertEqual(deploy.deploy(f'deploy-web {WEB}'), 1)
            self.assertIn('--dry-run', plan.call_args.args[0])
            self.assertIn('--yes', start.call_args.args[0])
            self.assertTrue(start.call_args.kwargs['start_new_session'])
            self.assertEqual(start.call_args.kwargs['stdin'], subprocess.DEVNULL)


if __name__ == '__main__':
    unittest.main()
