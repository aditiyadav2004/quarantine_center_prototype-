/*
Quarantine Center Prototype (Single-file React component)

How to use / Deploy (quick):
1. Create a new Vite + React or Next.js app (recommended: Vite for single-file demo).
   - Vite: `npm create vite@latest quarantine-proto -- --template react`
   - cd quarantine-proto && npm install
2. Install Tailwind (optional) or include a CDN in index.html. This file uses Tailwind classes.
   - For quick deploy without Tailwind: remove class names or add Tailwind via their install guide.
3. Replace src/App.jsx with the contents of this file (remove this comment block at top if you like).
4. Run locally: `npm run dev`. Deploy to Vercel by pushing to GitHub and importing the repo in Vercel.

Notes: This is a functional prototype built for demonstration only. It uses localStorage as a fake backend
so you can run it immediately. It includes:
 - Nurse workflow: record a temperature for a patient on a calendar day
 - Doctor workflow: mark doctor visit for a patient on the same day
 - Dashboard shows which patients are missing temperature or doctor visit for TODAY
 - Automatic detection of "3 full days without fever" (i.e., 3 consecutive dates with maxTemp < 100.4F)
 - Admin can discharge patients when doctor flags them as ready or auto-suggests discharges
 - Basic performance metrics: mortality rate and success rate (based on sample outcomes you can update)
 - Room capacity (74 patients supported in sample data)

Fever rule used: fever is temperature >= 100.4 F (38.0 C). A "full day without fever" is when the day's recorded all temps are < 100.4.
A patient is considered cured when they have reported 3 consecutive full days without fever (the app checks recorded daily max temps).

-- End of instructions --
*/

import React, { useEffect, useMemo, useState } from "react";

// Helper functions
const TODAY = (() => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
})();

function uid(prefix = "id") {
  return prefix + "_" + Math.random().toString(36).slice(2, 9);
}

const FEVER_THRESHOLD_F = 100.4; // F

// Sample seed of patients (up to 10 in example; you can expand to 74)
function seedPatients(count = 20) {
  const arr = [];
  for (let i = 1; i <= count; i++) {
    arr.push({
      id: uid("p"),
      bed: i,
      name: `Patient ${i}`,
      age: 30 + (i % 20),
      admittedAt: new Date(Date.now() - (i % 10) * 24 * 3600 * 1000).toISOString(),
      tempRecords: {}, // date -> array of temps
      doctorVisits: {}, // date -> { by: "Doc A" , note }
      status: "admitted", // admitted | discharged | deceased
      outcome: null, // success | deceased | null
    });
  }
  return arr;
}

