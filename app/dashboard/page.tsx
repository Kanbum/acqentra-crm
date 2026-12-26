'use client';

import { Fragment, useEffect, useState, CSSProperties } from 'react';
import { useRouter } from 'next/navigation';

const API_BASE = 'http://localhost:3000';
const TOKEN_KEY = 'acqentra_token';

interface Organization {
  id: string;
  name: string;
}

interface Lead {
  id: string;
  name: string;
  email: string;
  status: string;
  merchantId?: string;
  company?: string | null;
  notes?: string | null;
  source?: string | null;
}

interface Activity {
  id: string;
  type: string;
  message: string;
  createdAt: string;
}

interface Merchant {
  id: string;
  legalName: string;
  status: string;
}

interface OnboardingTask {
  id: string;
  title: string;
  completed: boolean;
}

interface ResidualSchedule {
  id: string;
  name: string;
  rate: string | number;
  type: string;
}

interface ResidualReportRow {
  period: string;
  merchantId: string;
  merchantName: string;
  volume: string;
  rate: string | null;
  type: string;
  residual: number;
}

interface ResidualPaymentRow {
  id: string;
  organizationId: string;
  merchantId: string;
  period: string;
  amount: string;
  notes: string | null;
  paidAt: string;
}

interface AgentRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  createdAt: string;
}

interface ResidualSplitRow {
  id: string;
  merchantId: string;
  agentId: string;
  agentName: string;
  // Fraction of the residual, e.g. "0.2000" for 20%.
  percentage: string;
}

interface AgentResidualSummary {
  agentId: string;
  agentName: string;
  totalShare: number;
  // Sum of recorded agent payments, and what's left of the share.
  paidTotal: number;
  outstanding: number;
}

interface AgentPaymentRow {
  id: string;
  agentId: string;
  organizationId: string;
  period: string;
  amount: string;
  notes: string | null;
  paidAt: string;
}

// One period of one agent's residual share (share / paid / outstanding).
interface AgentPeriodBreakdownRow {
  period: string;
  share: number;
  paid: number;
  outstanding: number;
}

// A row of the admin-only Users list (sanitized server-side: no hash).
interface UserRow {
  id: string;
  email: string;
  name: string | null;
  role: string;
  organizationId: string;
  createdAt: string;
}

