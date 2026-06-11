import json
import logging
from typing import Dict, Any, List, Optional
import google.generativeai as genai
from config import settings

logger = logging.getLogger(__name__)


def format_conversation_history(history: List[Dict[str, str]]) -> str:
    """Format prior chat turns for LLM context."""
    if not history:
        return "No prior conversation."
    lines = []
    for msg in history:
        role = msg.get("role", "user").capitalize()
        content = (msg.get("content") or "").strip()
        if content:
            lines.append(f"{role}: {content}")
        if msg.get("sql_query"):
            lines.append(f"{role} (SQL executed): {msg['sql_query']}")
    return "\n".join(lines)


class GeminiLLMClient:
    def __init__(self):
        # Configure Gemini API if key is present
        if settings.GEMINI_API_KEY:
            genai.configure(api_key=settings.GEMINI_API_KEY)
        self.model_name = settings.GEMINI_MODEL

    def _get_model(self) -> genai.GenerativeModel:
        if not settings.GEMINI_API_KEY:
            raise ValueError("GEMINI_API_KEY is not configured in the environment or .env file.")
        return genai.GenerativeModel(self.model_name)

    def generate_sql(
        self,
        user_query: str,
        db_schema: List[Dict[str, Any]],
        dialect: str = "sqlite",
        conversation_history: Optional[List[Dict[str, str]]] = None,
        previous_sql: Optional[str] = None,
        previous_error: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Translate natural language query to SQL based on database schema."""
        model = self._get_model()
        
        # Prepare schema description
        schema_desc = []
        for table in db_schema:
            cols = [f"{c['name']} ({c['type']})" for c in table["columns"]]
            table_desc = f"Table: {table['table_name']}\nColumns: {', '.join(cols)}"
            if table.get("sample_rows"):
                table_desc += f"\nSample Rows (up to 3):\n{json.dumps(table['sample_rows'], indent=2)}"
            schema_desc.append(table_desc)
        
        schema_string = "\n\n".join(schema_desc)
        history_string = format_conversation_history(conversation_history or [])

        retry_block = ""
        if previous_sql and previous_error:
            retry_block = f"""
A previous attempt failed. Fix the SQL query.

Previous SQL:
```sql
{previous_sql}
```

Execution Error:
{previous_error}

Generate a corrected {dialect} query that resolves this error.
"""

        prompt = f"""
You are an expert SQL generation assistant. Translate the following user natural language query into a valid {dialect} SQL query.
Return the result strictly in JSON format.

Database Schema:
{schema_string}

Recent Conversation (for follow-up context):
{history_string}

User Query: "{user_query}"
{retry_block}
Instructions:
1. Generate a valid, optimized {dialect} SQL query.
2. Only query the tables and columns present in the schema.
3. Use conversation history to resolve references like "that", "those results", "filter it further", etc.
4. Be mindful of data types (e.g. string vs numeric filters, date operations).
5. If a query cannot be answered using the provided schema, return an empty "sql" field and explain why in the "explanation" field.
6. Provide a brief, plain-english explanation of what the query does.
7. Prefer adding LIMIT when returning large unbounded result sets.

Response format MUST be JSON with the following schema:
{{
  "sql": "SELECT ...",
  "explanation": "Description of what the query does"
}}
"""
        try:
            response = model.generate_content(
                prompt,
                generation_config={
                    "response_mime_type": "application/json"
                }
            )
            # Parse the JSON response
            return json.loads(response.text)
        except Exception as e:
            logger.error(f"Error calling Gemini for SQL generation: {e}")
            return {
                "sql": "",
                "explanation": f"Failed to generate SQL due to LLM error: {str(e)}"
            }

    def generate_python_code(
        self, 
        user_query: str, 
        db_schema: List[Dict[str, Any]], 
        db_connection_str: str, 
        output_image_path: str,
        output_csv_path: str,
        conversation_history: Optional[List[Dict[str, str]]] = None,
    ) -> Dict[str, Any]:
        """Generate Python code using Pandas & Matplotlib to analyze data and build visualizations."""
        model = self._get_model()

        # Prepare schema description
        schema_desc = []
        for table in db_schema:
            cols = [f"{c['name']} ({c['type']})" for c in table["columns"]]
            table_desc = f"Table: {table['table_name']}\nColumns: {', '.join(cols)}"
            schema_desc.append(table_desc)
        schema_string = "\n\n".join(schema_desc)
        history_string = format_conversation_history(conversation_history or [])

        prompt = f"""
You are a top-tier Julius AI-like Python Data Analyst.
Write a clean, professional, and secure Python script to analyze the database and answer the user's request.

Database Schema:
{schema_string}

Recent Conversation (for follow-up context):
{history_string}

User Request: "{user_query}"

Target Outputs:
- Any charts/visualizations must be saved exactly to: "{output_image_path}"
- Cleaned/analysed table results must be exported exactly to: "{output_csv_path}"

Instructions:
1. Connect to the database using SQLAlchemy and load the tables into Pandas DataFrames.
   Use connection string: "{db_connection_str}"
   Example: 
   ```python
   from sqlalchemy import create_engine
   import pandas as pd
   engine = create_engine("{db_connection_str}")
   df = pd.read_sql_query("SELECT * FROM table_name", engine)
   ```
2. Write python code using `pandas`, `numpy`, and `matplotlib.pyplot` or `seaborn` to perform the analysis.
3. If the user asks for a chart/visualization:
   - Create a beautiful, modern chart using `matplotlib` or `seaborn`.
   - Use vibrant, custom styles (not default plain styles).
   - Set titles, axis labels, grid lines, and legends properly.
   - Save the figure using `plt.savefig(r"{output_image_path}", bbox_inches="tight", dpi=150)`.
   - Clean up with `plt.close()`.
   - DO NOT call `plt.show()`.
4. Export the core result of your data analysis to a CSV file at: `r"{output_csv_path}"` using `df.to_csv(r"{output_csv_path}", index=False)`.
5. Print a clear, formatted summary of the findings using `print(...)`. The backend will capture stdout and return it.
6. Handle exceptions gracefully.
7. DO NOT import unauthorized packages (like os, sys, subprocess, shutil, socket, or requests). Keep it limited to `sqlalchemy`, `pandas`, `numpy`, `matplotlib`, `seaborn`, `json`, `datetime`.

Response format MUST be JSON with the following schema:
{{
  "code": "# Python code goes here...",
  "explanation": "Brief explanation of the analysis approach and code."
}}
"""
        try:
            response = model.generate_content(
                prompt,
                generation_config={
                    "response_mime_type": "application/json"
                }
            )
            return json.loads(response.text)
        except Exception as e:
            logger.error(f"Error calling Gemini for Python code generation: {e}")
            return {
                "code": "",
                "explanation": f"Failed to generate analysis code due to LLM error: {str(e)}"
            }

    def generate_chat_response(self, user_query: str, sql_query: str, sql_results: Any, python_stdout: str) -> str:
        """Create a conversational response synthesizing query results and python script outputs."""
        model = self._get_model()
        
        prompt = f"""
You are a helpful Data Analysis Assistant. Review the user's original query, the executed SQL query (and its table results), and the output of any Python script analysis.
Synthesize these inputs into a clear, conversational, and markdown-formatted response explaining the findings.

User Original Query: "{user_query}"

Executed SQL Query (if any):
```sql
{sql_query}
```

SQL Query Results (first 10 rows maximum for brevity):
{json.dumps(sql_results[:10] if sql_results else "No SQL results.", indent=2)}

Python Analysis stdout logs (if any):
```text
{python_stdout}
```

Instructions:
1. Explain the results of the query in a simple, friendly, and analytical manner.
2. If a visualization chart was generated, mention it and explain what the chart shows.
3. Keep the tone professional, helpful, and concise.
4. Format numbers, dates, and tables cleanly using markdown.
"""
        try:
            response = model.generate_content(prompt)
            return response.text
        except Exception as e:
            logger.error(f"Error generating chat response: {e}")
            return f"Error compiling final response: {str(e)}"

llm_client = GeminiLLMClient()
