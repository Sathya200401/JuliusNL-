import os
import sys
import subprocess
import logging
from pathlib import Path
from typing import Dict, Any
from config import settings

logger = logging.getLogger(__name__)

import ast

class PythonSandbox:
    def __init__(self):
        self.sandbox_dir = Path(settings.SANDBOX_DIR).resolve()
        self.sandbox_dir.mkdir(parents=True, exist_ok=True)
        # Permitted imports
        self.allowed_modules = {
            "pandas", "numpy", "matplotlib", "seaborn", "sqlalchemy", "json", "datetime", "sqlite3"
        }
        # Forbidden call functions (e.g. open, eval, exec)
        self.forbidden_calls = {"eval", "exec", "open", "compile", "getattr", "setattr"}

    def is_code_safe(self, code: str) -> tuple[bool, str]:
        """Parse code using AST to verify security safety."""
        try:
            tree = ast.parse(code)
        except SyntaxError as e:
            return False, f"Syntax Error: {str(e)}"

        for node in ast.walk(tree):
            # Check imports
            if isinstance(node, ast.Import):
                for alias in node.names:
                    module_base = alias.name.split(".")[0]
                    if module_base not in self.allowed_modules:
                        return False, f"Security Violation: Import of module '{alias.name}' is forbidden."
            
            elif isinstance(node, ast.ImportFrom):
                if node.module:
                    module_base = node.module.split(".")[0]
                    if module_base not in self.allowed_modules:
                        return False, f"Security Violation: Import from module '{node.module}' is forbidden."

            # Check calls to forbidden functions
            elif isinstance(node, ast.Call):
                if isinstance(node.func, ast.Name):
                    if node.func.id in self.forbidden_calls:
                        return False, f"Security Violation: Call to dangerous function '{node.func.id}' is forbidden."
                elif isinstance(node.func, ast.Attribute):
                    # Prevent calling system commands, dangerous attributes, or dunder hacks
                    if node.func.attr in self.forbidden_calls or node.func.attr.startswith("__"):
                        return False, f"Security Violation: Call to attribute '{node.func.attr}' is forbidden."

            # Check attribute accesses for double underscores (dunder methods like __subclasses__)
            elif isinstance(node, ast.Attribute):
                if node.attr.startswith("__"):
                    return False, f"Security Violation: Accessing system attribute '{node.attr}' is forbidden."

        return True, ""

    def execute_code(self, script_content: str, timeout_seconds: int = 15) -> Dict[str, Any]:
        """
        Execute python script in the sandbox directory using a subprocess.
        Captures stdout, stderr, and execution success.
        """
        # Validate code safety first
        is_safe, msg = self.is_code_safe(script_content)
        if not is_safe:
            return {
                "success": False,
                "error": f"Security Check Failed: {msg}",
                "stdout": "",
                "stderr": ""
            }

        # Create a unique script file name
        script_file_name = "temp_analysis.py"
        script_path = self.sandbox_dir / script_file_name
        
        # Write code to script file
        try:
            with open(script_path, "w", encoding="utf-8") as f:
                f.write(script_content)
        except Exception as e:
            return {
                "success": False,
                "error": f"Failed to write script file: {str(e)}",
                "stdout": "",
                "stderr": ""
            }


        # Run script in a separate python process
        try:
            # Run using the same python interpreter running the backend
            result = subprocess.run(
                [sys.executable, str(script_path)],
                cwd=str(self.sandbox_dir),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=timeout_seconds,
                env={**os.environ} # Inherit current path/libraries (pandas, matplotlib, etc.)
            )
            
            # Clean up the script file after run
            if script_path.exists():
                script_path.unlink()

            success = result.returncode == 0
            return {
                "success": success,
                "stdout": result.stdout,
                "stderr": result.stderr,
                "return_code": result.returncode,
                "error": "" if success else f"Execution failed with code {result.returncode}. Error:\n{result.stderr}"
            }

        except subprocess.TimeoutExpired as e:
            if script_path.exists():
                script_path.unlink()
            return {
                "success": False,
                "error": f"Execution timed out after {timeout_seconds} seconds.",
                "stdout": e.stdout or "",
                "stderr": e.stderr or ""
            }
        except Exception as e:
            if script_path.exists():
                script_path.unlink()
            return {
                "success": False,
                "error": f"Internal execution error: {str(e)}",
                "stdout": "",
                "stderr": ""
            }

sandbox = PythonSandbox()
