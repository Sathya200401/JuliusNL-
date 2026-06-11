import os
import uuid
from typing import List, Optional
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from pydantic import BaseModel

from config import settings
from models import init_db, SessionLocal, DBConnection, ChatSession, ChatMessage
from db_connector import db_connector
from agent_coordinator import agent_coordinator, STATIC_DIR

# Initialize internal database tables
init_db()

app = FastAPI(title=settings.APP_NAME, version="1.0.0")

# CORS middleware config for Next.js frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Set specific domain in prod, e.g. ["http://localhost:3000"]
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files to serve generated charts and CSV downloads
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

# Dependency to get DB session
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# Pydantic Schemas for validation
class ConnectionCreate(BaseModel):
    name: str
    conn_str: str
    db_type: str  # 'sqlite', 'postgresql', 'mysql'

class SessionCreate(BaseModel):
    name: str
    db_connection_id: int

class ChatRequest(BaseModel):
    session_id: str
    query: str

class SettingsUpdate(BaseModel):
    api_key: str

class ExecuteSqlRequest(BaseModel):
    session_id: str
    sql_query: str

# Endpoints

@app.get("/api/settings")
def get_settings():
    """Check if the Gemini API key is configured."""
    return {"api_key_configured": bool(settings.GEMINI_API_KEY)}

@app.post("/api/settings")
def update_settings(payload: SettingsUpdate):
    """Dynamically set and persist the Gemini API key."""
    if not payload.api_key.strip():
        raise HTTPException(status_code=400, detail="API key cannot be empty.")
    
    settings.GEMINI_API_KEY = payload.api_key
    
    # Configure google-generativeai SDK
    import google.generativeai as genai
    genai.configure(api_key=payload.api_key)
    
    # Persist in .env file in the backend directory
    env_path = settings.BASE_DIR / ".env"
    try:
        with open(env_path, "w", encoding="utf-8") as f:
            f.write(f"GEMINI_API_KEY={payload.api_key.strip()}\n")
    except Exception as e:
        print(f"Error saving API key to .env: {e}")
        
    return {"success": True, "api_key_configured": True}

@app.get("/")
def read_root():
    return {"message": "NL2SQL & Julius AI backend running successfully."}

@app.post("/api/connect")
def connect_db(payload: ConnectionCreate, db: Session = Depends(get_db)):
    """Test connection string and register a database source."""
    success, formatted_conn_str = db_connector.test_connection(payload.conn_str)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Connection test failed: {formatted_conn_str}"
        )
    
    # Encrypt the connection string
    encrypted_conn = db_connector.encrypt_connection_string(formatted_conn_str)
    
    new_connection = DBConnection(
        name=payload.name,
        conn_str_encrypted=encrypted_conn,
        db_type=payload.db_type
    )
    db.add(new_connection)
    db.commit()
    db.refresh(new_connection)
    
    return {
        "success": True,
        "connection_id": new_connection.id,
        "name": new_connection.name,
        "db_type": new_connection.db_type
    }

@app.post("/api/upload-csv")
def upload_csv(
    name: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db)
):
    """Upload a CSV, load it into a local SQLite table, and register the connection."""
    if not file.filename.endswith(".csv"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only CSV files are supported."
        )
        
    # Generate unique paths inside backend DATA directory
    from config import DATA_DIR
    file_id = uuid.uuid4().hex
    csv_storage_path = DATA_DIR / f"{file_id}.csv"
    sqlite_db_path = DATA_DIR / f"csv_data_{file_id}.db"
    
    try:
        # Save uploaded CSV locally
        with open(csv_storage_path, "wb") as buffer:
            shutil_copy = file.file
            # Read and write chunks
            while chunk := shutil_copy.read(1024 * 1024):
                buffer.write(chunk)
                
        # Clean table name (alphanumeric + underscore)
        table_name = "".join(e for e in name if e.isalnum() or e == "_").lower()
        if not table_name:
            table_name = "csv_table"
            
        # Ingest CSV to SQLite database
        conn_str = db_connector.load_csv_to_sqlite(
            csv_path=str(csv_storage_path),
            table_name=table_name,
            db_path=str(sqlite_db_path)
        )
        
        # Save connection details in metadata DB
        encrypted_conn = db_connector.encrypt_connection_string(conn_str)
        new_connection = DBConnection(
            name=f"{name} (CSV)",
            conn_str_encrypted=encrypted_conn,
            db_type="csv"
        )
        db.add(new_connection)
        db.commit()
        db.refresh(new_connection)
        
        # Clean up CSV source to save space (since data is already loaded in SQLite)
        if csv_storage_path.exists():
            csv_storage_path.unlink()
            
        return {
            "success": True,
            "connection_id": new_connection.id,
            "name": new_connection.name,
            "table_name": table_name,
            "db_type": "csv"
        }
    except Exception as e:
        # Clean up files if error occurs
        if csv_storage_path.exists():
            csv_storage_path.unlink()
        if sqlite_db_path.exists():
            sqlite_db_path.unlink()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"CSV processing failed: {str(e)}"
        )

