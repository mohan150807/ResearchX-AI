import { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Download,
  FolderOpen,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { exportReportMarkdown } from '../lib/exportReport';
import {
  downloadN8nWorkflowTemplate,
  downloadPythonStackBlueprint,
} from '../lib/pythonBlueprint';
import { AIProviderSettingsCard } from './AIProviderSettingsCard';
import {
  AuditLog,
  CitationStyle,
  ReasoningDepth,
  ResearchProject,
  UserProfile,
} from '../types/research';

interface LibraryProps {
  projects: ResearchProject[];
  activeProjectId: string | null;
  onOpenProject: (projectId: string) => void;
  onDuplicateProject: (project: ResearchProject) => Promise<void>;
  onArchiveProject: (projectId: string, archive: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onNewProject: () => void;
}

export function ResearchLibrary({
  projects,
  activeProjectId,
  onOpenProject,
  onDuplicateProject,
  onArchiveProject,
  onDeleteProject,
  onNewProject,
}: LibraryProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'approved' | 'archived'>('all');
  const [domainFilter, setDomainFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'recent' | 'title' | 'revisions'>('recent');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const domains = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) if (p.domain) set.add(p.domain);
    return Array.from(set).sort();
  }, [projects]);

  const stats = useMemo(() => {
    return {
      total: projects.length,
      approved: projects.filter((p) => p.humanApproved || p.status === 'approved').length,
      archived: projects.filter((p) => p.status === 'archived').length,
      revisions: projects.reduce((sum, p) => sum + (p.revisionCount || 0), 0),
    };
  }, [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projects.filter((p) => {
      const matchText =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.domain.toLowerCase().includes(q) ||
        p.researchQuestion.toLowerCase().includes(q);
      if (!matchText) return false;
      if (domainFilter !== 'all' && p.domain !== domainFilter) return false;
      if (filter === 'active') return p.status !== 'archived' && p.status !== 'approved';
      if (filter === 'approved') return p.status === 'approved';
      if (filter === 'archived') return p.status === 'archived';
      return true;
    });

    if (sortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortBy === 'revisions') {
      return [...list].sort((a, b) => (b.revisionCount || 0) - (a.revisionCount || 0));
    }
    return list;
  }, [projects, search, filter, domainFilter, sortBy]);

  const handleDuplicate = async (p: ResearchProject) => {
    setBusyId(p.projectId);
    try {
      await onDuplicateProject(p);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Research Library</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Store, search, clone, export, and retrieve previous research projects and approved reports.
          </p>
        </div>
        <button
          type="button"
          onClick={onNewProject}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New Project
        </button>
      </div>

      {/* Library KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Saved Projects</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
            {stats.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Approved Reports</p>
          <p className="font-mono text-2xl font-semibold text-teal-700 tabular-nums mt-1">
            {stats.approved}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Archived</p>
          <p className="font-mono text-2xl font-semibold text-slate-700 tabular-nums mt-1">
            {stats.archived}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Total Revisions</p>
          <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-1">
            {stats.revisions}
          </p>
        </div>
      </div>

      {/* Search, Filter & Sort Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, domain, or research question..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['all', 'active', 'approved', 'archived'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1 text-xs font-medium rounded capitalize transition-colors cursor-pointer ${
                  filter === tab ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <select
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            aria-label="Filter by domain"
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="all">All domains</option>
            {domains.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'title' | 'revisions')}
            aria-label="Sort projects"
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="recent">Sort: Most recent</option>
            <option value="title">Sort: Title (A–Z)</option>
            <option value="revisions">Sort: Most revisions</option>
          </select>
        </div>
      </div>

      {/* Stored Projects List */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            No research projects match the current filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((p) => {
              const words = p.reportMarkdown?.trim()
                ? p.reportMarkdown.trim().split(/\s+/).length
                : 0;
              return (
                <div
                  key={p.projectId}
                  className={`px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 ${
                    p.projectId === activeProjectId ? 'bg-blue-50/40' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 font-mono mb-1 tabular-nums">
                      {p.domain} · {p.status.replace('_', ' ')}
                      {p.revisionCount > 0 ? ` · ${p.revisionCount} rev` : ''}
                      {words > 0 ? ` · ${words} words` : ''}
                      {p.isDemo ? ' · demo' : ''}
                      {p.humanApproved ? ' · approved' : ''}
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenProject(p.projectId)}
                      className="font-display text-sm font-semibold text-slate-900 hover:text-blue-700 text-left cursor-pointer"
                    >
                      {p.title}
                    </button>
                    <p className="text-xs text-slate-600 line-clamp-1 mt-0.5">{p.researchQuestion}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onOpenProject(p.projectId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Open
                    </button>
                    <button
                      type="button"
                      disabled={busyId === p.projectId}
                      onClick={() => handleDuplicate(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                      title="Clone project brief"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Clone
                    </button>
                    {p.reportMarkdown?.trim() && (
                      <button
                        type="button"
                        onClick={() => exportReportMarkdown(p.reportTitle || p.title, p.reportMarkdown)}
                        className="p-1.5 text-slate-500 hover:text-blue-700 cursor-pointer"
                        title="Download Markdown report"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onArchiveProject(p.projectId, p.status !== 'archived')}
                      className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                      title={p.status === 'archived' ? 'Restore project' : 'Archive project'}
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                    {confirmDeleteId === p.projectId ? (
                      <div className="inline-flex items-center gap-1 ml-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteProject(p.projectId);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-white bg-rose-600 rounded hover:bg-rose-700 cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.projectId)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Delete project"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

interface SettingsProps {
  profile: UserProfile;
  projectsCount: number;
  activeProject?: ResearchProject | null;
  auditLogs?: AuditLog[];
  onSaveSettings: (
    updates: Pick<
      UserProfile,
      'citationStyle' | 'reasoningDepth' | 'autoValidate' | 'maxRevisions' | 'displayName'
    >
  ) => Promise<void>;
  onSignOut: () => void;
}

export function SettingsPanel({
  profile,
  projectsCount,
  activeProject,
  auditLogs = [],
  onSaveSettings,
  onSignOut,
}: SettingsProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(profile.citationStyle);
  const [reasoningDepth, setReasoningDepth] = useState<ReasoningDepth>(profile.reasoningDepth);
  const [autoValidate, setAutoValidate] = useState(profile.autoValidate);
  const [maxRevisions, setMaxRevisions] = useState(profile.maxRevisions);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    setSavedMsg('');
    try {
      await onSaveSettings({
        displayName: displayName.trim() || profile.displayName,
        citationStyle,
        reasoningDepth,
        autoValidate,
        maxRevisions,
      });
      setSavedMsg('Preferences saved to your research profile.');
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUid = async () => {
    await navigator.clipboard?.writeText(profile.uid);
    setCopiedUid(true);
    setTimeout(() => setCopiedUid(false), 1800);
  };

  const handleExportAccountData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      account: {
        uid: profile.uid,
        displayName: profile.displayName,
        email: profile.email,
        preferences: {
          citationStyle,
          reasoningDepth,
          autoValidate,
          maxRevisions,
        },
      },
      activeProject: activeProject ?? null,
      recentAuditLogs: auditLogs.slice(0, 60),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `researchx_backup_${profile.uid.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900">Settings & Security</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Manage your researcher account, access permissions, data portability, and orchestration preferences.
        </p>
      </div>

      {/* Account & Session Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="flex items-center gap-3.5 min-w-0">
            {profile.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-800 font-display font-bold flex items-center justify-center shrink-0">
                {(profile.displayName || 'R').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="font-display text-base font-semibold text-slate-900 truncate">
                {profile.displayName}
              </p>
              <p className="text-xs text-slate-600 truncate">{profile.email}</p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 shrink-0">
            <UserCheck className="w-4 h-4" />
            Verified Google Account
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4 pt-5 text-xs">
          <div>
            <p className="text-slate-500 mb-1">Account UID</p>
            <div className="flex items-center gap-2">
              <span className="font-mono text-slate-800 truncate">{profile.uid.slice(0, 16)}…</span>
              <button
                type="button"
                onClick={handleCopyUid}
                className="text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUid ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div>
            <p className="text-slate-500 mb-1">Authentication Provider</p>
            <p className="font-medium text-slate-900">Google OAuth (SSO)</p>
          </div>
          <div>
            <p className="text-slate-500 mb-1">Private Workspaces</p>
            <p className="font-mono font-medium text-slate-900 tabular-nums">{projectsCount} projects</p>
          </div>
        </div>
      </div>

      {/* AI Provider & Local Ollama Settings */}
      <AIProviderSettingsCard />

      {/* Orchestration & Preferences */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <h3 className="font-display text-sm font-semibold text-slate-900">
          Research & Orchestration Preferences
        </h3>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Default Citation Style</label>
            <select
              value={citationStyle}
              onChange={(e) => setCitationStyle(e.target.value as CitationStyle)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="APA">APA 7th Edition</option>
              <option value="IEEE">IEEE</option>
              <option value="Vancouver">Vancouver</option>
            </select>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Agent Reasoning Depth</label>
            <select
              value={reasoningDepth}
              onChange={(e) => setReasoningDepth(e.target.value as ReasoningDepth)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="low">Low (fastest)</option>
              <option value="medium">Medium (balanced)</option>
              <option value="high">High (deeper critique)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Max Automatic Revisions</label>
            <select
              value={maxRevisions}
              onChange={(e) => setMaxRevisions(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value={0}>0 (single pass)</option>
              <option value={1}>1 revision cycle</option>
              <option value={2}>2 revision cycles</option>
              <option value={3}>3 revision cycles</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={autoValidate}
            onChange={(e) => setAutoValidate(e.target.checked)}
            className="w-4 h-4 accent-blue-700"
          />
          Automatically run Critic revision loop when validation flags issues
        </label>

        {savedMsg && (
          <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-3 py-2">
            {savedMsg}
          </p>
        )}

        <div className="pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </div>

      {/* Security & Access Permissions Matrix */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-teal-700" />
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Security Posture & Access Permissions
          </h3>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          <div className="px-6 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-slate-900">Tenant Isolation (Owner-Only Access)</p>
              <p className="text-slate-600 mt-0.5">
                All projects, uploaded datasets, messages, and logs are locked to your authenticated UID.
              </p>
            </div>
            <span className="font-mono text-teal-700 font-medium whitespace-nowrap">Enforced</span>
          </div>
          <div className="px-6 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-slate-900">Verified Identity Gate</p>
              <p className="text-slate-600 mt-0.5">
                Database mutations strictly require a verified email token from the authentication provider.
              </p>
            </div>
            <span className="font-mono text-teal-700 font-medium whitespace-nowrap">Enforced</span>
          </div>
          <div className="px-6 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-slate-900">Immutable Audit Logs</p>
              <p className="text-slate-600 mt-0.5">
                Workflow audit records and chat histories cannot be modified in place after creation.
              </p>
            </div>
            <span className="font-mono text-teal-700 font-medium whitespace-nowrap">Enforced</span>
          </div>
          <div className="px-6 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-slate-900">Human-in-the-Loop Export Gate</p>
              <p className="text-slate-600 mt-0.5">
                Reports display explicit draft vs. human-approved status inside exported PDF and DOCX metadata.
              </p>
            </div>
            <span className="font-mono text-teal-700 font-medium whitespace-nowrap">Active</span>
          </div>
        </div>
      </div>

      {/* Technical Architecture & Python Reference Export */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              System Architecture & Python Reference Blueprint
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live hosted stack mapping alongside a downloadable FastAPI + LangGraph + SQLite + Scikit-learn starter kit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={downloadN8nWorkflowTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              n8n Workflow JSON
            </button>
            <button
              type="button"
              onClick={downloadPythonStackBlueprint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Python Blueprint
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="text-left py-2 px-6 font-semibold">Layer</th>
                <th className="text-left py-2 px-4 font-semibold">Reference Stack</th>
                <th className="text-left py-2 px-6 font-semibold">Live Hosted Runtime</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr><td className="py-2 px-6 font-medium text-slate-900">Frontend</td><td className="py-2 px-4 text-slate-600">React + Vite + CSS</td><td className="py-2 px-6 text-slate-800">React + Vite + Tailwind CSS (Live)</td></tr>
              <tr><td className="py-2 px-6 font-medium text-slate-900">Backend</td><td className="py-2 px-4 text-slate-600">Python + FastAPI</td><td className="py-2 px-6 text-slate-800">Node.js + Express API with SSE (FastAPI blueprint)</td></tr>
              <tr><td className="py-2 px-6 font-medium text-slate-900">AI Orchestration</td><td className="py-2 px-4 text-slate-600">LangGraph</td><td className="py-2 px-6 text-slate-800">7-agent parallel DAG + revision & approval loop</td></tr>
              <tr><td className="py-2 px-6 font-medium text-slate-900">Document Processing</td><td className="py-2 px-4 text-slate-600">PyMuPDF (page numbers)</td><td className="py-2 px-6 text-slate-800">Gemini multimodal PDF extraction with [Page N] markers</td></tr>
              <tr><td className="py-2 px-6 font-medium text-slate-900">AI Models</td><td className="py-2 px-4 text-slate-600">Ollama / Gemini API</td><td className="py-2 px-6 text-slate-800">Ollama (OpenAI-compatible local qwen2.5:1.5b) or optional Gemini API</td></tr>
              <tr><td className="py-2 px-6 font-medium text-slate-900">Database & Automation</td><td className="py-2 px-4 text-slate-600">SQLite + n8n</td><td className="py-2 px-6 text-slate-800">Firebase Firestore + exportable n8n workflow JSON</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Data Portability & Session Actions */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Lock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-slate-900">Data Backup & Session</p>
            <p className="text-xs text-slate-600 mt-0.5">
              Export a JSON snapshot of your account preferences, active project, and audit trail, or sign out.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportAccountData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="px-3.5 py-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-md hover:bg-rose-100 whitespace-nowrap cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
