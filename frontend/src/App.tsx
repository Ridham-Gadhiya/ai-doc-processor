import { useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { StreamOutputPanel } from './components/ai/StreamOutputPanel';
import { AuthSessionBar } from './components/auth/AuthSessionBar';
import { WorkspaceSetupPanel } from './components/auth/WorkspaceSetupPanel';
import { ChunkInspectorView } from './components/documents/ChunkInspectorView';
import { DocumentInspector } from './components/documents/DocumentInspector';
import { DocumentList } from './components/documents/DocumentList';
import { PipelineEmptyState } from './components/documents/PipelineEmptyState';
import { UploadDropzone } from './components/documents/UploadDropzone';
import { AuditJobsView } from './components/jobs/AuditJobsView';
import { JobTrackerDrawer } from './components/jobs/JobTrackerDrawer';
import { WorkbenchShell, type WorkbenchSection } from './components/layout/WorkbenchShell';
import { useAiStream } from './hooks/useAiStream';
import { useAuthSession } from './hooks/useAuthSession';
import { useBackgroundJobs } from './hooks/useBackgroundJobs';
import { useDocuments } from './hooks/useDocuments';
import { useHealthHeartbeat } from './hooks/useHealthHeartbeat';
import { useLLMConfig } from './hooks/useLLMConfig';
import { useTheme } from './hooks/useTheme';
import type { SampleDocumentPreset } from './utils/sampleDocuments';

export function App() {
  useTheme();
  const health = useHealthHeartbeat();
  const auth = useAuthSession();
  const llm = useLLMConfig();
  const [activeSection, setActiveSection] = useState<WorkbenchSection>('workspace');
  const [jobsDrawerOpen, setJobsDrawerOpen] = useState(false);
  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [sessionOpenSignal, setSessionOpenSignal] = useState<{
    tab: 'workspace' | 'llm' | 'telemetry';
    nonce: number;
  } | null>(null);

  const isAuthenticated = auth.status === 'authenticated' && auth.principal !== null;
  const canReadDocuments = auth.hasScope('documents:read');
  const canWriteDocuments = auth.hasScope('documents:write');
  const canStreamAi = auth.hasScope('ai:stream');
  const canReadJobs = auth.hasScope('jobs:read');

  const docs = useDocuments({
    credentials: auth.credentials,
    isAuthenticated,
    canReadDocuments,
  });

  const jobsState = useBackgroundJobs({
    credentials: auth.credentials,
    isAuthenticated,
    canReadJobs,
  });

  const ai = useAiStream({
    credentials: auth.credentials,
    selectedDocumentId: docs.selectedId,
    llmOverride: llm.config,
    onCooldownsUpdated: llm.setCooldowns,
  });

  const activeDetail =
    docs.selectedDetail && docs.selectedDetail.document_id === docs.selectedId
      ? docs.selectedDetail
      : null;

  const linkedJob = jobsState.getJobForDocument(docs.selectedId);

  const handleLoadSample = async (preset: SampleDocumentPreset) => {
    const file = preset.buildFile();
    const summary = await docs.upload(file, preset.metadata, (jobId) => {
      jobsState.trackJob(jobId);
    });
    if (summary !== null) {
      setActiveSection('workspace');
    }
  };

  const triggerDropzoneInput = () => {
    const input = document.querySelector<HTMLInputElement>('[data-testid="upload-file-input"]');
    input?.click();
  };

  return (
    <MotionConfig reducedMotion="user">
      <WorkbenchShell
        health={health}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        telemetryExpanded={telemetryOpen}
        onOpenTelemetry={() => {
          health.refresh();
          setSessionOpenSignal((prev) => ({
            tab: 'telemetry',
            nonce: (prev?.nonce ?? 0) + 1,
          }));
        }}
        navItems={[
          { id: 'workspace', label: 'Studio' },
          {
            id: 'chunks',
            label: 'Corpus',
            badge: activeDetail ? activeDetail.preview_chunks.length : docs.total > 0 ? docs.total : null,
          },
          {
            id: 'jobs',
            label: 'Telemetry',
            badge: !isAuthenticated
              ? null
              : jobsState.activeCount > 0
                ? `${jobsState.activeCount} active`
                : jobsState.total,
          },
        ]}
        headerActions={
          <AuthSessionBar
            session={auth}
            llm={llm}
            health={health}
            openSignal={sessionOpenSignal}
            onPopoverOpenChange={setTelemetryOpen}
          />
        }
        railContent={(closeMobileRail) => (
          <>
            <UploadDropzone
              isAuthenticated={isAuthenticated}
              canWrite={canWriteDocuments}
              uploadStatus={docs.uploadStatus}
              uploadProgress={docs.uploadProgress}
              uploadError={docs.uploadError}
              onUpload={async (file, metadata) => {
                const summary = await docs.upload(file, metadata, (jobId) => {
                  jobsState.trackJob(jobId);
                });
                if (summary !== null) {
                  closeMobileRail();
                  setActiveSection('workspace');
                }
                return summary !== null;
              }}
              onResetFeedback={docs.resetUploadFeedback}
            />
            <DocumentList
              items={docs.items}
              total={docs.total}
              limit={docs.limit}
              offset={docs.offset}
              selectedId={docs.selectedId}
              isLoading={docs.isLoadingList}
              error={docs.listError}
              isAuthenticated={isAuthenticated}
              canRead={canReadDocuments}
              principalKeyId={auth.principal?.key_id}
              onSelect={(docId) => {
                docs.selectDocument(docId);
                closeMobileRail();
              }}
              onPageChange={(nextOffset) => void docs.refreshList(nextOffset)}
              onRefresh={() => void docs.refreshList()}
            />
          </>
        )}
      >
        {activeSection === 'chunks' ? (
          <ChunkInspectorView
            document={activeDetail}
            onGoToWorkspace={() => setActiveSection('workspace')}
          />
        ) : activeSection === 'jobs' ? (
          <AuditJobsView
            jobsState={jobsState}
            canReadJobs={canReadJobs}
            onSelectDocument={(docId) => {
              docs.selectDocument(docId);
              setActiveSection('workspace');
            }}
          />
        ) : (
          <DocumentInspector
            document={activeDetail}
            isLoading={docs.isLoadingDetail}
            error={docs.detailError}
            isAuthenticated={isAuthenticated}
            linkedJob={linkedJob}
            unauthenticatedSlot={
              <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                <PipelineEmptyState isAuthenticated={false} canWrite={false} />
                <WorkspaceSetupPanel session={auth} llm={llm} />
              </div>
            }
            emptySlot={
              <PipelineEmptyState
                isAuthenticated={isAuthenticated}
                canWrite={canWriteDocuments}
                isUploading={docs.uploadStatus === 'uploading'}
                onLoadSample={(sample) => void handleLoadSample(sample)}
                onBrowseFiles={triggerDropzoneInput}
              />
            }
            studioSlot={
              activeDetail ? (
                <StreamOutputPanel
                  documentId={activeDetail.document_id}
                  canRead={canReadDocuments}
                  canStream={canStreamAi}
                  ai={ai}
                  llmConfig={llm.config}
                  activeLlmLabel={llm.activeLabel}
                  isLlmConfigured={llm.isConfigured}
                  cooldowns={llm.cooldowns}
                  onConfigureLlm={() =>
                    setSessionOpenSignal((prev) => ({
                      tab: 'llm',
                      nonce: (prev?.nonce ?? 0) + 1,
                    }))
                  }
                />
              ) : null
            }
          />
        )}
      </WorkbenchShell>

      <JobTrackerDrawer
        isOpen={jobsDrawerOpen}
        onClose={() => setJobsDrawerOpen(false)}
        jobsState={jobsState}
        canReadJobs={canReadJobs}
        onSelectDocument={(docId) => {
          docs.selectDocument(docId);
          setJobsDrawerOpen(false);
          setActiveSection('workspace');
        }}
      />
    </MotionConfig>
  );
}

export default App;
