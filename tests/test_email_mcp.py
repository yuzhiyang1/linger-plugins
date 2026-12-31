"""Offline smoke tests for the shipped Email MCP and Obsidian metadata."""
import subprocess
import unittest
from pathlib import Path

class EmailMCPSmokeTest(unittest.TestCase):
    def test_packaged_mcp(self):
        subprocess.run(["node", "--test", "tests/email-mcp-smoke.test.mjs"],
                       cwd=Path(__file__).resolve().parents[1], check=True)
