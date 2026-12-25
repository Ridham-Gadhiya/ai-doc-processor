import {
  buildAuthHeaders,
  buildLLMOverrideHeaders,
  parseApiErrorPayload,
  type AuthCredentials,
} from './client';
import type {
  DocumentAnalyzeRequest,
  LLMOverrideConfig,
  StreamDoneEvent,
  StreamErrorEvent,
  StreamFailoverEvent,
  StreamMetaEvent,
  StreamTokenEvent,
} from '../types/api';

export interface SseStreamHandlers {
  onMeta?: (event: StreamMetaEvent) => void;
  onFailover?: (event: StreamFailoverEvent) => void;
  onToken?: (event: StreamTokenEvent) => void;
  onDone?: (event: StreamDoneEvent) => void;
  onErrorEvent?: (event: StreamErrorEvent) => void;
}

export interface ParsedSseFrame {
  event: string;
  data: string;
}

/**
 * Stateful incremental SSE frame parser handling arbitrary chunk boundaries,
 * split CRLF (\r / \n) boundaries, multi-line data fields, and comment lines.
 */
export class SseFrameBuffer {
  private buffer = '';
  private pendingCR = false;

  push(chunk: string): ParsedSseFrame[] {
    let text = chunk;
    if (this.pendingCR) {
      text = text.startsWith('\n') ? `\n${text.slice(1)}` : `\n${text}`;
      this.pendingCR = false;
    }
    if (text.endsWith('\r')) {
      this.pendingCR = true;
      text = text.slice(0, -1);
    }
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    this.buffer += normalized;
    return this.drainFrames(false);
  }

  flush(): ParsedSseFrame[] {
    if (this.pendingCR) {
      this.buffer += '\n';
      this.pendingCR = false;
    }
    return this.drainFrames(true);
  }

  private drainFrames(isEof: boolean): ParsedSseFrame[] {
    const frames: ParsedSseFrame[] = [];

    while (true) {
      const boundary = this.buffer.indexOf('\n\n');
      if (boundary === -1) {
        if (isEof && this.buffer.trim().length > 0) {
          const parsed = this.parseSingleFrame(this.buffer);
          this.buffer = '';
          if (parsed) {
            frames.push(parsed);
          }
        }
        break;
      }

      const rawFrame = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      if (rawFrame.trim().length > 0) {
        const parsed = this.parseSingleFrame(rawFrame);
        if (parsed) {
          frames.push(parsed);
        }
      }
    }

    return frames;
  }

  private parseSingleFrame(rawFrame: string): ParsedSseFrame | null {
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of rawFrame.split('\n')) {
      if (!line || line.startsWith(':')) {
        continue;
      }
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim() || 'message';
      } else if (line.startsWith('data:')) {
        const rawValue = line.slice('data:'.length);
        dataLines.push(rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue);
      }
    }

    if (dataLines.length === 0) {
      return null;
    }

    return {
      event: eventName,
      data: dataLines.join('\n'),
    };
  }
}

function dispatchParsedFrame(
  frame: ParsedSseFrame,
  handlers: SseStreamHandlers,
  state: { sawTerminal: boolean },
): void {
  let payload: unknown;
  try {
    payload = JSON.parse(frame.data);
  } catch {
    if (frame.event === 'error') {
      state.sawTerminal = true;
      handlers.onErrorEvent?.({
        code: 'stream_error',
        message: frame.data.trim() || 'Upstream streaming error.',
        details: null,
        request_id: null,
      });
    }
    return;
  }

  if (frame.event === 'meta') {
    handlers.onMeta?.(payload as StreamMetaEvent);
  } else if (frame.event === 'failover') {
    handlers.onFailover?.(payload as StreamFailoverEvent);
  } else if (frame.event === 'token') {
    handlers.onToken?.(payload as StreamTokenEvent);
  } else if (frame.event === 'done') {
    state.sawTerminal = true;
    handlers.onDone?.(payload as StreamDoneEvent);
  } else if (frame.event === 'error') {
    state.sawTerminal = true;
    handlers.onErrorEvent?.(payload as StreamErrorEvent);
  }
}

export async function streamDocumentAnalysis(
  credentials: AuthCredentials,
  documentId: string,
  payload: DocumentAnalyzeRequest,
  handlers: SseStreamHandlers,
  signal: AbortSignal,
  llmOverride?: LLMOverrideConfig | null,
): Promise<void> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  });
  const authHeaders = buildAuthHeaders(credentials);
  for (const [k, v] of Object.entries(authHeaders)) {
    headers.set(k, v);
  }
  const llmHeaders = buildLLMOverrideHeaders(llmOverride);
  for (const [k, v] of Object.entries(llmHeaders)) {
    headers.set(k, v);
  }

  const response = await fetch(`/api/v1/documents/${encodeURIComponent(documentId)}/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const headerReqId = response.headers.get('X-Request-ID');
    const rawBody = await response.text().catch(() => '');
    throw parseApiErrorPayload(response.status, rawBody, headerReqId);
  }

  if (!response.body) {
    throw new Error('Streaming response body is unavailable in this browser.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  const frameBuffer = new SseFrameBuffer();
  const state = { sawTerminal: false };

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (signal.aborted) {
        throw new DOMException('Stream aborted', 'AbortError');
      }
      const { value, done } = await reader.read();
      if (signal.aborted) {
        throw new DOMException('Stream aborted', 'AbortError');
      }
      if (done) {
        break;
      }
      if (value) {
        const chunkText = decoder.decode(value, { stream: true });
        for (const frame of frameBuffer.push(chunkText)) {
          dispatchParsedFrame(frame, handlers, state);
        }
      }
    }

    if (signal.aborted) {
      throw new DOMException('Stream aborted', 'AbortError');
    }

    const trailingText = decoder.decode();
    if (trailingText) {
      for (const frame of frameBuffer.push(trailingText)) {
        dispatchParsedFrame(frame, handlers, state);
      }
    }
    for (const frame of frameBuffer.flush()) {
      dispatchParsedFrame(frame, handlers, state);
    }

    if (!state.sawTerminal) {
      throw new Error('SSE stream ended unexpectedly before completion.');
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
}
