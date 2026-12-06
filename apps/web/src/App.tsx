import { useEffect, useRef, useState } from "react";
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, BookOpenCheck, Check, ChevronDown,
  CircleHelp, ClipboardCheck, CreditCard, FileCheck2, Gauge, LayoutDashboard,
  MapPinned, RefreshCw, Search, ShieldCheck, Users, type LucideIcon
} from "lucide-react";

type View = "overview" | "applications" | "allocation" | "candidate";
type Overview = {
  applicants: number;
  paid: number;
  allocated: number;
  centres: number;
  sheets: number;
  latestRevision: { revision: number; status: string; publishAt: string } | null;
};
type Applicant = {
  id: string;
  applicationNumber: string;
  fullName: string;
  appliedAt: string;
  paymentStatus: string;
  wheelchair: boolean;
  needsScribe: boolean;
  allocation: { centre: { name: string; district: string }; shift: number } | null;
};
type Notice = { tone: "success" | "error"; message: string };

const demoIds = ["PH-2026-0001", "PH-2026-0002", "PH-2026-0003"];

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers }
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(`The API returned an invalid response (HTTP ${response.status}).`);
  }
  const body = await response.json() as { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Request failed (HTTP ${response.status}).`);
  return body as T;
}

function App() {
  const [view, setView] = useState<View>("overview");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiStatus, setApiStatus] = useState<"checking" | "connected" | "unavailable">("checking");

  async function refresh() {
    setApiStatus("checking");
    try {
      const [health, overviewData, applicationData] = await Promise.all([
        request<{ status: string }>("/api/health"),
        request<Overview>("/api/board/overview"),
        request<Applicant[]>("/api/board/applications")
      ]);
      setOverview(overviewData);
      setApplicants(applicationData);
      setApiStatus(health.status === "ok" ? "connected" : "unavailable");
    } catch (error) {
      setApiStatus("unavailable");
      setNotice({ tone: "error", message: error instanceof Error ? error.message : "Could not reach API" });
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function allocate() {
    setLoading(true);
    try {
      const result = await request<{ assigned: number; unassigned: number }>("/api/board/allocate", { method: "POST" });
      setNotice({ tone: "success", message: `Allocation complete — ${result.assigned} assigned, ${result.unassigned} need a seat.` });
      await refresh();
    } catch (error) {
      setNotice({ tone: "error", message: error instanceof Error ? error.message : "Allocation failed" });
    } finally { setLoading(false); }
  }

  async function simulatePayment(applicationNumber: string) {
    setLoading(true);
    try {
      const payment = await request<{ paymentId: string; status: string }>(
        `/api/applications/${applicationNumber}/payments`,
        { method: "POST", body: "{}" }
      );
      if (payment.status !== "PAID") {
        await request(`/api/payments/${payment.paymentId}/callback`, {
          method: "POST",
          body: JSON.stringify({ eventId: `demo-${payment.paymentId}`, gatewayRef: `GW-${payment.paymentId}`, status: "SUCCESS" })
        });
      }
      setNotice({ tone: "success", message: "Payment confirmed. Replaying the same gateway event is safe." });
      await refresh();
    } catch (error) {
      setNotice({ tone: "error", message: error instanceof Error ? error.message : "Payment simulation failed" });
    } finally { setLoading(false); }
  }

  const navItems: { id: View; label: string; icon: LucideIcon }[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "applications", label: "Applications", icon: Users },
    { id: "allocation", label: "Centre allocation", icon: MapPinned },
    { id: "candidate", label: "Candidate portal", icon: FileCheck2 }
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><BookOpenCheck size={21} strokeWidth={2.2} /></div>
          <div><strong>pariksha<span>hub</span></strong><small>EXAM OPERATIONS</small></div>
        </div>
        <div className="exam-switch">
          <div className="exam-icon">26</div>
          <div><strong>State Recruitment</strong><small>Examination · 2026</small></div>
          <ChevronDown size={15} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? "selected" : ""}`} onClick={() => setView(id)}>
              <Icon size={18} /><span>{label}</span>
              {id === "applications" && <span className="nav-count">{overview?.applicants ?? "—"}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="secure-box"><ShieldCheck size={17} /><span>Audit-ready workspace</span></div>
          <button className="nav-item" onClick={() => setNotice({
          tone: "success",
          message: "Help: use Applications to review candidates, Centre allocation to assign seats, and Candidate portal to submit or track an application."
          })}><CircleHelp size={18} /><span>Help & documentation</span></button>
          <div className="profile">
            <div className="avatar">SB</div>
            <div><strong>Board Operator</strong><small>Operations team</small></div>
            <ChevronDown size={15} />
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">Saptagiri State Recruitment Board <span>/</span> <b>{navItems.find((item) => item.id === view)?.label}</b></div>
          <div className="top-actions">
            <span className="environment"><i /> DEMO ENVIRONMENT</span>
            <button aria-label="Refresh data" title="Refresh data" className="icon-button" onClick={() => void refresh()}><RefreshCw size={16} /></button>
            <button aria-label="Notifications" title="Notifications" className="icon-button" onClick={() => setNotice({
              tone: "success",
              message: apiStatus === "connected" ? "No new notifications." : "Service unavailable: check the API and PostgreSQL connection."
            })}><Bell size={18} /><i /></button>
            <div className="avatar small">SB</div>
          </div>
        </header>

        <div className="content">
          {notice && <div className={`notice ${notice.tone}`}><span>{notice.message}</span><button onClick={() => setNotice(null)}>Dismiss</button></div>}
          {view === "overview" && <OverviewPage overview={overview} applicants={applicants} onNavigate={setView} />}
          {view === "applications" && <ApplicationsPage applicants={applicants} onPay={simulatePayment} loading={loading} />}
          {view === "allocation" && <AllocationPage applicants={applicants} onAllocate={allocate} loading={loading} />}
          {view === "candidate" && <CandidatePage onNotice={setNotice} />}
        </div>
        <footer><span>PARIKSHAHUB · BOARD OPERATIONS</span><span>Demo data only <i className={`footer-dot ${apiStatus}`} /> API {apiStatus}</span></footer>
      </main>
    </div>
  );
}