function loadState() {
  try {
    const raw = localStorage.getItem("qc_state_v1");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function saveState(state) {
  localStorage.setItem("qc_state_v1", JSON.stringify(state));
}

// Utility: returns last N dates including today in YYYY-MM-DD
function lastNDates(n) {
  const res = [];
  for (let i = 0; i < n; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    d.setHours(0, 0, 0, 0);
    res.push(d.toISOString().slice(0, 10));
  }
  return res;
}

export default function App() {
  // initialize state from localStorage or seed
  const [state, setState] = useState(() => {
    const s = loadState();
    if (s) return s;
    const patients = seedPatients(30); // change to 74 if you want
    return { patients, nurses: ["Nurse A", "Nurse B"], doctors: ["Dr. Rao", "Dr. Mehta"], settings: { capacity: 74 } };
  });

  const [view, setView] = useState("dashboard");
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [role, setRole] = useState("nurse"); // nurse | doctor | admin
  const [filter, setFilter] = useState("");

  useEffect(() => {
    saveState(state);
  }, [state]);

  // Derived lists
  const occupancy = useMemo(() => state.patients.filter(p => p.status === "admitted").length, [state.patients]);

  // Helper: log temperature for patient for date
  function addTemp(patientId, date, temp, nurse) {
    setState(prev => {
      const patients = prev.patients.map(p => {
        if (p.id !== patientId) return p;
        const tr = { ...p.tempRecords };
        const arr = tr[date] ? [...tr[date]] : [];
        arr.push({ value: Number(temp), time: new Date().toISOString(), nurse });
        tr[date] = arr;
        return { ...p, tempRecords: tr };
      });
      return { ...prev, patients };
    });
  }

  // Helper: mark doctor visit
  function markDoctorVisit(patientId, date, doctor, note = "") {
    setState(prev => {
      const patients = prev.patients.map(p => {
        if (p.id !== patientId) return p;
        const dr = { ...p.doctorVisits };
        dr[date] = { doctor, note, at: new Date().toISOString() };
        return { ...p, doctorVisits: dr };
      });
      return { ...prev, patients };
    });
  }

  // Helper: compute whether a date had fever (true if any reading >= threshold)
  function dateHadFever(tempArr = []) {
    if (!tempArr || tempArr.length === 0) return true; // if no reading -> unknown -> treated as having fever risk
    return tempArr.some(t => Number(t.value) >= FEVER_THRESHOLD_F);
  }

  // Check 3 consecutive previous days without fever
  function hasThreeConsecutiveFeverFreeDays(patient) {
    const dates = lastNDates(7); // check last 7 days, but need 3 consecutive anywhere ending today or earlier
    let count = 0;
    // look backwards from today
    for (let i = 0; i < dates.length; i++) {
      const d = dates[i];
      const arr = patient.tempRecords[d] || [];
      const hadFever = dateHadFever(arr);
      if (!hadFever) {
        count += 1;
      } else {
        count = 0;
      }
      if (count >= 3) return true;
    }
    return false;
  }

  function suggestedForDischarge(patient) {
    if (patient.status !== "admitted") return false;
    return hasThreeConsecutiveFeverFreeDays(patient);
  }

  function dischargePatient(patientId, outcome = "success") {
    setState(prev => {
      const patients = prev.patients.map(p => {
        if (p.id !== patientId) return p;
        return { ...p, status: "discharged", outcome, dischargedAt: new Date().toISOString() };
      });
      return { ...prev, patients };
    });
  }

  function markDeceased(patientId) {
    setState(prev => {
      const patients = prev.patients.map(p => {
        if (p.id !== patientId) return p;
        return { ...p, status: "deceased", outcome: "deceased", deceasedAt: new Date().toISOString() };
      });
      return { ...prev, patients };
    });
  }

  // Patient list filtering
  const visiblePatients = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return state.patients.filter(p => {
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || String(p.bed).includes(q);
    }).slice(0, 200);
  }, [state.patients, filter]);

  // Dashboard metrics
  const metrics = useMemo(() => {
    const total = state.patients.length;
    const admitted = state.patients.filter(p => p.status === "admitted").length;
    const discharged = state.patients.filter(p => p.status === "discharged").length;
    const deceased = state.patients.filter(p => p.status === "deceased").length;
    const success = state.patients.filter(p => p.outcome === "success").length;
    const mortalityRate = total === 0 ? 0 : (deceased / total) * 100;
    const successRate = total === 0 ? 0 : (success / total) * 100;
    return { total, admitted, discharged, deceased, mortalityRate: mortalityRate.toFixed(1), successRate: successRate.toFixed(1) };
  }, [state.patients]);

  // Which patients missing today's temp or doctor visit
  const missingToday = useMemo(() => {
    const arr = [];
    for (const p of state.patients) {
      if (p.status !== "admitted") continue;
      const temps = p.tempRecords[TODAY] || [];
      const visited = !!p.doctorVisits[TODAY];
      if (temps.length === 0 || !visited) {
        arr.push({ patient: p, tempRecorded: temps.length > 0, visited });
      }
    }
    return arr;
  }, [state.patients]);

  // UI components
  function TopBar() {
    return (
      <div className="flex items-center justify-between p-4 bg-white shadow-sm">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-bold">Quarantine Center — Prototype</h1>
          <div className="text-sm text-gray-600">Role:</div>
          <select className="border rounded p-1" value={role} onChange={e => setRole(e.target.value)}>
            <option value="nurse">Nurse</option>
            <option value="doctor">Doctor</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-sm">Occupancy: <b>{occupancy}</b> / {state.settings.capacity}</div>
          <button className="btn" onClick={() => { setView("dashboard"); setSelectedPatient(null); }}>Dashboard</button>
          <button className="btn" onClick={() => setView("patients")}>Patients</button>
          <button className="btn" onClick={() => setView("reports")}>Reports</button>
          <button className="btn" onClick={() => { localStorage.removeItem("qc_state_v1"); window.location.reload(); }}>Reset Seed</button>
        </div>
      </div>
    );
  }

  function DashboardView() {
    return (
      <div className="p-4 grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <div className="grid grid-cols-2 gap-4">
            <Metric title="Total Patients" value={metrics.total} />
            <Metric title="Admitted" value={metrics.admitted} />
            <Metric title="Discharged" value={metrics.discharged} />
            <Metric title="Deceased" value={metrics.deceased} />
            <Metric title="Mortality %" value={`${metrics.mortalityRate}%`} />
            <Metric title="Success %" value={`${metrics.successRate}%`} />
          </div>

          <div className="mt-4 bg-white p-4 rounded shadow-sm">
            <h2 className="font-semibold">Patients missing today's tasks ({missingToday.length})</h2>
            <div className="mt-2 space-y-2 max-h-64 overflow-auto">
              {missingToday.slice(0, 50).map(({ patient, tempRecorded, visited }) => (
                <div key={patient.id} className="flex items-center justify-between border-b py-2">
                  <div>
                    <div className="font-medium">{patient.name} (Bed {patient.bed})</div>
                    <div className="text-sm text-gray-600">Temp recorded: {tempRecorded ? 'Yes' : 'No'} — Doctor visited: {visited ? 'Yes' : 'No'}</div>
                  </div>
                  <div className="flex gap-2">
                    {role === 'nurse' && !tempRecorded && <button className="btn" onClick={() => { setSelectedPatient(patient); setView('patient'); }}>Record Temp</button>}
                    {role === 'doctor' && !visited && <button className="btn" onClick={() => { setSelectedPatient(patient); setView('patient'); }}>Mark Visit</button>}
                    <button className="btn-outline" onClick={() => { setSelectedPatient(patient); setView('patient'); }}>Open</button>
                  </div>
                </div>
              ))}
              {missingToday.length === 0 && <div className="text-sm text-gray-600">All patients have both temp & doctor visit recorded today.</div>}
            </div>
          </div>

          <div className="mt-4 bg-white p-4 rounded shadow-sm">
            <h2 className="font-semibold">Suggested discharges</h2>
            <div className="mt-2 space-y-2">
              {state.patients.filter(suggestedForDischarge).map(p => (
                <div key={p.id} className="flex items-center justify-between border-b py-2">
                  <div><div className="font-medium">{p.name} (Bed {p.bed})</div>
                    <div className="text-sm text-gray-600">3 consecutive fever-free days detected.</div>
                  </div>
                  <div className="flex gap-2">
                    <button className="btn" onClick={() => { markDoctorVisit(p.id, TODAY, state.doctors[0], 'Suggesting discharge'); }}>Doctor note</button>
                    <button className="btn" onClick={() => dischargePatient(p.id, 'success')}>Discharge</button>
                  </div>
                </div>
              ))}
              {state.patients.filter(suggestedForDischarge).length === 0 && <div className="text-sm text-gray-600">No suggested discharges right now.</div>}
            </div>
          </div>

        </div>
        <div>
          <div className="bg-white p-4 rounded shadow-sm">
            <h3 className="font-semibold">Quick actions</h3>
            <div className="mt-2 space-y-2">
              <button className="w-full btn" onClick={() => setView('patients')}>Open patients list</button>
              <button className="w-full btn" onClick={() => { const p = state.patients.find(x => x.status === 'admitted'); if (p) { setSelectedPatient(p); setView('patient'); } }}>Open first admitted</button>
            </div>
          </div>

          <div className="mt-4 bg-white p-4 rounded shadow-sm">
            <h3 className="font-semibold">Today's Date</h3>
            <div className="mt-2">{TODAY}</div>
          </div>
        </div>
      </div>
    );
  }

  function Metric({ title, value }) {
    return (
      <div className="bg-white p-4 rounded shadow-sm">
        <div className="text-sm text-gray-600">{title}</div>
        <div className="text-2xl font-bold mt-1">{value}</div>
      </div>
    );
  }

  function PatientsView() {
    return (
      <div className="p-4">
        <div className="flex items-center gap-2 mb-4">
          <input placeholder="Search name or bed" className="border p-2 rounded flex-1" value={filter} onChange={e => setFilter(e.target.value)} />
          <button className="btn" onClick={() => { const p = { id: uid('p'), name: `New Patient ${state.patients.length + 1}`, bed: state.patients.length + 1, tempRecords: {}, doctorVisits: {}, status: 'admitted' }; setState(prev => ({ ...prev, patients: [p, ...prev.patients] })); }}>Admit New</button>
        </div>

        <div className="grid grid-cols-3 gap-4">
          {visiblePatients.map(p => (
            <div key={p.id} className="bg-white p-3 rounded shadow-sm">
              <div className="flex justify-between items-start">
                <div>
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-sm text-gray-600">Bed {p.bed} — {p.status}</div>
                </div>
                <div className="text-sm">Age {p.age}</div>
              </div>
              <div className="mt-3 text-sm text-gray-700">Last temps: {Object.keys(p.tempRecords).slice(-3).reverse().join(', ') || '—'}</div>
              <div className="mt-3 flex gap-2">
                <button className="btn" onClick={() => { setSelectedPatient(p); setView('patient'); }}>Open</button>
                {role === 'nurse' && <button className="btn-outline" onClick={() => { setSelectedPatient(p); setView('patient'); }}>Record Temp</button>}
                {role === 'doctor' && <button className="btn-outline" onClick={() => { setSelectedPatient(p); setView('patient'); }}>Mark Visit</button>}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  function PatientView({ patient }) {
    const [tempValue, setTempValue] = useState(98.6);
    const [note, setNote] = useState("");

    if (!patient) return <div className="p-4">No patient selected</div>;

    const dates = Object.keys(patient.tempRecords).sort((a, b) => b.localeCompare(a));

    return (
      <div className="p-4 grid grid-cols-3 gap-4">
        <div className="col-span-2 bg-white p-4 rounded shadow-sm">
          <div className="flex justify-between items-start">
            <div>
              <div className="text-xl font-bold">{patient.name}</div>
              <div className="text-sm text-gray-600">Bed {patient.bed} — {patient.status}</div>
            </div>
            <div className="text-right">
              <div className="text-sm">Admitted: {new Date(patient.admittedAt).toLocaleDateString()}</div>
              {patient.status !== 'admitted' && <div className="text-sm">Status: {patient.status}</div>}
            </div>
          </div>

          <div className="mt-4">
            <h3 className="font-semibold">Temperatures</h3>
            <div className="mt-2 space-y-2 max-h-64 overflow-auto">
              {dates.length === 0 && <div className="text-sm text-gray-600">No temperature records yet.</div>}
              {dates.map(d => (
                <div key={d} className="border rounded p-2">
                  <div className="flex justify-between">
                    <div className="font-medium">{d}</div>
                    <div className="text-sm">Readings: {patient.tempRecords[d].map(t => t.value).join(', ')}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 flex gap-2 items-end">
            {role === 'nurse' && (
              <div className="flex gap-2 items-end">
                <div>
                  <label className="text-sm">Temp (°F)</label>
                  <input type="number" value={tempValue} onChange={e => setTempValue(e.target.value)} className="border p-2 rounded ml-2" />
                </div>
                <div>
                  <label className="text-sm">Date</label>
                  <input type="date" defaultValue={TODAY} id="tempdate" className="border p-2 rounded ml-2" />
                </div>
                <button className="btn" onClick={() => { const date = document.getElementById('tempdate').value || TODAY; addTemp(patient.id, date, tempValue, state.nurses[0]); }}>Save Temp</button>
              </div>
            )}

            {role === 'doctor' && (
              <div className="flex gap-2 items-end">
                <div>
                  <label className="text-sm">Doctor note</label>
                  <input type="text" value={note} onChange={e => setNote(e.target.value)} className="border p-2 rounded ml-2" placeholder="Note" />
                </div>
                <div>
                  <label className="text-sm">Date</label>
                  <input type="date" defaultValue={TODAY} id="docdate" className="border p-2 rounded ml-2" />
                </div>
                <button className="btn" onClick={() => { const date = document.getElementById('docdate').value || TODAY; markDoctorVisit(patient.id, date, state.doctors[0], note); setNote(''); }}>Mark Visit</button>
              </div>
            )}

            <div className="ml-auto flex gap-2">
              <button className="btn-outline" onClick={() => { setSelectedPatient(null); setView('patients'); }}>Back</button>
              {role === 'admin' && patient.status === 'admitted' && <button className="btn" onClick={() => dischargePatient(patient.id, 'success')}>Discharge</button>}
              {role === 'admin' && patient.status === 'admitted' && <button className="btn-danger" onClick={() => markDeceased(patient.id)}>Mark Deceased</button>}
            </div>
          </div>

        </div>

        <div className="bg-white p-4 rounded shadow-sm">
          <h4 className="font-semibold">Doctor visits</h4>
          <div className="mt-2 text-sm text-gray-700 space-y-2">
            {Object.entries(patient.doctorVisits).length === 0 && <div className="text-sm text-gray-600">No visits yet.</div>}
            {Object.entries(patient.doctorVisits).sort((a,b)=>b[0].localeCompare(a[0])).map(([d, v]) => (
              <div key={d} className="border p-2 rounded">
                <div className="font-medium">{d}</div>
                <div className="text-sm">{v.doctor} — {v.note}</div>
              </div>
            ))}

            <div className="mt-4">
              <h5 className="font-semibold">Discharge eligibility</h5>
              <div className="mt-2 text-sm">
                {suggestedForDischarge(patient) ? (
                  <div>
                    Eligible for discharge (3 consecutive fever-free days detected). <br />
                    {role === 'doctor' && <button className="btn mt-2" onClick={() => dischargePatient(patient.id, 'success')}>Discharge now</button>}
                  </div>
                ) : (
                  <div>Not eligible yet. Keep recording temps daily.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  function ReportsView() {
    const total = state.patients.length;
    const deaths = state.patients.filter(p => p.outcome === 'deceased').length;
    const success = state.patients.filter(p => p.outcome === 'success').length;
    return (
      <div className="p-4">
        <div className="bg-white p-4 rounded shadow-sm">
          <h3 className="font-semibold">Performance Reports</h3>
          <div className="mt-2 grid grid-cols-3 gap-4">
            <Metric title="Total" value={total} />
            <Metric title="Success" value={success} />
            <Metric title="Deaths" value={deaths} />
          </div>
          <div className="mt-4">
            <h4 className="font-semibold">Mortality Monitor</h4>
            <div className="mt-2 text-sm">Expected mortality rate: 15%</div>
            <div className="mt-2 text-sm">Current mortality rate: {(total===0?0:(deaths/total*100)).toFixed(1)}%</div>
            <div className="mt-4">
              <h5 className="font-semibold">Notes</h5>
              <ul className="list-disc ml-6 text-sm">
                <li>Set alerts if mortality exceeds 15%.</li>
                <li>Track per-doctor outcomes (not implemented in this demo).</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <TopBar />
      <div className="max-w-7xl mx-auto mt-6">
        {view === 'dashboard' && <DashboardView />}
        {view === 'patients' && <PatientsView />}
        {view === 'reports' && <ReportsView />}
        {view === 'patient' && <PatientView patient={selectedPatient} />}
      </div>

      <style>{`
        .btn { background: linear-gradient(90deg,#4f46e5,#3b82f6); color: white; padding: 8px 10px; border-radius: 6px; }
        .btn-outline { border: 1px solid #ddd; padding: 8px 10px; border-radius: 6px; background: white; }
        .btn-danger { background: linear-gradient(90deg,#ef4444,#dc2626); color: white; padding: 8px 10px; border-radius: 6px; }
      `}</style>
    </div>
  );
}
