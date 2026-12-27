import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  MessageSquare,
  Play,
  Plus,
  Radio,
  Shield,
  Square,
  Trash2,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";

const TABS = [
  { id: "matches", label: "Matches", icon: Radio },
  { id: "users", label: "Users", icon: Users },
  { id: "chat", label: "Moderation", icon: MessageSquare },
];

const EMPTY_FORM = {
  matchId: "",
  name: "",
  teamA: "",
  teamB: "",
  venue: "",
  format: "T20",
  totalOvers: 20,
  status: "upcoming",
};

export default function AdminDashboard() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState("matches");
  const [overview, setOverview] = useState(null);
  const [matches, setMatches] = useState([]);
  const [users, setUsers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [chatFilter, setChatFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingMatchId, setEditingMatchId] = useState(null);
  const [savingMatch, setSavingMatch] = useState(false);

  const loadAll = useCallback(async () => {
    setError("");
    try {
      const [ovRes, matchRes, userRes, chatRes] = await Promise.all([
        api.get("/admin/overview"),
        api.get("/admin/matches"),
        api.get("/admin/users"),
        api.get(chatFilter ? `/admin/chat?matchId=${encodeURIComponent(chatFilter)}` : "/admin/chat"),
      ]);
      setOverview(ovRes.data.stats);
      setMatches(matchRes.data.matches || []);
      setUsers(userRes.data.users || []);
      setMessages(chatRes.data.messages || []);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load admin dashboard.");
    } finally {
      setLoading(false);
    }
  }, [chatFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingMatchId(null);
  }

  function startEdit(match) {
    setEditingMatchId(match.matchId);
    setForm({
      matchId: match.matchId,
      name: match.name || "",
      teamA: match.teamA || "",
      teamB: match.teamB || "",
      venue: match.venue || "",
      format: match.format || "T20",
      totalOvers: match.totalOvers || 20,
      status: match.status || "upcoming",
    });
    setNotice("");
    setError("");
  }

  async function handleSaveMatch(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    setSavingMatch(true);
    try {
      if (editingMatchId) {
        await api.patch(`/admin/matches/${editingMatchId}`, {
          name: form.name,
          venue: form.venue,
          format: form.format,
          totalOvers: Number(form.totalOvers),
          status: form.status,
        });
        setNotice(`Updated match "${editingMatchId}".`);
      } else {
        await api.post("/admin/matches", {
          ...form,
          totalOvers: Number(form.totalOvers),
        });
        setNotice(`Created match "${form.matchId}".`);
      }
      resetForm();
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.error || "Could not save match.");
    } finally {
      setSavingMatch(false);
    }
  }

  async function handleStatusChange(matchId, newStatus) {
    setError("");
    setNotice("");
    try {
      await api.patch(`/admin/matches/${matchId}`, { status: newStatus });
      setNotice(`Match "${matchId}" set to ${newStatus.toUpperCase()}.`);
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to update status.");
    }
  }

  async function handleToggleSimulator(match) {
    setError("");
    setNotice("");
    try {
      if (match.simulatorActive) {
        await api.post(`/admin/matches/${match.matchId}/simulator/stop`);
        setNotice(`Stopped simulator for "${match.matchId}".`);
      } else {
        await api.post(`/admin/matches/${match.matchId}/simulator/start`);
        setNotice(`Started simulator for "${match.matchId}".`);
      }
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.error || "Simulator action failed.");
    }
  }

  async function handleBowlBall(matchId) {
    setError("");
    setNotice("");
    try {
      const res = await api.post(`/matches/${matchId}/simulate`);
      setNotice(`Bowled ball #${res.data.ball.seq} on "${matchId}".`);
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to bowl ball.");
    }
  }

  async function handleRoleChange(targetUser) {
    const nextRole = targetUser.role === "admin" ? "fan" : "admin";
    setError("");
    setNotice("");
    try {
      await api.patch(`/admin/users/${targetUser.id}/role`, { role: nextRole });
      setNotice(`Updated ${targetUser.name} to ${nextRole.toUpperCase()}.`);
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to change role.");
    }
  }

  async function handleDeleteMessage(msgId) {
    setError("");
    setNotice("");
    try {
      await api.delete(`/admin/chat/${msgId}`);
      setNotice("Deleted chat message.");
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to delete message.");
    }
  }

  if (loading) {
    return (
      <div className="container py-5">
        <Loading message="Loading admin panel..." />
      </div>
    );
  }

  return (
    <div className="container py-4">
      <div className="kb-card p-3 p-md-4 mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div className="d-flex align-items-center gap-3">
          <span
            className="d-inline-flex align-items-center justify-content-center rounded-3 bg-primary-subtle text-primary"
            style={{ width: 44, height: 44 }}
          >
            <Shield size={22} strokeWidth={2.2} />
          </span>
          <div>
            <h1 className="h4 fw-bold mb-0 text-dark">Admin Console</h1>
            <div className="small kb-muted">Signed in as {user?.name}</div>
          </div>
        </div>
        <Link to="/dashboard" className="btn kb-btn-soft btn-sm rounded-pill px-3">
          Fan Dashboard
        </Link>
      </div>

      <ErrorMessage message={error} onDismiss={() => setError("")} />
      {notice && (
        <div className="alert alert-success py-2 px-3 small d-flex justify-content-between align-items-center">
          <span>{notice}</span>
          <button type="button" className="btn-close btn-sm" onClick={() => setNotice("")} aria-label="Close" />
        </div>
      )}

      {/* Admin KPI Overview */}
      {overview && (
        <div className="row g-3 mb-3">
          <div className="col-6 col-md-3">
            <div className="p-3 kb-kpi-card kb-kpi-blue h-100">
              <div className="small opacity-75 fw-semibold">Matches</div>
              <div className="h2 fw-bold mb-0">{overview.totalMatches}</div>
              <span className="kb-kpi-watermark"><Trophy size={32} /></span>
            </div>
          </div>
          <div className="col-6 col-md-3">
            <div className="p-3 kb-kpi-card kb-kpi-green h-100">
              <div className="small opacity-75 fw-semibold">Active Simulators</div>
              <div className="h2 fw-bold mb-0">{overview.activeSimulatorsCount}</div>
              <span className="kb-kpi-watermark"><Zap size={32} /></span>
            </div>
          </div>
          <div className="col-6 col-md-3">
            <div className="p-3 kb-kpi-card kb-kpi-purple h-100">
              <div className="small opacity-75 fw-semibold">Users</div>
              <div className="h2 fw-bold mb-0">{overview.totalUsers}</div>
              <span className="kb-kpi-watermark"><Users size={32} /></span>
            </div>
          </div>
          <div className="col-6 col-md-3">
            <div className="p-3 kb-kpi-card kb-kpi-orange h-100">
              <div className="small opacity-75 fw-semibold">Chat Messages</div>
              <div className="h2 fw-bold mb-0">{overview.totalMessages}</div>
              <span className="kb-kpi-watermark"><MessageSquare size={32} /></span>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="kb-card p-3">
        <div className="kb-tabs mb-3" role="tablist">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`kb-tab-btn d-inline-flex align-items-center gap-2 ${activeTab === id ? "active" : ""}`}
              onClick={() => setActiveTab(id)}
            >
              <Icon size={16} strokeWidth={2} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* MATCHES TAB */}
        {activeTab === "matches" && (
          <div className="d-flex flex-column gap-4">
            <form onSubmit={handleSaveMatch} className="bg-light border rounded-3 p-3">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <h2 className="h6 fw-bold mb-0 text-dark d-inline-flex align-items-center gap-1">
                  <Plus size={16} />
                  {editingMatchId ? `Edit Match: ${editingMatchId}` : "Create New Match"}
                </h2>
                {editingMatchId && (
                  <button type="button" className="btn btn-sm btn-link text-secondary" onClick={resetForm}>
                    Cancel
                  </button>
                )}
              </div>

              <div className="row g-2">
                {!editingMatchId && (
                  <div className="col-sm-6 col-md-3">
                    <input
                      type="text"
                      className="form-control form-control-sm kb-input"
                      placeholder="Match ID (e.g. t20-cup)"
                      value={form.matchId}
                      onChange={(e) => setForm({ ...form, matchId: e.target.value })}
                      required
                    />
                  </div>
                )}
                <div className="col-sm-6 col-md-3">
                  <input
                    type="text"
                    className="form-control form-control-sm kb-input"
                    placeholder="Match Name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>
                {!editingMatchId && (
                  <>
                    <div className="col-6 col-md-3">
                      <input
                        type="text"
                        className="form-control form-control-sm kb-input"
                        placeholder="Team A"
                        value={form.teamA}
                        onChange={(e) => setForm({ ...form, teamA: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-6 col-md-3">
                      <input
                        type="text"
                        className="form-control form-control-sm kb-input"
                        placeholder="Team B"
                        value={form.teamB}
                        onChange={(e) => setForm({ ...form, teamB: e.target.value })}
                        required
                      />
                    </div>
                  </>
                )}
                <div className="col-sm-6 col-md-3">
                  <input
                    type="text"
                    className="form-control form-control-sm kb-input"
                    placeholder="Venue"
                    value={form.venue}
                    onChange={(e) => setForm({ ...form, venue: e.target.value })}
                  />
                </div>
                <div className="col-4 col-md-2">
                  <select
                    className="form-select form-select-sm kb-input"
                    value={form.format}
                    onChange={(e) => setForm({ ...form, format: e.target.value })}
                  >
                    <option value="T20">T20</option>
                    <option value="ODI">ODI</option>
                    <option value="Test">Test</option>
                  </select>
                </div>
                <div className="col-4 col-md-2">
                  <input
                    type="number"
                    min="1"
                    className="form-control form-control-sm kb-input"
                    placeholder="Overs"
                    value={form.totalOvers}
                    onChange={(e) => setForm({ ...form, totalOvers: e.target.value })}
                  />
                </div>
                <div className="col-4 col-md-2">
                  <select
                    className="form-select form-select-sm kb-input"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="live">Live</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div className="col-md-3 d-flex align-items-end">
                  <button type="submit" className="btn kb-btn-primary btn-sm w-100" disabled={savingMatch}>
                    {savingMatch ? "Saving..." : editingMatchId ? "Save Changes" : "Create Match"}
                  </button>
                </div>
              </div>
            </form>

            <div className="table-responsive">
              <table className="table align-middle small mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Match</th>
                    <th>Score</th>
                    <th>Status</th>
                    <th>Simulator</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {matches.map((m) => (
                    <tr key={m.matchId}>
                      <td>
                        <div className="fw-semibold text-dark">{m.teamA} vs {m.teamB}</div>
                        <div className="kb-muted" style={{ fontSize: "0.74rem" }}>
                          {m.matchId} &bull; {m.format} &bull; {m.venue}
                        </div>
                      </td>
                      <td>
                        {m.status === "upcoming" ? "—" : `${m.runs}/${m.wickets} (${m.overs})`}
                      </td>
                      <td>
                        <select
                          aria-label={`Status for ${m.matchId}`}
                          className="form-select form-select-sm kb-input"
                          style={{ width: 118 }}
                          value={m.status}
                          onChange={(e) => handleStatusChange(m.matchId, e.target.value)}
                        >
                          <option value="upcoming">Upcoming</option>
                          <option value="live">Live</option>
                          <option value="completed">Completed</option>
                        </select>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            m.simulatorActive ? "bg-success" : "bg-secondary-subtle text-secondary"
                          }`}
                        >
                          {m.simulatorActive ? "Running" : "Stopped"}
                        </span>
                      </td>
                      <td className="text-end">
                        <div className="d-inline-flex gap-1 flex-wrap justify-content-end">
                          <button
                            type="button"
                            className={`btn btn-sm py-1 px-2 d-inline-flex align-items-center gap-1 ${
                              m.simulatorActive ? "btn-outline-danger" : "btn-outline-success"
                            }`}
                            onClick={() => handleToggleSimulator(m)}
                            disabled={m.status === "completed"}
                          >
                            {m.simulatorActive ? <Square size={12} /> : <Play size={12} />}
                            {m.simulatorActive ? "Stop" : "Start"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm kb-btn-soft py-1 px-2"
                            onClick={() => handleBowlBall(m.matchId)}
                            disabled={m.status === "completed"}
                          >
                            Bowl
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary py-1 px-2"
                            onClick={() => startEdit(m)}
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* USERS TAB */}
        {activeTab === "users" && (
          <div className="table-responsive">
            <table className="table align-middle small mb-0">
              <thead className="table-light">
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Joined</th>
                  <th className="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isSelf = u.id === user?.id;
                  return (
                    <tr key={u.id}>
                      <td className="fw-semibold text-dark">{u.name}</td>
                      <td className="kb-muted">{u.email}</td>
                      <td>
                        <span
                          className={`badge text-uppercase ${
                            u.role === "admin" ? "bg-primary" : "bg-light text-dark border"
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="kb-muted">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="text-end">
                        <button
                          type="button"
                          className={`btn btn-sm py-1 px-2 ${
                            u.role === "admin" ? "btn-outline-secondary" : "btn-outline-primary"
                          }`}
                          disabled={isSelf}
                          onClick={() => handleRoleChange(u)}
                        >
                          {isSelf ? "You" : u.role === "admin" ? "Set Fan" : "Make Admin"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* CHAT MODERATION TAB */}
        {activeTab === "chat" && (
          <div>
            <div className="d-flex flex-wrap gap-2 mb-3">
              <button
                type="button"
                className={`btn btn-sm rounded-pill px-3 ${chatFilter === "" ? "kb-btn-primary" : "kb-bucket-btn"}`}
                onClick={() => setChatFilter("")}
              >
                All Matches
              </button>
              {matches.map((m) => (
                <button
                  key={m.matchId}
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 ${
                    chatFilter === m.matchId ? "kb-btn-primary" : "kb-bucket-btn"
                  }`}
                  onClick={() => setChatFilter(m.matchId)}
                >
                  {m.matchId}
                </button>
              ))}
            </div>

            {messages.length === 0 ? (
              <div className="text-center py-4 small kb-muted">No chat messages found.</div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className="d-flex align-items-center justify-content-between gap-2 p-2 px-3 bg-light rounded-3 border"
                  >
                    <div className="small">
                      <strong className="text-primary">{msg.username}</strong>{" "}
                      <span className="badge bg-white text-secondary border ms-1">{msg.matchId}</span>
                      <div className="text-dark mt-1">{msg.text}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger flex-shrink-0 d-inline-flex align-items-center gap-1"
                      onClick={() => handleDeleteMessage(msg.id)}
                    >
                      <Trash2 size={14} />
                      <span className="d-none d-sm-inline">Delete</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