@app.delete("/api/connections/{connection_id}")
def delete_connection(connection_id: int, db: Session = Depends(get_db)):
    """Remove a database connection and its linked chat sessions."""
    conn = db.query(DBConnection).filter(DBConnection.id == connection_id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Database connection not found.")
    db.delete(conn)
    db.commit()
    return {"success": True, "deleted_id": connection_id}

@app.get("/api/connections")
def list_connections(db: Session = Depends(get_db)):
    """List all connected databases."""
    connections = db.query(DBConnection).all()
    return [
        {
            "id": conn.id,
            "name": conn.name,
            "db_type": conn.db_type,
            "created_at": conn.created_at
        } for conn in connections
    ]

@app.get("/api/schema/{connection_id}")
def get_schema(connection_id: int, db: Session = Depends(get_db)):
    """Get metadata schema for a connection."""
    conn = db.query(DBConnection).filter(DBConnection.id == connection_id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Database connection not found.")
        
    try:
        engine = db_connector.get_engine(conn.conn_str_encrypted)
        schema = db_connector.get_db_schema(engine)
        return {"success": True, "schema": schema}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch schema: {str(e)}")

@app.post("/api/sessions")
def create_session(payload: SessionCreate, db: Session = Depends(get_db)):
    """Create a new chat session linked to a database connection."""
    conn = db.query(DBConnection).filter(DBConnection.id == payload.db_connection_id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Database connection not found.")
        
    session_id = str(uuid.uuid4())
    new_session = ChatSession(
        id=session_id,
        name=payload.name,
        db_connection_id=payload.db_connection_id
    )
    db.add(new_session)
    db.commit()
    
    return {
        "success": True,
        "session_id": session_id,
        "name": new_session.name,
        "db_connection_id": new_session.db_connection_id
    }

@app.delete("/api/sessions/{session_id}")
def delete_session(session_id: str, db: Session = Depends(get_db)):
    """Delete a chat session and all of its messages."""
    session = db.query(ChatSession).filter(ChatSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found.")
    db.delete(session)
    db.commit()
    return {"success": True, "deleted_session_id": session_id}

@app.get("/api/sessions")
def list_sessions(db: Session = Depends(get_db)):
    """List all active chat sessions."""
    sessions = db.query(ChatSession).all()
    return [
        {
            "session_id": s.id,
            "name": s.name,
            "db_connection_id": s.db_connection_id,
            "created_at": s.created_at
        } for s in sessions
    ]

@app.get("/api/sessions/{session_id}/messages")
def get_messages(session_id: str, db: Session = Depends(get_db)):
    """Get message history for a session."""
    messages = db.query(ChatMessage).filter(ChatMessage.session_id == session_id).order_by(ChatMessage.created_at.asc()).all()
    
    result = []
    for msg in messages:
        import json
        sql_res = None
        if msg.sql_results:
            try:
                sql_res = json.loads(msg.sql_results)
            except Exception:
                sql_res = None
                
        result.append({
            "id": msg.id,
            "role": msg.role,
            "content": msg.content,
            "sql_query": msg.sql_query,
            "sql_results": sql_res,
            "python_code": msg.python_code,
            "python_stdout": msg.python_stdout,
            "python_stderr": msg.python_stderr,
            "chart_url": f"/static/{msg.chart_filename}" if msg.chart_filename else None,
            "csv_url": f"/static/{msg.csv_filename}" if msg.csv_filename else None,
            "created_at": msg.created_at
        })
    return result

@app.post("/api/execute-sql")
def execute_sql(payload: ExecuteSqlRequest, db: Session = Depends(get_db)):
    """Execute edited SQL and return results as a new assistant message."""
    session = db.query(ChatSession).filter(ChatSession.id == payload.session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found.")

    conn = db.query(DBConnection).filter(DBConnection.id == session.db_connection_id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Database connection linked to session not found.")

    if not payload.sql_query.strip():
        raise HTTPException(status_code=400, detail="SQL query cannot be empty.")

    try:
        return agent_coordinator.execute_sql(
            session_id=payload.session_id,
            sql_query=payload.sql_query.strip(),
            encrypted_conn_str=conn.conn_str_encrypted,
            db=db,
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"SQL execution failed: {str(e)}",
        )

@app.post("/api/chat")
def chat(payload: ChatRequest, db: Session = Depends(get_db)):
    """Post user query and trigger NL2SQL / Python execution agent."""
    session = db.query(ChatSession).filter(ChatSession.id == payload.session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found.")
        
    conn = db.query(DBConnection).filter(DBConnection.id == session.db_connection_id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Database connection linked to session not found.")
        
    # Save user message first
    user_message = ChatMessage(
        session_id=payload.session_id,
        role="user",
        content=payload.query
    )
    db.add(user_message)
    db.commit()
    
    # Process query through coordinator
    try:
        response = agent_coordinator.process_query(
            session_id=payload.session_id,
            user_query=payload.query,
            encrypted_conn_str=conn.conn_str_encrypted,
            db_type=conn.db_type,
            db=db
        )
        return response
    except Exception as e:
        # Fallback assistant error response
        error_msg = f"An unexpected coordinator error occurred: {str(e)}"
        assistant_message = ChatMessage(
            session_id=payload.session_id,
            role="assistant",
            content=error_msg
        )
        db.add(assistant_message)
        db.commit()
        return {
            "success": False,
            "content": error_msg,
            "intent": "SQL_ONLY"
        }