function OverviewPage({ overview, applicants, onNavigate }: {
  overview: Overview | null;
  applicants: Applicant[];
  onNavigate: (view: View) => void;
}) {
  const cards = [
    { label: "Applications received", value: overview?.applicants ?? "—", meta: "Across all districts", icon: Users, className: "violet" },
    { label: "Fee cleared", value: overview?.paid ?? "—", meta: "Paid or fee-waived", icon: CreditCard, className: "green" },
    { label: "Seats allocated", value: overview?.allocated ?? "—", meta: "Capacity checked per shift", icon: MapPinned, className: "amber" },
    { label: "Active exam centres", value: overview?.centres ?? "—", meta: "Across 30 districts", icon: Gauge, className: "blue" }
  ];
  return <>
    <div className="page-heading">
      <div><div className="eyebrow">SATURDAY, 05 DECEMBER 2026 <span>·</span> EXAM CYCLE 2026</div><h1>Good morning, Board team</h1><p>Here’s the current pulse of your examination operations.</p></div>
      <button className="button secondary" onClick={() => onNavigate("applications")}><ArrowDownToLine size={16} /> View applications</button>
    </div>
    <div className="status-banner"><div className="status-symbol"><Activity size={18} /></div><div><strong>Examination cycle in progress</strong><span>Application intake is open. Payment and seat allocation are ready to operate.</span></div><div className="banner-end"><span className="live-dot" /> SYSTEMS OPERATIONAL</div></div>
    <div className="section-title"><div><h2>Exam overview</h2><p>Live totals from the platform database</p></div><span className="updated"><span className="live-dot" /> JUST NOW</span></div>
    <div className="metrics">
      {cards.map(({ label, value, meta, icon: Icon, className }) => <article className="metric-card" key={label}>
        <div className="metric-top"><span>{label}</span><div className={`metric-icon ${className}`}><Icon size={18} /></div></div>
        <div className="metric-value">{typeof value === "number" ? value.toLocaleString("en-IN") : value}</div>
        <div className="metric-meta">{meta}</div>
      </article>)}
    </div>
    <div className="columns">
      <section className="panel activity-panel">
        <div className="panel-heading"><div><h2>Recent applications</h2><p>The latest activity across the candidate journey</p></div><button className="text-button" onClick={() => onNavigate("applications")}>View all <ArrowRight size={14} /></button></div>
        <ApplicantTable applicants={applicants.slice(0, 4)} compact />
      </section>
      <section className="panel readiness-panel">
        <div className="panel-heading"><div><h2>Exam readiness</h2><p>Key operational checkpoints</p></div><span className="readiness-tag">IN PROGRESS</span></div>
        <div className="readiness-list">
          <Readiness icon={Check} title="Application intake" detail="Candidate applications are being accepted" done />
          <Readiness icon={Check} title="Fee verification" detail="Gateway callbacks are idempotent" done />
          <Readiness icon={MapPinned} title="Centre allocation" detail={overview?.allocated ? `${overview.allocated} candidate seats assigned` : "Ready to allocate seats"} />
          <Readiness icon={ClipboardCheck} title="Answer sheet scoring" detail={`${overview?.sheets ?? 0} sheets uploaded`} />
          <Readiness icon={FileCheck2} title="Result publication" detail={overview?.latestRevision ? `Revision ${overview.latestRevision.revision} · ${overview.latestRevision.status.toLowerCase()}` : "No result revision scheduled"} />
        </div>
      </section>
    </div>
    <div className="priority-card"><div className="priority-icon"><ShieldCheck size={19} /></div><div><strong>Correctness before convenience</strong><p>Seat assignments are persisted atomically. Payments, answer keys and result revisions retain a traceable history.</p></div><button className="text-button" onClick={() => onNavigate("allocation")}>Manage allocation <ArrowRight size={14} /></button></div>
  </>;
}

