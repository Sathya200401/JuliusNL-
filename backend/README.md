# JuliusNL Backend: FastAPI & AI Agent Coordinator

This is the backend server for JuliusNL. It handles connection pooling, schema reflection, query execution, LLM-based code/SQL generation, and secure sandboxed execution of python code.

---

## ⚡ Key Core Components

### 1. Web API Layer (`main.py`)
Provides REST endpoints built using FastAPI:
* `/api/connect` — Validates database credentials and registers connection strings.
* `/api/upload-csv` — Parses custom CSVs, copies them into an isolated local SQLite file, and exposes it as a database source.
* `/api/sessions` — Session thread CRUD operations.
* `/api/chat` — Core pipeline routing user natural language requests to the agent coordinator.
* `/api/execute-sql` — Evaluates custom SQL inputs.

### 2. Agent Coordinator (`agent_coordinator.py`)
Orchestrates the entire query pipeline:
* Calls the intent classifier (via Gemini) to distinguish between standard SQL extraction and advanced Python analysis.
* Invokes `llm_client.py` to generate the query or script.
* Controls execution, error recovery (self-healing loops), and persistence.

### 3. Database Connector (`db_connector.py`)
Handles target database interaction:
* Validates connection strings and manages database engines.
* Uses SQLAlchemy reflection to extract tables, column names, keys, and data types.
* Executes SQL queries and returns structures formatted for serialization.

### 4. Sandbox Runner (`sandbox.py`)
Performs sandboxed Python script runs:
* Copies dependencies and target script code into an isolated folder structure (`sandbox/`).
* Runs the code using dedicated, restricted subprocess environments.
* Captures standard streams (stdout/stderr) and errors for diagnostic feedback.

---

## 🛠️ Installation & Run

### Manual Local Startup
1. Install Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
2. Set up environment configuration:
   Create a `.env` file containing your Gemini credentials:
   ```env
   GEMINI_API_KEY=your_gemini_api_key
   ```
3. Run the FastAPI development server:
   ```bash
   uvicorn main:app --reload --port 8000
   ```
   *The server will run on `http://localhost:8000` with Swagger documentation available at `/docs`.*
