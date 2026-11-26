"""Tests for release validation and toolchain-check failure behavior."""
import contextlib
import io
import json
import unittest
from unittest.mock import patch

import check_toolchain as check


def stable(**updates):
    data = {'tag_name': 'v3.2.9', 'draft': False, 'prerelease': False,
            'html_url': 'https://github.com/koka-lang/koka/releases/tag/v3.2.9'}
    return dict(data, **updates)


class ToolchainTests(unittest.TestCase):
    def test_stable_release(self):
        self.assertEqual(check.release_version(stable()), '3.2.9')

    def test_reject_prerelease(self):
        with self.assertRaises(ValueError):
            check.release_version(stable(prerelease=True))

    def test_reject_draft(self):
        with self.assertRaises(ValueError):
            check.release_version(stable(draft=True))

    def test_missing_stability_is_not_stable(self):
        data = stable(); del data['prerelease']
        with self.assertRaises(ValueError):
            check.release_version(data)

    def test_wrong_origin(self):
        with self.assertRaises(ValueError):
            check.release_version(stable(html_url='https://example.com/v3.2.9'))

    def test_development_tag(self):
        with self.assertRaises(ValueError):
            check.release_version(stable(tag_name='dev'))

    def test_inexact_pin(self):
        with self.assertRaises(ValueError):
            check.assess('3.2.9', 'latest', '3.2.9')

    def test_offline_does_not_claim_latest(self):
        result = check.assess('3.2.9', '3.2.9')
        self.assertFalse(result['latest_verified'])
        self.assertIsNone(result['stable_matches'])

    def cli(self, installed, latest, extra=None):
        capture = io.StringIO()
        with patch('sys.argv', ['check', '--expected', '3.2.9'] + (extra or [])), \
             patch.object(check, 'compiler_version', return_value=('koka', installed)), \
             patch.object(check, 'latest_version', return_value=latest), \
             contextlib.redirect_stdout(capture):
            status = check.main()
        return status, json.loads(capture.getvalue())

    def test_old_installed_compiler_fails(self):
        status, result = self.cli('3.2.8', '3.2.9')
        self.assertEqual(status, 1)
        self.assertFalse(result['pin_matches'])

    def test_new_stable_requires_migration(self):
        status, result = self.cli('3.2.9', '3.3.0')
        self.assertEqual(status, 1)
        self.assertFalse(result['stable_matches'])

    def test_offline_pin_can_pass_without_latest(self):
        status, result = self.cli('3.2.9', '3.3.0', ['--offline'])
        self.assertEqual(status, 0)
        self.assertFalse(result['latest_verified'])

    def test_network_failure_is_unavailable(self):
        capture = io.StringIO()
        with patch('sys.argv', ['check', '--expected', '3.2.9']), \
             patch.object(check, 'compiler_version', return_value=('koka', '3.2.9')), \
             patch.object(check, 'latest_version', side_effect=OSError('offline')), \
             contextlib.redirect_stdout(capture):
            self.assertEqual(check.main(), 2)
        self.assertFalse(json.loads(capture.getvalue())['latest_verified'])


if __name__ == '__main__':
    unittest.main()