function Readiness({ icon: Icon, title, detail, done = false }: { icon: LucideIcon; title: string; detail: string; done?: boolean }) {
  return <div className="readiness-row"><div className={`check-icon ${done ? "done" : ""}`}><Icon size={14} /></div><div><strong>{title}</strong><span>{detail}</span></div><span className={`row-state ${done ? "complete" : ""}`}>{done ? "READY" : "PENDING"}</span></div>;
}

function ApplicationsPage({ applicants, onPay, loading }: { applicants: Applicant[]; onPay: (id: string) => void; loading: boolean }) {
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const normalizedSearch = search.trim().toLowerCase();
  const filteredApplicants = applicants.filter((person) => [
    person.fullName,
    person.applicationNumber,
    person.paymentStatus,
    person.allocation?.centre.name,
    person.allocation?.centre.district
  ].some((value) => value?.toLowerCase().includes(normalizedSearch)));

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  return <>
    <div className="page-heading"><div><div className="eyebrow">CANDIDATE INTAKE</div><h1>Applications</h1><p>Review fee status, accommodation needs and candidate progress.</p></div><span className="count-pill">{filteredApplicants.length} of {applicants.length} records shown</span></div>
    <section className="panel full-panel">
      <div className="panel-heading"><div><h2>Candidate register</h2><p>Sorted by application time · first 100 records</p></div><label className="search-box"><Search size={16} /><input ref={searchInput} aria-label="Search applications" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search applications" /><kbd>⌘ K</kbd></label></div>
      <ApplicantTable applicants={filteredApplicants} onPay={onPay} loading={loading} />
    </section>
    <div className="helper-note"><ShieldCheck size={17} /><span>Payment retries reuse one payment record per application. The same gateway callback event is accepted only once.</span></div>
  </>;
}

