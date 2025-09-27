
# KMRL Smart Scheduling – Full-Stack Prototype

This bundle contains:
- **backend/** (FastAPI) – optimizer + sample data
- **frontend/** (Next.js + Tailwind) – dashboard UI

## Quick Start

### 1) Backend
```bash
cd backend
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app:app --reload --port 8000
```

### 2) Frontend
```bash
cd frontend
cp .env.local.example .env.local   # points to http://localhost:8000
npm install
npm run dev
# visit http://localhost:3000
```

You’ll see: KPI cards, filterable **Decision Table** with reasons, and **Stabling Plan**, pulling live data from the backend.
