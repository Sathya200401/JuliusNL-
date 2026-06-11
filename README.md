# JuliusNL: NL2SQL & AI Data Analyst

JuliusNL is a full-stack, AI-powered database assistant and data analyst application modeled after Julius AI. It enables users to connect to their databases, write natural language queries, automatically convert them to SQL, and execute python-based data visualization and statistical analyses in a sandboxed execution environment.

---

## 🚀 Key Features

* **Intent-Driven Execution Router:** Automatically classifies user queries into `SQL_ONLY` (for standard table views) or `PYTHON_ANALYSIS` (for visualization and advanced analysis).
* **AI-Generated Python Sandbox:** Safely executes dynamically generated Python scripts (using `pandas`, `matplotlib`, and `seaborn`) to perform mathematical computations and plot diagrams.
* **Rich Visual Output:** Returns interactive data tables, downloads for generated CSV exports, and renders beautiful matplotlib charts in the chat window.
* **Flexible Database Connectivity:**
  * **Relational Databases:** Out-of-the-box support for PostgreSQL, MySQL, and SQLite connection strings.
  * **CSV File Uploads:** Upload raw CSVs to automatically parse, clean, and ingest them into local SQLite database tables.
* **Interactive SQL Editor:** Edit and re-run generated SQL queries directly inside the chat interface to refine results on the fly.
* **Multi-Turn Chat History:** Chat sessions are persisted in an internal SQLite database, allowing the Gemini LLM to retain conversational context for follow-up questions.
* **Modern Premium Interface:** Beautiful glassmorphism styled Next.js application equipped with responsive grids, interactive loaders, and canvas-confetti feedback.

---

## 🛠️ Tech Stack

### Backend
* **FastAPI** — High-performance web framework for APIs.
* **Google Generative AI (Gemini)** — Advanced reasoning, code generation, and intent classification.
* **SQLAlchemy** — Database toolkit and Object-Relational Mapping (ORM).
* **Pandas / Matplotlib / Seaborn** — In-sandbox libraries for advanced processing and visualization.
* **Uvicorn** — ASGI web server implementation.

### Frontend
* **Next.js 16 (React 19 & TypeScript)** — Modern React-based frontend framework.
* **Tailwind CSS v4** — Premium utility-first styling.
* **React Markdown & Recharts** — Markdown message rendering and client-side charting.
* **Lucide React** — Premium SVG iconography.

### Infrastructure & Database
* **pgvector (Postgres)** — Vector-enabled PostgreSQL database container.
* **Docker Compose** — Local deployment and service orchestration.

---

## 📂 Project Structure

```text
├── backend/
│   ├── data/                 # Local database storage & uploaded CSVs
│   ├── sandbox/              # Safe sandbox directory for python script runs
│   ├── static/               # Generated charts (PNG) and CSV exports
│   ├── agent_coordinator.py  # Orchestrates intent router, SQL gen, and Python sandbox
│   ├── db_connector.py       # Manages database connections, schema reflection, & query exec
│   ├── llm_client.py         # Gemini API prompts and payloads
│   ├── main.py               # FastAPI endpoints and route handlers
│   ├── models.py             # Database models for connection data & chat histories
│   └── sandbox.py            # Isolated Python runner using subprocesses
│
├── frontend/
│   ├── src/
│   │   ├── app/              # Next.js App Router (pages and layouts)
│   │   ├── components/       # UI components (Chat, Database connection form, etc.)
│   │   └── lib/              # Client utilities
│   └── package.json          # Node dependencies and scripts
│
├── docker-compose.yml        # Multi-container Postgres + Backend config
├── main.py                   # Root ASGI entrypoint wrapper
├── run.bat                   # Batch script to launch backend & frontend concurrently
├── start-backend.bat         # Batch script to launch backend independently
└── start-frontend.bat        # Batch script to launch frontend independently
```

---

## 🏁 Getting Started

### Prerequisites
* **Python 3.10+** installed on your system.
* **Node.js 18+** & **npm** installed.
* A **Google Gemini API Key** (you can acquire one from [Google AI Studio](https://aistudio.google.com/)).

### Running the Application (Local Windows)

The easiest way to spin up the application on Windows is using the provided batch script:

1. Double-click or run `run.bat` in your terminal:
   ```cmd
   run.bat
   ```
   *This script installs dependencies for both backend and frontend, starts the servers, and opens `http://localhost:3000` in your default browser.*

2. Alternatively, you can run the individual backend and frontend startup scripts:
   * **Backend:** Run `start-backend.bat` (Starts the server on `http://localhost:8000`).
   * **Frontend:** Run `start-frontend.bat` (Starts Next.js on `http://localhost:3000`).

---

### Running the Application (Manual Startup)

If you prefer starting the services manually, follow these instructions:

#### 1. Setup Backend
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
*Create a `.env` file inside the `backend` folder with your `GEMINI_API_KEY=your_key` or set it directly in the frontend UI settings.*

#### 2. Setup Frontend
```bash
cd frontend
npm install
npm run dev
```
*Open `http://localhost:3000` in your web browser.*

---

### Running with Docker

You can run the PostgreSQL database (pre-installed with `pgvector` extension) and the FastAPI backend service together using Docker Compose.

1. Create a `.env` file in the root directory and add your key:
   ```env
   GEMINI_API_KEY=your-actual-api-key
   ```
2. Start the Docker containers:
   ```bash
   docker-compose up --build
   ```
3. Run the Next.js frontend locally:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

---

## 💡 How it Works

```mermaid
flowchart TD
    A[User Query] --> B{Intent Classifier}
    B -- SQL Only Query --> C[LLM generates SQL]
    C --> D[Execute against database]
    D --> E[Render Data Table in UI]
    
    B -- Advanced Analysis / Plotting --> F[LLM generates Python code]
    F --> G[Execute in Subprocess Sandbox]
    G --> H[Export CSV / Save Matplotlib Chart]
    H --> I[Render Message + Chart + CSV Link in UI]
```

1. **Schema Extraction:** When connecting a database, JuliusNL queries system catalogs to extract schema descriptions (tables, columns, types).
2. **Intent Classification:** The system determines whether a query needs standard SQL or custom Python scripting to analyze the data.
3. **Execution & Fallback:**
   * **SQL Path:** The LLM generates the dialect-specific SQL. If it fails, the error message is fed back to the LLM for self-healing and correction.
   * **Python Path:** Python code is run in an isolated subprocess. Output images and CSVs are transferred to the static directory for rendering.
4. **Context Retention:** All chats are saved internally to keep the conversations interactive.