function ApplicantTable({ applicants, compact = false, onPay, loading }: {
  applicants: Applicant[];
  compact?: boolean;
  onPay?: (id: string) => void;
  loading?: boolean;
}) {
  if (!applicants.length) return <div className="empty-state">No applicants yet. Use the candidate portal to submit a demo application.</div>;
  return <div className="table-scroll"><table><thead><tr><th>APPLICANT</th><th>APPLICATION ID</th><th>FEE STATUS</th><th>ACCESSIBILITY</th><th>{compact ? "SEAT" : "CENTRE / SHIFT"}</th>{onPay && <th />}</tr></thead>
    <tbody>{applicants.map((person, index) => <tr key={person.id}>
      <td><div className="person-cell"><div className={`person-avatar tint-${index % 4}`}>{person.fullName.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div><div><strong>{person.fullName}</strong><small>Applied {new Date(person.appliedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</small></div></div></td>
      <td><span className="mono">{person.applicationNumber}</span></td>
      <td><Status status={person.paymentStatus} /></td>
      <td>{person.wheelchair || person.needsScribe ? <div className="access-chips">{person.wheelchair && <span>Step-free</span>}{person.needsScribe && <span>Scribe</span>}</div> : <span className="muted">Standard</span>}</td>
      <td>{person.allocation ? <div className="seat-cell"><strong>{person.allocation.centre.name}</strong><small>Shift {person.allocation.shift} · {person.allocation.centre.district}</small></div> : <span className="muted">Not allocated</span>}</td>
      {onPay && <td>{person.paymentStatus === "PENDING" && <button className="table-action" disabled={loading} onClick={() => onPay(person.applicationNumber)}>Simulate payment</button>}</td>}
    </tr>)}</tbody></table></div>;
}

function Status({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const label = status === "WAIVED" ? "Fee waived" : status === "PAID" ? "Paid" : status.toLowerCase();
  return <span className={`status-chip ${normalized}`}><i />{label}</span>;
}

function AllocationPage({ applicants, onAllocate, loading }: { applicants: Applicant[]; onAllocate: () => void; loading: boolean }) {
  const assigned = applicants.filter((person) => person.allocation).length;
  return <>
    <div className="page-heading"><div><div className="eyebrow">SEAT MANAGEMENT</div><h1>Centre allocation</h1><p>Deterministic seat assignment with per-shift capacity and accessibility checks.</p></div><button className="button primary" disabled={loading} onClick={onAllocate}><MapPinned size={16} />{loading ? "Allocating…" : "Run allocation"}</button></div>
    <div className="allocation-callout"><div className="callout-check"><ShieldCheck size={20} /></div><div><strong>Safe to run more than once</strong><span>Applicants are ordered by application time. Seats are only assigned when capacity and requested accommodations are available.</span></div></div>
    <div className="metrics allocation-metrics">
      <article className="metric-card"><div className="metric-top"><span>Eligible applicants</span><div className="metric-icon violet"><Users size={18} /></div></div><div className="metric-value">{applicants.filter((item) => ["PAID", "WAIVED"].includes(item.paymentStatus)).length}</div><div className="metric-meta">Paid or full fee waiver</div></article>
      <article className="metric-card"><div className="metric-top"><span>Seats assigned</span><div className="metric-icon green"><Check size={18} /></div></div><div className="metric-value">{assigned}</div><div className="metric-meta">One seat per candidate</div></article>
      <article className="metric-card"><div className="metric-top"><span>Needs a seat</span><div className="metric-icon amber"><Activity size={18} /></div></div><div className="metric-value">{Math.max(0, applicants.filter((item) => ["PAID", "WAIVED"].includes(item.paymentStatus)).length - assigned)}</div><div className="metric-meta">Not allocated in current run</div></article>
    </div>
    <section className="panel full-panel"><div className="panel-heading"><div><h2>Allocation register</h2><p>Capacity is tracked independently for each centre and shift.</p></div><span className="readiness-tag">3 SHIFTS · DEMO CENTRES</span></div><ApplicantTable applicants={applicants} /></section>
  </>;
}

function CandidatePage({ onNotice }: { onNotice: (notice: Notice) => void }) {
  const [applicationNumber, setApplicationNumber] = useState(demoIds[0]);
  const [creating, setCreating] = useState(false);
  const [candidate, setCandidate] = useState<{ applicationNumber: string; fullName: string; paymentStatus: string; allocation: { centre: string; district: string; shift: number; valid: boolean } | null } | null>(null);
  const [result, setResult] = useState<{
    mark: number;
    rank: number;
    revision: number;
    answerKeyVersion: number;
    previousMark: number | null;
    revisionReason: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  async function lookup() {
    setBusy(true);
    setResult(null);
    try {
      setCandidate(await request<typeof candidate>(`/api/applications/${encodeURIComponent(applicationNumber)}`));
      try {
        setResult(await request<{
          mark: number;
          rank: number;
          revision: number;
          answerKeyVersion: number;
          previousMark: number | null;
          revisionReason: string | null;
        }>(`/api/results/${encodeURIComponent(applicationNumber)}`));
      } catch (error) {
        if (!(error instanceof Error) || error.message !== "Results have not been published") {
          if (!(error instanceof Error) || error.message !== "Result not found") throw error;
        }
      }
    } catch (error) {
      setCandidate(null);
      onNotice({ tone: "error", message: error instanceof Error ? error.message : "Application lookup failed" });
    } finally { setBusy(false); }
  }

  async function payFee() {
    setBusy(true);
    try {
      const payment = await request<{ paymentId: string; status: string }>(
        `/api/applications/${applicationNumber}/payments`,
        { method: "POST", body: "{}" }
      );
      if (payment.status !== "PAID") {
        await request(`/api/payments/${payment.paymentId}/callback`, {
          method: "POST",
          body: JSON.stringify({
            eventId: `candidate-demo-${payment.paymentId}`,
            gatewayRef: `GW-${payment.paymentId}`,
            status: "SUCCESS"
          })
        });
      }
      setCandidate((current) => current ? { ...current, paymentStatus: "PAID" } : current);
      onNotice({ tone: "success", message: "Demo payment confirmed. The callback is safe to retry." });
    } catch (error) {
      onNotice({ tone: "error", message: error instanceof Error ? error.message : "Payment could not be completed" });
    } finally { setBusy(false); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">SELF-SERVICE</div><h1>Candidate portal</h1><p>Apply for the exam or check an application using its reference number.</p></div><button className="button secondary" onClick={() => setCreating(!creating)}>{creating ? "Track application" : "Start application"} <ArrowRight size={15} /></button></div>
    <div className="candidate-layout">
      {creating ? <section className="panel lookup-panel application-form-panel">
        <div className="panel-heading"><div><h2>New examination application</h2><p>Enter the candidate details and three district preferences.</p></div><div className="metric-icon green"><FileCheck2 size={18} /></div></div>
        <form onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const values = new FormData(form);
          setBusy(true);
          try {
            const created = await request<{ applicationNumber: string; fullName: string }>("/api/applications", {
              method: "POST",
              body: JSON.stringify({
                fullName: values.get("fullName"),
                email: values.get("email"),
                dateOfBirth: values.get("dateOfBirth"),
                preferences: [values.get("preference1"), values.get("preference2"), values.get("preference3")],
                wheelchair: values.get("wheelchair") === "on",
                needsScribe: values.get("needsScribe") === "on"
              })
            });
            setApplicationNumber(created.applicationNumber);
            setCreating(false);
            setCandidate({ ...created, paymentStatus: "PENDING", allocation: null });
            onNotice({ tone: "success", message: `Application created: ${created.applicationNumber}. Save this reference to check your status.` });
            form.reset();
          } catch (error) {
            onNotice({ tone: "error", message: error instanceof Error ? error.message : "Application could not be submitted" });
          } finally { setBusy(false); }
        }}>
          <div className="form-grid">
            <label>Full name<input name="fullName" minLength={2} maxLength={120} required placeholder="As shown on your ID" /></label>
            <label>Email address<input name="email" type="email" required placeholder="you@example.com" /></label>
            <label>Date of birth<input name="dateOfBirth" type="date" required /></label>
            {[1, 2, 3].map((preference) => <label key={preference}>District preference {preference}<select name={`preference${preference}`} required defaultValue=""><option value="" disabled>Select district</option><option>North</option><option>Central</option><option>South</option></select></label>)}
          </div>
          <div className="form-options"><label><input type="checkbox" name="wheelchair" /> I need step-free seating</label><label><input type="checkbox" name="needsScribe" /> I need a scribe</label></div>
          <button className="button primary" disabled={busy}>{busy ? "Submitting…" : "Submit application"} <ArrowRight size={15} /></button>
        </form>
      </section> : <section className="panel lookup-panel">
        <div className="panel-heading"><div><h2>Track your application</h2><p>Enter the application reference on your receipt.</p></div><div className="metric-icon blue"><Search size={18} /></div></div>
        <form onSubmit={(event) => { event.preventDefault(); void lookup(); }}>
          <label htmlFor="application">Application reference</label>
          <div className="input-row"><input id="application" value={applicationNumber} onChange={(event) => setApplicationNumber(event.target.value)} placeholder="PH-2026-0001" /><button className="button primary" disabled={busy}>{busy ? "Checking…" : "Check status"} <ArrowRight size={15} /></button></div>
        </form>
        <div className="demo-links"><span>DEMO REFERENCES</span>{demoIds.map((id) => <button key={id} onClick={() => setApplicationNumber(id)}>{id}</button>)}</div>
      </section>}
      {candidate ? <section className="panel candidate-result">
        <div className="candidate-result-head"><div className="success-icon"><Check size={18} /></div><div><span>APPLICATION FOUND</span><h2>{candidate.fullName}</h2><small>{candidate.applicationNumber}</small></div></div>
        <div className="candidate-detail"><span>Examination fee</span><div className="fee-actions"><Status status={candidate.paymentStatus} />{candidate.paymentStatus === "PENDING" && <button disabled={busy} className="inline-pay" onClick={() => void payFee()}>{busy ? "Working…" : "Pay ₹500 (demo)"}</button>}</div></div>
        <div className="candidate-detail"><span>Centre allocation</span>{candidate.allocation ? <strong>{candidate.allocation.valid ? `${candidate.allocation.centre} · Shift ${candidate.allocation.shift}` : "Previous card invalid"}</strong> : <strong className="muted">Pending allocation</strong>}</div>
        <div className="candidate-detail"><span>Result</span>{result ? <strong>{result.mark} marks · Rank {result.rank} <small>(revision {result.revision} · key v{result.answerKeyVersion})</small></strong> : <strong className="muted">Not published</strong>}</div>
        {result?.previousMark != null && <div className="result-reason"><span>Change from previous revision</span><strong>{result.previousMark.toFixed(2)} → {result.mark.toFixed(2)} ({result.mark >= result.previousMark ? "+" : ""}{(result.mark - result.previousMark).toFixed(2)})</strong><small>{result.revisionReason ?? "No revision reason supplied"}</small></div>}
        {candidate.allocation?.valid && <div className="admit-card"><div className="admit-icon"><FileCheck2 size={20} /></div><div><strong>Admit card</strong><span>Generated when the board releases your card.</span></div><span className="coming-soon">NOT RELEASED</span></div>}
      </section> : <section className="portal-info"><div className="portal-info-icon"><ShieldCheck size={19} /></div><strong>Your information stays private</strong><p>Lookups return only your application status, centre assignment and published result.</p><div className="portal-points"><span><Check size={14} /> Application progress</span><span><Check size={14} /> Fee confirmation</span><span><Check size={14} /> Centre & result status</span></div></section>}
    </div>
    <div className="portal-footer-note"><CircleHelp size={16} /><span>Need help? Contact the candidate helpdesk with your application reference. Never share your password or payment PIN.</span></div>
  </>;
}

export default App;
