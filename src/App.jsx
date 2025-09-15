import React, { useMemo, useState, useEffect, useRef } from "react";

// Parts Lifecycle Tracker — Single file React app
// Includes groups view, inline group rename, NA aware progress, CSV import and export, and a tiny test runner

// ----------------------------
// Constants
// ----------------------------
const LS_KEY = "plt_data_v1";

const STATUS_OPTIONS = [
  { key: "NY", label: "Not yet", color: "bg-gray-200" },
  { key: "IP", label: "In process", color: "bg-yellow-300" },
  { key: "DN", label: "Done", color: "bg-green-300" },
  { key: "NA", label: "N A", color: "bg-blue-300" },
];

// Milestones used across the UI and CSV
export const MILESTONES = [
  "Model",
  "IDW prelim",
  "IDW checked",
  "PM entry",
  "PL sent",
  "PL back",
  "Metal master cand",
  "Metal master sub",
  "Posted PDF",
  "DXF",
  "S screen or S stamp",
  "Silk screen ordered",
];

// ----------------------------
// Helpers
// ----------------------------
function pctDone(part) {
  // Progress ignores NA steps in the denominator
  const applicable = MILESTONES.filter((m) => part.status[m] !== "NA");
  if (applicable.length === 0) return 100;
  const done = applicable.reduce((acc, k) => acc + (part.status[k] === "DN" ? 1 : 0), 0);
  return Math.round((100 * done) / applicable.length);
}

function clsx(...arr) {
  return arr.filter(Boolean).join(" ");
}

function updateStatusInData(prev, partId, assemblyId, milestone, value) {
  return {
    assemblies: prev.assemblies.map((a) => {
      if (a.id !== assemblyId) return a;
      return {
        ...a,
        parts: a.parts.map((p) =>
          p.id === partId ? { ...p, status: { ...p.status, [milestone]: value } } : p
        ),
      };
    }),
  };
}

function renameGroupInData(prev, oldName, newName) {
  const src = String(oldName || "Uncategorized");
  const dst = String(newName || "").trim();
  if (!dst) return prev;
  return {
    assemblies: prev.assemblies.map((a) => ({
      ...a,
      parts: a.parts.map((p) => {
        const g = p.similar && p.similar.trim() ? p.similar : "Uncategorized";
        if (g === src) return { ...p, similar: dst };
        return p;
      }),
    })),
  };
}

function normalizeStatus(v) {
  const t = String(v ?? "NY").trim().toUpperCase();
  if (["NY", "NOT YET", "NOTYET"].includes(t)) return "NY";
  if (["IP", "IN PROCESS", "INPROCESS"].includes(t)) return "IP";
  if (["DN", "DONE", "COMPLETE", "COMPLETED"].includes(t)) return "DN";
  if (["NA", "N A", "NOT APPLICABLE", "N/A"].includes(t)) return "NA";
  return "NY";
}

function parseCSV(text) {
  const rows = [];
  let cur = [];
  let val = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { val += '"'; i++; } else { inQ = false; }
      } else { val += ch; }
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { cur.push(val); val = ""; }
      else if (ch === '\n' || ch === '\r') {
        if (val !== "" || cur.length) { cur.push(val); rows.push(cur); cur = []; val = ""; }
      } else { val += ch; }
    }
  }
  if (val !== "" || cur.length) { cur.push(val); rows.push(cur); }
  return rows;
}

function safeCSV(v) {
  const s = String(v ?? "");
  if (s.includes(",") || s.includes("\n") || s.includes("\"")) {
    return '"' + s.replaceAll('"', '""') + '"';
  }
  return s;
}

// ----------------------------
// Sample data
// ----------------------------
const SAMPLE = {
  assemblies: [
    {
      id: "A1000",
      name: "Top level panel A",
      owner: "Joshua",
      parts: [
        {
          id: "90000-580-03",
          rev: "C",
          description: "Front panel",
          similar: "Sheet metal family",
          status: Object.fromEntries(MILESTONES.map((m) => [m, m === "Model" ? "IP" : "NY"]))
        },
        {
          id: "90000-581",
          rev: "A",
          description: "Harness",
          similar: "Wiring group",
          status: Object.fromEntries(MILESTONES.map((m) => [m, "NY"]))
        }
      ]
    }
  ]
};

