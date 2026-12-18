# AI Travel Planner Assistant

Polyglot travel planning application built on a **Spring Boot + Python AI/ML** microservice architecture with a browser UI served directly from Spring Boot.

## Repository Structure

- `backend/` — **Spring Boot 4.2 (Java 25)** REST API with stateless JWT authentication, Spring Data JPA + MySQL persistence, Swagger/OpenAPI docs, static frontend hosting, and `RestClient` gateway (port `8080`).
- `ai-service/` — Pure JSON **FastAPI + Uvicorn** internal AI/ML microservice (port `5001`) handling ML transport prediction (`models/transport_model.pkl`), Gemini LLM chat/replanning, and route/budget orchestration.
- `frontend/` — Static HTML/CSS/JS frontend (`index.html`, `login.html`, `search.html`, `result.html`, `chat.html`) connected to Spring Boot JWT + REST APIs.

---

## Running the Full Application

### 1. Start the Python AI/ML Service (port `5001`)
```powershell
.\.venv\Scripts\python.exe -m uvicorn app:app --app-dir ai-service --host 127.0.0.1 --port 5001 --reload
```
- FastAPI Swagger docs: **http://127.0.0.1:5001/docs**

### 2. Start the Spring Boot Backend (port `8080`)
Ensure MySQL is running and set your database password (and optionally `JWT_SECRET`):
```powershell
$env:DB_PASSWORD="your_mysql_password"
mvn -f backend\pom.xml spring-boot:run
```
- Web App UI: **http://127.0.0.1:8080/**
- Spring Boot Swagger UI: **http://127.0.0.1:8080/swagger-ui.html**

---

## Spring Boot REST API Endpoints

### Public Endpoints
| Method | Path | Purpose |
|---|---|---|
| `GET` | `/`, `/*.html`, `/static/**` | Web frontend pages and assets |
| `GET` | `/api/health` | Backend + Python AI service health check |
| `POST` | `/api/auth/register` | Register user and receive JWT Bearer token |
| `POST` | `/api/auth/login` | Authenticate user and receive JWT Bearer token |

### Protected Endpoints (`Authorization: Bearer <token>`)
| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/auth/me` | Fetch current authenticated user profile |
| `POST` | `/api/trips` | Generate AI trip plan (via Python) and persist for user |
| `GET` | `/api/trips` | List authenticated user's saved trips |
| `GET` | `/api/trips/{id}` | Fetch user-owned trip plan by ID |
| `DELETE` | `/api/trips/{id}` | Delete user-owned trip and its chat history |
| `POST` | `/api/chat` | Send chat message (`tripId` optional; persists history & replans) |
| `GET` | `/api/trips/{id}/messages` | Fetch persisted chat history for a user-owned trip |

---

## Running Automated Tests

- **Python AI service:**
  ```powershell
  .\.venv\Scripts\python.exe -m unittest discover -s ai-service\tests -v
  ```
- **Spring Boot backend (H2 test profile):**
  ```powershell
  mvn -f backend\pom.xml test
  ```
+