// Read the role out of a JWT payload — client-side display gating only; the
// API enforces roles independently on every request. Returns null when the
// token is missing/unreadable.
function decodeJwtRole(token: string): string | null {
  try {
    const segment = token.split('.')[1] || '';
    const padded = segment + '='.repeat((4 - (segment.length % 4)) % 4);
    const json = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(json);
    return typeof payload?.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

// Status → color, shared by the lead status text and the merchant status pill.
function statusColor(status: string): string {
  switch (status.toLowerCase()) {
    case 'new':
      return '#60a5fa';
    case 'contacted':
      return '#facc15';
    case 'qualified':
      return '#fb923c';
    case 'converted':
    case 'active':
      return '#4ade80';
    case 'lost':
      return '#94a3b8';
    default:
      return '#94a3b8';
  }
}

// Escape a CSV field: wrap in quotes and double any embedded quote if the
// value contains a comma, quote, or newline.
function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// Build a CSV from header + data rows and trigger a client-side download.
// The leading BOM keeps Excel from misreading UTF-8.
function downloadCsv(
  filename: string,
  rows: (string | null | undefined)[][],
): void {
  const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function DashboardPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [organizations, setOrganizations] = useState<Organization[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [leadError, setLeadError] = useState<string | null>(null);
  // Most recent 5 activities per lead, keyed by lead id.
  const [leadActivities, setLeadActivities] = useState<
    Record<string, Activity[]>
  >({});
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [leadFilter, setLeadFilter] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState('all');
  const [notesEditingId, setNotesEditingId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [notesBusyId, setNotesBusyId] = useState<string | null>(null);
  const [merchants, setMerchants] = useState<Merchant[] | null>(null);
  const [leadForm, setLeadForm] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    source: '',
    notes: '',
  });
  const [leadFormError, setLeadFormError] = useState<string | null>(null);
  const [residualSchedules, setResidualSchedules] = useState<ResidualSchedule[]>([]);
  const [residualReport, setResidualReport] = useState<ResidualReportRow[] | null>(null);
  const [residualReportError, setResidualReportError] = useState<string | null>(null);
  const [payingKey, setPayingKey] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paidKeys, setPaidKeys] = useState<Set<string>>(new Set());
  const [csvBusy, setCsvBusy] = useState(false);
  const [residualPayments, setResidualPayments] = useState<
    ResidualPaymentRow[] | null
  >(null);
  const [reportPeriodFilter, setReportPeriodFilter] = useState('all');
  const [reportMerchantFilter, setReportMerchantFilter] = useState('all');
  const [reportOutstandingOnly, setReportOutstandingOnly] = useState(false);
  const [agents, setAgents] = useState<AgentRow[] | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [editingAgentForm, setEditingAgentForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
  });
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);
  const [residualSplits, setResidualSplits] = useState<ResidualSplitRow[] | null>(
    null,
  );
  const [agentResiduals, setAgentResiduals] = useState<
    AgentResidualSummary[] | null
  >(null);
  const [payingAgentId, setPayingAgentId] = useState<string | null>(null);
  const [agentPayPeriod, setAgentPayPeriod] = useState('');
  const [agentPayAmount, setAgentPayAmount] = useState('');
  const [agentPayNotes, setAgentPayNotes] = useState('');
  const [agentPayBusy, setAgentPayBusy] = useState(false);
  const [agentPayError, setAgentPayError] = useState<string | null>(null);
  const [agentPayHistory, setAgentPayHistory] = useState<
    AgentPaymentRow[] | null
  >(null);
  const [historyAgentId, setHistoryAgentId] = useState<string | null>(null);
  const [agentPaymentHistory, setAgentPaymentHistory] = useState<
    AgentPaymentRow[] | null
  >(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  // Per-period breakdown expanded under one agent's summary row.
  const [periodsAgentId, setPeriodsAgentId] = useState<string | null>(null);
  const [agentPeriodBreakdown, setAgentPeriodBreakdown] = useState<
    AgentPeriodBreakdownRow[] | null
  >(null);
  const [periodsError, setPeriodsError] = useState<string | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editingPaymentForm, setEditingPaymentForm] = useState({
    period: '',
    amount: '',
    notes: '',
  });
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  // Admin-only Users section: role gate + list + create form.
  const [currentRole, setCurrentRole] = useState<string | null>(null);
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);
  const [newUser, setNewUser] = useState({
    email: '',
    password: '',
    name: '',
    role: 'user',
  });
  // Inline edit/delete state for the Users list (admin only): one row edits
  // at a time; busyUserId guards the in-flight PATCH/DELETE.
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserForm, setEditUserForm] = useState({
    name: '',
    email: '',
    role: 'user',
    password : '',
  });
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  // Merchants whose split-breakdown row is currently expanded.
  const [expandedSplitMerchants, setExpandedSplitMerchants] = useState<
    Set<string>
  >(new Set());
  const [newAgent, setNewAgent] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
  });
  const [newSchedule, setNewSchedule] = useState({
    name: '',
    rate: '',
    type: 'percentage',
  });
  const [creatingLead, setCreatingLead] = useState(false);
  // Onboarding checklists, keyed by merchant id.
  const [onboardingTasks, setOnboardingTasks] = useState<
    Record<string, OnboardingTask[]> | null
  >(null);
  const [newTaskTitles, setNewTaskTitles] = useState<Record<string, string>>({});
  const [taskError, setTaskError] = useState<string | null>(null);
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const [addingTaskFor, setAddingTaskFor] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      router.replace('/login');
      return;
    }
    let cancelled = false;
    // Role gate for the admin-only Users section (display only — the API
    // enforces roles independently on every request).
    const role = decodeJwtRole(token);
    setCurrentRole(role);

    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/organizations`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
          router.replace('/login');
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        if (!cancelled) {
          setOrganizations(Array.isArray(data) ? data : []);
        }
      } catch {
        if (!cancelled) {
          setError('Failed to load organizations. Is the backend running?');
        }
      } finally {
        if (!cancelled) {
          setReady(true);
        }
      }

      let loadedLeads: Lead[] | null = null;
      try {
        loadedLeads = await fetchLeads(token);
        if (!cancelled) {
          setLeads(loadedLeads);
        }
      } catch {
        if (!cancelled) {
          setLeadError('Failed to load leads. Is the backend running?');
        }
      }

      if (loadedLeads) {
        try {
          const tasksByMerchant: Record<string, OnboardingTask[]> = {};
          for (const lead of loadedLeads) {
            if (lead.status === 'converted' && lead.merchantId) {
              tasksByMerchant[lead.merchantId] = await fetchOnboardingTasks(
                token,
                lead.merchantId,
              );
            }
          }
          if (!cancelled) {
            setOnboardingTasks(tasksByMerchant);
          }
        } catch {
          // Onboarding tasks are supplementary; a failure shouldn't hide leads.
        }
      }

      try {
        const loadedMerchants = await fetchMerchants(token);
        if (!cancelled) {
          setMerchants(loadedMerchants);
        }
      } catch {
        // Merchant names are decorative; lead rows fall back to the raw id.
      }

      try {
        const loadedSchedules = await fetchResidualSchedules(token);
        if (!cancelled) {
          setResidualSchedules(loadedSchedules);
        }
      } catch {
        // Residual schedules are supplementary; the dashboard still renders.
      }

      try {
        const loadedReport = await fetchResidualReport(token);
        if (!cancelled) {
          setResidualReport(loadedReport);
        }
      } catch {
        // Residual report is supplementary; the dashboard still renders.
        if (!cancelled) {
          setResidualReportError('Could not load the residual report.');
        }
      }

      // Payment history is supplementary — a failure must not hide the report.
      try {
        const loadedPayments = await fetchResidualPayments(token);
        if (!cancelled) {
          setResidualPayments(loadedPayments);
        }
      } catch {
        // Leave residualPayments null; the Paid cells simply show no history.
      }

      // Agents are supplementary; a failure just hides the Agents section.
      try {
        const loadedAgents = await fetchAgents(token);
        if (!cancelled) {
          setAgents(loadedAgents);
        }
      } catch {
        // Leave agents null; the Agents section shows no list.
      }

      // Split breakdowns are supplementary; rows simply show no breakdown.
      try {
        const loadedSplits = await fetchResidualSplits(token);
        if (!cancelled) {
          setResidualSplits(loadedSplits);
        }
      } catch {
        // Leave residualSplits null; no split breakdowns are shown.
      }

      // Agent residual summary is supplementary; hide it on failure.
      try {
        const loadedAgentResiduals = await fetchAgentResidualSummary(token);
        if (!cancelled) {
          setAgentResiduals(loadedAgentResiduals);
        }
      } catch {
        // Leave agentResiduals null; the summary block stays hidden.
      }

      // The Users list is admin-only; fetch it only for admins.
      if (role === 'admin') {
        try {
          const loadedUsers = await fetchUsers(token);
          if (!cancelled) {
            setUsers(loadedUsers);
          }
        } catch {
          if (!cancelled) {
            setUsersError('Failed to load users.');
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  // Load the most recent 5 activities for every lead whenever the lead list
  // changes (initial load, status change, notes save, create, or convert).
  useEffect(() => {
    if (!leads) {
      return;
    }
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return;
    }
    let cancelled = false;

    (async () => {
      const next: Record<string, Activity[]> = {};
      await Promise.all(
        leads.map(async (lead) => {
          try {
            const res = await fetch(
              `${API_BASE}/api/leads/${lead.id}/activities`,
              { headers: { Authorization: `Bearer ${token}` } },
            );
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data)) {
                next[lead.id] = data;
              }
            }
          } catch {
            // Activity history is supplementary; never hide leads over it.
          }
        }),
      );
      if (!cancelled) {
        setLeadActivities(next);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [leads]);

  function handleLogout() {
    localStorage.removeItem(TOKEN_KEY);
    router.replace('/login');
  }

  async function fetchLeads(token: string): Promise<Lead[]> {
    const res = await fetch(`${API_BASE}/api/leads`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchMerchants(token: string): Promise<Merchant[]> {
    const res = await fetch(`${API_BASE}/api/merchants`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  function merchantNameFor(lead: Lead): string {
    if (!lead.merchantId) {
      return '';
    }
    const merchant = merchants?.find((m) => m.id === lead.merchantId);
    return merchant ? merchant.legalName : lead.merchantId;
  }

  function merchantFor(lead: Lead): Merchant | undefined {
    if (!lead.merchantId) {
      return undefined;
    }
    return merchants?.find((m) => m.id === lead.merchantId);
  }

  async function fetchOnboardingTasks(
    token: string,
    merchantId: string,
  ): Promise<OnboardingTask[]> {
    const res = await fetch(
      `${API_BASE}/api/merchants/${merchantId}/onboarding-tasks`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function handleToggleTask(merchantId: string, taskId: string) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || togglingTaskId) {
      return;
    }
    setTogglingTaskId(taskId);
    setTaskError(null);
    try {
      const res = await fetch(`${API_BASE}/api/onboarding-tasks/${taskId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const updated: OnboardingTask = await res.json();
      setOnboardingTasks((prev) => {
        const list = prev?.[merchantId] || [];
        return {
          ...(prev || {}),
          [merchantId]: list.map((task) =>
            task.id === taskId ? { ...task, completed: updated.completed } : task,
          ),
        };
      });
    } catch {
      setTaskError('Failed to update task. Is the backend running?');
    } finally {
      setTogglingTaskId(null);
    }
  }

  async function handleAddTask(lead: Lead) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || !lead.merchantId || addingTaskFor) {
      return;
    }
    const title = (newTaskTitles[lead.merchantId] || '').trim();
    if (!title) {
      setTaskError('Task title is required.');
      return;
    }
    setAddingTaskFor(lead.merchantId);
    setTaskError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${lead.merchantId}/onboarding-tasks`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ title }),
        },
      );
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const created: OnboardingTask = await res.json();
      setOnboardingTasks((prev) => ({
        ...(prev || {}),
        [lead.merchantId!]: [...(prev?.[lead.merchantId!] || []), created],
      }));
      setNewTaskTitles((prev) => ({ ...prev, [lead.merchantId!]: '' }));
    } catch {
      setTaskError('Failed to add task. Is the backend running?');
    } finally {
      setAddingTaskFor(null);
    }
  }

  async function handleConvert(leadId: string) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || convertingId) {
      return;
    }
    setConvertingId(leadId);
    try {
      const res = await fetch(`${API_BASE}/api/leads/${leadId}/convert`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const merchant = await res.json();
      setLeads(await fetchLeads(token));
      setMerchants(await fetchMerchants(token));
      // The backend seeds the new merchant with the default onboarding
      // tasks, so fetch them to render the checklist immediately.
      try {
        const seeded = await fetchOnboardingTasks(token, merchant.id);
        setOnboardingTasks((prev) => ({ ...(prev || {}), [merchant.id]: seeded }));
      } catch {
        setOnboardingTasks((prev) => ({ ...(prev || {}), [merchant.id]: [] }));
      }
      setLeadError(null);
    } catch {
      setLeadError('Failed to convert lead. Is the backend running?');
    } finally {
      setConvertingId(null);
    }
  }

  async function handleStatusChange(leadId: string, status: string) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || statusBusyId) {
      return;
    }
    setStatusBusyId(leadId);
    try {
      const res = await fetch(`${API_BASE}/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setLeads(await fetchLeads(token));
      setLeadError(null);
    } catch {
      setLeadError('Failed to update lead status. Is the backend running?');
    } finally {
      setStatusBusyId(null);
    }
  }

  async function handleSaveNotes(leadId: string) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || notesBusyId) {
      return;
    }
    setNotesBusyId(leadId);
    try {
      const res = await fetch(`${API_BASE}/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ notes: notesDraft }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setNotesEditingId(null);
      setNotesDraft('');
      setLeads(await fetchLeads(token));
      setLeadError(null);
    } catch {
      setLeadError('Failed to save notes. Is the backend running?');
    } finally {
      setNotesBusyId(null);
    }
  }

  async function handleCreateLead() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || creatingLead) {
      return;
    }
    const name = leadForm.name.trim();
    const email = leadForm.email.trim();
    if (!name || !email) {
      setLeadFormError('Name and email are required.');
      return;
    }
    setCreatingLead(true);
    setLeadFormError(null);
    try {
      const res = await fetch(`${API_BASE}/api/leads`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name,
          email,
          phone: leadForm.phone.trim() || undefined,
          company: leadForm.company.trim() || undefined,
          source: leadForm.source.trim() || undefined,
          notes: leadForm.notes.trim() || undefined,
        }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setLeads(await fetchLeads(token));
      setLeadForm({ name: '', email: '', phone: '', company: '', source: '', notes: '' });
    } catch {
      setLeadFormError('Failed to create lead. Is the backend running?');
    } finally {
      setCreatingLead(false);
    }
  }

  function formatScheduleRate(rate: string | number, type: string): string {
    const value = typeof rate === 'string' ? parseFloat(rate) : rate;
    if (Number.isNaN(value)) {
      return String(rate);
    }
    if (type === 'percentage') {
      const percent = Math.round(value * 10000) / 100;
      return `${percent}%`;
    }
    return value.toFixed(2);
  }

  // "2026-12-14T18:02:11.123Z" → "Dec 14, 2026"
  function formatPaidAt(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) {
      return iso;
    }
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  // Splits store fractions ("0.2000" = 20%); render as a clean percent.
  function formatSplitPercent(percentage: string): string {
    const value = Number(percentage);
    if (Number.isNaN(value)) {
      return String(percentage);
    }
    return `${Math.round(value * 10000) / 100}%`;
  }

  function toggleSplitExpansion(rowKey: string) {
    setExpandedSplitMerchants((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      return next;
    });
  }

  function handleDownloadAgentSummaryCsv() {
    // Client-side export of the currently loaded agent residual summary.
    const escape = (value: string) =>
      /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    const lines = ['Agent,Total share,Paid,Outstanding'];
    for (const summary of agentResiduals || []) {
      lines.push(
        [
          escape(summary.agentName),
          summary.totalShare.toFixed(2),
          summary.paidTotal.toFixed(2),
          summary.outstanding.toFixed(2),
        ].join(','),
      );
    }
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'agent-residual-summary.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function startEditAgent(agent: AgentRow) {
    setEditingAgentId(agent.id);
    setEditingAgentForm({
      name: agent.name,
      email: agent.email,
      phone: agent.phone || '',
      address: agent.address || '',
    });
    setAgentError(null);
  }

  function cancelEditAgent() {
    setEditingAgentId(null);
  }

  async function handleSaveAgentEdit(agent: AgentRow) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyAgentId) {
      return;
    }
    const name = editingAgentForm.name.trim();
    const email = editingAgentForm.email.trim();
    if (!name || !email) {
      return;
    }
    setBusyAgentId(agent.id);
    setAgentError(null);
    try {
      const res = await fetch(`${API_BASE}/api/agents/${agent.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name,
          email,
          phone: editingAgentForm.phone.trim(),
          address: editingAgentForm.address.trim(),
        }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          if (body && typeof body.message === 'string') {
            message = body.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      const updated: AgentRow = await res.json();
      setAgents((prev) =>
        (prev || []).map((a) => (a.id === updated.id ? updated : a)),
      );
      setEditingAgentId(null);
    } catch (err) {
      setAgentError(
        err instanceof Error ? err.message : 'Failed to update agent.',
      );
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleDeleteAgent(agent: AgentRow) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyAgentId) {
      return;
    }
    setBusyAgentId(agent.id);
    setAgentError(null);
    try {
      const res = await fetch(`${API_BASE}/api/agents/${agent.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setAgents((prev) => (prev || []).filter((a) => a.id !== agent.id));
      // The backend cascades the agent's splits — mirror that locally so the
      // report breakdowns and agent summary stay consistent without a reload.
      setResidualSplits((prev) =>
        (prev || []).filter((s) => s.agentId !== agent.id),
      );
      setAgentResiduals((prev) =>
        (prev || []).filter((s) => s.agentId !== agent.id),
      );
      if (editingAgentId === agent.id) {
        setEditingAgentId(null);
      }
      if (historyAgentId === agent.id) {
        setHistoryAgentId(null);
        setAgentPaymentHistory(null);
        setHistoryError(null);
      }
      if (periodsAgentId === agent.id) {
        setPeriodsAgentId(null);
        setAgentPeriodBreakdown(null);
        setPeriodsError(null);
      }
      setEditingPaymentId(null);
      setBusyPaymentId(null);
    } catch (err) {
      setAgentError(
        err instanceof Error ? err.message : 'Failed to delete agent.',
      );
    } finally {
      setBusyAgentId(null);
    }
  }

  // Open the inline "record payment" form for one agent; the amount defaults
  // to the agent's outstanding share.
  function openAgentPayForm(summary: AgentResidualSummary) {
    setPayingAgentId(summary.agentId);
    setAgentPayPeriod(new Date().toISOString().slice(0, 7));
    setAgentPayAmount(
      summary.outstanding > 0 ? summary.outstanding.toFixed(2) : '',
    );
    setAgentPayNotes('');
    setAgentPayError(null);
    setAgentPayHistory(null);
    // Best-effort history for the open form; failure doesn't block paying.
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      fetchAgentPayments(token, summary.agentId)
        .then((history) => setAgentPayHistory(history))
        .catch(() => setAgentPayHistory(null));
    }
  }

  function closeAgentPayForm() {
    setPayingAgentId(null);
    setAgentPayError(null);
    setAgentPayHistory(null);
  }

  async function handleRecordAgentPayment(agentId: string) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || agentPayBusy) {
      return;
    }
    const period = agentPayPeriod.trim();
    const amount = agentPayAmount.trim();
    if (!period || !amount) {
      return;
    }
    setAgentPayBusy(true);
    setAgentPayError(null);
    try {
      const res = await fetch(`${API_BASE}/api/agents/${agentId}/payments`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          period,
          amount,
          notes: agentPayNotes.trim() || undefined,
        }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          if (body && typeof body.message === 'string') {
            message = body.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      closeAgentPayForm();
      // Keep the summary (paid totals / outstanding) in sync.
      setAgentResiduals(await fetchAgentResidualSummary(token));
      void refreshPeriodBreakdown(agentId);
    } catch (err) {
      setAgentPayError(
        err instanceof Error
          ? err.message
          : 'Failed to record payment.',
      );
    } finally {
      setAgentPayBusy(false);
    }
  }

  // Toggle the expanded payment history under one agent's summary row.
  async function toggleAgentHistory(agentId: string) {
    if (historyAgentId === agentId) {
      setHistoryAgentId(null);
      setAgentPaymentHistory(null);
      setHistoryError(null);
      return;
    }
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return;
    }
    setHistoryAgentId(agentId);
    setAgentPaymentHistory(null);
    setHistoryError(null);
    try {
      const history = await fetchAgentPayments(token, agentId);
      setAgentPaymentHistory(history);
    } catch {
      setAgentPaymentHistory(null);
      setHistoryError('Failed to load payment history.');
    }
  }

  // Toggle the expanded per-period breakdown under one agent's summary row.
  async function toggleAgentPeriods(agentId: string) {
    if (periodsAgentId === agentId) {
      setPeriodsAgentId(null);
      setAgentPeriodBreakdown(null);
      setPeriodsError(null);
      return;
    }
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return;
    }
    setPeriodsAgentId(agentId);
    setAgentPeriodBreakdown(null);
    setPeriodsError(null);
    try {
      const breakdown = await fetchAgentPeriodBreakdown(token, agentId);
      setAgentPeriodBreakdown(breakdown);
    } catch {
      setAgentPeriodBreakdown(null);
      setPeriodsError('Failed to load period breakdown.');
    }
  }

  // Re-fetch the open breakdown after a payment change so paid/outstanding
  // stay in sync (no-op when no breakdown is expanded).
  async function refreshPeriodBreakdown(agentId: string) {
    if (periodsAgentId !== agentId) {
      return;
    }
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return;
    }
    try {
      setAgentPeriodBreakdown(await fetchAgentPeriodBreakdown(token, agentId));
      setPeriodsError(null);
    } catch {
      setPeriodsError('Failed to load period breakdown.');
    }
  }

  function startEditPayment(payment: AgentPaymentRow) {
    setEditingPaymentId(payment.id);
    setEditingPaymentForm({
      period: payment.period,
      amount: payment.amount,
      notes: payment.notes || '',
    });
    setHistoryError(null);
  }

  function cancelEditPayment() {
    setEditingPaymentId(null);
  }

  async function handleSavePaymentEdit(
    agentId: string,
    payment: AgentPaymentRow,
  ) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyPaymentId) {
      return;
    }
    const period = editingPaymentForm.period.trim();
    const amount = editingPaymentForm.amount.trim();
    if (!period || !amount) {
      return;
    }
    setBusyPaymentId(payment.id);
    setHistoryError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/agents/${agentId}/payments/${payment.id}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          // Notes always sent so an emptied field clears the column.
          body: JSON.stringify({
            period,
            amount,
            notes: editingPaymentForm.notes.trim(),
          }),
        },
      );
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          if (body && typeof body.message === 'string') {
            message = body.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      const updated: AgentPaymentRow = await res.json();
      setAgentPaymentHistory((previous) =>
        (previous || []).map((row) => (row.id === updated.id ? updated : row)),
      );
      setEditingPaymentId(null);
      // The summary's paid total may have changed.
      setAgentResiduals(await fetchAgentResidualSummary(token));
      void refreshPeriodBreakdown(agentId);
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : 'Failed to update payment.',
      );
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleDeletePayment(
    agentId: string,
    payment: AgentPaymentRow,
  ) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyPaymentId) {
      return;
    }
    setBusyPaymentId(payment.id);
    setHistoryError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/agents/${agentId}/payments/${payment.id}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setAgentPaymentHistory((previous) =>
        (previous || []).filter((row) => row.id !== payment.id),
      );
      setEditingPaymentId(null);
      // The summary's paid total may have changed.
      setAgentResiduals(await fetchAgentResidualSummary(token));
      void refreshPeriodBreakdown(agentId);
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : 'Failed to delete payment.',
      );
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function fetchResidualSchedules(
    token: string,
  ): Promise<ResidualSchedule[]> {
    const res = await fetch(`${API_BASE}/api/residual-schedules`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchResidualReport(
    token: string,
  ): Promise<ResidualReportRow[]> {
    const res = await fetch(`${API_BASE}/api/residuals`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchResidualPayments(
    token: string,
  ): Promise<ResidualPaymentRow[]> {
    const res = await fetch(`${API_BASE}/api/residuals/payments`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchAgents(token: string): Promise<AgentRow[]> {
    const res = await fetch(`${API_BASE}/api/agents`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchResidualSplits(
    token: string,
  ): Promise<ResidualSplitRow[]> {
    const res = await fetch(`${API_BASE}/api/residuals/splits`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchAgentResidualSummary(
    token: string,
  ): Promise<AgentResidualSummary[]> {
    const res = await fetch(`${API_BASE}/api/agents/residuals`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchAgentPayments(
    token: string,
    agentId: string,
  ): Promise<AgentPaymentRow[]> {
    const res = await fetch(`${API_BASE}/api/agents/${agentId}/payments`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchAgentPeriodBreakdown(
    token: string,
    agentId: string,
  ): Promise<AgentPeriodBreakdownRow[]> {
    const res = await fetch(
      `${API_BASE}/api/agents/${agentId}/residuals/by-period`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function fetchUsers(token: string): Promise<UserRow[]> {
    const res = await fetch(`${API_BASE}/api/users`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      router.replace('/login');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function handleCreateUser() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || creatingUser) {
      return;
    }
    setCreatingUser(true);
    setUsersError(null);
    try {
      const res = await fetch(`${API_BASE}/api/users`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: newUser.email.trim(),
          password : newUser.password,
          name: newUser.name.trim(),
          role: newUser.role,
        }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          if (body && typeof body.message === 'string') {
            message = body.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      setNewUser({ email: '', password: '', name: '', role: 'user' });
      setUsers(await fetchUsers(token));
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : 'Failed to create user.',
      );
    } finally {
      setCreatingUser(false);
    }
  }

  function startEditUser(user: UserRow) {
    setEditingUserId(user.id);
    setEditUserForm({
      name: user.name ?? '',
      email: user.email,
      role: user.role,
      password : '',
    });
    setUsersError(null);
  }

  function cancelEditUser() {
    setEditingUserId(null);
    setEditUserForm({ name: '', email: '', role: 'user', password : '' });
  }

  // PATCH /api/users/:id — name/email/role always sent; password only when
  // the admin typed a reset value. Same guard/401/error pattern as create.
  async function handleUpdateUser(id: string) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyUserId) {
      return;
    }
    setBusyUserId(id);
    setUsersError(null);
    try {
      const body: Record<string, string> = {
        name: editUserForm.name.trim(),
        email: editUserForm.email.trim(),
        role: editUserForm.role,
      };
      if (editUserForm.password) {
        body.password = editUserForm.password;
      }
      const res = await fetch(`${API_BASE}/api/users/${id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const errBody = await res.json();
          if (errBody && typeof errBody.message === 'string') {
            message = errBody.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      setUsers(await fetchUsers(token));
      setEditingUserId((current) => (current === id ? null : current));
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : 'Failed to update user.',
      );
    } finally {
      setBusyUserId(null);
    }
  }

  // DELETE /api/users/:id — removes the user; the list refetches from the
  // API so the row disappears (same guard/401/error pattern as create).
  async function handleDeleteUser(id: string) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyUserId) {
      return;
    }
    setBusyUserId(id);
    setUsersError(null);
    try {
      const res = await fetch(`${API_BASE}/api/users/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const errBody = await res.json();
          if (errBody && typeof errBody.message === 'string') {
            message = errBody.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      setUsers(await fetchUsers(token));
      setEditingUserId((current) => (current === id ? null : current));
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : 'Failed to delete user.',
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleDownloadCsv() {
    if (csvBusy) {
      return;
    }
    setCsvBusy(true);
    try {
      // Export only the rows currently visible under the period, merchant,
      // and outstanding-only filters (same columns as the backend report).
      const escape = (value: string) =>
        /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
      const lines = ['Period,Merchant,Volume,Rate,Type,Residual'];
      for (const row of visibleReport) {
        lines.push(
          [
            row.period,
            escape(row.merchantName),
            Number(row.volume).toFixed(2),
            row.rate === null ? '' : String(Number(row.rate)),
            row.type ? row.type : '',
            row.residual.toFixed(2),
          ].join(','),
        );
      }
      const blob = new Blob(['\ufeff' + lines.join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'residuals.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setCsvBusy(false);
    }
  }

  // Payment history grouped by merchant|period, matching the report row key.
  const paymentsByKey = new Map<string, ResidualPaymentRow[]>();
  for (const p of residualPayments || []) {
    const key = `${p.merchantId}|${p.period}`;
    const list = paymentsByKey.get(key) || [];
    list.push(p);
    paymentsByKey.set(key, list);
  }

  // Period + merchant filters over the report (and its payments).
  const availablePeriods = Array.from(
    new Set((residualReport || []).map((r) => r.period)),
  )
    .sort()
    .reverse();
  const availableMerchants = Array.from(
    new Set((residualReport || []).map((r) => r.merchantId)),
  );
  const merchantNameById = new Map<string, string>();
  for (const r of residualReport || []) {
    if (!merchantNameById.has(r.merchantId)) {
      merchantNameById.set(r.merchantId, r.merchantName);
    }
  }
  const paidAmountByKey = new Map<string, number>();
  for (const p of residualPayments || []) {
    const key = `${p.merchantId}|${p.period}`;
    paidAmountByKey.set(key, (paidAmountByKey.get(key) || 0) + Number(p.amount));
  }
  const visibleReport = (residualReport || []).filter(
    (r) =>
      (reportPeriodFilter === 'all' || r.period === reportPeriodFilter) &&
      (reportMerchantFilter === 'all' ||
        r.merchantId === reportMerchantFilter) &&
      (!reportOutstandingOnly ||
        (r.residual > 0 &&
          (paidAmountByKey.get(`${r.merchantId}|${r.period}`) || 0) <
            r.residual)),
  );
  const visibleReportKeys = new Set(
    visibleReport.map((r) => `${r.merchantId}|${r.period}`),
  );
  const visiblePayments = (residualPayments || []).filter(
    (p) =>
      (reportPeriodFilter === 'all' || p.period === reportPeriodFilter) &&
      (reportMerchantFilter === 'all' ||
        p.merchantId === reportMerchantFilter) &&
      (!reportOutstandingOnly ||
        visibleReportKeys.has(`${p.merchantId}|${p.period}`)),
  );

  // Report summary totals, from the data already loaded.
  const totalVolume = visibleReport.reduce((s, r) => s + Number(r.volume), 0);
  const totalResidual = visibleReport.reduce((s, r) => s + r.residual, 0);
  const totalPaid = visiblePayments.reduce((s, p) => s + Number(p.amount), 0);
  const outstanding = totalResidual - totalPaid;

  // Split breakdowns per merchant (org-scoped; fetched with the report).
  const splitsByMerchant = new Map<string, ResidualSplitRow[]>();
  for (const split of residualSplits || []) {
    const list = splitsByMerchant.get(split.merchantId) || [];
    list.push(split);
    splitsByMerchant.set(split.merchantId, list);
  }

  // Agent vs house share of the visible residuals (percentage × residual).
  const totalAgentShare = visibleReport.reduce((s, r) => {
    const splits = splitsByMerchant.get(r.merchantId) || [];
    return (
      s +
      splits.reduce(
        (sum, split) => sum + r.residual * (Number(split.percentage) || 0),
        0,
      )
    );
  }, 0);
  const totalHouseShare = totalResidual - totalAgentShare;

  function openPayForm(row: ResidualReportRow) {
    setPayingKey(`${row.merchantId}|${row.period}`);
    setPayAmount(String(row.residual));
    setPayNotes('');
    setPayError(null);
  }

  function closePayForm() {
    setPayingKey(null);
    setPayAmount('');
    setPayNotes('');
    setPayError(null);
  }

  async function handleRecordPayment(row: ResidualReportRow) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return;
    }
    setPayBusy(true);
    setPayError(null);
    try {
      const res = await fetch(`${API_BASE}/api/residuals/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          merchantId: row.merchantId,
          period: row.period,
          amount: Number(payAmount),
          notes: payNotes.trim() || null,
        }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        throw new Error('Unauthorized');
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          body?.message || `Could not record the payment (HTTP ${res.status})`,
        );
      }
      setPaidKeys((prev) => {
        const next = new Set(prev);
        next.add(`${row.merchantId}|${row.period}`);
        return next;
      });
      closePayForm();
    } catch (err) {
      setPayError(
        err instanceof Error ? err.message : 'Could not record the payment.',
      );
    } finally {
      setPayBusy(false);
    }
  }

  async function handleCreateResidualSchedule() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return;
    }
    const name = newSchedule.name.trim();
    const rate = parseFloat(newSchedule.rate);
    if (!name || Number.isNaN(rate)) {
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/residual-schedules`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name,
          rate,
          type: newSchedule.type,
        }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setResidualSchedules(await fetchResidualSchedules(token));
      setNewSchedule({ name: '', rate: '', type: 'percentage' });
    } catch {
      // Residual schedules are supplementary; keep the list as-is on failure.
    }
  }

  async function handleCreateAgent() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || creatingAgent) {
      return;
    }
    const name = newAgent.name.trim();
    const email = newAgent.email.trim();
    if (!name || !email) {
      return;
    }
    setCreatingAgent(true);
    setAgentError(null);
    try {
      const res = await fetch(`${API_BASE}/api/agents`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name,
          email,
          phone: newAgent.phone.trim() || undefined,
          address: newAgent.address.trim() || undefined,
        }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          if (body && typeof body.message === 'string') {
            message = body.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      setAgents(await fetchAgents(token));
      setNewAgent({ name: '', email: '', phone: '', address: '' });
      // Keep the agent residual summary in sync (new agents start at $0).
      setAgentResiduals(await fetchAgentResidualSummary(token));
    } catch (err) {
      setAgentError(
        err instanceof Error ? err.message : 'Failed to add agent.',
      );
    } finally {
      setCreatingAgent(false);
    }
  }

  const filteredLeads = leads
    ? leads.filter((lead) => {
        const query = leadFilter.trim().toLowerCase();
        if (
          query &&
          !(
            lead.name.toLowerCase().includes(query) ||
            lead.email.toLowerCase().includes(query) ||
            (lead.company ? lead.company.toLowerCase().includes(query) : false)
          )
        ) {
          return false;
        }
        if (
          leadStatusFilter !== 'all' &&
          lead.status.toLowerCase() !== leadStatusFilter
        ) {
          return false;
        }
        return true;
      })
    : null;

  // Summary counters derived from the leads already loaded on the page.
  const leadSummary = {
    total: leads ? leads.length : 0,
    new: leads
      ? leads.filter((lead) => lead.status.toLowerCase() === 'new').length
      : 0,
    qualified: leads
      ? leads.filter((lead) => lead.status.toLowerCase() === 'qualified').length
      : 0,
    converted: leads
      ? leads.filter((lead) => lead.status.toLowerCase() === 'converted').length
      : 0,
  };

  const dateStamp = new Date().toISOString().slice(0, 10);

  function exportLeadsCsv(): void {
    if (!leads) return;
    const rows = [
      ['Name', 'Company', 'Email', 'Source', 'Status', 'Notes', 'Merchant ID'],
      ...leads.map((lead) => [
        lead.name,
        lead.company,
        lead.email,
        lead.source,
        lead.status,
        lead.notes,
        lead.merchantId,
      ]),
    ];
    downloadCsv(`acqentra-leads-${dateStamp}.csv`, rows);
  }

  function exportMerchantsCsv(): void {
    if (!merchants) return;
    const rows = [
      ['Legal Name', 'Status', 'ID'],
      ...merchants.map((merchant) => [
        merchant.legalName,
        merchant.status,
        merchant.id,
      ]),
    ];
    downloadCsv(`acqentra-merchants-${dateStamp}.csv`, rows);
  }

  return (
    <main style={styles.page}>
      <header style={styles.header}>
        <div style={styles.brand}>
          <img
            src="/financialsupportgroup.jpg"
            alt="Financial Support Group"
            style={styles.brandLogo}
          />
          <div>
            <div style={styles.brandName}>Financial Support Group</div>
            <h1 style={styles.heading}>Acqentra Dashboard</h1>
          </div>
        </div>
        <button style={styles.button} type="button" onClick={handleLogout}>
          Log out
        </button>
      </header>

      <section style={styles.summary}>
        <div style={styles.summaryCard}>
          <span style={styles.summaryLabel}>Total Leads</span>
          <span style={styles.summaryValue}>{leadSummary.total}</span>
        </div>
        <div style={styles.summaryCard}>
          <span style={styles.summaryLabel}>New</span>
          <span style={{ ...styles.summaryValue, color: statusColor('new') }}>
            {leadSummary.new}
          </span>
        </div>
        <div style={styles.summaryCard}>
          <span style={styles.summaryLabel}>Qualified</span>
          <span
            style={{ ...styles.summaryValue, color: statusColor('qualified') }}
          >
            {leadSummary.qualified}
          </span>
        </div>
        <div style={styles.summaryCard}>
          <span style={styles.summaryLabel}>Converted</span>
          <span
            style={{
              ...styles.summaryValue,
              color: statusColor('converted'),
            }}
          >
            {leadSummary.converted}
          </span>
        </div>
      </section>

      <div style={styles.exportBar}>
        <span style={styles.exportLabel}>Export</span>
        <button
          style={styles.exportButton}
          type="button"
          onClick={exportLeadsCsv}
          disabled={leads === null}
        >
          Leads CSV
        </button>
        <button
          style={styles.exportButton}
          type="button"
          onClick={exportMerchantsCsv}
          disabled={merchants === null}
        >
          Merchants CSV
        </button>
      </div>

      <section style={styles.card}>
        <h2 style={styles.subheading}>Organizations</h2>
        {error && <p style={styles.error}>{error}</p>}
        {!error && !ready && <p style={styles.muted}>Loading…</p>}
        {ready && !error && organizations && organizations.length === 0 && (
          <p style={styles.muted}>No organizations found.</p>
        )}
        {ready && organizations && organizations.length > 0 && (
          <ul style={styles.list}>
            {organizations.map((org) => (
              <li key={org.id} style={styles.item}>
                {org.name}
                <span style={styles.id}> {org.id}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section style={styles.card}>
        <h2 style={styles.subheading}>Residual Schedules</h2>
        {ready && residualSchedules.length === 0 && (
          <p style={styles.muted}>No residual schedules yet.</p>
        )}
        {ready && residualSchedules.length > 0 && (
          <ul style={styles.list}>
            {residualSchedules.map((schedule) => (
              <li
                key={schedule.id}
                style={{
                  ...styles.item,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <span style={{ flex: 1, wordBreak: 'break-word' }}>
                  {schedule.name}
                </span>
                <span style={styles.muted}>
                  {formatScheduleRate(schedule.rate, schedule.type)}
                </span>
                <span
                  style={{
                    ...styles.status,
                    textTransform: 'capitalize',
                    flexShrink: 0,
                  }}
                >
                  {schedule.type}
                </span>
              </li>
            ))}
          </ul>
        )}
        <form
          style={{ ...styles.leadForm, marginTop: 12 }}
          onSubmit={(event) => {
            event.preventDefault();
            void handleCreateResidualSchedule();
          }}
        >
          <input
            style={{ ...styles.input, flex: '1 1 160px' }}
            type="text"
            placeholder="Schedule name"
            value={newSchedule.name}
            onChange={(event) =>
              setNewSchedule({ ...newSchedule, name: event.target.value })
            }
          />
          <input
            style={{ ...styles.input, flex: '1 1 120px' }}
            type="number"
            step="any"
            placeholder="Rate"
            value={newSchedule.rate}
            onChange={(event) =>
              setNewSchedule({ ...newSchedule, rate: event.target.value })
            }
          />
          <select
            style={{
              ...styles.input,
              flex: 'none',
              width: '100%',
              maxWidth: 160,
              cursor: 'pointer',
            }}
            value={newSchedule.type}
            onChange={(event) =>
              setNewSchedule({ ...newSchedule, type: event.target.value })
            }
          >
            <option value="percentage">Percentage</option>
            <option value="fixed">Fixed</option>
          </select>
          <button style={styles.convertButton} type="submit">
            Add schedule
          </button>
        </form>
      </section>

      <section style={styles.card}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 12,
          }}
        >
          <h2 style={{ ...styles.subheading, marginBottom: 0 }}>
            Residual Report
          </h2>
          {residualReport !== null && (
            <button
              type="button"
              style={styles.convertButton}
              disabled={csvBusy}
              onClick={handleDownloadCsv}
            >
              {csvBusy ? 'Downloading…' : 'Download CSV'}
            </button>
          )}
        </div>
        {residualReportError && (
          <p style={styles.error}>{residualReportError}</p>
        )}
        {ready && residualReport === null && !residualReportError && (
          <p style={styles.muted}>Loading residual report…</p>
        )}
        {ready && residualReport !== null && residualReport.length === 0 && (
          <p style={styles.muted}>
            No volume entries yet — add a volume entry on a merchant to see
            residuals.
          </p>
        )}
        {ready &&
          residualReport !== null &&
          residualReport.length > 0 && (
            <Fragment>
            <div style={styles.reportFilterBar}>
              <label
                style={styles.reportFilterLabel}
                htmlFor="reportPeriodFilter"
              >
                Period
              </label>
              <select
                id="reportPeriodFilter"
                style={styles.input}
                value={reportPeriodFilter}
                onChange={(e) => setReportPeriodFilter(e.target.value)}
              >
                <option value="all">All periods</option>
                {availablePeriods.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <label
                style={styles.reportFilterLabel}
                htmlFor="reportMerchantFilter"
              >
                Merchant
              </label>
              <select
                id="reportMerchantFilter"
                style={styles.input}
                value={reportMerchantFilter}
                onChange={(e) => setReportMerchantFilter(e.target.value)}
              >
                <option value="all">All merchants</option>
                {availableMerchants.map((id) => (
                  <option key={id} value={id}>
                    {merchantNameById.get(id) || id}
                  </option>
                ))}
              </select>
              <label style={styles.reportFilterToggle}>
                <input
                  type="checkbox"
                  checked={reportOutstandingOnly}
                  onChange={(e) => setReportOutstandingOnly(e.target.checked)}
                />
                Outstanding only
              </label>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={styles.reportTable}>
                <thead>
                  <tr>
                    <th style={styles.reportHead}>Period</th>
                    <th style={styles.reportHead}>Merchant</th>
                    <th style={styles.reportHead}>Volume</th>
                    <th style={styles.reportHead}>Rate</th>
                    <th style={styles.reportHead}>Residual</th>
                    <th style={styles.reportHead}>Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleReport.map((row) => {
                    const key = `${row.merchantId}|${row.period}`;
                    const paid = paidKeys.has(key);
                    const formOpen = payingKey === key;
                    const merchantSplits =
                      splitsByMerchant.get(row.merchantId) || [];
                    const splitsOpen = expandedSplitMerchants.has(key);
                    const splitAgentTotal = merchantSplits.reduce(
                      (sum, split) =>
                        sum + row.residual * (Number(split.percentage) || 0),
                      0,
                    );
                    const splitHouseTotal = row.residual - splitAgentTotal;
                    const splitHousePercent =
                      1 -
                      merchantSplits.reduce(
                        (sum, split) => sum + (Number(split.percentage) || 0),
                        0,
                      );
                    return (
                      <Fragment key={key}>
                        <tr>
                          <td style={styles.reportCell}>{row.period}</td>
                          <td style={styles.reportCell}>
                            {row.merchantName}
                            {merchantSplits.length > 0 && (
                              <button
                                type="button"
                                style={{
                                  ...styles.markPaidButton,
                                  marginLeft: 8,
                                }}
                                onClick={() => toggleSplitExpansion(key)}
                              >
                                {splitsOpen ? 'Hide splits' : 'Splits'}
                              </button>
                            )}
                          </td>
                          <td style={styles.reportCell}>
                            {Number(row.volume).toLocaleString('en-US', {
                              style: 'currency',
                              currency: 'USD',
                            })}
                          </td>
                          <td style={styles.reportCell}>
                            {row.rate !== null
                              ? formatScheduleRate(row.rate, row.type)
                              : '—'}
                          </td>
                          <td style={{ ...styles.reportCell, fontWeight: 600 }}>
                            {row.residual.toLocaleString('en-US', {
                              style: 'currency',
                              currency: 'USD',
                            })}
                          </td>
                          <td style={styles.reportCell}>
                            {paid ? (
                              <span style={styles.paidBadge}>Paid ✓</span>
                            ) : formOpen ? null : (
                              <button
                                type="button"
                                style={styles.markPaidButton}
                                onClick={() => openPayForm(row)}
                              >
                                Mark Paid
                              </button>
                            )}
                            {(paymentsByKey.get(key) || []).map((p) => (
                              <div key={p.id} style={styles.paymentHistoryRow}>
                                {`$${Number(p.amount).toFixed(2)} on ${formatPaidAt(p.paidAt)}`}
                                {p.notes && (
                                  <div style={styles.paymentHistoryNote}>
                                    {p.notes}
                                  </div>
                                )}
                              </div>
                            ))}
                          </td>
                        </tr>
                        {merchantSplits.length > 0 && splitsOpen && (
                          <tr>
                            <td
                              colSpan={6}
                              style={{
                                padding: '10px',
                                borderBottom: '1px solid #1e293b',
                              }}
                            >
                              {merchantSplits.map((split) => (
                                <div
                                  key={split.id}
                                  style={styles.paymentHistoryRow}
                                >
                                  {`${split.agentName} — ${formatSplitPercent(split.percentage)} → ${(row.residual * (Number(split.percentage) || 0)).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}`}
                                </div>
                              ))}
                              <div style={styles.paymentHistoryRow}>
                                {`House — ${formatSplitPercent(String(splitHousePercent))} → ${splitHouseTotal.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}`}
                              </div>
                            </td>
                          </tr>
                        )}
                        {formOpen && (
                          <tr>
                            <td
                              colSpan={6}
                              style={{
                                padding: '10px',
                                borderBottom: '1px solid #1e293b',
                              }}
                            >
                              {payError && (
                                <p style={styles.error}>{payError}</p>
                              )}
                              <div style={styles.payForm}>
                                <label style={styles.muted}>
                                  Amount
                                  <input
                                    style={{
                                      ...styles.input,
                                      marginLeft: 8,
                                      width: 120,
                                    }}
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={payAmount}
                                    onChange={(event) =>
                                      setPayAmount(event.target.value)
                                    }
                                  />
                                </label>
                                <label style={styles.muted}>
                                  Notes (optional)
                                  <input
                                    style={{
                                      ...styles.input,
                                      marginLeft: 8,
                                      width: 220,
                                    }}
                                    value={payNotes}
                                    onChange={(event) =>
                                      setPayNotes(event.target.value)
                                    }
                                  />
                                </label>
                                <button
                                  type="button"
                                  style={styles.convertButton}
                                  disabled={payBusy}
                                  onClick={() =>
                                    void handleRecordPayment(row)
                                  }
                                >
                                  {payBusy ? 'Recording…' : 'Record Payment'}
                                </button>
                                <button
                                  type="button"
                                  style={styles.markPaidButton}
                                  disabled={payBusy}
                                  onClick={closePayForm}
                                >
                                  Cancel
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {visibleReport.length === 0 && (
                   <tr>
                     <td
                       colSpan={6}
                       style={{
                         ...styles.reportCell,
                         textAlign: 'center',
                         color: '#94a3b8',
                       }}
                     >
                       No report rows match the current filters.
                     </td>
                   </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div style={styles.reportSummary}>
              <div style={styles.reportSummaryItem}>
                <span style={styles.reportSummaryLabel}>Total volume</span>
                <span style={styles.reportSummaryValue}>
                  {totalVolume.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
              <div style={styles.reportSummaryItem}>
                <span style={styles.reportSummaryLabel}>Total residual</span>
                <span style={styles.reportSummaryValue}>
                  {totalResidual.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
              <div style={styles.reportSummaryItem}>
                <span style={styles.reportSummaryLabel}>Total paid</span>
                <span style={styles.reportSummaryValue}>
                  {totalPaid.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
              <div style={styles.reportSummaryItem}>
                <span style={styles.reportSummaryLabel}>Outstanding</span>
                <span style={styles.reportSummaryValue}>
                  {outstanding.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
              <div style={styles.reportSummaryItem}>
                <span style={styles.reportSummaryLabel}>Agent share</span>
                <span style={styles.reportSummaryValue}>
                  {totalAgentShare.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
              <div style={styles.reportSummaryItem}>
                <span style={styles.reportSummaryLabel}>House share</span>
                <span style={styles.reportSummaryValue}>
                  {totalHouseShare.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
            </div>
            </Fragment>
          )}
      </section>

      <section style={styles.card}>
        <h2 style={styles.subheading}>Agents</h2>
        {agentError && <p style={styles.error}>{agentError}</p>}
        {agents !== null && agents.length === 0 && (
          <p style={styles.muted}>No agents yet.</p>
        )}
        {agents !== null && agents.length > 0 && (
          <ul style={styles.list}>
            {agents.map((agent) =>
              editingAgentId === agent.id ? (
                <li
                  key={agent.id}
                  style={{
                    ...styles.item,
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <input
                    style={{ ...styles.input, flex: '1 1 120px' }}
                    type="text"
                    placeholder="Name"
                    value={editingAgentForm.name}
                    disabled={busyAgentId === agent.id}
                    onChange={(event) =>
                      setEditingAgentForm({
                        ...editingAgentForm,
                        name: event.target.value,
                      })
                    }
                  />
                  <input
                    style={{ ...styles.input, flex: '1 1 160px' }}
                    type="email"
                    placeholder="Email"
                    value={editingAgentForm.email}
                    disabled={busyAgentId === agent.id}
                    onChange={(event) =>
                      setEditingAgentForm({
                        ...editingAgentForm,
                        email: event.target.value,
                      })
                    }
                  />
                  <input
                    style={{ ...styles.input, flex: '1 1 110px' }}
                    type="text"
                    placeholder="Phone"
                    value={editingAgentForm.phone}
                    disabled={busyAgentId === agent.id}
                    onChange={(event) =>
                      setEditingAgentForm({
                        ...editingAgentForm,
                        phone: event.target.value,
                      })
                    }
                  />
                  <input
                    style={{ ...styles.input, flex: '2 1 160px' }}
                    type="text"
                    placeholder="Address"
                    value={editingAgentForm.address}
                    disabled={busyAgentId === agent.id}
                    onChange={(event) =>
                      setEditingAgentForm({
                        ...editingAgentForm,
                        address: event.target.value,
                      })
                    }
                  />
                  <button
                    style={styles.markPaidButton}
                    type="button"
                    disabled={
                      busyAgentId === agent.id ||
                      !editingAgentForm.name.trim() ||
                      !editingAgentForm.email.trim()
                    }
                    onClick={() => void handleSaveAgentEdit(agent)}
                  >
                    {busyAgentId === agent.id ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    style={styles.markPaidButton}
                    type="button"
                    disabled={busyAgentId === agent.id}
                    onClick={cancelEditAgent}
                  >
                    Cancel
                  </button>
                </li>
              ) : (
                <li
                  key={agent.id}
                  style={{
                    ...styles.item,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <span style={{ flex: 1, wordBreak: 'break-word' }}>
                    {agent.name}
                  </span>
                  <span style={styles.muted}>{agent.email}</span>
                  {agent.phone && <span style={styles.muted}>{agent.phone}</span>}
                  {agent.address && (
                    <span style={styles.muted}>{agent.address}</span>
                  )}
                  <button
                    style={styles.markPaidButton}
                    type="button"
                    disabled={busyAgentId === agent.id}
                    onClick={() => startEditAgent(agent)}
                  >
                    Edit
                  </button>
                  <button
                    style={styles.markPaidButton}
                    type="button"
                    disabled={busyAgentId === agent.id}
                    onClick={() => void handleDeleteAgent(agent)}
                  >
                    {busyAgentId === agent.id ? '…' : 'Delete'}
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
        <form
          style={{ ...styles.leadForm, marginTop: 12 }}
          onSubmit={(event) => {
            event.preventDefault();
            void handleCreateAgent();
          }}
        >
          <input
            style={{ ...styles.input, flex: '1 1 140px' }}
            type="text"
            placeholder="Name"
            value={newAgent.name}
            onChange={(event) =>
              setNewAgent({ ...newAgent, name: event.target.value })
            }
          />
          <input
            style={{ ...styles.input, flex: '1 1 180px' }}
            type="email"
            placeholder="Email"
            value={newAgent.email}
            onChange={(event) =>
              setNewAgent({ ...newAgent, email: event.target.value })
            }
          />
          <input
            style={{ ...styles.input, flex: '1 1 130px' }}
            type="text"
            placeholder="Phone (optional)"
            value={newAgent.phone}
            onChange={(event) =>
              setNewAgent({ ...newAgent, phone: event.target.value })
            }
          />
          <input
            style={{ ...styles.input, flex: '2 1 200px' }}
            type="text"
            placeholder="Address (optional)"
            value={newAgent.address}
            onChange={(event) =>
              setNewAgent({ ...newAgent, address: event.target.value })
            }
          />
          <button style={styles.convertButton} type="submit" disabled={creatingAgent}>
            {creatingAgent ? 'Adding…' : 'Add agent'}
          </button>
        </form>
        {agentResiduals !== null && agentResiduals.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div style={styles.onboardingHeader}>
                Agent residual summary
              </div>
              <button
                type="button"
                style={styles.convertButton}
                onClick={handleDownloadAgentSummaryCsv}
              >
                Download CSV
              </button>
            </div>
            <ul style={styles.list}>
              {agentResiduals.map((summary) => (
                <li
                  key={summary.agentId}
                  style={{
                    ...styles.item,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ flex: 1, wordBreak: 'break-word' }}>
                    {summary.agentName}
                  </span>
                  <span style={styles.muted}>
                    {summary.totalShare.toLocaleString('en-US', {
                      style: 'currency',
                      currency: 'USD',
                    })}
                  </span>
                  <span style={styles.muted}>
                    paid{' '}
                    {summary.paidTotal.toLocaleString('en-US', {
                      style: 'currency',
                      currency: 'USD',
                    })}
                  </span>
                  <span style={styles.muted}>
                    outstanding{' '}
                    {summary.outstanding.toLocaleString('en-US', {
                      style: 'currency',
                      currency: 'USD',
                    })}
                  </span>
                  <button
                    style={styles.markPaidButton}
                    type="button"
                    disabled={agentPayBusy}
                    onClick={() => openAgentPayForm(summary)}
                  >
                    Mark Paid
                  </button>
                  <button
                    style={styles.markPaidButton}
                    type="button"
                    onClick={() => void toggleAgentHistory(summary.agentId)}
                  >
                    {historyAgentId === summary.agentId
                      ? 'Hide history'
                      : 'History'}
                  </button>
                  <button
                    style={styles.markPaidButton}
                    type="button"
                    onClick={() => void toggleAgentPeriods(summary.agentId)}
                  >
                    {periodsAgentId === summary.agentId
                      ? 'Hide periods'
                      : 'Periods'}
                  </button>
                  {payingAgentId === summary.agentId && (
                    <div style={{ width: '100%' }}>
                      {agentPayError && (
                        <p style={styles.error}>{agentPayError}</p>
                      )}
                      <div style={styles.payForm}>
                        <label style={styles.muted}>
                          Period
                          <input
                            style={{
                              ...styles.input,
                              marginLeft: 8,
                              width: 110,
                            }}
                            type="text"
                            placeholder="YYYY-MM"
                            value={agentPayPeriod}
                            disabled={agentPayBusy}
                            onChange={(event) =>
                              setAgentPayPeriod(event.target.value)
                            }
                          />
                        </label>
                        <label style={styles.muted}>
                          Amount
                          <input
                            style={{
                              ...styles.input,
                              marginLeft: 8,
                              width: 120,
                            }}
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={agentPayAmount}
                            disabled={agentPayBusy}
                            onChange={(event) =>
                              setAgentPayAmount(event.target.value)
                            }
                          />
                        </label>
                        <label style={styles.muted}>
                          Notes (optional)
                          <input
                            style={{
                              ...styles.input,
                              marginLeft: 8,
                              flex: 1,
                              minWidth: 140,
                            }}
                            type="text"
                            value={agentPayNotes}
                            disabled={agentPayBusy}
                            onChange={(event) =>
                              setAgentPayNotes(event.target.value)
                            }
                          />
                        </label>
                        <button
                          style={styles.convertButton}
                          type="button"
                          disabled={
                            agentPayBusy ||
                            !agentPayPeriod.trim() ||
                            !agentPayAmount.trim()
                          }
                          onClick={() =>
                            void handleRecordAgentPayment(summary.agentId)
                          }
                        >
                          {agentPayBusy ? 'Recording…' : 'Record Payment'}
                        </button>
                        <button
                          style={styles.markPaidButton}
                          type="button"
                          disabled={agentPayBusy}
                          onClick={closeAgentPayForm}
                        >
                          Cancel
                        </button>
                      </div>
                      {agentPayHistory !== null &&
                        agentPayHistory.length > 0 && (
                          <p style={styles.muted}>
                            {`History: ${agentPayHistory.length} payment${
                              agentPayHistory.length === 1 ? '' : 's'
                            } totaling ${agentPayHistory
                              .reduce((s, p) => s + Number(p.amount), 0)
                              .toLocaleString('en-US', {
                                style: 'currency',
                                currency: 'USD',
                              })}`}
                          </p>
                        )}
                    </div>
                  )}
                  {historyAgentId === summary.agentId && (
                    <div style={{ width: '100%' }}>
                      {historyError && (
                        <p style={styles.error}>{historyError}</p>
                      )}
                      {agentPaymentHistory === null && !historyError && (
                        <p style={styles.muted}>Loading history…</p>
                      )}
                      {agentPaymentHistory !== null &&
                        agentPaymentHistory.length === 0 && (
                          <p style={styles.muted}>
                            No payments recorded yet.
                          </p>
                        )}
                      {(agentPaymentHistory || []).map((p) =>
                        editingPaymentId === p.id ? (
                          <div
                            key={p.id}
                            style={{
                              ...styles.paymentHistoryRow,
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: 8,
                              alignItems: 'center',
                            }}
                          >
                            <input
                              style={{ ...styles.input, width: 110 }}
                              type="text"
                              placeholder="YYYY-MM"
                              value={editingPaymentForm.period}
                              disabled={busyPaymentId === p.id}
                              onChange={(event) =>
                                setEditingPaymentForm({
                                  ...editingPaymentForm,
                                  period: event.target.value,
                                })
                              }
                            />
                            <input
                              style={{ ...styles.input, width: 120 }}
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={editingPaymentForm.amount}
                              disabled={busyPaymentId === p.id}
                              onChange={(event) =>
                                setEditingPaymentForm({
                                  ...editingPaymentForm,
                                  amount: event.target.value,
                                })
                              }
                            />
                            <input
                              style={{
                                ...styles.input,
                                flex: 1,
                                minWidth: 140,
                              }}
                              type="text"
                              placeholder="Notes (optional)"
                              value={editingPaymentForm.notes}
                              disabled={busyPaymentId === p.id}
                              onChange={(event) =>
                                setEditingPaymentForm({
                                  ...editingPaymentForm,
                                  notes: event.target.value,
                                })
                              }
                            />
                            <button
                              style={styles.markPaidButton}
                              type="button"
                              disabled={
                                busyPaymentId === p.id ||
                                !editingPaymentForm.period.trim() ||
                                !editingPaymentForm.amount.trim()
                              }
                              onClick={() =>
                                void handleSavePaymentEdit(summary.agentId, p)
                              }
                            >
                              {busyPaymentId === p.id ? 'Saving…' : 'Save'}
                            </button>
                            <button
                              style={styles.markPaidButton}
                              type="button"
                              disabled={busyPaymentId === p.id}
                              onClick={cancelEditPayment}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div
                            key={p.id}
                            style={styles.paymentHistoryRow}
                          >
                            {`${formatPaidAt(p.paidAt)} — $${Number(
                              p.amount,
                            ).toFixed(2)} — ${p.period}`}
                            {p.notes && (
                              <div style={styles.paymentHistoryNote}>
                                {p.notes}
                              </div>
                            )}
                            <span
                              style={{
                                display: 'inline-flex',
                                gap: 6,
                                marginLeft: 8,
                              }}
                            >
                              <button
                                style={styles.markPaidButton}
                                type="button"
                                disabled={busyPaymentId === p.id}
                                onClick={() => startEditPayment(p)}
                              >
                                Edit
                              </button>
                              <button
                                style={styles.markPaidButton}
                                type="button"
                                disabled={busyPaymentId === p.id}
                                onClick={() =>
                                  void handleDeletePayment(summary.agentId, p)
                                }
                              >
                                {busyPaymentId === p.id ? '…' : 'Delete'}
                              </button>
                            </span>
                          </div>
                        ),
                      )}
                    </div>
                  )}
                  {periodsAgentId === summary.agentId && (
                    <div style={{ width: '100%' }}>
                      {periodsError && (
                        <p style={styles.error}>{periodsError}</p>
                      )}
                      {agentPeriodBreakdown === null && !periodsError && (
                        <p style={styles.muted}>Loading period breakdown…</p>
                      )}
                      {agentPeriodBreakdown !== null &&
                        agentPeriodBreakdown.length === 0 && (
                          <p style={styles.muted}>
                            No residual activity yet.
                          </p>
                        )}
                      {(agentPeriodBreakdown || []).map((row) => (
                        <div
                          key={row.period}
                          style={styles.paymentHistoryRow}
                        >
                          {`${row.period} — share ${row.share.toLocaleString(
                            'en-US',
                            { style: 'currency', currency: 'USD' },
                          )} — paid ${row.paid.toLocaleString('en-US', {
                            style: 'currency',
                            currency: 'USD',
                          })} — outstanding ${row.outstanding.toLocaleString(
                            'en-US',
                            { style: 'currency', currency: 'USD' },
                          )}`}
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {agentResiduals !== null && (
        <section style={styles.card}>
          <h2 style={styles.subheading}>Agent Payout Summary</h2>
          {agentResiduals.length === 0 && (
            <p style={styles.muted}>No agents yet.</p>
          )}
          {agentResiduals.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table style={styles.reportTable}>
                <thead>
                  <tr>
                    <th style={styles.reportHead}>Agent</th>
                    <th style={styles.reportHead}>Total share</th>
                    <th style={styles.reportHead}>Paid</th>
                    <th style={styles.reportHead}>Outstanding</th>
                    <th style={styles.reportHead}>Periods</th>
                  </tr>
                </thead>
                <tbody>
                  {agentResiduals.map((summary) => (
                    <Fragment key={summary.agentId}>
                      <tr>
                        <td style={styles.reportCell}>{summary.agentName}</td>
                        <td style={styles.reportCell}>
                          {summary.totalShare.toLocaleString('en-US', {
                            style: 'currency',
                            currency: 'USD',
                          })}
                        </td>
                        <td style={styles.reportCell}>
                          {summary.paidTotal.toLocaleString('en-US', {
                            style: 'currency',
                            currency: 'USD',
                          })}
                        </td>
                        <td style={{ ...styles.reportCell, fontWeight: 600 }}>
                          {summary.outstanding.toLocaleString('en-US', {
                            style: 'currency',
                            currency: 'USD',
                          })}
                        </td>
                        <td style={styles.reportCell}>
                          <button
                            style={styles.markPaidButton}
                            type="button"
                            onClick={() =>
                              void toggleAgentPeriods(summary.agentId)
                            }
                          >
                            {periodsAgentId === summary.agentId
                              ? 'Hide periods'
                              : 'Periods'}
                          </button>
                        </td>
                      </tr>
                      {periodsAgentId === summary.agentId && (
                        <tr>
                          <td colSpan={5} style={styles.reportCell}>
                            {periodsError && (
                              <p style={styles.error}>{periodsError}</p>
                            )}
                            {agentPeriodBreakdown === null && !periodsError && (
                              <p style={styles.muted}>Loading…</p>
                            )}
                            {agentPeriodBreakdown !== null &&
                              agentPeriodBreakdown.length === 0 && (
                              <p style={styles.muted}>
                                No residual activity yet.
                              </p>
                            )}
                            {(agentPeriodBreakdown || []).map((row) => (
                              <div
                                key={row.period}
                                style={styles.paymentHistoryRow}
                              >
                                {`${row.period} — share ${row.share.toLocaleString(
                                  'en-US',
                                  { style: 'currency', currency: 'USD' },
                                )} — paid ${row.paid.toLocaleString(
                                  'en-US',
                                  { style: 'currency', currency: 'USD' },
                                )} — outstanding ${row.outstanding.toLocaleString(
                                  'en-US',
                                  { style: 'currency', currency: 'USD' },
                                )}`}
                              </div>
                            ))}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                  <tr>
                    <td style={{ ...styles.reportCell, fontWeight: 700 }}>
                      Total
                    </td>
                    <td style={{ ...styles.reportCell, fontWeight: 700 }}>
                      {agentResiduals
                        .reduce((sum, a) => sum + a.totalShare, 0)
                        .toLocaleString('en-US', {
                          style: 'currency',
                          currency: 'USD',
                        })}
                    </td>
                    <td style={{ ...styles.reportCell, fontWeight: 700 }}>
                      {agentResiduals
                        .reduce((sum, a) => sum + a.paidTotal, 0)
                        .toLocaleString('en-US', {
                          style: 'currency',
                          currency: 'USD',
                        })}
                    </td>
                    <td style={{ ...styles.reportCell, fontWeight: 700 }}>
                      {agentResiduals
                        .reduce((sum, a) => sum + a.outstanding, 0)
                        .toLocaleString('en-US', {
                          style: 'currency',
                          currency: 'USD',
                        })}
                    </td>
                    <td style={styles.reportCell} />
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {currentRole === 'admin' && (
        <section style={styles.card}>
          <h2 style={styles.subheading}>Users</h2>
          {usersError && <p style={styles.error}>{usersError}</p>}
          {users !== null && users.length === 0 && (
            <p style={styles.muted}>No users yet.</p>
          )}
          {users !== null && users.length > 0 && (
            <ul style={styles.list}>
              {users.map((user) => (
                <li
                  key={user.id}
                  style={{
                    ...styles.item,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  {editingUserId === user.id ? (
                    <>
                      <input
                        style={{ ...styles.input, flex: '1 1 120px' }}
                        type="text"
                        placeholder="Name"
                        autoComplete="off"
                        value={editUserForm.name}
                        onChange={(event) =>
                          setEditUserForm({
                            ...editUserForm,
                            name: event.target.value,
                          })
                        }
                      />
                      <input
                        style={{ ...styles.input, flex: '1 1 160px' }}
                        type="email"
                        placeholder="Email"
                        autoComplete="off"
                        value={editUserForm.email}
                        onChange={(event) =>
                          setEditUserForm({
                            ...editUserForm,
                            email: event.target.value,
                          })
                        }
                      />
                      <input
                        style={{ ...styles.input, flex: '1 1 170px' }}
                        type="password"
                        placeholder="New password (optional)"
                        autoComplete="new-password"
                        value={editUserForm.password}
                        onChange={(event) =>
                          setEditUserForm({
                            ...editUserForm,
                            password : event.target.value,
                          })
                        }
                      />
                      <select
                        style={{
                          ...styles.input,
                          flex: 'none',
                          width: 100,
                          cursor: 'pointer',
                        }}
                        value={editUserForm.role}
                        onChange={(event) =>
                          setEditUserForm({
                            ...editUserForm,
                            role: event.target.value,
                          })
                        }
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button
                        style={styles.convertButton}
                        disabled={busyUserId !== null}
                        onClick={() => void handleUpdateUser(user.id)}
                      >
                        {busyUserId === user.id ? 'Saving…' : 'Save'}
                      </button>
                      <button
                        style={styles.button}
                        disabled={busyUserId !== null}
                        onClick={cancelEditUser}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <span style={{ flex: 1, wordBreak: 'break-word' }}>
                        {user.email}
                      </span>
                      {user.name && (
                        <span style={styles.muted}>{user.name}</span>
                      )}
                      <span style={styles.muted}>{user.role}</span>
                      <button
                        style={styles.convertButton}
                        disabled={busyUserId !== null}
                        onClick={() => startEditUser(user)}
                      >
                        Edit
                      </button>
                      <button
                        style={styles.button}
                        disabled={busyUserId !== null}
                        onClick={() => void handleDeleteUser(user.id)}
                      >
                        {busyUserId === user.id ? '…' : 'Delete'}
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form
            style={{ ...styles.leadForm, marginTop: 12 }}
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreateUser();
            }}
          >
            <input
              style={{ ...styles.input, flex: '1 1 180px' }}
              type="email"
              placeholder="Email"
              autoComplete="off"
              value={newUser.email}
              onChange={(event) =>
                setNewUser({ ...newUser, email: event.target.value })
              }
            />
            <input
              style={{ ...styles.input, flex: '1 1 140px' }}
              type="password"
              placeholder="Password"
              autoComplete="new-password"
              value={newUser.password}
              onChange={(event) =>
                setNewUser({ ...newUser, password: event.target.value })
              }
            />
            <input
              style={{ ...styles.input, flex: '1 1 140px' }}
              type="text"
              placeholder="Name"
              autoComplete="off"
              value={newUser.name}
              onChange={(event) =>
                setNewUser({ ...newUser, name: event.target.value })
              }
            />
            <select
              style={{
                ...styles.input,
                flex: 'none',
                width: '100%',
                maxWidth: 160,
                cursor: 'pointer',
              }}
              value={newUser.role}
              onChange={(event) =>
                setNewUser({ ...newUser, role: event.target.value })
              }
            >
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
            <button
              style={styles.convertButton}
              type="submit"
              disabled={
                creatingUser ||
                !newUser.email.trim() ||
                !newUser.password.trim() ||
                !newUser.name.trim()
              }
            >
              {creatingUser ? 'Creating…' : 'Create user'}
            </button>
          </form>
        </section>
      )}

      <section style={styles.card}>
        <h2 style={styles.subheading}>Leads</h2>

        <form
          style={styles.leadForm}
          onSubmit={(event) => {
            event.preventDefault();
            void handleCreateLead();
          }}
        >
          <input
            style={styles.input}
            type="text"
            placeholder="Name"
            value={leadForm.name}
            onChange={(event) =>
              setLeadForm({ ...leadForm, name: event.target.value })
            }
          />
          <input
            style={styles.input}
            type="email"
            placeholder="Email"
            value={leadForm.email}
            onChange={(event) =>
              setLeadForm({ ...leadForm, email: event.target.value })
            }
          />
          <input
            style={styles.input}
            type="tel"
            placeholder="Phone"
            value={leadForm.phone}
            onChange={(event) =>
              setLeadForm({ ...leadForm, phone: event.target.value })
            }
          />
          <input
            style={styles.input}
            type="text"
            placeholder="Company"
            value={leadForm.company}
            onChange={(event) =>
              setLeadForm({ ...leadForm, company: event.target.value })
            }
          />
          <input
            style={styles.input}
            type="text"
            placeholder="Source (website, referral, cold call…)"
            value={leadForm.source}
            onChange={(event) =>
              setLeadForm({ ...leadForm, source: event.target.value })
            }
          />
          <textarea
            style={{ ...styles.input, resize: 'vertical' }}
            rows={2}
            placeholder="Notes"
            value={leadForm.notes}
            onChange={(event) =>
              setLeadForm({ ...leadForm, notes: event.target.value })
            }
          />
          <button style={styles.convertButton} type="submit" disabled={creatingLead}>
            {creatingLead ? 'Creating…' : 'Create Lead'}
          </button>
        </form>
        {leadFormError && <p style={styles.error}>{leadFormError}</p>}
        {leadError && <p style={styles.error}>{leadError}</p>}
        {!leadError && leads === null && <p style={styles.muted}>Loading…</p>}
        {!leadError && leads && leads.length === 0 && (
          <p style={styles.muted}>No leads found.</p>
        )}
        {!leadError && leads && (
          <div style={styles.leadFilters}>
            <input
              style={{
                ...styles.input,
                flex: '1 1 200px',
                width: '100%',
                maxWidth: 360,
              }}
              type="text"
              placeholder="Search leads by name, email, or company…"
              value={leadFilter}
              onChange={(event) => setLeadFilter(event.target.value)}
            />
            <select
              style={{
                ...styles.input,
                flex: 'none',
                width: '100%',
                maxWidth: 180,
                cursor: 'pointer',
              }}
              value={leadStatusFilter}
              onChange={(event) => setLeadStatusFilter(event.target.value)}
            >
              <option value="all">All</option>
              <option value="new">New</option>
              <option value="contacted">Contacted</option>
              <option value="qualified">Qualified</option>
              <option value="converted">Converted</option>
              <option value="lost">Lost</option>
            </select>
          </div>
        )}
        {!leadError &&
          leads &&
          leads.length > 0 &&
          filteredLeads &&
          (leadFilter.trim() !== '' || leadStatusFilter !== 'all') &&
          filteredLeads.length === 0 && (
          <p style={styles.muted}>No leads match.</p>
        )}
        {!leadError && leads && filteredLeads && filteredLeads.length > 0 && (
          <ul style={styles.list}>
            {filteredLeads.map((lead) => (
              <li key={lead.id} style={styles.leadRow}>
                <div style={styles.leadText}>
                  <div>
                    {lead.name}
                    {lead.company ? ` — ${lead.company}` : ''}
                  </div>
                  <div style={styles.muted}>{lead.email}</div>
                  {lead.source && (
                    <div style={styles.muted}>Source: {lead.source}</div>
                  )}
                  {lead.notes && (
                    <div style={styles.muted}>Notes: {lead.notes}</div>
                  )}
                  {lead.status === 'converted' && lead.merchantId && (
                    <>
                      <div style={styles.merchantLine}>
                        <span style={styles.merchantName}>
                          Merchant: {merchantNameFor(lead)}
                        </span>
                        {merchantFor(lead) && (
                          <span
                            style={{
                              ...styles.merchantStatus,
                              color: statusColor(merchantFor(lead)!.status),
                            }}
                          >
                            {merchantFor(lead)?.status}
                          </span>
                        )}
                        <button
                          style={styles.detailsButton}
                          type="button"
                          onClick={() =>
                            router.push(`/merchants/${lead.merchantId}`)
                          }
                        >
                          Details
                        </button>
                      </div>
                      <div style={styles.onboarding}>
                        <div style={styles.onboardingHeader}>
                          Onboarding checklist
                        </div>
                        {taskError && <p style={styles.error}>{taskError}</p>}
                        {(onboardingTasks?.[lead.merchantId] || []).map((task) => (
                          <label
                            key={task.id}
                            style={styles.onboardingItem}
                          >
                            <input
                              type="checkbox"
                              checked={task.completed}
                              disabled={togglingTaskId === task.id}
                              onChange={() =>
                                void handleToggleTask(lead.merchantId!, task.id)
                              }
                            />
                            <span
                              style={
                                task.completed
                                  ? {
                                      ...styles.muted,
                                      textDecoration: 'line-through',
                                    }
                                  : undefined
                              }
                            >
                              {task.title}
                            </span>
                          </label>
                        ))}
                        <form
                          style={styles.onboardingAddForm}
                          onSubmit={(event) => {
                            event.preventDefault();
                            void handleAddTask(lead);
                          }}
                        >
                          <input
                            style={styles.input}
                            type="text"
                            placeholder="New task (e.g. Send welcome email)"
                            value={newTaskTitles[lead.merchantId] || ''}
                            onChange={(event) =>
                              setNewTaskTitles((prev) => ({
                                ...prev,
                                [lead.merchantId!]: event.target.value,
                              }))
                            }
                          />
                          <button
                            style={styles.convertButton}
                            type="submit"
                            disabled={addingTaskFor === lead.merchantId}
                          >
                            {addingTaskFor === lead.merchantId
                              ? 'Adding…'
                              : 'Add task'}
                          </button>
                        </form>
                      </div>
                    </>
                  )}
                </div>
                <div style={styles.leadActions}>
                  <span style={{ ...styles.status, color: statusColor(lead.status) }}>
                    {lead.status}
                  </span>
                  {lead.status === 'new' && (
                    <button
                      style={styles.convertButton}
                      type="button"
                      disabled={statusBusyId === lead.id}
                      onClick={() => handleStatusChange(lead.id, 'contacted')}
                    >
                      {statusBusyId === lead.id ? 'Saving…' : 'Mark Contacted'}
                    </button>
                  )}
                  {lead.status === 'contacted' && (
                    <button
                      style={styles.convertButton}
                      type="button"
                      disabled={statusBusyId === lead.id}
                      onClick={() => handleStatusChange(lead.id, 'qualified')}
                    >
                      {statusBusyId === lead.id ? 'Saving…' : 'Mark Qualified'}
                    </button>
                  )}
                  {lead.status !== 'converted' && (
                    <button
                      style={styles.convertButton}
                      type="button"
                      disabled={convertingId === lead.id}
                      onClick={() => handleConvert(lead.id)}
                    >
                      {convertingId === lead.id ? 'Converting…' : 'Convert'}
                    </button>
                  )}
                  {notesEditingId !== lead.id && (
                    <button
                      style={styles.convertButton}
                      type="button"
                      onClick={() => {
                        setNotesEditingId(lead.id);
                        setNotesDraft(lead.notes || '');
                      }}
                    >
                      Edit notes
                    </button>
                  )}
                </div>
                {notesEditingId === lead.id && (
                  <div
                    style={{
                      marginTop: 8,
                      display: 'flex',
                      gap: 8,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <input
                      style={{ ...styles.input, flex: '1 1 200px' }}
                      type="text"
                      placeholder="Notes for this lead…"
                      value={notesDraft}
                      onChange={(event) => setNotesDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          void handleSaveNotes(lead.id);
                        }
                      }}
                    />
                    <button
                      style={styles.convertButton}
                      type="button"
                      disabled={notesBusyId === lead.id}
                      onClick={() => handleSaveNotes(lead.id)}
                    >
                      {notesBusyId === lead.id ? 'Saving…' : 'Save notes'}
                    </button>
                    <button
                      style={styles.button}
                      type="button"
                      disabled={notesBusyId === lead.id}
                      onClick={() => setNotesEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <div style={styles.leadActivityList}>
                  {(leadActivities[lead.id] || []).map((activity) => (
                    <div key={activity.id} style={styles.leadActivityItem}>
                      <span style={styles.leadActivityType}>{activity.type}</span>
                      <span style={styles.leadActivityMessage}>
                        {activity.message}
                      </span>
                      <span style={styles.leadActivityDate}>
                        {activity.createdAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                  {(leadActivities[lead.id] || []).length === 0 && (
                    <div style={styles.leadActivityItem}>
                      <span style={styles.muted}>No activity yet.</span>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

const styles: Record<string, CSSProperties> = {
  page: {
    minHeight: '100vh',
    margin: 0,
    padding: 24,
    background: '#0f172a',
    color: '#f1f5f9',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    maxWidth: 720,
    margin: '0 auto 24px',
  },
  heading: {
    margin: 0,
    fontSize: 26,
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  brandLogo: {
    width: 40,
    height: 40,
    borderRadius: 8,
    objectFit: 'cover',
    background: '#ffffff',
    border: '1px solid #334155',
  },
  brandName: {
    fontSize: 12,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: '#94a3b8',
  },
  summary: {
    maxWidth: 720,
    margin: '0 auto 24px',
    display: 'flex',
    gap: 12,
    flexWrap: 'wrap',
  },
  summaryCard: {
    flex: '1 1 120px',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    padding: '12px 16px',
    borderRadius: 12,
    background: '#1e293b',
    border: '1px solid #334155',
  },
  summaryLabel: {
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  summaryValue: {
    color: '#f1f5f9',
    fontSize: 24,
    fontWeight: 700,
    lineHeight: 1,
  },
  exportBar: {
    maxWidth: 720,
    margin: '0 auto 24px',
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  exportLabel: {
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginRight: 4,
  },
  exportButton: {
    padding: '6px 12px',
    borderRadius: 8,
    border: '1px solid #334155',
    background: 'transparent',
    color: '#e2e8f0',
    fontSize: 13,
    cursor: 'pointer',
  },
  button: {
    padding: '8px 16px',
    borderRadius: 8,
    border: '1px solid #334155',
    background: 'transparent',
    color: '#f1f5f9',
    fontSize: 14,
    cursor: 'pointer',
  },
  card: {
    maxWidth: 720,
    margin: '0 auto 16px',
    padding: 24,
    borderRadius: 12,
    background: '#1e293b',
  },
  subheading: {
    margin: '0 0 12px',
    fontSize: 13,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: '#94a3b8',
  },
  list: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  reportTable: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: 14,
  },
  reportHead: {
    textAlign: 'left',
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    padding: '8px 10px',
    borderBottom: '1px solid #334155',
    whiteSpace: 'nowrap',
  },
  reportCell: {
    padding: '8px 10px',
    borderBottom: '1px solid #1e293b',
    whiteSpace: 'nowrap',
  },
  reportSummary: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '12px 32px',
    marginTop: 14,
    padding: '12px 16px',
    background: '#1e293b',
    border: '1px solid #334155',
    borderRadius: 8,
  },
  reportSummaryItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  reportSummaryLabel: {
    fontSize: 12,
    color: '#94a3b8',
  },
  reportSummaryValue: {
    fontSize: 15,
    fontWeight: 600,
    color: '#e2e8f0',
  },
  reportFilterBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  reportFilterLabel: {
    fontSize: 13,
    color: '#94a3b8',
  },
  reportFilterToggle: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 13,
    color: '#e2e8f0',
    cursor: 'pointer',
    userSelect: 'none',
    whiteSpace: 'nowrap',
  },
  markPaidButton: {
    padding: '4px 10px',
    fontSize: 13,
    borderRadius: 6,
    border: '1px solid #334155',
    background: '#1e293b',
    color: '#f1f5f9',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  paidBadge: {
    display: 'inline-block',
    padding: '2px 10px',
    borderRadius: 999,
    background: 'rgba(74, 222, 128, 0.12)',
    color: '#4ade80',
    fontSize: 13,
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  paymentHistoryRow: {
    marginTop: 6,
    fontSize: 12,
    color: '#94a3b8',
    lineHeight: 1.4,
  },
  paymentHistoryNote: {
    marginTop: 2,
    fontSize: 11,
    color: '#64748b',
  },
  payForm: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    padding: '10px 0',
  },
  item: {
    padding: '10px 12px',
    borderRadius: 8,
    background: '#0f172a',
    fontSize: 15,
    wordBreak: 'break-all',
  },
  id: {
    color: '#94a3b8',
    fontSize: 12,
    marginLeft: 8,
  },
  muted: {
    color: '#94a3b8',
    fontSize: 14,
  },
  error: {
    color: '#f87171',
    fontSize: 14,
  },
  leadForm: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  input: {
    flex: '1 1 160px',
    padding: '8px 10px',
    borderRadius: 8,
    border: '1px solid #334155',
    background: '#0f172a',
    color: '#f1f5f9',
    fontSize: 14,
  },
  leadFilters: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
    marginBottom: 10,
  },
  leadRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: '10px 12px',
    borderRadius: 8,
    background: '#0f172a',
  },
  leadText: {
    fontSize: 15,
    minWidth: 0,
    wordBreak: 'break-word',
  },
  leadActions: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  leadActivityList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    marginTop: 10,
    paddingTop: 8,
    borderTop: '1px solid #1e293b',
    fontSize: 12,
  },
  leadActivityItem: {
    display: 'flex',
    gap: 8,
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  leadActivityType: {
    color: '#60a5fa',
    minWidth: 90,
  },
  leadActivityMessage: {
    color: '#94a3b8',
    flex: 1,
    minWidth: 120,
  },
  leadActivityDate: {
    color: '#64748b',
    whiteSpace: 'nowrap',
  },
  status: {
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  merchantLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  merchantName: {
    color: '#f1f5f9',
    fontSize: 15,
    fontWeight: 600,
  },
  merchantStatus: {
    padding: '1px 8px',
    borderRadius: 999,
    border: '1px solid #334155',
    background: '#1e293b',
    color: '#94a3b8',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  detailsButton: {
    padding: '3px 10px',
    borderRadius: 8,
    border: '1px solid #334155',
    background: 'transparent',
    color: '#f1f5f9',
    fontSize: 12,
    cursor: 'pointer',
  },
  convertButton: {
    padding: '6px 12px',
    borderRadius: 8,
    border: '1px solid #334155',
    background: '#1d4ed8',
    color: '#f1f5f9',
    fontSize: 13,
    cursor: 'pointer',
  },
  onboarding: {
    marginTop: 10,
    paddingTop: 10,
    borderTop: '1px solid #334155',
  },
  onboardingHeader: {
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: '#94a3b8',
    marginBottom: 6,
  },
  onboardingItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 14,
    padding: '2px 0',
  },
  onboardingAddForm: {
    display: 'flex',
    gap: 8,
    marginTop: 8,
  },
};
