import { render, screen, waitFor } from '@testing-library/react';
import { MotionConfig } from 'framer-motion';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ChunkStrideVisualizer } from '../components/motion/ChunkStrideVisualizer';
import { HeartbeatPulse } from '../components/motion/HeartbeatPulse';
import { TokenSplitBar } from '../components/motion/TokenSplitBar';
import { TokenWaveform } from '../components/motion/TokenWaveform';
import { UploadProgressBar } from '../components/motion/UploadProgressBar';

describe('Stage 2 Motion Primitives & Workbench Shell', () => {
  it('renders HeartbeatPulse across ok, degraded, and unreachable states', () => {
    const { rerender } = render(
      <HeartbeatPulse state="ok" latencyMs={14} environment="development" />,
    );
    expect(screen.getByTestId('health-heartbeat')).toHaveAttribute('data-health-state', 'ok');
    expect(screen.getByText('API Healthy')).toBeInTheDocument();
    expect(screen.getByText('14ms')).toBeInTheDocument();
    expect(screen.getByText('development')).toBeInTheDocument();

    rerender(<HeartbeatPulse state="degraded" latencyMs={42} />);
    expect(screen.getByText('Degraded')).toBeInTheDocument();

    rerender(<HeartbeatPulse state="unreachable" latencyMs={null} />);
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });

  it('renders ChunkStrideVisualizer with stride and max overlap constraint math', () => {
    render(<ChunkStrideVisualizer chunkSize={1000} chunkOverlap={150} />);
    expect(screen.getByText(/stride 850 ch/i)).toBeInTheDocument();
    expect(screen.getByText(/max overlap 500/i)).toBeInTheDocument();
  });

  it('renders TokenWaveform in idle and streaming states', () => {
    const { rerender } = render(<TokenWaveform isStreaming={false} tokenCount={0} />);
    expect(screen.getByTestId('token-waveform')).toHaveAttribute('data-streaming', 'false');
    expect(screen.getByText('0 tok')).toBeInTheDocument();

    rerender(<TokenWaveform isStreaming={true} tokenCount={24} tokensPerSecond={48.5} />);
    expect(screen.getByTestId('token-waveform')).toHaveAttribute('data-streaming', 'true');
    expect(screen.getByText('24 tok')).toBeInTheDocument();
    expect(screen.getByText('48.5 tok/s')).toBeInTheDocument();
  });

  it('renders TokenSplitBar with proportional prompt and completion counts', () => {
    render(
      <TokenSplitBar
        usage={{ prompt_tokens: 300, completion_tokens: 100, total_tokens: 400 }}
      />,
    );
    expect(screen.getByText('400 total')).toBeInTheDocument();
    expect(screen.getByText(/Prompt: 300 \(75%\)/)).toBeInTheDocument();
    expect(screen.getByText(/Completion: 100 \(25%\)/)).toBeInTheDocument();
  });

  it('renders UploadProgressBar with accessible progressbar semantics', () => {
    render(<UploadProgressBar progress={64} status="uploading" label="report.pdf" />);
    const bar = screen.getByRole('progressbar', { name: 'report.pdf' });
    expect(bar).toHaveAttribute('aria-valuenow', '64');
    expect(screen.getByText('64%')).toBeInTheDocument();
  });

  it('renders WorkbenchShell landmarks and polls /health cleanly', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          service: 'AI Document Processing API',
          version: '0.1.0',
          environment: 'development',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<App />);

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: /ingestion and corpus/i })).toBeInTheDocument();
    expect(screen.getByRole('main', { name: /inspector and AI studio/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('health-heartbeat')).toHaveAttribute('data-health-state', 'ok');
    });
    expect(fetchSpy).toHaveBeenCalledWith('/health', expect.objectContaining({ method: 'GET' }));
  });

  it('respects reduced motion configuration without crashing or hiding content', () => {
    render(
      <MotionConfig reducedMotion="always">
        <HeartbeatPulse state="ok" latencyMs={8} />
        <TokenWaveform isStreaming={true} tokenCount={12} />
      </MotionConfig>,
    );
    expect(screen.getByText('API Healthy')).toBeVisible();
    expect(screen.getByText('12 tok')).toBeVisible();
  });
});
