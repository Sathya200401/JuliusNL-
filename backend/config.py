import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict
from cryptography.fernet import Fernet

# Determine base paths
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SANDBOX_DIR = BASE_DIR / "sandbox"

# Ensure directories exist
DATA_DIR.mkdir(parents=True, exist_ok=True)
SANDBOX_DIR.mkdir(parents=True, exist_ok=True)

class Settings(BaseSettings):
    # Paths
    BASE_DIR: Path = BASE_DIR
    DATA_DIR: Path = DATA_DIR
    SANDBOX_DIR: Path = SANDBOX_DIR

    # App Settings
    APP_NAME: str = "NL2SQL-Julius-AI"
    DEBUG: bool = True
    
    # LLM Settings (Google Gemini)
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-1.5-flash"  # Default model, can also be gemini-2.0-flash when available
    MAX_CONVERSATION_HISTORY: int = 10
    MAX_SQL_ROWS: int = 1000
    
    # Internal database for app metadata (users, db connections, chats)
    DATABASE_URL: str = f"sqlite:///{DATA_DIR}/app_metadata.db"
    
    # Encryption key for storing target DB connection strings
    ENCRYPTION_KEY: str = ""
    
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

    def get_encryption_key(self) -> bytes:
        """Get or generate encryption key."""
        if self.ENCRYPTION_KEY:
            return self.ENCRYPTION_KEY.encode()
        
        # If no key in env, try to read/generate a persistent local key file
        key_file = DATA_DIR / "secret.key"
        if key_file.exists():
            return key_file.read_bytes()
        
        new_key = Fernet.generate_key()
        key_file.write_bytes(new_key)
        return new_key

# Instantiate settings
settings = Settings()
