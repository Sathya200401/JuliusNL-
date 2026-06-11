from datetime import datetime
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, create_engine
from sqlalchemy.orm import declarative_base, relationship, sessionmaker
from config import settings

Base = declarative_base()

class DBConnection(Base):
    __tablename__ = "db_connections"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    conn_str_encrypted = Column(Text, nullable=False)
    db_type = Column(String(50), nullable=False)  # 'sqlite', 'postgresql', 'mysql', 'csv'
    created_at = Column(DateTime, default=datetime.utcnow)
    
    chats = relationship("ChatSession", back_populates="connection", cascade="all, delete-orphan")

class ChatSession(Base):
    __tablename__ = "chat_sessions"
    
    id = Column(String(100), primary_key=True)
    name = Column(String(200), nullable=False)
    db_connection_id = Column(Integer, ForeignKey("db_connections.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    
    connection = relationship("DBConnection", back_populates="chats")
    messages = relationship("ChatMessage", back_populates="session", cascade="all, delete-orphan")

class ChatMessage(Base):
    __tablename__ = "chat_messages"
    
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String(100), ForeignKey("chat_sessions.id"), nullable=False)
    role = Column(String(20), nullable=False)  # 'user', 'assistant'
    content = Column(Text, nullable=False)
    
    # Payload for NL2SQL
    sql_query = Column(Text, nullable=True)
    sql_results = Column(Text, nullable=True)  # JSON String of list of dicts
    
    # Payload for Python analysis (Julius AI)
    python_code = Column(Text, nullable=True)
    python_stdout = Column(Text, nullable=True)
    python_stderr = Column(Text, nullable=True)
    chart_filename = Column(String(200), nullable=True)  # e.g., 'chart_123.png'
    csv_filename = Column(String(200), nullable=True)    # e.g., 'data_123.csv'
    
    created_at = Column(DateTime, default=datetime.utcnow)
    
    session = relationship("ChatSession", back_populates="messages")

# Setup sqlite engine for metadata DB
engine = create_engine(settings.DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def init_db():
    Base.metadata.create_all(bind=engine)
