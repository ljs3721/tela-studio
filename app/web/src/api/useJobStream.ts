import { useEffect, useState } from 'react';
import type { JobLogEntry, JobPreview, JobProgress, JobRecord } from './client';

export interface StreamState {
  logs: JobLogEntry[];
  progress?: JobProgress;
  preview?: JobPreview;
  connected: boolean;
}

export function useJobStream(jobId: string | undefined, onJobUpdate: (job: JobRecord) => void): StreamState {
  const [state, setState] = useState<StreamState>({ logs: [], connected: true });

  useEffect(() => {
    if (!jobId) {
      setState({ logs: [], connected: true });
      return;
    }

    setState({ logs: [], connected: true });
    const source = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/stream`);

    source.addEventListener('snapshot', ev => {
      const payload = JSON.parse((ev as MessageEvent).data) as {
        job: JobRecord;
        logs: JobLogEntry[];
        preview?: JobPreview;
      };
      onJobUpdate(payload.job);
      setState({
        logs: payload.logs ?? [],
        progress: { progress: payload.job.progress, stage: payload.job.stage },
        preview: payload.preview,
        connected: true,
      });
    });

    source.addEventListener('log', ev => {
      const entry = JSON.parse((ev as MessageEvent).data) as JobLogEntry;
      setState(prev => ({ ...prev, logs: [...prev.logs.slice(-1499), entry], connected: true }));
    });

    source.addEventListener('progress', ev => {
      const progress = JSON.parse((ev as MessageEvent).data) as JobProgress;
      setState(prev => ({ ...prev, progress, connected: true }));
    });

    source.addEventListener('preview', ev => {
      const preview = JSON.parse((ev as MessageEvent).data) as JobPreview;
      setState(prev => ({ ...prev, preview, connected: true }));
    });

    source.addEventListener('status', ev => {
      const job = JSON.parse((ev as MessageEvent).data) as JobRecord;
      onJobUpdate(job);
    });

    source.addEventListener('done', ev => {
      const job = JSON.parse((ev as MessageEvent).data) as JobRecord;
      onJobUpdate(job);
      setState(prev => ({ ...prev, progress: { progress: 100, stage: '已完成' } }));
    });

    source.addEventListener('error', ev => {
      if ((ev as MessageEvent).data) {
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as { job?: JobRecord };
          if (payload.job) onJobUpdate(payload.job);
        } catch {
          // ignore
        }
      } else {
        setState(prev => ({ ...prev, connected: false }));
      }
    });

    return () => {
      source.close();
    };
  }, [jobId, onJobUpdate]);

  return state;
}
