"""
回归测试：summary_agent 顶层不加载 torch/transformers，且本地 FinR1 路径已移除。

为规避 PyO3 uuid_utils 在同进程多次初始化的限制，本测试在
子进程中执行 import，主进程仅断言子进程的输出。
"""
import os
import sys
import subprocess
import unittest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AGENTS_DIR = os.path.join(PROJECT_ROOT, "agents")
PYTHON = sys.executable


class TestSummaryAgentLazyTorch(unittest.TestCase):
    """验证 summary_agent 不加载 torch/transformers 且不再包含本地 FinR1 接口。"""

    def _import_in_subprocess(self):
        """在干净子进程中 import summary_agent，返回模块检查结果。"""
        script = (
            "import sys\n"
            f"sys.path.insert(0, {AGENTS_DIR!r})\n"
            "import src.agents.summary_agent as m\n"
            "out = []\n"
            "out.append(('torch', 'torch' in sys.modules))\n"
            "out.append(('transformers', 'transformers' in sys.modules))\n"
            "out.append(('has_load_finr1', hasattr(m, 'load_finr1_model')))\n"
            "out.append(('has_generate', hasattr(m, 'generate_report_with_finr1')))\n"
            "for k, v in out:\n"
            "    print(f'{k}={v}')\n"
        )
        env = dict(os.environ)
        env["PYTHONIOENCODING"] = "utf-8"
        r = subprocess.run(
            [PYTHON, "-c", script],
            capture_output=True, text=True, env=env, timeout=120,
        )
        if r.returncode != 0:
            self.fail(f"子进程 import 失败:\n{r.stderr}")
        result = {}
        for line in r.stdout.splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                result[k] = v == "True"
        return result

    def test_torch_not_loaded_at_import(self):
        """import summary_agent 不应触发 torch 加载。"""
        result = self._import_in_subprocess()
        self.assertIn("torch", result)
        self.assertFalse(
            result["torch"],
            "import summary_agent 不应加载 torch",
        )

    def test_transformers_not_loaded_at_import(self):
        """import summary_agent 不应触发 transformers 加载。"""
        result = self._import_in_subprocess()
        self.assertIn("transformers", result)
        self.assertFalse(
            result["transformers"],
            "import summary_agent 不应加载 transformers",
        )

    def test_local_finr1_functions_removed(self):
        """本地 FinR1 相关函数已从 summary_agent 移除。"""
        result = self._import_in_subprocess()
        self.assertFalse(result.get("has_load_finr1"), "load_finr1_model 应已移除")
        self.assertFalse(result.get("has_generate"), "generate_report_with_finr1 应已移除")


if __name__ == "__main__":
    unittest.main()
