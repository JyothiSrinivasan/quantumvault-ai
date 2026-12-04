"""
Application configuration — loaded from environment variables or .env file.
"""
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    ollama_host: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:3b"
    database_url: str = "sqlite+aiosqlite:///./quantumvault.db"
    jwt_secret: str = "change-me-in-production"
    agent_timeout_seconds: int = 30
    max_input_tokens: int = 4096
    cors_origins: list[str] = [
    	"http://localhost:7532",
    	"http://127.0.0.1:7532"
	]

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


settings = Settings()
