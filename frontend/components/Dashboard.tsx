"use client";
import React, { useEffect, useMemo, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "";

interface DecisionRow {
  train_id: string;
  state: string;
  score: number;
  reasons: string[];
}

interface StablingItem {
  track_id: string;
  train_id: string;
  position: number;
}

interface Data {
  decisions: DecisionRow[];
  stabling_plan: StablingItem[];
  generated_at: string;
}

const reasonExplanations = {
  "Cert margin >6h": "Certificate validity extends more than 6 hours beyond the service horizon.",
  "Cert margin 2–6h": "Certificate validity extends 2 to 6 hours beyond the service horizon.",
  "Cert margin <2h": "Certificate is valid for less than 2 hours beyond the service horizon, posing a risk.",
  "Cert margin unknown": "Certificate validity information is missing or incomplete.",
  "High branding debt": "The train has a high pending count of branding-related tasks (e.g., advertisements, vinyl wraps).",
  "High mileage": "The train has run significantly more kilometers than the fleet average, making it a lower priority for service.",
  "Recently cleaned": "The train was cleaned within the last 24 hours, making it a good candidate for service.",
  "Bad stabling": "The train is currently on a track that is not ideal for quick departure.",
  "Critical job open": "The train has an open critical maintenance job and cannot be used for service (IBL).",
  "Battery low": "The train's battery level is below the recommended threshold for service operation.",
  "Software update needed": "The train requires a critical software update before returning to service.",
  "Safety check pending": "A mandatory safety inspection is due before the train can be used for service.",
};

const getReasonExplanation = (reason: string) => {
  if (reasonExplanations[reason]) {
    return reasonExplanations[reason];
  }
  if (reason.startsWith("Missing certs:")) {
    return `The train is missing required safety or operational certificates from the following departments: ${reason.substring("Missing certs: ".length)}.`;
  }
  if (reason.endsWith(" cert expiring")) {
    const dept = reason.substring(0, reason.indexOf(" "));
    return `The certificate from the ${dept} department is expiring soon and will not be valid for the entire service period.`;
  }
  return reason;
};

const Badge = ({ children, color = "gray", title }: { children: any; color?: string; title?: string }) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const map = {
    green: "bg-emerald-500 text-white shadow-lg shadow-emerald-500/25",
    red: "bg-red-500 text-white shadow-lg shadow-red-500/25",
    yellow: "bg-amber-500 text-white shadow-lg shadow-amber-500/25",
    blue: "bg-blue-600 text-white shadow-lg shadow-blue-600/25",
    gray: "bg-slate-200 text-slate-700 shadow-lg shadow-slate-200/25",
    purple: "bg-purple-500 text-white shadow-lg shadow-purple-500/25",
  };
  return (
    <div className="relative inline-block">
      <span
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
        className={`inline-flex cursor-help items-center rounded-full px-3 py-1 text-xs font-semibold transition-all duration-200 hover:scale-105 ${map[color]}`}
      >
        {children}
      </span>
      {showTooltip && title && (
        <div className="absolute left-1/2 bottom-full z-50 mb-2 -translate-x-1/2 transform">
          <div className="relative min-w-[200px] max-w-[300px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs text-slate-700 shadow-xl">
            {title}
            <div className="absolute bottom-[-6px] left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 transform border-b border-r border-slate-200 bg-white"></div>
          </div>
        </div>
      )}
    </div>
  );
};

const StatePill = ({ state }: { state: string }) => {
  const color = state === "SERVICE" ? "green" : state === "STANDBY" ? "yellow" : state === "IBL" ? "red" : "gray";
  return <Badge color={color}>{state}</Badge>;
};

const Card = ({ title, value, subtitle }: { title: string; value: string | number; subtitle?: string }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-lg shadow-slate-200/50 transition-all duration-200 hover:shadow-xl hover:shadow-slate-200/75">
    <div className="text-sm font-medium text-slate-600">{title}</div>
    <div className="mt-2 text-3xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">{value}</div>
    {subtitle && <div className="mt-1 text-xs text-slate-500">{subtitle}</div>}
  </div>
);

function classNames(...cls: string[]) {
  return cls.filter(Boolean).join(" ");
}

