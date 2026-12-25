import type { DocumentUploadMetadata } from '../types/api';

export interface SampleDocumentPreset {
  id: string;
  filename: string;
  title: string;
  subtitle: string;
  extension: string;
  wordCountEstimate: number;
  metadata: DocumentUploadMetadata;
  buildFile: () => File;
}

const SYSTEM_ARCH_LINES = [
  'Folio Distributed Ingest & Vector Pipeline - System Architecture',
  '1. Ingest Gateway: FastAPI async multipart upload enforces extension (.txt, .md, .pdf)',
  '   MIME sniffing, 5 MiB ceiling, and SHA-256 deduplication before persistence.',
  '2. Isolated PDF Worker: ProcessPoolExecutor sandbox executes pypdfium2 extraction',
  '   with strict 45-second timeout and 50-page cap to isolate native memory overhead.',
  '3. Deterministic Sliding-Window Chunking: stride = chunk_size - chunk_overlap',
  '   preserves semantic continuity across context boundaries for high-recall grounding.',
  '4. Streaming Inference Layer: Provider-agnostic SSE client routes per-request API keys',
  '   through smart rate-limit cooldown tracking and sub-second token pulse telemetry.',
];

const Q4_BOARD_MEMO_MD = `# Q4 Executive Board Memorandum — Platform Telemetry

**Prepared for:** Architecture & Product Steering Committee  
**Period:** Q4 Operational Review  
**Classification:** Internal Governance

## Executive Summary
Document indexing throughput rose 3.4x across Q4 while tail upload latency dropped below 42ms P95.
Zero workspace keys were leaked or logged to disk following the migration to per-request dynamic LLM routing.

## Key Architectural Milestones
1. **Strict Scope Enforcement:** Keys are validated on every request via \`X-Workspace-Key\` with granular \`documents:read\`, \`documents:write\`, \`ai:stream\`, and \`jobs:read\` boundaries.
2. **Free-Tier Failover Resilience:** Smart cooldown queues automatically step past HTTP 429 rate limits across verified zero-cost model tiers in under 250ms.
3. **Deterministic Chunk Traceability:** Every streamed answer cites exact overlapping chunk windows, enabling instant human verification against source text.

## Next Quarter Priorities
- Complete obsidian monochrome studio rollout for high-focus technical review sessions.
- Expand live token telemetry metrics across background indexing pipelines.
`;

const API_TELEMETRY_BRIEF_TXT = `API TELEMETRY & STREAMING SLA BRIEF

1. Health Heartbeat Contract
Endpoint GET /health reports real-time service readiness, version, and environment status.
Round-trip client latency is sampled periodically and surfaced in the monochrome telemetry pill.

2. Chunking & Context Window Budget
Default chunk size is 380 characters with a 60-character overlap (effective stride: 320 chars).
Strict schema validation rejects overlaps exceeding half the configured chunk window.

3. SSE Stream Lifecycle
POST /api/v1/documents/{id}/analyze-stream emits metadata, chunk delta tokens, and terminal done/error events.
AbortController cancellation immediately halts client consumption and preserves partial transcript state.
`;

function buildMinimalPdfFile(filename: string, lines: readonly string[]): File {
  const escaped = lines.map((line) =>
    line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'),
  );
  const textOps = escaped
    .map((line, idx) => (idx === 0 ? `(${line}) Tj` : `0 -18 Td (${line}) Tj`))
    .join('\n');
  const streamContent = `BT\n/F1 11 Tf\n54 740 Td\n${textOps}\nET`;
  const encoder = new TextEncoder();
  const streamLength = encoder.encode(streamContent).length;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(body).length);
    body += obj;
  }
  const xrefStart = encoder.encode(body).length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  const pdfBytes = encoder.encode(body + xref + trailer);
  return new File([pdfBytes], filename, { type: 'application/pdf' });
}

export const SAMPLE_DOCUMENTS: readonly SampleDocumentPreset[] = [
  {
    id: 'system-architecture',
    filename: 'System_Architecture.pdf',
    title: 'System_Architecture.pdf',
    subtitle: 'Sandbox PDF parsing, sliding-window chunking, and SSE inference topology',
    extension: 'PDF',
    wordCountEstimate: 94,
    metadata: {
      source: {
        title: 'System Architecture Specification',
        author: 'Platform Systems',
        tags: ['architecture', 'pdf-worker', 'sse'],
        classification: 'internal',
      },
      analysis: {
        task: 'summarize',
        language: 'en',
        max_output_tokens: 512,
        temperature: 0.2,
        chunking: { chunk_size: 360, chunk_overlap: 60 },
        custom_instructions: 'Summarize core system boundaries and security invariants cleanly.',
      },
    },
    buildFile: () => buildMinimalPdfFile('System_Architecture.pdf', SYSTEM_ARCH_LINES),
  },
  {
    id: 'q4-board-memo',
    filename: 'Q4_Board_Memo.md',
    title: 'Q4_Board_Memo.md',
    subtitle: 'Operational telemetry, zero-storage auth keys, and latency targets',
    extension: 'MD',
    wordCountEstimate: 142,
    metadata: {
      source: {
        title: 'Q4 Board Memorandum',
        author: 'Engineering Leadership',
        tags: ['telemetry', 'governance', 'q4'],
        classification: 'internal',
      },
      analysis: {
        task: 'extract_entities',
        language: 'en',
        max_output_tokens: 512,
        temperature: 0.15,
        chunking: { chunk_size: 340, chunk_overlap: 50 },
        custom_instructions: 'Extract concrete milestones, throughput numbers, and security controls.',
      },
    },
    buildFile: () =>
      new File([Q4_BOARD_MEMO_MD], 'Q4_Board_Memo.md', {
        type: 'text/markdown',
      }),
  },
  {
    id: 'api-telemetry-brief',
    filename: 'API_Telemetry_Brief.txt',
    title: 'API_Telemetry_Brief.txt',
    subtitle: 'Heartbeat SLA, chunk stride formula, and SSE abort contract',
    extension: 'TXT',
    wordCountEstimate: 96,
    metadata: {
      source: {
        title: 'API Telemetry & SLA Brief',
        author: 'Runtime Observability',
        tags: ['sla', 'streaming', 'heartbeat'],
        classification: 'public',
      },
      analysis: {
        task: 'qa',
        language: 'en',
        max_output_tokens: 384,
        temperature: 0.2,
        chunking: { chunk_size: 320, chunk_overlap: 60 },
        custom_instructions: null,
      },
    },
    buildFile: () =>
      new File([API_TELEMETRY_BRIEF_TXT], 'API_Telemetry_Brief.txt', {
        type: 'text/plain',
      }),
  },
];
