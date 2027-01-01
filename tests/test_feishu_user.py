"""Run the Feishu adapter tests from the official marketplace CI discovery."""
import subprocess
import unittest
from pathlib import Path


class FeishuUserTest(unittest.TestCase):
    def test_adapter(self):
        root = Path(__file__).resolve().parents[1]
        subprocess.run(['node', '--test', 'tests/feishu-user.test.mjs', 'tests/feishu-auth.test.mjs', 'tests/feishu-setup.test.mjs'], cwd=root, check=True)
