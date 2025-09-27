from fastapi import FastAPI
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
from pathlib import Path
from optimizer import greedy_schedule

# === FastAPI app ===
app = FastAPI(title="KMRL Smart Scheduling API")

# === Root route ===
@app.get("/")
def root():
    return {"message": "🚇 Smart Scheduling Backend is running"}

# === CORS setup (for frontend access) ===
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Update if needed
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# === Directory for input CSV files ===
DATA_DIR = Path(__file__).parent / "sample_data"

# === Helper: Load a CSV safely ===
def load_csv(name: str) -> pd.DataFrame:
    p = DATA_DIR / name
    if p.exists():
        df = pd.read_csv(p)
        # Convert time columns if present
        for col in ["valid_from", "valid_to", "start_time", "end_time", "due"]:
            if col in df.columns:
                df[col] = pd.to_datetime(df[col], errors="coerce")
        return df
    return pd.DataFrame()

# === Health check route ===
@app.get("/health")
def health():
    return {"ok": True}

# === POST: Run optimizer ===
@app.post("/optimize/run")
def run_optimize(service_target: int = 15, horizon_hours: int = 12):
    trains = load_csv("trains.csv")["train_id"].tolist()
    certs = load_csv("certificates.csv")
    jobs = load_csv("job_cards.csv")
    branding = load_csv("branding.csv")
    mileage = load_csv("mileage.csv")
    cleaning = load_csv("cleaning_slots.csv")
    stabling = load_csv("stabling_current.csv")

    out = greedy_schedule(
        trains, certs, jobs, branding, mileage, cleaning, stabling,
        service_target, horizon_hours
    )
    return JSONResponse(out)

# === GET: Export run sheet as CSV ===
@app.get("/reports/run_sheet.csv")
def run_sheet_csv(service_target: int = 15, horizon_hours: int = 12):
    trains = load_csv("trains.csv")["train_id"].tolist()
    certs = load_csv("certificates.csv")
    jobs = load_csv("job_cards.csv")
    branding = load_csv("branding.csv")
    mileage = load_csv("mileage.csv")
    cleaning = load_csv("cleaning_slots.csv")
    stabling = load_csv("stabling_current.csv")

    out = greedy_schedule(
        trains, certs, jobs, branding, mileage, cleaning, stabling,
        service_target, horizon_hours
    )

    # Convert decisions to CSV
    rows = []
    for d in out["decisions"]:
        rows.append({
            "train_id": d["train_id"],
            "state": d["state"],
            "score": d["score"],
            "reasons": "; ".join(d["reasons"]),
        })
    df = pd.DataFrame(rows)
    csv = df.to_csv(index=False)
    return PlainTextResponse(csv, media_type="text/csv")