export default function Dashboard() {
  const [serviceTarget, setServiceTarget] = useState(15);
  const [horizonHours, setHorizonHours] = useState(12);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filterState, setFilterState] = useState("ALL");
  const [search, setSearch] = useState("");
  
  // Sample data for development and testing
  const getSampleData = (): Data => {
    const trainStates = ["SERVICE", "STANDBY", "IBL"];
    const reasons = [
      ["Cert margin >6h", "Recently cleaned"],
      ["Cert margin 2–6h", "High mileage"],
      ["Cert margin <2h", "Bad stabling"],
      ["Critical job open"],
      ["Missing certs: ELEC, MECH"],
      ["ELEC cert expiring"],
      ["High branding debt"],
      ["Cert margin unknown"]
    ];
    
    // Generate sample decisions
    const decisions: DecisionRow[] = Array(20).fill(null).map((_, i) => {
      const state = trainStates[Math.floor(Math.random() * (i < 15 ? 2 : 3))]; // Bias toward SERVICE/STANDBY
      const score = Math.floor(state === "SERVICE" ? 85 + Math.random() * 15 : 
                              state === "STANDBY" ? 70 + Math.random() * 15 : 
                              40 + Math.random() * 30);
      
      return {
        train_id: `KMRL${String(i + 1).padStart(3, '0')}`,
        state,
        score,
        reasons: reasons[i % reasons.length]
      };
    });
    
    // Generate sample stabling plan
    const tracks = ["T1", "T2", "T3", "T4", "S1", "S2"];
    const stabling_plan: StablingItem[] = [];
    
    tracks.forEach(track => {
      const trainCount = track.startsWith("T") ? 4 : 2;
      for (let i = 0; i < trainCount; i++) {
        // Pick trains prioritizing SERVICE > STANDBY > IBL
        const serviceTrains = decisions.filter(d => d.state === "SERVICE").map(d => d.train_id);
        const standbyTrains = decisions.filter(d => d.state === "STANDBY").map(d => d.train_id);
        const iblTrains = decisions.filter(d => d.state === "IBL").map(d => d.train_id);
        
        const allTrains = [...serviceTrains, ...standbyTrains, ...iblTrains];
        const usedTrains = stabling_plan.map(s => s.train_id);
        const availableTrains = allTrains.filter(t => !usedTrains.includes(t));
        
        if (availableTrains.length === 0) continue;
        
        stabling_plan.push({
          track_id: track,
          train_id: availableTrains[i % availableTrains.length],
          position: i + 1
        });
      }
    });
    
    return {
      decisions,
      stabling_plan,
      generated_at: new Date().toISOString()
    };
  };

  const runOptimize = async () => {
    try {
      setLoading(true);
      setError("");
      
      // Try to fetch from API first
      if (API_BASE) {
        try {
          const res = await fetch(`${API_BASE}/optimize/run?service_target=${serviceTarget}&horizon_hours=${horizonHours}`, {
            method: "POST",
          });
          if (res.ok) {
            const json = await res.json();
            setData(json as Data);
            return;
          }
        } catch (e) {
          console.log("API fetch failed, using sample data", e);
        }
      }
      
      // If API fails or is not configured, use sample data
      setTimeout(() => {
        setData(getSampleData());
      }, 800); // Simulate network delay
      
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runOptimize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { counts, avgScore } = useMemo(() => {
    const d = Array.isArray(data?.decisions) ? data.decisions : [];
    const c = { SERVICE: 0, STANDBY: 0, IBL: 0 };
    let sum = 0;
    let n = 0;
    d.forEach((row) => {
      if (c[row.state] !== undefined) c[row.state] += 1;
      if (typeof row.score === "number") {
        sum += row.score;
        n += 1;
      }
    });
    return { counts: c, avgScore: n ? (sum / n).toFixed(1) : "-" };
  }, [data]);

  const filteredRows = useMemo(() => {
    const rows = (data && Array.isArray(data.decisions)) ? data.decisions : [];
    return rows.filter((r) => {
      const okState = filterState === "ALL" || r.state === filterState;
      const okSearch = !search || r.train_id.toLowerCase().includes(search.toLowerCase());
      return okState && okSearch;
    });
  }, [data, filterState, search]);

  const groupedStabling = useMemo(() => {
    const sp: StablingItem[] = data?.stabling_plan || [];
    const byTrack: { [key: string]: StablingItem[] } = {};
    for (const s of sp) {
      byTrack[s.track_id] = byTrack[s.track_id] || [];
      byTrack[s.track_id].push(s);
    }
    for (const k of Object.keys(byTrack)) {
      byTrack[k].sort((a, b) => a.position - b.position);
    }
    return byTrack;
  }, [data]);

  const csvUrl = `${API_BASE}/reports/run_sheet.csv?service_target=${serviceTarget}&horizon_hours=${horizonHours}`;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-100 p-6 sm:p-8">
      <div className="mx-auto max-w-7xl">
        {/* Header Section */}
        <div className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-blue-800 to-indigo-900 bg-clip-text text-transparent">
              KMRL Smart Scheduling Dashboard
            </h1>
            <p className="mt-2 text-base text-slate-600 font-medium">
              Intelligent train allocation and stabling optimization system
            </p>
          </div>
          <div className="flex items-center gap-3">
            <a
              href={csvUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-md transition-all duration-200 hover:bg-slate-50 hover:shadow-lg"
            >
              📊 Download CSV Report
            </a>
            <button
              onClick={runOptimize}
              className={classNames(
                "rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-md transition-all duration-200",
                loading 
                  ? "bg-slate-400 cursor-wait" 
                  : "bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 hover:shadow-lg hover:scale-105"
              )}
              disabled={loading}
            >
              {loading ? "🔄 Optimizing..." : "🚀 Run Optimizer"}
            </button>
          </div>
        </div>

        {/* Control Panel */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-lg shadow-slate-200/50">
            <label className="block text-sm font-semibold text-slate-700 mb-3">Service Target (Trains)</label>
            <input
              type="number"
              min={1}
              max={25}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 transition-all duration-200 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              value={serviceTarget}
              onChange={(e) => setServiceTarget(parseInt(e.target.value || "0"))}
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-lg shadow-slate-200/50">
            <label className="block text-sm font-semibold text-slate-700 mb-3">Time Horizon (Hours)</label>
            <input
              type="number"
              min={4}
              max={24}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 transition-all duration-200 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              value={horizonHours}
              onChange={(e) => setHorizonHours(parseInt(e.target.value || "0"))}
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-lg shadow-slate-200/50">
            <label className="block text-sm font-semibold text-slate-700 mb-3">Filter by State</label>
            <select
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 transition-all duration-200 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              value={filterState}
              onChange={(e) => setFilterState(e.target.value)}
            >
              <option value="ALL">All States</option>
              <option value="SERVICE">Service</option>
              <option value="STANDBY">Standby</option>
              <option value="IBL">IBL (Maintenance)</option>
            </select>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-lg shadow-slate-200/50">
            <label className="block text-sm font-semibold text-slate-700 mb-3">Search Train</label>
            <input
              placeholder="e.g., KMRL005"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 transition-all duration-200 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Stats Cards */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card title="🚇 Service Trains" value={counts.SERVICE} subtitle="Active revenue service" />
          <Card title="⏸️ Standby Trains" value={counts.STANDBY} subtitle="Ready for deployment" />
          <Card title="🔧 Maintenance (IBL)" value={counts.IBL} subtitle="Out of service" />
          <Card title="📊 Average Score" value={avgScore} subtitle="Fleet readiness index" />
        </div>

        {/* Error Display */}
        {error && (
          <div className="mb-8 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 shadow-lg">
            <strong>⚠️ Error:</strong> {error}
          </div>
        )}

        {/* Decision Table */}
        <div className="mb-8 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-4 text-base font-semibold text-white">
            🎯 Train Assignment Decisions
          </div>
          <div>
            <table className="min-w-full">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">Train ID</th>
                  <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">Status</th>
                  <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">Score</th>
                  <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">Key Factors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredRows.map((row, idx) => (
                  <tr key={row.train_id + idx} className="transition-all duration-200 hover:bg-blue-50/50">
                    <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold text-slate-900">{row.train_id}</td>
                    <td className="whitespace-nowrap px-6 py-4"><StatePill state={row.state} /></td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-slate-700">{row.score}</td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-2">
                        {(row.reasons || []).map((r, i) => (
                          <Badge
                            key={i}
                            color={r.includes("margin >") || r.includes("cleaned") ? "green" : r.includes("expiring") || r.includes("job open") || r.includes("Bad") || r.includes("mileage") || r.includes("Missing") ? "red" : "gray"}
                            title={getReasonExplanation(r)}
                          >
                            {r}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Stabling Plan */}
        <div className="mb-12 rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="bg-gradient-to-r from-emerald-600 to-green-600 px-6 py-4 text-base font-semibold text-white">
            🚉 Stabling Plan (Service Priority)
          </div>
          {Object.keys(groupedStabling).length === 0 ? (
            <div className="p-8 text-center text-slate-500 font-medium">
              📋 No stabling plan available yet
            </div>
          ) : (
            <div className="p-6">
              {/* Main Tracks */}
              <div className="mb-8">
                <h3 className="mb-4 text-lg font-bold text-slate-800 flex items-center gap-2">
                  🛤️ Primary Departure Tracks
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {['T1', 'T2'].map((mainTrack) => (
                    <div key={mainTrack} className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                      <div className="mb-3 text-sm font-bold text-emerald-800">Track {mainTrack}</div>
                      <div className="flex flex-wrap gap-2">
                        {(groupedStabling[mainTrack] || []).map((s) => (
                          <div key={`${mainTrack}-${s.train_id}`} className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm shadow-sm">
                            <span className="rounded-md bg-emerald-500 px-2 py-0.5 text-xs font-bold text-white">{s.position}</span>
                            <span className="font-semibold text-emerald-800">{s.train_id}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Other Tracks */}
              {Object.keys(groupedStabling).some(track => !['T1', 'T2'].includes(track)) && (
                <div>
                  <h3 className="mb-4 text-lg font-bold text-slate-800 flex items-center gap-2">
                    🚃 Secondary Tracks
                  </h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {Object.entries(groupedStabling)
                      .filter(([track]) => !['T1', 'T2'].includes(track))
                      .map(([track, items]) => (
                        <div key={track} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                          <div className="mb-3 text-sm font-bold text-slate-700">Track {track}</div>
                          <div className="flex flex-wrap gap-2">
                            {items.map((s) => (
                              <div key={`${track}-${s.train_id}`} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm">
                                <span className="rounded-md bg-slate-500 px-2 py-0.5 text-xs font-bold text-white">{s.position}</span>
                                <span className="font-semibold text-slate-700">{s.train_id}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pb-8 text-center text-sm text-slate-500">
          Generated at: <span className="font-mono font-medium">{data?.generated_at || "—"}</span>
        </div>
      </div>
    </div>
  );
}