// ----------------------------
// App
// ----------------------------
export default function App() {
  const [data, setData] = useState(() => {
    const saved = localStorage.getItem(LS_KEY);
    return saved ? JSON.parse(saved) : SAMPLE;
  });
  const [query, setQuery] = useState("");
  const [assemblyId, setAssemblyId] = useState("all");
  const [view, setView] = useState("parts"); // parts, assemblies, groups
  const [testOutput, setTestOutput] = useState(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  }, [data]);

  const assemblies = data.assemblies;

  const parts = useMemo(() => {
    const rows = [];
    for (const asy of assemblies) {
      if (assemblyId !== "all" && asy.id !== assemblyId) continue;
      for (const p of asy.parts) rows.push({ ...p, assemblyId: asy.id, assemblyName: asy.name });
    }
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.id, r.rev, r.description, r.similar, r.assemblyId, r.assemblyName]
      .filter(Boolean).some((x) => String(x).toLowerCase().includes(q))
    );
  }, [assemblies, query, assemblyId]);

  const summaryByAssembly = useMemo(() => {
    return assemblies.map((a) => {
      const total = a.parts.length;
      const avg = Math.round(a.parts.reduce((acc, p) => acc + pctDone(p), 0) / Math.max(total, 1));
      return { id: a.id, name: a.name, total, avg };
    });
  }, [assemblies]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const p of parts) {
      const key = p.similar && p.similar.trim() ? p.similar : "Uncategorized";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    }
    return Array.from(map.entries()).map(([name, list]) => ({
      name,
      list,
      avg: Math.round(list.reduce((a, p) => a + pctDone(p), 0) / Math.max(list.length, 1))
    }));
  }, [parts]);

  function updateStatus(partId, assemblyId, milestone, value) {
    setData((prev) => updateStatusInData(prev, partId, assemblyId, milestone, value));
  }

  function renameGroup(oldName, newName) {
    setData((prev) => renameGroupInData(prev, oldName, newName));
  }

  function addAssembly() {
    const name = prompt("Assembly name");
    if (!name) return;
    const id = prompt("Assembly ID");
    if (!id) return;
    setData((prev) => ({ assemblies: [...prev.assemblies, { id, name, owner: "", parts: [] }] }));
  }

  function addPart() {
    const asy = assemblyId === "all" ? assemblies[0] : assemblies.find((a) => a.id === assemblyId);
    if (!asy) return alert("Select an assembly first");
    const id = prompt("Part number");
    if (!id) return;
    const rev = prompt("Revision");
    const description = prompt("Description");
    const similar = prompt("Similar group or family optional");
    const status = Object.fromEntries(MILESTONES.map((m) => [m, "NY"]));
    setData((prev) => ({
      assemblies: prev.assemblies.map((a) => a.id === asy.id
        ? { ...a, parts: [...a.parts, { id, rev, description, similar, status }] }
        : a
      )
    }));
  }

  function removePart(assemblyId, partId) {
    if (!confirm("Remove this part")) return;
    setData((prev) => ({
      assemblies: prev.assemblies.map((a) => a.id === assemblyId
        ? { ...a, parts: a.parts.filter((p) => p.id !== partId) }
        : a
      )
    }));
  }

  function exportCSV() {
    const header = [
      "assembly_id","assembly_name","part_no","rev","description","similar",
      ...MILESTONES.map((m) => m.replaceAll(",", " "))
    ];
    const rows = parts.map((r) => [
      r.assemblyId, r.assemblyName, r.id, r.rev || "", r.description || "", r.similar || "",
      ...MILESTONES.map((m) => r.status[m] || "NY")
    ]);
    const csv = [header.join(","), ...rows.map((row) => row.map(safeCSV).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "parts_lifecycle.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function importCSV(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = reader.result;
      const rows = parseCSV(String(text));
      if (!rows.length) return alert("No rows parsed");
      const header = rows[0];
      const idx = Object.fromEntries(header.map((h, i) => [h.trim().toLowerCase(), i]));
      function cell(r, name) {
        const i = idx[name.toLowerCase()];
        return i == null ? "" : r[i];
      }
      const byAssembly = new Map();
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r.length) continue;
        const aId = cell(r, "assembly_id") || "GEN";
        const aName = cell(r, "assembly_name") || aId;
        if (!byAssembly.has(aId)) byAssembly.set(aId, { id: aId, name: aName, owner: "", parts: [] });
        const status = Object.fromEntries(MILESTONES.map((m) => [m, normalizeStatus(cell(r, m))]));
        byAssembly.get(aId).parts.push({
          id: cell(r, "part_no"),
          rev: cell(r, "rev"),
          description: cell(r, "description"),
          similar: cell(r, "similar"),
          status
        });
      }
      setData({ assemblies: Array.from(byAssembly.values()) });
    };
    reader.readAsText(file);
  }

  function runTests() {
    const results = [];
    function t(name, fn) { try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, err: e.message || String(e) }); } }

    t("MILESTONES is defined and non empty", () => {
      if (!Array.isArray(MILESTONES) || MILESTONES.length === 0) throw new Error("missing milestones");
    });

    t("pctDone ignores NA in denominator", () => {
      const part = { status: Object.fromEntries(MILESTONES.map((m) => [m, "NA"])) };
      part.status["Model"] = "DN";
      part.status["IDW prelim"] = "DN";
      part.status["IDW checked"] = "NY";
      const p = pctDone(part);
      if (p !== Math.round(100 * 2 / 3)) throw new Error("wrong percent");
    });

    t("updateStatusInData updates one milestone only", () => {
      const base = { assemblies: [{ id: "A", name: "A", parts: [{ id: "P", status: Object.fromEntries(MILESTONES.map(m => [m, "NY"])) }] }] };
      const next = updateStatusInData(base, "P", "A", "Model", "DN");
      if (next.assemblies[0].parts[0].status["Model"] !== "DN") throw new Error("not updated");
      const untouched = MILESTONES.some(m => m !== "Model" && next.assemblies[0].parts[0].status[m] !== "NY");
      if (untouched) throw new Error("other milestones changed");
    });

    t("renameGroupInData renames named and Uncategorized groups", () => {
      const base = { assemblies: [{ id: "A", name: "A", parts: [
        { id: "P1", similar: "Old", status: Object.fromEntries(MILESTONES.map(m => [m, "NY"])) },
        { id: "P2", similar: "", status: Object.fromEntries(MILESTONES.map(m => [m, "NY"])) }
      ] }] };
      const next1 = renameGroupInData(base, "Old", "New");
      if (next1.assemblies[0].parts[0].similar !== "New") throw new Error("named group not renamed");
      const next2 = renameGroupInData(base, "Uncategorized", "Misc");
      if (next2.assemblies[0].parts[1].similar !== "Misc") throw new Error("uncategorized not renamed");
    });

    t("CSV header includes all milestones", () => {
      const header = ["assembly_id","assembly_name","part_no","rev","description","similar", ...MILESTONES.map(m => m.replaceAll(",", " "))];
      if (header.length !== 6 + MILESTONES.length) throw new Error("header size mismatch");
    });

    setTestOutput(results);
  }

  return (
    <div className="min-h-screen w-full bg-gray-50 p-6">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold">John Hewitts tracker app with BOM and product master submission</h1>
            <p className="text-sm text-gray-600">Groups similar parts, shows assembly and group summaries, and ignores NA in progress.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="rounded-xl border px-3 py-2" value={assemblyId} onChange={(e) => setAssemblyId(e.target.value)} title="Filter by assembly">
              <option value="all">All assemblies</option>
              {assemblies.map((a) => (<option key={a.id} value={a.id}>{a.id} — {a.name}</option>))}
            </select>
            <input className="rounded-xl border px-3 py-2" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className={clsx("rounded-2xl px-4 py-2", view === "parts" ? "bg-black text-white" : "bg-white border")} onClick={() => setView("parts")}>Parts</button>
            <button className={clsx("rounded-2xl px-4 py-2", view === "assemblies" ? "bg-black text-white" : "bg-white border")} onClick={() => setView("assemblies")}>Assemblies</button>
            <button className={clsx("rounded-2xl px-4 py-2", view === "groups" ? "bg-black text-white" : "bg-white border")} onClick={() => setView("groups")}>Groups</button>
            <button className="rounded-2xl bg-black px-4 py-2 text-white" onClick={addAssembly}>New assembly</button>
            <button className="rounded-2xl bg-black px-4 py-2 text-white" onClick={addPart}>New part</button>
            <button className="rounded-2xl bg-black px-4 py-2 text-white" onClick={exportCSV}>Export CSV</button>
            <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={(e) => e.target.files && e.target.files[0] && importCSV(e.target.files[0])} />
            <button className="rounded-2xl bg-black px-4 py-2 text-white" onClick={() => fileInputRef.current?.click()}>Import CSV</button>
            <button className="rounded-2xl bg-white border px-4 py-2" onClick={runTests}>Run tests</button>
          </div>
        </header>

        {view === "assemblies" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {summaryByAssembly.map((s) => (
              <div key={s.id} className="rounded-2xl bg-white p-4 shadow">
                <div className="mb-2 text-lg font-semibold">{s.name}</div>
                <div className="text-sm text-gray-600 mb-2">ID {s.id}</div>
                <Progress value={s.avg} />
                <div className="mt-2 text-sm">Average completion {s.avg}% for {s.total} parts</div>
              </div>
            ))}
          </div>
        )}

        {view === "groups" && (
          <div className="grid grid-cols-1 gap-4">
            {groups.map((g) => (
              <GroupCard key={g.name} name={g.name} avg={g.avg} list={g.list} onUpdate={updateStatus} onRemove={removePart} onRename={renameGroup} />
            ))}
          </div>
        )}

        {view === "parts" && (
          <div className="overflow-auto rounded-2xl bg-white shadow">
            <table className="min-w-[1200px] w-full text-sm">
              <thead>
                <tr className="bg-gray-100 text-left">
                  <Th>Assembly</Th>
                  <Th>Part no.</Th>
                  <Th>Rev</Th>
                  <Th>Description</Th>
                  <Th>Similar group</Th>
                  {MILESTONES.map((m) => (<Th key={m}>{m}</Th>))}
                  <Th>Progress</Th>
                  <Th>Actions</Th>
                </tr>
              </thead>
              <tbody>
                {parts.map((r) => (
                  <tr key={`${r.assemblyId}-${r.id}`} className="border-t">
                    <Td>{r.assemblyName}</Td>
                    <Td className="font-mono">{r.id}</Td>
                    <Td>{r.rev}</Td>
                    <Td>{r.description}</Td>
                    <Td>{r.similar || ""}</Td>
                    {MILESTONES.map((m) => (
                      <Td key={m}>
                        <StatusSelect value={r.status[m]} onChange={(val) => updateStatus(r.id, r.assemblyId, m, val)} />
                      </Td>
                    ))}
                    <Td className="w-44"><Progress value={pctDone(r)} /></Td>
                    <Td>
                      <button className="text-red-600 underline" onClick={() => removePart(r.assemblyId, r.id)}>Remove</button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {testOutput && (
          <div className="mt-6 rounded-2xl border bg-white p-4">
            <div className="font-semibold mb-2">Test results</div>
            <ul className="list-disc pl-5">
              {testOutput.map((r, i) => (
                <li key={i} className={r.ok ? "text-green-700" : "text-red-700"}>
                  {r.ok ? "PASS" : "FAIL"} — {r.name}{!r.ok && r.err ? `: ${String(r.err)}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}

        <footer className="mt-8 text-xs text-gray-500">
          <p>Tip. Use Export CSV to share with teammates. They can import the file to get the same state in their browsers.</p>
        </footer>
      </div>
    </div>
  );
}

// ----------------------------
// Small components
// ----------------------------
function GroupCard({ name, avg, list, onUpdate, onRemove, onRename }) {
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [tempName, setTempName] = useState(name);

  useEffect(() => { setTempName(name); }, [name]);

  function saveRename() {
    const next = String(tempName || "").trim();
    if (!next || next === name) { setEditing(false); return; }
    onRename?.(name, next);
    setEditing(false);
  }

  function cancelRename() {
    setTempName(name);
    setEditing(false);
  }

  return (
    <div className="rounded-2xl bg-white p-4 shadow">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {editing ? (
            <input
              className="rounded-xl border px-3 py-1"
              value={tempName}
              onChange={(e) => setTempName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') saveRename(); if (e.key === 'Escape') cancelRename(); }}
              autoFocus
            />
          ) : (
            <div>
              <div className="text-lg font-semibold">{name}</div>
              <div className="text-sm text-gray-600">{list.length} parts in this group</div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="w-48"><Progress value={avg} /></div>
          {editing ? (
            <>
              <button className="rounded-xl border px-3 py-1" onClick={saveRename}>Save</button>
              <button className="rounded-xl border px-3 py-1" onClick={cancelRename}>Cancel</button>
            </>
          ) : (
            <button className="rounded-xl border px-3 py-1" onClick={() => setEditing(true)}>Rename</button>
          )}
          <button className="rounded-xl border px-3 py-1" onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"}</button>
        </div>
      </div>
      {open && (
        <div className="mt-4 overflow-auto">
          <table className="min-w-[900px] w-full text-sm">
            <thead>
              <tr className="bg-gray-100 text-left">
                <Th>Assembly</Th>
                <Th>Part</Th>
                <Th>Rev</Th>
                <Th>Description</Th>
                {MILESTONES.map((m) => (<Th key={m}>{m}</Th>))}
                <Th>Progress</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={`${r.assemblyId}-${r.id}`} className="border-t">
                  <Td>{r.assemblyName}</Td>
                  <Td className="font-mono">{r.id}</Td>
                  <Td>{r.rev}</Td>
                  <Td>{r.description}</Td>
                  {MILESTONES.map((m) => (
                    <Td key={m}>
                      <StatusSelect value={r.status[m]} onChange={(val) => onUpdate(r.id, r.assemblyId, m, val)} />
                    </Td>
                  ))}
                  <Td className="w-40"><Progress value={pctDone(r)} /></Td>
                  <Td>
                    <button className="text-red-600 underline" onClick={() => onRemove(r.assemblyId, r.id)}>Remove</button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Th({ children }) {
  return <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide">{children}</th>;
}
function Td({ children, className }) {
  return <td className={clsx("px-3 py-2 align-top", className)}>{children}</td>;
}

function Progress({ value }) {
  return (
    <div className="w-full">
      <div className="h-2 w-full rounded-full bg-gray-200" />
      <div className="-mt-2 h-2 rounded-full bg-green-500" style={{ width: `${value}%` }} />
      <div className="mt-1 text-right text-xs text-gray-600">{value}%</div>
    </div>
  );
}

function StatusSelect({ value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className={clsx("inline-block h-3 w-3 rounded-full", STATUS_OPTIONS.find((s) => s.key === value)?.color)} />
      <select className="rounded-md border px-2 py-1" value={value} onChange={(e) => onChange(e.target.value)}>
        {STATUS_OPTIONS.map((s) => (
          <option key={s.key} value={s.key}>{s.label}</option>
        ))}
      </select>
    </div>
  );
}
