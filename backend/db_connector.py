import os
import sqlite3
import pandas as pd
from pathlib import Path
from typing import List, Dict, Any, Tuple
from urllib.parse import unquote
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine
from cryptography.fernet import Fernet
from config import settings


def normalize_sqlite_url(conn_str: str, *, must_exist: bool = True) -> str:
    """Build a SQLAlchemy-safe SQLite URL from a raw path or existing sqlite:// URL."""
    raw = conn_str.strip().strip('"').strip("'")

    if raw.startswith("sqlite://"):
        path_part = raw.replace("sqlite:///", "", 1).replace("sqlite://", "", 1)
        path_part = unquote(path_part.replace("\\", "/"))
        if path_part.startswith("/") and len(path_part) > 2 and path_part[2] == ":":
            path_part = path_part[1:]
        db_path = Path(path_part)
    else:
        db_path = Path(raw)

    if not db_path.is_absolute():
        db_path = db_path.resolve()

    if must_exist and not db_path.exists():
        raise FileNotFoundError(f"Database file not found: {db_path}")

    if not must_exist:
        db_path.parent.mkdir(parents=True, exist_ok=True)

    return f"sqlite:///{db_path.as_posix()}"


class DBConnectorManager:
    def __init__(self):
        self._fernet = Fernet(settings.get_encryption_key())

    def encrypt_connection_string(self, conn_str: str) -> str:
        """Encrypt database connection string for secure storage."""
        return self._fernet.encrypt(conn_str.encode()).decode()

    def decrypt_connection_string(self, encrypted_conn_str: str) -> str:
        """Decrypt database connection string."""
        return self._fernet.decrypt(encrypted_conn_str.encode()).decode()

    def get_engine(self, encrypted_conn_str: str) -> Engine:
        """Get SQLAlchemy Engine from encrypted connection string."""
        conn_str = self.decrypt_connection_string(encrypted_conn_str)
        if conn_str.startswith("sqlite"):
            conn_str = normalize_sqlite_url(conn_str)
            return create_engine(conn_str, connect_args={"check_same_thread": False})
        return create_engine(conn_str)

    def test_connection(self, conn_str: str) -> Tuple[bool, str]:
        """Test if connection string is valid."""
        try:
            raw = conn_str.strip().strip('"').strip("'")
            is_sqlite = (
                raw.startswith("sqlite")
                or raw.endswith((".db", ".sqlite", ".sqlite3"))
                or (not raw.startswith(("postgresql://", "mysql+pymysql://", "postgresql+psycopg2://")) and Path(raw).exists())
            )

            if is_sqlite:
                conn_str = normalize_sqlite_url(raw)
            elif not raw.startswith(("postgresql://", "mysql+pymysql://", "postgresql+psycopg2://")):
                return False, "Unsupported database protocol. Must start with sqlite://, postgresql://, or mysql+pymysql://"
            else:
                conn_str = raw

            connect_args = {"check_same_thread": False} if conn_str.startswith("sqlite") else {}
            engine = create_engine(conn_str, connect_args=connect_args)
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True, conn_str
        except FileNotFoundError as e:
            return False, str(e)
        except Exception as e:
            return False, str(e)

    def load_csv_to_sqlite(self, csv_path: str, table_name: str, db_path: str) -> str:
        """Load a CSV file into a table of a local SQLite database."""
        conn_str = normalize_sqlite_url(db_path, must_exist=False)
        engine = create_engine(conn_str, connect_args={"check_same_thread": False})
        
        # Read CSV with pandas
        df = pd.read_csv(csv_path)
        
        # Clean column names for SQL compatibility (lowercase, alphanumeric + underscores)
        df.columns = [c.strip().lower().replace(" ", "_").replace("-", "_").replace("(", "").replace(")", "") for c in df.columns]
        
        # Write to SQLite
        df.to_sql(table_name, con=engine, if_exists="replace", index=False)
        return conn_str

    def get_db_schema(self, engine: Engine) -> List[Dict[str, Any]]:
        """Extract schema metadata including tables, columns, types, and sample rows."""
        schema_info = []
        inspector = inspect(engine)
        
        for table_name in inspector.get_table_names():
            columns_info = []
            columns = inspector.get_columns(table_name)
            
            for col in columns:
                columns_info.append({
                    "name": col["name"],
                    "type": str(col["type"]),
                    "nullable": col.get("nullable", True),
                    "primary_key": bool(col.get("primary_key", False))
                })
            
            # Fetch 3 sample rows to help LLM understand data formats
            sample_rows = []
            try:
                with engine.connect() as conn:
                    result = conn.execute(text(f"SELECT * FROM {table_name} LIMIT 3"))
                    # Convert rows to dicts
                    keys = result.keys()
                    for row in result:
                        row_dict = {}
                        for i, val in enumerate(row):
                            # Stringify non-JSON serializable values if necessary
                            if isinstance(val, bytes):
                                val = "<binary data>"
                            elif pd.isna(val) or val is None:
                                val = None
                            else:
                                val = str(val)
                            row_dict[keys[i]] = val
                        sample_rows.append(row_dict)
            except Exception as e:
                print(f"Error fetching sample rows for {table_name}: {e}")
                
            schema_info.append({
                "table_name": table_name,
                "columns": columns_info,
                "sample_rows": sample_rows
            })
            
        return schema_info

    def is_sql_safe(self, sql_query: str) -> Tuple[bool, str]:
        """Verify that the SQL query is a read-only SELECT statement to prevent destructive operations."""
        cleaned_query = sql_query.strip().lower()
        if not cleaned_query:
            return False, "Query is empty."

        forbidden_words = {
            "insert", "update", "delete", "drop", "alter", "create", "truncate", 
            "replace", "grant", "revoke", "merge", "call", "execute", "exec"
        }
        
        # Tokenize simply by splitting
        import re
        tokens = re.findall(r'\b\w+\b', cleaned_query)
        
        for token in tokens:
            if token in forbidden_words:
                return False, f"Security Violation: Command '{token.upper()}' is forbidden."

        # Ensure query is primarily reading
        allowed_starts = ("select", "with", "show", "explain", "pragma")
        if not cleaned_query.startswith(allowed_starts):
            return False, "Security Violation: Only read-only queries (SELECT, WITH) are allowed."

        return True, ""

    def execute_query(self, engine: Engine, sql_query: str) -> Dict[str, Any]:
        """Execute SQL query and return columns and rows as lists."""
        # Validate query safety first
        is_safe, err_msg = self.is_sql_safe(sql_query)
        if not is_safe:
            return {
                "success": False,
                "error": err_msg
            }
            
        try:
            with engine.connect() as conn:
                # Use text() to prevent SQL injection warnings and run query
                result = conn.execute(text(sql_query))
                
                # Check if query returned rows (like SELECT)
                if result.returns_rows:
                    columns = list(result.keys())
                    rows = []
                    for row in result:
                        row_data = []
                        for val in row:
                            if pd.isna(val) or val is None:
                                row_data.append(None)
                            elif isinstance(val, (int, float, str, bool)):
                                row_data.append(val)
                            else:
                                row_data.append(str(val))
                        rows.append(row_data)
                    truncated = False
                    max_rows = settings.MAX_SQL_ROWS
                    if len(rows) > max_rows:
                        truncated = True
                        rows = rows[:max_rows]

                    return {
                        "success": True,
                        "columns": columns,
                        "rows": rows,
                        "row_count": len(rows),
                        "truncated": truncated,
                        "max_rows": max_rows,
                    }
                else:
                    # Though it returns_rows is False, it executed successfully
                    conn.commit()
                    return {
                        "success": True,
                        "message": "Query executed successfully, no rows returned.",
                        "row_count": result.rowcount
                    }
        except Exception as e:
            return {
                "success": False,
                "error": str(e)
            }

db_connector = DBConnectorManager()
