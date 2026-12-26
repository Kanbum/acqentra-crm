'use client';

import { useEffect, useState, CSSProperties } from 'react';
import { useRouter } from 'next/navigation';

const API_BASE = 'http://localhost:3000';
const TOKEN_KEY = 'acqentra_token';

interface Merchant {
  id: string;
  legalName: string;
  dbaName: string | null;
  status: string;
  businessAddress: string | null;
  bankName: string | null;
  bankAccountLast4: string | null;
  taxId: string | null;
  residualScheduleId?: string | null;
  createdAt: string;
}

interface ResidualScheduleOption {
  id: string;
  name: string;
  rate?: number | string;
  type?: string;
}

interface OnboardingTask {
  id: string;
  title: string;
  completed: boolean;
}

interface MerchantDocument {
  id: string;
  name: string;
  type: string;
  uploadedAt: string;
  // Present when a real file was uploaded (null on legacy metadata-only rows).
  originalName?: string | null;
  contentType?: string | null;
  size?: number | null;
}

interface VolumeEntry {
  id: string;
  period: string;
  volume: string;
  createdAt: string;
}

interface ResidualAdjustment {
  id: string;
  period: string;
  // Positive or negative adjustment (decimal column → string).
  amount: string;
  reason: string;
  createdAt: string;
}

interface AgentOption {
  id: string;
  name: string;
  email: string;
}

interface ResidualSplitRow {
  id: string;
  merchantId: string;
  agentId: string;
  organizationId: string;
  percentage: string;
  createdAt: string;
}

interface MerchantResidual {
  period: string;
  volume: string;
  rate: string | null;
  type: 'percentage' | 'fixed' | null;
  scheduleName: string | null;
  residual: number;
}

interface PageProps {
  params: { id: string };
}

