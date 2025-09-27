
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import List, Dict, Any, Tuple
import pandas as pd

@dataclass
class TrainDecision:
    train_id: str
    state: str  # SERVICE | STANDBY | IBL
    score: float
    reasons: List[str]

def parse_ts(x: str):
    if pd.isna(x) or x == "":
        return None
    return pd.to_datetime(x)

def certificates_ok_through(cert_df: pd.DataFrame, train_id: str, service_end: pd.Timestamp) -> Tuple[bool, list]:
    """All required departments must have valid_to >= service_end"""
    reasons = []
    req_depts = {"RS", "SIG", "TEL"}
    certs = cert_df[cert_df["train_id"] == train_id]
    depts = set(certs["dept"].unique())
    missing = req_depts - depts
    if missing:
        reasons.append(f"Missing certs: {', '.join(sorted(missing))}")
        return False, reasons
    latest_valid_to = certs.groupby("dept")["valid_to"].max()
    for d in req_depts:
        vt = latest_valid_to.get(d)
        if pd.isna(vt) or vt < service_end:
            reasons.append(f"{d} cert expiring")
            return False, reasons
    return True, reasons

def has_critical_open_job(jobs_df: pd.DataFrame, train_id: str) -> bool:
    jj = jobs_df[(jobs_df["train_id"] == train_id) & (jobs_df["critical"] == True) & (jobs_df["status"] == "OPEN")]
    return len(jj) > 0

def margin_score(cert_df: pd.DataFrame, train_id: str, service_end: pd.Timestamp, reasons: List[str]) -> int:
    # smallest margin across depts
    certs = cert_df[cert_df["train_id"] == train_id]
    margins = (certs["valid_to"] - service_end).dt.total_seconds() / 3600.0
    if len(margins) == 0 or margins.isna().any():
        reasons.append("Cert margin unknown")
        return 1
    min_margin = margins.min()
    if min_margin > 6:
        reasons.append("Cert margin >6h")
        return 5
    if min_margin >= 2:
        reasons.append("Cert margin 2–6h")
        return 3
    reasons.append("Cert margin <2h")
    return 1

def branding_score(branding_df: pd.DataFrame, train_id: str, reasons: List[str]) -> int:
    b = branding_df[branding_df["train_id"] == train_id]
    if len(b) == 0:
        return 0
    # compute "debt" = target - delivered; max across rows
    b = b.assign(debt=b["target_value"] - b["delivered_value"])
    if b["debt"].max() <= 0:
        return 0
    # mark top 30% debt as high priority
    debts = branding_df.assign(debt=branding_df["target_value"] - branding_df["delivered_value"])["debt"]
    threshold = debts.quantile(0.70) if len(debts) > 0 else 0
    if b["debt"].max() >= threshold:
        reasons.append("High branding debt")
        return 3
    return 1

def mileage_penalty(mileage_df: pd.DataFrame, train_id: str, reasons: List[str]) -> int:
    # penalize if avg subsystem km > median + 15%
    if len(mileage_df) == 0:
        return 0
    agg = mileage_df.groupby("train_id")["km_total"].mean()
    if train_id not in agg.index:
        return 0
    fleet_median = agg.median()
    val = agg.loc[train_id]
    if val > 1.15 * fleet_median:
        reasons.append("High mileage")
        return 2
    return 0

def clean_bonus(clean_df: pd.DataFrame, train_id: str, now: pd.Timestamp, reasons: List[str]) -> int:
    # If cleaned within last 24h → +2, else 0. For demo, we infer from last slot end containing the train (optional).
    if "train_id" not in clean_df.columns:
        return 0
    rows = clean_df[(clean_df["train_id"] == train_id)]
    if len(rows) == 0:
        return 0
    last_end = rows["end_time"].max()
    if pd.isna(last_end):
        return 0
    if now - last_end <= pd.Timedelta(hours=24):
        reasons.append("Recently cleaned")
        return 2
    return 0

def stabling_penalty(stabling_df: pd.DataFrame, train_id: str, reasons: List[str]) -> int:
    # If current track not preferred → −1 (demo; real uses geometry & moves)
    row = stabling_df[stabling_df["train_id"] == train_id]
    if len(row) == 0:
        return 0
    if not bool(row["preferred_for_departure"].iloc[0]):
        reasons.append("Bad stabling")
        return 1
    return 0

def greedy_schedule(
    trains: List[str],
    cert_df: pd.DataFrame,
    jobs_df: pd.DataFrame,
    branding_df: pd.DataFrame,
    mileage_df: pd.DataFrame,
    cleaning_df: pd.DataFrame,
    stabling_current_df: pd.DataFrame,
    service_target: int,
    horizon_hours: int = 12,
) -> Dict[str, Any]:
    now = pd.Timestamp.now()
    service_end = now + pd.Timedelta(hours=horizon_hours)

    decisions: List[TrainDecision] = []
    candidates: List[TrainDecision] = []

    # Pre-filter
    for t in trains:
        ok, cert_reasons = certificates_ok_through(cert_df, t, service_end)
        crit_open = has_critical_open_job(jobs_df, t)
        if not ok or crit_open:
            reasons = []
            reasons.extend(cert_reasons)
            if crit_open:
                reasons.append("Critical job open")
            state = "IBL" if crit_open else "STANDBY"
            decisions.append(TrainDecision(t, state, 0, reasons))
            continue

        # scoring
        reasons = []
        score = 0
        score += margin_score(cert_df, t, service_end, reasons)         # +5/+3/+1
        score += branding_score(branding_df, t, reasons)                # +3 or +1 if debt>0
        score -= mileage_penalty(mileage_df, t, reasons)                # -0/-2
        score += clean_bonus(cleaning_df, t, now, reasons)              # +0/+2
        score -= stabling_penalty(stabling_current_df, t, reasons)      # -0/-1
        candidates.append(TrainDecision(t, "CANDIDATE", score, reasons))

    # Pick service
    svc_sorted = sorted(candidates, key=lambda d: d.score, reverse=True)[:service_target]
    svc_ids = {d.train_id for d in svc_sorted}
    for d in svc_sorted:
        d.state = "SERVICE"
        decisions.append(d)
    for d in candidates:
        if d.train_id not in svc_ids:
            d.state = "STANDBY"
            decisions.append(d)

    # Build simple stabling plan: put SERVICE trains first on preferred tracks (if provided)
    stabling_plan = []

    # Define mainline tracks explicitly
    mainline_tracks = ['T1', 'T2']

    pref = stabling_current_df[stabling_current_df["preferred_for_departure"] == True]["track_id"].unique().tolist()
    nonpref = stabling_current_df[stabling_current_df["preferred_for_departure"] == False]["track_id"].unique().tolist()

    # Ensure mainline tracks are first in order
    tracks_order = [t for t in mainline_tracks if t in pref] + \
                   [t for t in mainline_tracks if t in nonpref] + \
                   [t for t in pref if t not in mainline_tracks] + \
                   [t for t in nonpref if t not in mainline_tracks]

    pos = 1
    ti = 0
    for t in [d.train_id for d in svc_sorted]:
        track = tracks_order[ti % max(1, len(tracks_order))] if len(tracks_order) else f"T{(ti%2)+1}"
        stabling_plan.append({"train_id": t, "track_id": track, "position": pos})
        ti += 1
        pos += 1

    # Sort decisions for output
    out = sorted(decisions, key=lambda d: (d.state != "SERVICE", d.state != "STANDBY", -d.score, d.train_id))
    return {
        "generated_at": now.isoformat(),
        "service_target": service_target,
        "decisions": [d.__dict__ for d in out],
        "stabling_plan": stabling_plan,
    }
