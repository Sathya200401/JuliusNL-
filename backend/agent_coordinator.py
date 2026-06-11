import json
import os
import shutil
import logging
from pathlib import Path
from typing import Dict, Any, List
from sqlalchemy.orm import Session
import google.generativeai as genai

from config import settings
from db_connector import db_connector
from llm_client import llm_client, format_conversation_history
from sandbox import sandbox
from models import ChatMessage

logger = logging.getLogger(__name__)

# Static output directory for charts and csv exports
STATIC_DIR = Path(settings.BASE_DIR) / "static"
STATIC_DIR.mkdir(parents=True, exist_ok=True)

class DataAgentCoordinator:
    def __init__(self):
        self.model_name = settings.GEMINI_MODEL

    def _get_model(self) -> genai.GenerativeModel:
        if not settings.GEMINI_API_KEY:
            raise ValueError("GEMINI_API_KEY is not configured in the environment.")
        return genai.GenerativeModel(self.model_name)

    def _get_conversation_history(self, session_id: str, db: Session) -> List[Dict[str, str]]:
        """Load recent messages for follow-up context (excludes the latest user message)."""
        limit = settings.MAX_CONVERSATION_HISTORY
        messages = (
            db.query(ChatMessage)
            .filter(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.created_at.desc())
            .limit(limit)
            .all()
        )
        messages.reverse()
        history = []
        for msg in messages:
            entry = {"role": msg.role, "content": msg.content}
            if msg.sql_query:
                entry["sql_query"] = msg.sql_query
            history.append(entry)
        return history

    def classify_intent(
        self,
        user_query: str,
        db_schema: List[Dict[str, Any]],
        conversation_history: List[Dict[str, str]] | None = None,
    ) -> Dict[str, Any]:
        """Classify user intent: SQL_ONLY or PYTHON_ANALYSIS."""
        model = self._get_model()
        
        schema_desc = []
        for table in db_schema:
            cols = [f"{c['name']} ({c['type']})" for c in table["columns"]]
            schema_desc.append(f"Table: {table['table_name']} ({', '.join(cols)})")
        schema_string = "\n".join(schema_desc)
        history_string = format_conversation_history(conversation_history or [])

        prompt = f"""
Analyze the user's data query and database schema to determine if it should be executed as a simple SQL query (returning a data table) or if it requires a python script for advanced data analysis, formatting, or visualization charts (Julius AI style).

Database Schema:
{schema_string}

Recent Conversation:
{history_string}

User Query: "{user_query}"

Intents:
- "SQL_ONLY": Selects, filters, joins, or aggregations that are best answered by returning a raw data table. No plotting, charts, or python-based advanced statistics needed.
- "PYTHON_ANALYSIS": Drawing plots, line charts, bar graphs, histograms, exporting data files, performing advanced pandas manipulation, or doing custom calculations that SQL alone cannot do easily.

Return your response strictly in JSON format matching this schema:
{{
  "intent": "SQL_ONLY" or "PYTHON_ANALYSIS",
  "reasoning": "Brief explanation of why this intent was selected."
}}
"""
        try:
            response = model.generate_content(
                prompt,
                generation_config={"response_mime_type": "application/json"}
            )
            return json.loads(response.text)
        except Exception as e:
            logger.error(f"Error classifying query intent: {e}")
            # Default fallback
            return {"intent": "SQL_ONLY", "reasoning": "Fallback due to LLM error."}

    def process_query(
        self, 
        session_id: str, 
        user_query: str, 
        encrypted_conn_str: str, 
        db_type: str,
        db: Session
    ) -> Dict[str, Any]:
        """Orchestrates the entire NL2SQL or Julius AI run based on user query and database connection."""
        
        # 1. Establish database engine and extract schema
        try:
            engine = db_connector.get_engine(encrypted_conn_str)
            schema = db_connector.get_db_schema(engine)
        except Exception as e:
            return {
                "success": False,
                "error": f"Failed to connect to database or fetch schema: {str(e)}",
                "intent": "SQL_ONLY",
                "content": "Connection Error."
            }

        conversation_history = self._get_conversation_history(session_id, db)

        # 2. Determine if user wants SQL or Python analysis
        try:
            classification = self.classify_intent(user_query, schema, conversation_history)
            intent = classification.get("intent", "SQL_ONLY")
            reasoning = classification.get("reasoning", "")
        except ValueError as ve:
            if "GEMINI_API_KEY" in str(ve):
                return {
                    "success": False,
                    "needs_api_key": True,
                    "intent": "SQL_ONLY",
                    "content": "Google Gemini API Key is missing. Please enter your Gemini API key in the settings panel to enable natural language querying and data analysis."
                }
            raise ve

        sql_query = None
        sql_results = None
        python_code = None
        python_stdout = None
        python_stderr = None
        chart_filename = None
        csv_filename = None
        
        # Create a placeholder Message ID to build unique file names
        # We save the message at the end, but we can generate a prefix using timestamp
        import time
        file_id = int(time.time() * 1000)

        # 3. Handle SQL_ONLY intent
        if intent == "SQL_ONLY":
            # Determine dialect
            dialect = "sqlite" if db_type == "sqlite" or db_type == "csv" else db_type
            
            sql_response = llm_client.generate_sql(
                user_query, schema, dialect, conversation_history=conversation_history
            )
            sql_query = sql_response.get("sql")
            explanation = sql_response.get("explanation", "")
            
            if sql_query:
                exec_result = db_connector.execute_query(engine, sql_query)

                # Retry once with error context if the first attempt fails
                if not exec_result.get("success"):
                    retry_response = llm_client.generate_sql(
                        user_query,
                        schema,
                        dialect,
                        conversation_history=conversation_history,
                        previous_sql=sql_query,
                        previous_error=exec_result.get("error", "Unknown error"),
                    )
                    retry_sql = retry_response.get("sql")
                    if retry_sql and retry_sql != sql_query:
                        sql_query = retry_sql
                        exec_result = db_connector.execute_query(engine, sql_query)

                if exec_result.get("success"):
                    columns = exec_result.get("columns", [])
                    rows = exec_result.get("rows", [])
                    sql_results = {
                        "columns": columns,
                        "rows": rows,
                        "truncated": exec_result.get("truncated", False),
                        "max_rows": exec_result.get("max_rows"),
                    }
                    
                    response_text = llm_client.generate_chat_response(
                        user_query=user_query,
                        sql_query=sql_query,
                        sql_results=rows,
                        python_stdout=""
                    )
                    if sql_results.get("truncated"):
                        response_text += (
                            f"\n\n*Note: Results were truncated to the first "
                            f"{sql_results['max_rows']} rows.*"
                        )
                else:
                    response_text = f"The generated SQL query failed to execute.\n\n**SQL Query:**\n```sql\n{sql_query}\n```\n\n**Error:**\n`{exec_result.get('error')}`"
            else:
                response_text = f"I couldn't write a SQL query for that request. {explanation}"

        # 4. Handle PYTHON_ANALYSIS intent
        else:
            # We generate paths for sandbox files
            sandbox_chart_name = f"chart_{file_id}.png"
            sandbox_csv_name = f"data_{file_id}.csv"
            
            sandbox_chart_path = Path(settings.SANDBOX_DIR) / sandbox_chart_name
            sandbox_csv_path = Path(settings.SANDBOX_DIR) / sandbox_csv_name
            
            # Decrypt connection string so Python script can connect directly
            raw_conn_str = db_connector.decrypt_connection_string(encrypted_conn_str)
            
            # For local SQLite, adjust filepath to be absolute so sandbox subprocess finds it
            if raw_conn_str.startswith("sqlite:///"):
                db_file_path = raw_conn_str.replace("sqlite:///", "")
                # If path is relative to backend directory, make it absolute
                abs_db_path = Path(db_file_path).resolve()
                raw_conn_str = f"sqlite:///{abs_db_path.as_posix()}"

            # Generate python code
            py_response = llm_client.generate_python_code(
                user_query=user_query,
                db_schema=schema,
                db_connection_str=raw_conn_str,
                output_image_path=sandbox_chart_path.as_posix(),
                output_csv_path=sandbox_csv_path.as_posix(),
                conversation_history=conversation_history,
            )
            
            python_code = py_response.get("code")
            explanation = py_response.get("explanation", "")
            
            if python_code:
                # Execute Python script inside sandbox
                exec_result = sandbox.execute_code(python_code)
                python_stdout = exec_result.get("stdout", "")
                python_stderr = exec_result.get("stderr", "")
                
                if exec_result.get("success"):
                    # Check if output files were generated and move them to static files directory
                    if sandbox_chart_path.exists():
                        dest_chart_path = STATIC_DIR / sandbox_chart_name
                        shutil.move(str(sandbox_chart_path), str(dest_chart_path))
                        chart_filename = sandbox_chart_name
                        
                    if sandbox_csv_path.exists():
                        dest_csv_path = STATIC_DIR / sandbox_csv_name
                        shutil.move(str(sandbox_csv_path), str(dest_csv_path))
                        csv_filename = sandbox_csv_name
                        
                    # Synthesize final response
                    response_text = llm_client.generate_chat_response(
                        user_query=user_query,
                        sql_query="",
                        sql_results=None,
                        python_stdout=python_stdout
                    )
                else:
                    response_text = f"Data analysis script failed during execution.\n\n**Logs:**\n```text\n{exec_result.get('error')}\n```"
            else:
                response_text = f"Failed to generate analysis code. {explanation}"

        # 5. Persist assistant message in DB
        db_message = ChatMessage(
            session_id=session_id,
            role="assistant",
            content=response_text,
            sql_query=sql_query,
            sql_results=json.dumps(sql_results) if sql_results else None,
            python_code=python_code,
            python_stdout=python_stdout,
            python_stderr=python_stderr,
            chart_filename=chart_filename,
            csv_filename=csv_filename
        )
        db.add(db_message)
        db.commit()
        db.refresh(db_message)
        
        # 6. Return response payload
        return {
            "success": True,
            "message_id": db_message.id,
            "intent": intent,
            "content": response_text,
            "sql_query": sql_query,
            "sql_results": sql_results,
            "python_code": python_code,
            "python_stdout": python_stdout,
            "python_stderr": python_stderr,
            "chart_url": f"/static/{chart_filename}" if chart_filename else None,
            "csv_url": f"/static/{csv_filename}" if csv_filename else None
        }

    def execute_sql(
        self,
        session_id: str,
        sql_query: str,
        encrypted_conn_str: str,
        db: Session,
    ) -> Dict[str, Any]:
        """Execute user-edited SQL and persist the result as an assistant message."""
        try:
            engine = db_connector.get_engine(encrypted_conn_str)
        except Exception as e:
            return {
                "success": False,
                "content": f"Failed to connect to database: {str(e)}",
            }

        exec_result = db_connector.execute_query(engine, sql_query)
        if not exec_result.get("success"):
            return {
                "success": False,
                "content": f"SQL execution failed: {exec_result.get('error')}",
                "sql_query": sql_query,
            }

        columns = exec_result.get("columns", [])
        rows = exec_result.get("rows", [])
        sql_results = {
            "columns": columns,
            "rows": rows,
            "truncated": exec_result.get("truncated", False),
            "max_rows": exec_result.get("max_rows"),
        }

        response_text = llm_client.generate_chat_response(
            user_query="(Manual SQL execution)",
            sql_query=sql_query,
            sql_results=rows,
            python_stdout="",
        )
        if sql_results.get("truncated"):
            response_text += (
                f"\n\n*Note: Results were truncated to the first "
                f"{sql_results['max_rows']} rows.*"
            )

        db_message = ChatMessage(
            session_id=session_id,
            role="assistant",
            content=response_text,
            sql_query=sql_query,
            sql_results=json.dumps(sql_results),
        )
        db.add(db_message)
        db.commit()
        db.refresh(db_message)

        return {
            "success": True,
            "message_id": db_message.id,
            "content": response_text,
            "sql_query": sql_query,
            "sql_results": sql_results,
        }

agent_coordinator = DataAgentCoordinator()