export default function MerchantDetailsPage({ params }: PageProps) {
  const router = useRouter();
  const merchantId = params.id;
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [tasks, setTasks] = useState<OnboardingTask[] | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<MerchantDocument[] | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docType, setDocType] = useState('application');
  const [addingDoc, setAddingDoc] = useState(false);
  const [docNotice, setDocNotice] = useState<string | null>(null);
  const [businessAddress, setBusinessAddress] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountLast4, setBankAccountLast4] = useState('');
  const [taxId, setTaxId] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [statusValue, setStatusValue] = useState('lead');
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSaved, setStatusSaved] = useState(false);
  const [schedules, setSchedules] = useState<ResidualScheduleOption[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState('');
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleSaved, setScheduleSaved] = useState(false);
  const [volumeEntries, setVolumeEntries] = useState<VolumeEntry[] | null>(null);
  const [volumeError, setVolumeError] = useState<string | null>(null);
  const [volumePeriod, setVolumePeriod] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [volumeAmount, setVolumeAmount] = useState('');
  const [addingVolume, setAddingVolume] = useState(false);
  const [adjustments, setAdjustments] = useState<ResidualAdjustment[] | null>(
    null,
  );
  const [adjustmentsError, setAdjustmentsError] = useState<string | null>(null);
  const [adjustmentPeriod, setAdjustmentPeriod] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [adjustmentAmount, setAdjustmentAmount] = useState('');
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const [addingAdjustment, setAddingAdjustment] = useState(false);
  const [editingAdjustmentId, setEditingAdjustmentId] = useState<
    string | null
  >(null);
  const [editingAdjustmentForm, setEditingAdjustmentForm] = useState({
    period: '',
    amount: '',
    reason: '',
  });
  const [busyAdjustmentId, setBusyAdjustmentId] = useState<string | null>(null);
  const [residuals, setResiduals] = useState<MerchantResidual[] | null>(null);
  const [residualError, setResidualError] = useState<string | null>(null);
  const [splits, setSplits] = useState<ResidualSplitRow[] | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [agentsForSplits, setAgentsForSplits] = useState<AgentOption[] | null>(
    null,
  );
  const [splitAgentId, setSplitAgentId] = useState('');
  const [splitPercentage, setSplitPercentage] = useState('');
  const [addingSplit, setAddingSplit] = useState(false);
  const [editingSplitId, setEditingSplitId] = useState<string | null>(null);
  const [editingPercentage, setEditingPercentage] = useState('');
  const [editingAgentId, setEditingAgentId] = useState('');
  const [busySplitId, setBusySplitId] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      router.replace('/login');
      return;
    }
    let cancelled = false;

    (async () => {
      let merchantLoaded = false;
      try {
        const res = await fetch(`${API_BASE}/api/merchants/${merchantId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
          router.replace('/login');
          return;
        }
        if (res.status === 404) {
          if (!cancelled) {
            setNotFound(true);
          }
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data: Merchant = await res.json();
        if (!cancelled) {
          setMerchant(data);
          setBusinessAddress(data.businessAddress || '');
          setBankName(data.bankName || '');
          setBankAccountLast4(data.bankAccountLast4 || '');
          setTaxId(data.taxId || '');
          setStatusValue(data.status || 'lead');
          setSelectedScheduleId(data.residualScheduleId || '');
        }
        merchantLoaded = true;
      } catch {
        if (!cancelled) {
          setLoadError('Failed to load merchant. Is the backend running?');
        }
        return;
      }

      if (merchantLoaded) {
        try {
          const res = await fetch(`${API_BASE}/api/residual-schedules`, {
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
            setSchedules(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setSchedules([]);
          }
        }

        try {
          const res = await fetch(
            `${API_BASE}/api/merchants/${merchantId}/volume`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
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
            setVolumeEntries(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setVolumeEntries([]);
          }
        }

        try {
          const res = await fetch(
            `${API_BASE}/api/merchants/${merchantId}/adjustments`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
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
            setAdjustments(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setAdjustments([]);
          }
        }

        try {
          const res = await fetch(
            `${API_BASE}/api/merchants/${merchantId}/residuals`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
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
            setResiduals(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setResiduals(null);
            setResidualError('Failed to load residuals.');
          }
        }

        try {
          const res = await fetch(`${API_BASE}/api/agents`, {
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
            setAgentsForSplits(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setAgentsForSplits([]);
          }
        }

        try {
          const res = await fetch(
            `${API_BASE}/api/merchants/${merchantId}/splits`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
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
            setSplits(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setSplits(null);
            setSplitError('Failed to load residual splits.');
          }
        }

        try {
          const res = await fetch(
            `${API_BASE}/api/merchants/${merchantId}/onboarding-tasks`,
            {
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
          const data = await res.json();
          if (!cancelled) {
            setTasks(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setTasks([]);
            setTaskError('Failed to load onboarding tasks. Is the backend running?');
          }
        }

        try {
          const res = await fetch(
            `${API_BASE}/api/merchants/${merchantId}/documents`,
            {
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
          const data = await res.json();
          if (!cancelled) {
            setDocuments(Array.isArray(data) ? data : []);
          }
        } catch {
          if (!cancelled) {
            setDocuments([]);
            setDocError('Failed to load documents. Is the backend running?');
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [merchantId, router]);

  async function handleToggleTask(taskId: string) {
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
      setTasks((prev) =>
        (prev || []).map((task) =>
          task.id === taskId ? { ...task, completed: updated.completed } : task,
        ),
      );
    } catch {
      setTaskError('Failed to update task. Is the backend running?');
    } finally {
      setTogglingTaskId(null);
    }
  }

  function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : '');
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function handleFileSelected(file: File | null) {
    setDocFile(file);
    setDocError(null);
    setDocNotice(file ? `${file.name} selected (${formatBytes(file.size)})` : null);
  }

  async function handleUploadDocument() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || addingDoc || !docFile) {
      return;
    }
    setAddingDoc(true);
    setDocError(null);
    try {
      const data = await fileToBase64(docFile);
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/documents`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: docFile.name,
            type: docType,
            originalName: docFile.name,
            contentType: docFile.type || 'application/octet-stream',
            data,
            size: docFile.size,
          }),
        },
      );
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { message?: string }
          | null;
        throw new Error(body?.message ?? `HTTP ${res.status}`);
      }
      const created: MerchantDocument = await res.json();
      setDocuments((prev) => [created, ...(prev || [])]);
      setDocFile(null);
      setDocNotice(null);
    } catch (err) {
      setDocError(
        err instanceof Error
          ? err.message
          : 'Upload failed. Is the backend running?',
      );
    } finally {
      setAddingDoc(false);
    }
  }

  async function handleDownloadDocument(doc: MerchantDocument) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return;
    }
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/documents/${doc.id}/download`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.originalName || doc.name || 'document';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setDocError('Download failed. Is the backend running?');
    }
  }

  function changeField(setter: (value: string) => void, value: string) {
    setter(value);
    setSaved(false);
  }

  async function handleSaveOnboarding() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || saving) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const res = await fetch(`${API_BASE}/api/merchants/${merchantId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          businessAddress,
          bankName,
          bankAccountLast4,
          taxId,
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
      const updated: Merchant = await res.json();
      setMerchant(updated);
      setSaved(true);
    } catch {
      setSaveError('Failed to save onboarding details. Is the backend running?');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveStatus() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || savingStatus || !statusValue) {
      return;
    }
    setSavingStatus(true);
    setStatusError(null);
    setStatusSaved(false);
    try {
      const res = await fetch(`${API_BASE}/api/merchants/${merchantId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: statusValue }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const updated: Merchant = await res.json();
      setMerchant(updated);
      setStatusValue(updated.status);
      setStatusSaved(true);
    } catch {
      setStatusError('Failed to update status. Is the backend running?');
    } finally {
      setSavingStatus(false);
    }
  }

  // Re-fetch the calculated residuals (used after adding a volume entry or
  // changing the attached schedule, so the section never stays stale).
  async function refreshResiduals(token: string) {
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/residuals`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        router.replace('/login');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setResiduals(Array.isArray(data) ? data : []);
      setResidualError(null);
    } catch {
      setResiduals(null);
      setResidualError('Failed to load residuals.');
    }
  }

  async function handleSaveResidualSchedule() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || savingSchedule) {
      return;
    }
    setSavingSchedule(true);
    setScheduleError(null);
    setScheduleSaved(false);
    try {
      const res = await fetch(`${API_BASE}/api/merchants/${merchantId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          residualScheduleId: selectedScheduleId || null,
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
      const updated: Merchant = await res.json();
      setMerchant(updated);
      setSelectedScheduleId(updated.residualScheduleId || '');
      setScheduleSaved(true);
      // The calculation depends on the schedule — refresh it now.
      void refreshResiduals(token);
    } catch {
      setScheduleError(
        'Failed to update residual schedule. Is the backend running?',
      );
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleAddVolumeEntry() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || addingVolume) {
      return;
    }
    setAddingVolume(true);
    setVolumeError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/volume`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            period: volumePeriod.trim(),
            volume: volumeAmount.trim(),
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
      const entry: VolumeEntry = await res.json();
      setVolumeEntries((previous) =>
        [entry, ...(previous || [])].sort((a, b) => b.period.localeCompare(a.period)),
      );
      setVolumeAmount('');
      // Refresh the calculated residuals so the new period appears there.
      void refreshResiduals(token);
    } catch (err) {
      setVolumeError(
        err instanceof Error
          ? err.message
          : 'Failed to add volume entry. Is the backend running?',
      );
    } finally {
      setAddingVolume(false);
    }
  }

  async function handleAddAdjustment() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || addingAdjustment) {
      return;
    }
    setAddingAdjustment(true);
    setAdjustmentsError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/adjustments`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            period: adjustmentPeriod.trim(),
            amount: adjustmentAmount.trim(),
            reason: adjustmentReason.trim(),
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
      const adjustment: ResidualAdjustment = await res.json();
      setAdjustments((previous) =>
        [adjustment, ...(previous || [])].sort((a, b) =>
          b.period.localeCompare(a.period),
        ),
      );
      setAdjustmentAmount('');
      setAdjustmentReason('');
      // The residual calculation includes adjustments — refresh it.
      void refreshResiduals(token);
    } catch (err) {
      setAdjustmentsError(
        err instanceof Error
          ? err.message
          : 'Failed to add adjustment. Is the backend running?',
      );
    } finally {
      setAddingAdjustment(false);
    }
  }

  function startEditAdjustment(adjustment: ResidualAdjustment) {
    setEditingAdjustmentId(adjustment.id);
    setEditingAdjustmentForm({
      period: adjustment.period,
      amount: adjustment.amount,
      reason: adjustment.reason,
    });
    setAdjustmentsError(null);
  }

  function cancelEditAdjustment() {
    setEditingAdjustmentId(null);
  }

  async function handleSaveAdjustmentEdit(adjustment: ResidualAdjustment) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyAdjustmentId) {
      return;
    }
    const period = editingAdjustmentForm.period.trim();
    const amount = editingAdjustmentForm.amount.trim();
    const reason = editingAdjustmentForm.reason.trim();
    if (!period || !amount || !reason) {
      return;
    }
    setBusyAdjustmentId(adjustment.id);
    setAdjustmentsError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/adjustments/${adjustment.id}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ period, amount, reason }),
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
      const updated: ResidualAdjustment = await res.json();
      setAdjustments((previous) =>
        (previous || [])
          .map((row) => (row.id === updated.id ? updated : row))
          .sort((a, b) => b.period.localeCompare(a.period)),
      );
      setEditingAdjustmentId(null);
      // Adjustments feed the residual calculation — refresh it immediately.
      void refreshResiduals(token);
    } catch (err) {
      setAdjustmentsError(
        err instanceof Error ? err.message : 'Failed to update adjustment.',
      );
    } finally {
      setBusyAdjustmentId(null);
    }
  }

  async function handleDeleteAdjustment(adjustment: ResidualAdjustment) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busyAdjustmentId) {
      return;
    }
    setBusyAdjustmentId(adjustment.id);
    setAdjustmentsError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/adjustments/${adjustment.id}`,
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
      setAdjustments((previous) =>
        (previous || []).filter((row) => row.id !== adjustment.id),
      );
      if (editingAdjustmentId === adjustment.id) {
        setEditingAdjustmentId(null);
      }
      // Adjustments feed the residual calculation — refresh it immediately.
      void refreshResiduals(token);
    } catch (err) {
      setAdjustmentsError(
        err instanceof Error ? err.message : 'Failed to delete adjustment.',
      );
    } finally {
      setBusyAdjustmentId(null);
    }
  }

  // Splits store fractions (0.20 = 20%); render as a clean percent.
  function formatSplitPercentage(percentage: string): string {
    const value = Number(percentage);
    if (Number.isNaN(value)) {
      return String(percentage);
    }
    return `${Math.round(value * 10000) / 100}%`;
  }

  const agentNameById = new Map(
    (agentsForSplits || []).map((agent) => [agent.id, agent.name]),
  );

  async function handleAddSplit() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || addingSplit || !splitAgentId) {
      return;
    }
    const percentage = splitPercentage.trim();
    if (!percentage) {
      return;
    }
    setAddingSplit(true);
    setSplitError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/splits`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ agentId: splitAgentId, percentage }),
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
      const created: ResidualSplitRow = await res.json();
      setSplits((previous) => [created, ...(previous || [])]);
      setSplitPercentage('');
    } catch (err) {
      setSplitError(
        err instanceof Error
          ? err.message
          : 'Failed to add split. Is the backend running?',
      );
    } finally {
      setAddingSplit(false);
    }
  }

  function startEditSplit(split: ResidualSplitRow) {
    setEditingSplitId(split.id);
    setEditingPercentage(split.percentage);
    setEditingAgentId(split.agentId);
    setSplitError(null);
  }

  function cancelEditSplit() {
    setEditingSplitId(null);
  }

  async function handleSaveSplitEdit(split: ResidualSplitRow) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busySplitId) {
      return;
    }
    const percentage = editingPercentage.trim();
    if (!percentage) {
      return;
    }
    setBusySplitId(split.id);
    setSplitError(null);
    try {
      const body: { agentId?: string; percentage?: string } = { percentage };
      if (editingAgentId) {
        body.agentId = editingAgentId;
      }
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/splits/${split.id}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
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
          const data = await res.json();
          if (data && typeof data.message === 'string') {
            message = data.message;
          }
        } catch {
          // Keep the status-code message.
        }
        throw new Error(message);
      }
      const updated: ResidualSplitRow = await res.json();
      setSplits((previous) =>
        (previous || []).map((row) => (row.id === updated.id ? updated : row)),
      );
      setEditingSplitId(null);
    } catch (err) {
      setSplitError(
        err instanceof Error ? err.message : 'Failed to update split.',
      );
    } finally {
      setBusySplitId(null);
    }
  }

  async function handleDeleteSplit(split: ResidualSplitRow) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || busySplitId) {
      return;
    }
    setBusySplitId(split.id);
    setSplitError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/merchants/${merchantId}/splits/${split.id}`,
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
      setSplits((previous) =>
        (previous || []).filter((row) => row.id !== split.id),
      );
      if (editingSplitId === split.id) {
        setEditingSplitId(null);
      }
    } catch (err) {
      setSplitError(
        err instanceof Error ? err.message : 'Failed to delete split.',
      );
    } finally {
      setBusySplitId(null);
    }
  }

  // Percentage rates are stored as fractions (0.15 = 15%); fixed rates are
  // flat amounts.
  function formatResidualRate(row: MerchantResidual): string {
    if (row.rate === null) {
      return 'no schedule';
    }
    const value = Number(row.rate);
    if (Number.isNaN(value)) {
      return String(row.rate);
    }
    if (row.type === 'percentage') {
      return `${Math.round(value * 10000) / 100}%`;
    }
    return `${value.toLocaleString(undefined, {
      style: 'currency',
      currency: 'USD',
    })} fixed`;
  }

  function formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  return (
    <main style={styles.page}>
      <div style={styles.header}>
        <a href="/dashboard" style={styles.backLink}>
          &larr; Back to Dashboard
        </a>
      </div>

      {loadError && (
        <section style={styles.card}>
          <h1 style={styles.heading}>Something went wrong</h1>
          <p style={styles.error}>{loadError}</p>
        </section>
      )}

      {notFound && (
        <section style={styles.card}>
          <h1 style={styles.heading}>Merchant not found</h1>
          <p style={styles.muted}>
            This merchant does not exist or does not belong to your
            organization.
          </p>
        </section>
      )}

      {!loadError && !notFound && !merchant && (
        <section style={styles.card}>
          <p style={styles.muted}>Loading merchant…</p>
        </section>
      )}

      {merchant && (
        <>
          <section style={styles.card}>
            <div style={styles.merchantLine}>
              <h1 style={styles.title}>{merchant.legalName}</h1>
              <span style={styles.statusPill}>{merchant.status}</span>
            </div>
            <div style={styles.detailRow}>
              <span style={styles.detailLabel}>Legal name</span>
              <span style={styles.detailValue}>{merchant.legalName}</span>
            </div>
            <div style={styles.detailRow}>
              <span style={styles.detailLabel}>DBA</span>
              <span style={styles.detailValue}>{merchant.dbaName || '—'}</span>
            </div>
            <div style={styles.detailRow}>
              <span style={styles.detailLabel}>Status</span>
              <span style={styles.statusControls}>
                <select
                  style={{ ...styles.fieldInput, width: 140 }}
                  value={statusValue}
                  disabled={savingStatus}
                  onChange={(event) => {
                    setStatusValue(event.target.value);
                    setStatusSaved(false);
                  }}
                >
                  <option value="lead">lead</option>
                  <option value="application">application</option>
                  <option value="active">active</option>
                  <option value="inactive">inactive</option>
                </select>
                <button
                  style={styles.statusButton}
                  type="button"
                  disabled={savingStatus}
                  onClick={() => void handleSaveStatus()}
                >
                  {savingStatus ? 'Saving…' : 'Save'}
                </button>
              </span>
            </div>
            {statusError && <p style={styles.error}>{statusError}</p>}
            {statusSaved && <p style={styles.savedFlash}>Status saved.</p>}
            <div style={styles.detailRow}>
              <span style={styles.detailLabel}>Residual schedule</span>
              <span style={styles.statusControls}>
                <select
                  style={{ ...styles.fieldInput, width: 200 }}
                  value={selectedScheduleId}
                  disabled={savingSchedule}
                  onChange={(event) => {
                    setSelectedScheduleId(event.target.value);
                    setScheduleSaved(false);
                  }}
                >
                  <option value="">— none —</option>
                  {schedules.map((schedule) => (
                    <option key={schedule.id} value={schedule.id}>
                      {schedule.name}
                    </option>
                  ))}
                </select>
                <button
                  style={styles.statusButton}
                  type="button"
                  disabled={savingSchedule}
                  onClick={() => void handleSaveResidualSchedule()}
                >
                  {savingSchedule ? 'Saving…' : 'Save'}
                </button>
              </span>
            </div>
            {scheduleError && <p style={styles.error}>{scheduleError}</p>}
            {scheduleSaved && (
              <p style={styles.savedFlash}>Residual schedule saved.</p>
            )}
            <div style={styles.detailRow}>
              <span style={styles.detailLabel}>Created</span>
              <span style={styles.detailValue}>
                {formatDate(merchant.createdAt)}
              </span>
            </div>
          </section>

          <section style={styles.checklistCard}>
            <div style={styles.onboardingHeader}>Onboarding details</div>
            {saveError && <p style={styles.error}>{saveError}</p>}
            {saved && <p style={styles.savedFlash}>Saved.</p>}
            <div style={styles.formRow}>
              <label style={styles.fieldLabel}>
                Business address
                <input
                  style={styles.fieldInput}
                  type="text"
                  placeholder="Street, city, state"
                  value={businessAddress}
                  onChange={(event) =>
                    changeField(setBusinessAddress, event.target.value)
                  }
                />
              </label>
              <label style={styles.fieldLabel}>
                Bank name
                <input
                  style={styles.fieldInput}
                  type="text"
                  placeholder="e.g. Wells Fargo"
                  value={bankName}
                  onChange={(event) => changeField(setBankName, event.target.value)}
                />
              </label>
              <label style={styles.fieldLabel}>
                Bank account (last 4)
                <input
                  style={{ ...styles.fieldInput, maxWidth: 160 }}
                  type="text"
                  inputMode="numeric"
                  placeholder="1234"
                  value={bankAccountLast4}
                  onChange={(event) =>
                    changeField(setBankAccountLast4, event.target.value)
                  }
                />
              </label>
              <label style={styles.fieldLabel}>
                Tax ID
                <input
                  style={{ ...styles.fieldInput, maxWidth: 240 }}
                  type="text"
                  placeholder="12-3456789"
                  value={taxId}
                  onChange={(event) => changeField(setTaxId, event.target.value)}
                />
              </label>
            </div>
            <button
              style={styles.saveButton}
              type="button"
              disabled={saving}
              onClick={() => void handleSaveOnboarding()}
            >
              {saving ? 'Saving…' : 'Save onboarding details'}
            </button>
          </section>

          <section style={styles.checklistCard}>
            <div style={styles.onboardingHeader}>Monthly volume</div>
            {volumeError && <p style={styles.error}>{volumeError}</p>}
            {volumeEntries !== null && volumeEntries.length === 0 && (
              <p style={styles.muted}>No volume entries yet.</p>
            )}
            {(volumeEntries || []).map((entry) => (
              <div key={entry.id} style={styles.documentRow}>
                <span style={styles.documentName}>{entry.period}</span>
                <span style={styles.documentDate}>
                  {Number(entry.volume).toLocaleString(undefined, {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
            ))}
            <div style={styles.formRow}>
              <label style={styles.fieldLabel}>
                Period
                <input
                  style={{ ...styles.fieldInput, maxWidth: 140 }}
                  type="month"
                  value={volumePeriod}
                  onChange={(event) => setVolumePeriod(event.target.value)}
                />
              </label>
              <label style={styles.fieldLabel}>
                Volume
                <input
                  style={{ ...styles.fieldInput, maxWidth: 200 }}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 125000"
                  value={volumeAmount}
                  onChange={(event) => setVolumeAmount(event.target.value)}
                />
              </label>
              <button
                style={styles.saveButton}
                type="button"
                disabled={addingVolume || !volumePeriod || !volumeAmount.trim()}
                onClick={() => void handleAddVolumeEntry()}
              >
                {addingVolume ? 'Adding…' : 'Add volume'}
              </button>
            </div>
          </section>

          <section style={styles.checklistCard}>
            <div style={styles.onboardingHeader}>Adjustments</div>
            {adjustmentsError && (
              <p style={styles.error}>{adjustmentsError}</p>
            )}
            {adjustments !== null && adjustments.length === 0 && (
              <p style={styles.muted}>No adjustments yet.</p>
            )}
            {(adjustments || []).map((adjustment) =>
              editingAdjustmentId === adjustment.id ? (
                <div key={adjustment.id} style={styles.documentForm}>
                  <input
                    style={{ ...styles.fieldInput, maxWidth: 140 }}
                    type="month"
                    value={editingAdjustmentForm.period}
                    disabled={busyAdjustmentId === adjustment.id}
                    onChange={(event) =>
                      setEditingAdjustmentForm({
                        ...editingAdjustmentForm,
                        period: event.target.value,
                      })
                    }
                  />
                  <input
                    style={{ ...styles.fieldInput, maxWidth: 200 }}
                    type="number"
                    step="0.01"
                    placeholder="e.g. 50 or -50"
                    value={editingAdjustmentForm.amount}
                    disabled={busyAdjustmentId === adjustment.id}
                    onChange={(event) =>
                      setEditingAdjustmentForm({
                        ...editingAdjustmentForm,
                        amount: event.target.value,
                      })
                    }
                  />
                  <input
                    style={{ ...styles.fieldInput, flex: 1, minWidth: 160 }}
                    type="text"
                    placeholder="Reason"
                    value={editingAdjustmentForm.reason}
                    disabled={busyAdjustmentId === adjustment.id}
                    onChange={(event) =>
                      setEditingAdjustmentForm({
                        ...editingAdjustmentForm,
                        reason: event.target.value,
                      })
                    }
                  />
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={
                      busyAdjustmentId === adjustment.id ||
                      !editingAdjustmentForm.period ||
                      !editingAdjustmentForm.amount.trim() ||
                      !editingAdjustmentForm.reason.trim()
                    }
                    onClick={() => void handleSaveAdjustmentEdit(adjustment)}
                  >
                    {busyAdjustmentId === adjustment.id ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={busyAdjustmentId === adjustment.id}
                    onClick={cancelEditAdjustment}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div key={adjustment.id} style={styles.documentRow}>
                  <span style={styles.documentName}>{adjustment.period}</span>
                  <span style={styles.documentDate}>
                    {Number(adjustment.amount) >= 0 ? '+' : ''}
                    {Number(adjustment.amount).toLocaleString(undefined, {
                      style: 'currency',
                      currency: 'USD',
                    })}
                    <span style={styles.muted}> · {adjustment.reason}</span>
                  </span>
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={busyAdjustmentId === adjustment.id}
                    onClick={() => startEditAdjustment(adjustment)}
                  >
                    Edit
                  </button>
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={busyAdjustmentId === adjustment.id}
                    onClick={() => void handleDeleteAdjustment(adjustment)}
                  >
                    {busyAdjustmentId === adjustment.id ? '…' : 'Delete'}
                  </button>
                </div>
              ),
            )}
            <div style={styles.formRow}>
              <label style={styles.fieldLabel}>
                Period
                <input
                  style={{ ...styles.fieldInput, maxWidth: 140 }}
                  type="month"
                  value={adjustmentPeriod}
                  onChange={(event) => setAdjustmentPeriod(event.target.value)}
                />
              </label>
              <label style={styles.fieldLabel}>
                Amount
                <input
                  style={{ ...styles.fieldInput, maxWidth: 200 }}
                  type="number"
                  step="0.01"
                  placeholder="e.g. 50 or -50"
                  value={adjustmentAmount}
                  onChange={(event) => setAdjustmentAmount(event.target.value)}
                />
              </label>
              <label style={styles.fieldLabel}>
                Reason
                <input
                  style={{ ...styles.fieldInput, flex: 1, minWidth: 160 }}
                  type="text"
                  placeholder="e.g. bank reversal"
                  value={adjustmentReason}
                  onChange={(event) => setAdjustmentReason(event.target.value)}
                />
              </label>
              <button
                style={styles.saveButton}
                type="button"
                disabled={
                  addingAdjustment ||
                  !adjustmentPeriod ||
                  !adjustmentAmount.trim() ||
                  !adjustmentReason.trim()
                }
                onClick={() => void handleAddAdjustment()}
              >
                {addingAdjustment ? 'Adding…' : 'Add adjustment'}
              </button>
            </div>
          </section>

          <section style={styles.checklistCard}>
            <div style={styles.onboardingHeader}>Residuals</div>
            {residualError && <p style={styles.error}>{residualError}</p>}
            {residuals !== null && residuals.length === 0 && (
              <p style={styles.muted}>
                No volume entries yet — add a monthly volume above to see
                calculated residuals.
              </p>
            )}
            {residuals !== null && residuals.length > 0 && (
              <p style={styles.muted}>
                {residuals[0].scheduleName
                  ? `Schedule: ${residuals[0].scheduleName} — rate ${formatResidualRate(residuals[0])}`
                  : 'No residual schedule attached yet — select one above.'}
              </p>
            )}
            {(residuals || []).map((row) => (
              <div key={row.period} style={styles.documentRow}>
                <span style={styles.documentName}>
                  {row.period}
                  <span style={styles.muted}> · volume </span>
                  {Number(row.volume).toLocaleString(undefined, {
                    style: 'currency',
                    currency: 'USD',
                  })}
                  <span style={styles.muted}>
                    {' '}
                    · rate {formatResidualRate(row)}
                  </span>
                </span>
                <span style={styles.documentDate}>
                  {Number(row.residual).toLocaleString(undefined, {
                    style: 'currency',
                    currency: 'USD',
                  })}
                </span>
              </div>
            ))}
          </section>

          <section style={styles.checklistCard}>
            <div style={styles.onboardingHeader}>Residual splits</div>
            {splitError && <p style={styles.error}>{splitError}</p>}
            {splits !== null && splits.length === 0 && (
              <p style={styles.muted}>No residual splits yet.</p>
            )}
            {(splits || []).map((split) =>
              editingSplitId === split.id ? (
                <div key={split.id} style={styles.documentForm}>
                  <select
                    style={{ ...styles.fieldInput, flex: 1, minWidth: 160 }}
                    value={editingAgentId}
                    disabled={busySplitId === split.id}
                    onChange={(event) => setEditingAgentId(event.target.value)}
                  >
                    {(agentsForSplits || []).map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name} ({agent.email})
                      </option>
                    ))}
                  </select>
                  <input
                    style={{ ...styles.fieldInput, width: 120 }}
                    type="number"
                    min="0"
                    max="1"
                    step="any"
                    placeholder="e.g. 0.20"
                    value={editingPercentage}
                    disabled={busySplitId === split.id}
                    onChange={(event) =>
                      setEditingPercentage(event.target.value)
                    }
                  />
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={
                      busySplitId === split.id || !editingPercentage.trim()
                    }
                    onClick={() => void handleSaveSplitEdit(split)}
                  >
                    {busySplitId === split.id ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={busySplitId === split.id}
                    onClick={cancelEditSplit}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div key={split.id} style={styles.documentRow}>
                  <span style={styles.documentName}>
                    {agentNameById.get(split.agentId) || split.agentId}
                  </span>
                  <span style={styles.documentDate}>
                    {formatSplitPercentage(split.percentage)}
                  </span>
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={busySplitId === split.id}
                    onClick={() => startEditSplit(split)}
                  >
                    Edit
                  </button>
                  <button
                    style={styles.downloadButton}
                    type="button"
                    disabled={busySplitId === split.id}
                    onClick={() => void handleDeleteSplit(split)}
                  >
                    {busySplitId === split.id ? '…' : 'Delete'}
                  </button>
                </div>
              ),
            )}
            <div style={styles.formRow}>
              <label style={styles.fieldLabel}>
                Agent
                <select
                  style={styles.fieldInput}
                  value={splitAgentId}
                  disabled={
                    addingSplit ||
                    agentsForSplits === null ||
                    agentsForSplits.length === 0
                  }
                  onChange={(event) => setSplitAgentId(event.target.value)}
                >
                  <option value="">— select agent —</option>
                  {(agentsForSplits || []).map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name} ({agent.email})
                    </option>
                  ))}
                </select>
              </label>
              <label style={styles.fieldLabel}>
                Percentage
                <input
                  style={{ ...styles.fieldInput, maxWidth: 200 }}
                  type="number"
                  min="0"
                  max="1"
                  step="any"
                  placeholder="e.g. 0.20"
                  value={splitPercentage}
                  onChange={(event) => setSplitPercentage(event.target.value)}
                />
              </label>
              <button
                style={styles.saveButton}
                type="button"
                disabled={
                  addingSplit || !splitAgentId || !splitPercentage.trim()
                }
                onClick={() => void handleAddSplit()}
              >
                {addingSplit ? 'Adding…' : 'Add split'}
              </button>
            </div>
            {agentsForSplits !== null && agentsForSplits.length === 0 && (
              <p style={styles.muted}>
                No agents yet — create one on the dashboard first.
              </p>
            )}
          </section>

          <section style={styles.checklistCard}>
            <div style={styles.onboardingHeader}>Onboarding checklist</div>
            {taskError && <p style={styles.error}>{taskError}</p>}
            {tasks !== null && tasks.length === 0 && (
              <p style={styles.muted}>No onboarding tasks yet.</p>
            )}
            {(tasks || []).map((task) => (
              <label key={task.id} style={styles.onboardingItem}>
                <input
                  type="checkbox"
                  checked={task.completed}
                  disabled={togglingTaskId === task.id}
                  onChange={() => void handleToggleTask(task.id)}
                />
                <span
                  style={
                    task.completed
                      ? { ...styles.muted, textDecoration: 'line-through' }
                      : undefined
                  }
                >
                  {task.title}
                </span>
              </label>
            ))}
          </section>

          <section style={styles.checklistCard}>
            <div style={styles.onboardingHeader}>Documents</div>
            {docError && <p style={styles.error}>{docError}</p>}
            {documents !== null && documents.length === 0 && (
              <p style={styles.muted}>No documents yet.</p>
            )}
            {(documents || []).map((doc) => (
              <div key={doc.id} style={styles.documentRow}>
                <span style={styles.documentName}>{doc.name}</span>
                <span style={styles.documentType}>{doc.type}</span>
                {doc.size != null && (
                  <button
                    style={styles.downloadButton}
                    type="button"
                    onClick={() => void handleDownloadDocument(doc)}
                  >
                    Download
                  </button>
                )}
                <span style={styles.documentDate}>
                  {formatDate(doc.uploadedAt)}
                </span>
              </div>
            ))}
            <div style={styles.documentForm}>
              <input
                style={{ ...styles.fieldInput, flex: 1 }}
                type="file"
                onChange={(event) =>
                  handleFileSelected(event.target.files?.[0] ?? null)
                }
              />
              <select
                style={{ ...styles.fieldInput, width: 150 }}
                value={docType}
                onChange={(event) => setDocType(event.target.value)}
              >
                <option value="application">application</option>
                <option value="voided_check">voided_check</option>
                <option value="id">id</option>
              </select>
              <button
                style={styles.saveButton}
                type="button"
                disabled={addingDoc || !docFile}
                onClick={() => void handleUploadDocument()}
              >
                {addingDoc ? 'Uploading…' : 'Upload'}
              </button>
            </div>
            {docNotice && (
              <p style={{ ...styles.muted, marginTop: 8 }}>{docNotice}</p>
            )}
          </section>
        </>
      )}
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
    maxWidth: 720,
    margin: '0 auto 16px',
  },
  backLink: {
    color: '#94a3b8',
    fontSize: 14,
    textDecoration: 'none',
  },
  card: {
    maxWidth: 720,
    margin: '0 auto',
    padding: 24,
    borderRadius: 12,
    background: '#1e293b',
  },
  checklistCard: {
    maxWidth: 720,
    margin: '16px auto 0',
    padding: 24,
    borderRadius: 12,
    background: '#1e293b',
  },
  heading: {
    margin: 0,
    fontSize: 20,
  },
  title: {
    margin: 0,
    fontSize: 24,
    fontWeight: 700,
    color: '#f1f5f9',
  },
  merchantLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
    marginBottom: 14,
  },
  statusPill: {
    padding: '2px 10px',
    borderRadius: 999,
    border: '1px solid #334155',
    background: '#0f172a',
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  detailRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 12,
    padding: '8px 0',
    borderTop: '1px solid #334155',
  },
  detailLabel: {
    flex: '0 0 110px',
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  detailValue: {
    color: '#f1f5f9',
    fontSize: 15,
  },
  muted: {
    color: '#94a3b8',
    fontSize: 14,
  },
  error: {
    color: '#f87171',
    fontSize: 14,
  },
  onboardingHeader: {
    margin: '0 0 12px',
    fontSize: 13,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: '#94a3b8',
  },
  onboardingItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 14,
    padding: '4px 0',
  },
  formRow: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  fieldLabel: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  fieldInput: {
    padding: '8px 10px',
    borderRadius: 8,
    border: '1px solid #334155',
    background: '#0f172a',
    color: '#f1f5f9',
    fontSize: 14,
  },
  saveButton: {
    marginTop: 16,
    padding: '8px 16px',
    borderRadius: 8,
    border: '1px solid #2563eb',
    background: 'transparent',
    color: '#60a5fa',
    fontSize: 14,
    cursor: 'pointer',
  },
  savedFlash: {
    color: '#4ade80',
    fontSize: 14,
  },
  statusControls: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  statusButton: {
    padding: '8px 14px',
    borderRadius: 8,
    border: '1px solid #2563eb',
    background: 'transparent',
    color: '#60a5fa',
    fontSize: 14,
    cursor: 'pointer',
  },
  documentRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '6px 0',
    borderBottom: '1px solid #334155',
  },
  documentName: {
    color: '#f1f5f9',
    fontSize: 14,
    flex: 1,
    minWidth: 120,
  },
  documentType: {
    padding: '1px 10px',
    borderRadius: 999,
    border: '1px solid #334155',
    background: '#0f172a',
    color: '#94a3b8',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  documentDate: {
    color: '#94a3b8',
    fontSize: 12,
    whiteSpace: 'nowrap',
  },
  documentForm: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    flexWrap: 'wrap',
  },
  downloadButton: {
    padding: '2px 10px',
    borderRadius: 999,
    border: '1px solid #2563eb',
    background: 'transparent',
    color: '#60a5fa',
    fontSize: 12,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
};
