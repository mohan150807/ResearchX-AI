import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, makeSafeId, OperationType, wakeFirestoreNetwork } from '../lib/firebase';
import { analyzeCSVText } from '../lib/statsEngine';
import { DEMO_PROJECT_TEMPLATE, generateDemoStudentCSV } from '../lib/demoDataset';
import {
  AgentId,
  AgentRunState,
  AgentStatus,
  AuditLog,
  ChatMessage,
  ResearchDocument,
  ResearchProject,
  SEVEN_AGENTS,
  UserProfile,
} from '../types/research';

// --- User Profile ---
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/client is offline|unavailable|network/i.test(msg)) {
      try {
        await wakeFirestoreNetwork();
        await new Promise((r) => setTimeout(r, 700));
        snap = await getDoc(ref);
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.GET, path);
      }
    } else {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }
  if (snap.exists()) {
    return snap.data() as UserProfile;
  }
  const profile = {
    uid: user.uid,
    displayName: (user.displayName || 'Researcher').slice(0, 120),
    email: (user.email || '').slice(0, 254),
    ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 600) } : {}),
    citationStyle: 'APA' as const,
    reasoningDepth: 'medium' as const,
    autoValidate: true,
    maxRevisions: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, profile);
    return profile as unknown as UserProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateUserSettings(
  uid: string,
  updates: Pick<UserProfile, 'citationStyle' | 'reasoningDepth' | 'autoValidate' | 'maxRevisions' | 'displayName'>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: updates.displayName.slice(0, 120),
      citationStyle: updates.citationStyle,
      reasoningDepth: updates.reasoningDepth,
      autoValidate: updates.autoValidate,
      maxRevisions: Math.max(0, Math.min(5, Math.round(updates.maxRevisions))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Projects ---
export async function listProjects(ownerId: string): Promise<ResearchProject[]> {
  const path = 'projects';
  try {
    const q = query(
      collection(db, 'projects'),
      where('ownerId', '==', ownerId),
      orderBy('updatedAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ResearchProject);
  } catch (err) {
    // Fallback without orderBy in case composite index is still initializing or network blinked
    try {
      await wakeFirestoreNetwork();
      const qFallback = query(
        collection(db, 'projects'),
        where('ownerId', '==', ownerId),
        limit(40)
      );
      const snap = await getDocs(qFallback);
      return snap.docs.map((d) => d.data() as ResearchProject);
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
  }
}

export async function createProject(
  ownerId: string,
  input: {
    title: string;
    researchQuestion: string;
    objectives?: string;
    constraints?: string;
    domain?: string;
    targetVariable?: string;
    predictorVariables?: string[];
    isDemo?: boolean;
  }
): Promise<ResearchProject> {
  const projectId = makeSafeId('proj');
  const projectData = {
    projectId,
    ownerId,
    title: input.title.trim().slice(0, 200),
    researchQuestion: input.researchQuestion.trim().slice(0, 2000),
    objectives: (input.objectives ?? '').trim().slice(0, 2000),
    constraints: (input.constraints ?? '').trim().slice(0, 1000),
    domain: (input.domain ?? 'General Science').trim().slice(0, 100),
    status: 'draft' as const,
    targetVariable: (input.targetVariable ?? '').trim().slice(0, 120),
    predictorVariables: (input.predictorVariables ?? []).slice(0, 12),
    revisionCount: 0,
    humanApproved: false,
    reportTitle: input.title.trim().slice(0, 250),
    reportMarkdown: '',
    humanNotes: '',
    isDemo: Boolean(input.isDemo),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'projects', projectId), projectData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `projects/${projectId}`);
  }

  try {
    const batch = writeBatch(db);
    for (const def of SEVEN_AGENTS) {
      batch.set(doc(db, 'projects', projectId, 'agents', def.id), {
        agentId: def.id,
        projectId,
        ownerId,
        agentName: def.name,
        role: def.role,
        status: 'waiting',
        summary: '',
        outputData: {},
        errorMessage: '',
        durationMs: 0,
        attempt: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return projectData as unknown as ResearchProject;
  } catch (err) {
    // Best-effort cleanup so no project without agents is left behind
    try {
      await deleteDoc(doc(db, 'projects', projectId));
    } catch {
      // Ignore cleanup failure; surface the primary write error
    }
    handleFirestoreError(err, OperationType.CREATE, `projects/${projectId}/agents`);
  }
}

export async function createDemoProject(ownerId: string): Promise<ResearchProject> {
  const project = await createProject(ownerId, {
    ...DEMO_PROJECT_TEMPLATE,
    isDemo: true,
  });

  const csvText = generateDemoStudentCSV();
  const { columns, analysis } = analyzeCSVText(
    csvText,
    DEMO_PROJECT_TEMPLATE.targetVariable,
    DEMO_PROJECT_TEMPLATE.predictorVariables
  );

  await saveDocument(ownerId, project.projectId, {
    name: DEMO_PROJECT_TEMPLATE.datasetName,
    fileType: 'csv',
    sizeBytes: csvText.length,
    rowCount: analysis.rowCount,
    columnNames: columns,
    extractedText: csvText.slice(0, 120000),
    analysisMap: analysis as unknown as Record<string, unknown>,
  });

  await addAuditLog(ownerId, project.projectId, {
    agentId: 'lead',
    action: 'Demo Project Initialized',
    status: 'completed',
    detail: 'Loaded reproducible synthetic cohort (n = 120) matching ResearchX AI Section 7.',
    modelUsed: 'deterministic-stats-engine',
  });

  return project;
}

export async function updateProjectBrief(
  projectId: string,
  updates: Partial<
    Pick<
      ResearchProject,
      'title' | 'researchQuestion' | 'objectives' | 'constraints' | 'domain' | 'targetVariable' | 'predictorVariables'
    >
  >
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function syncProjectPipelineResult(
  projectId: string,
  data: {
    status: ResearchProject['status'];
    revisionCount: number;
    reportTitle?: string;
    reportMarkdown?: string;
    humanNotes?: string;
  }
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    const payload: Record<string, unknown> = {
      status: data.status,
      revisionCount: Math.max(0, Math.min(10, data.revisionCount)),
      updatedAt: serverTimestamp(),
    };
    if (data.reportTitle !== undefined) payload.reportTitle = data.reportTitle.slice(0, 250);
    if (data.reportMarkdown !== undefined) payload.reportMarkdown = data.reportMarkdown.slice(0, 250000);
    if (data.humanNotes !== undefined) payload.humanNotes = data.humanNotes.slice(0, 10000);
    await updateDoc(doc(db, 'projects', projectId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function approveProjectReport(
  projectId: string,
  data: { reportTitle: string; reportMarkdown: string; humanNotes: string; approved: boolean }
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      status: data.approved ? 'approved' : 'completed',
      humanApproved: data.approved,
      ...(data.approved ? { approvedAt: serverTimestamp() } : {}),
      reportTitle: data.reportTitle.slice(0, 250),
      reportMarkdown: data.reportMarkdown.slice(0, 250000),
      humanNotes: data.humanNotes.slice(0, 10000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setProjectArchiveStatus(
  projectId: string,
  status: 'archived' | 'draft' | 'completed' | 'approved'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
  }
}

export async function deleteProject(projectId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}`);
  }
}

// --- Agents ---
export async function listAgents(ownerId: string, projectId: string): Promise<AgentRunState[]> {
  const path = `projects/${projectId}/agents`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'agents'),
      where('ownerId', '==', ownerId),
      limit(10)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AgentRunState);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateAgentState(
  projectId: string,
  agentId: AgentId,
  patch: {
    status: AgentStatus;
    summary?: string;
    outputData?: Record<string, unknown>;
    errorMessage?: string;
    durationMs?: number;
    attempt?: number;
  }
): Promise<void> {
  const path = `projects/${projectId}/agents/${agentId}`;
  try {
    const payload: Record<string, unknown> = {
      status: patch.status,
      updatedAt: serverTimestamp(),
    };
    if (patch.summary !== undefined) payload.summary = patch.summary.slice(0, 60000);
    if (patch.outputData !== undefined) payload.outputData = patch.outputData;
    if (patch.errorMessage !== undefined) payload.errorMessage = patch.errorMessage.slice(0, 2000);
    if (patch.durationMs !== undefined) payload.durationMs = Math.max(0, Math.min(600000, Math.round(patch.durationMs)));
    if (patch.attempt !== undefined) payload.attempt = Math.max(0, Math.min(20, Math.round(patch.attempt)));
    await updateDoc(doc(db, 'projects', projectId, 'agents', agentId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Documents ---
export async function listDocuments(ownerId: string, projectId: string): Promise<ResearchDocument[]> {
  const path = `projects/${projectId}/documents`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'documents'),
      where('ownerId', '==', ownerId),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ResearchDocument);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveDocument(
  ownerId: string,
  projectId: string,
  data: {
    name: string;
    fileType: 'csv' | 'pdf' | 'txt' | 'md' | 'json';
    sizeBytes: number;
    rowCount: number;
    columnNames: string[];
    extractedText: string;
    analysisMap: Record<string, unknown>;
  }
): Promise<ResearchDocument> {
  const docId = makeSafeId('doc');
  const path = `projects/${projectId}/documents/${docId}`;
  const docData = {
    docId,
    projectId,
    ownerId,
    name: data.name.slice(0, 200),
    fileType: data.fileType,
    sizeBytes: Math.max(0, Math.min(20000000, data.sizeBytes)),
    rowCount: Math.max(0, Math.min(100000, data.rowCount)),
    columnNames: data.columnNames.slice(0, 50),
    extractedText: data.extractedText.slice(0, 180000),
    analysisMap: data.analysisMap,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', projectId, 'documents', docId), docData);
    return docData as unknown as ResearchDocument;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateDocumentAnalysis(
  projectId: string,
  docId: string,
  analysisMap: Record<string, unknown>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'projects', projectId, 'documents', docId), {
      analysisMap,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}/documents/${docId}`);
  }
}

export async function deleteDocument(projectId: string, docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'documents', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}/documents/${docId}`);
  }
}

// --- Messages ---
export async function listMessages(ownerId: string, projectId: string): Promise<ChatMessage[]> {
  const path = `projects/${projectId}/messages`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'messages'),
      where('ownerId', '==', ownerId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ChatMessage)
      .sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        return ta - tb;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMessage(
  ownerId: string,
  projectId: string,
  role: 'user' | 'assistant',
  content: string
): Promise<ChatMessage> {
  const messageId = makeSafeId('msg');
  const path = `projects/${projectId}/messages/${messageId}`;
  const data = {
    messageId,
    projectId,
    ownerId,
    role,
    content: content.slice(0, 60000),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', projectId, 'messages', messageId), data);
    return data as unknown as ChatMessage;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Audit Logs ---
export async function listAuditLogs(ownerId: string, projectId: string): Promise<AuditLog[]> {
  const path = `projects/${projectId}/auditLogs`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'auditLogs'),
      where('ownerId', '==', ownerId),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AuditLog)
      .sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        return tb - ta;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addAuditLog(
  ownerId: string,
  projectId: string,
  entry: { agentId: string; action: string; status: string; detail: string; modelUsed: string }
): Promise<void> {
  const logId = makeSafeId('log');
  const path = `projects/${projectId}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'auditLogs', logId), {
      logId,
      projectId,
      ownerId,
      agentId: entry.agentId.slice(0, 64),
      action: entry.action.slice(0, 120),
      status: entry.status.slice(0, 50),
      detail: entry.detail.slice(0, 2000),
      modelUsed: entry.modelUsed.slice(0, 100),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
