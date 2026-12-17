"""Tạo LLM theo nhà cung cấp trong .env (Gemini / OpenAI / Ollama)."""
from config import GEMINI_MODEL, LLM_PROVIDER, OLLAMA_MODEL, OPENAI_MODEL


def make_llm(temperature: float, provider: str = "", model: str = ""):
    """provider/model để trống = dùng cấu hình chung. Giám khảo lần 2 có thể dùng model khác (EXAMINER_*)."""
    provider = (provider or LLM_PROVIDER).lower()
    if provider == "openai":
        from langchain_openai import ChatOpenAI  # pip install langchain-openai
        return ChatOpenAI(model=model or OPENAI_MODEL, temperature=temperature)
    if provider == "ollama":
        from langchain_ollama import ChatOllama  # pip install langchain-ollama
        return ChatOllama(model=model or OLLAMA_MODEL, temperature=temperature)
    from langchain_google_genai import ChatGoogleGenerativeAI
    return ChatGoogleGenerativeAI(model=model or GEMINI_MODEL, temperature=temperature)


def as_text(content) -> str:
    """Một số model trả content dạng list các phần; gộp lại thành chuỗi."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in content)
    return str(content)
