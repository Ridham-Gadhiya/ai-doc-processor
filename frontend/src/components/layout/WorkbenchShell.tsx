import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import type { HealthHeartbeatSnapshot } from '../../hooks/useHealthHeartbeat';
import type { ThemeMode } from '../../hooks/useTheme';
import { HeartbeatPulse } from '../motion/HeartbeatPulse';
import { SPRING_SNAPPY, STAGGER_CONTAINER, STAGGER_ITEM } from '../motion/motionPresets';
import './WorkbenchShell.css';

export type WorkbenchSection = 'workspace' | 'chunks' | 'jobs';

export interface WorkbenchNavItem {
  id: WorkbenchSection;
  label: string;
  badge?: string | number | null;
}

export interface WorkbenchShellProps {
  health: HealthHeartbeatSnapshot;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  activeSection?: WorkbenchSection;
  onSelectSection?: (section: WorkbenchSection) => void;
  navItems?: WorkbenchNavItem[];
  onOpenTelemetry?: () => void;
  telemetryExpanded?: boolean;
  headerActions?: ReactNode;
  railContent: ReactNode | ((closeMobileRail: () => void) => ReactNode);
  children: ReactNode;
}

const DEFAULT_NAV: readonly WorkbenchNavItem[] = [
  { id: 'workspace', label: 'Studio' },
  { id: 'chunks', label: 'Corpus' },
  { id: 'jobs', label: 'Telemetry' },
];

export function WorkbenchShell({
  health,
  activeSection = 'workspace',
  onSelectSection,
  navItems = DEFAULT_NAV as WorkbenchNavItem[],
  onOpenTelemetry,
  telemetryExpanded,
  headerActions,
  railContent,
  children,
}: WorkbenchShellProps) {
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [isNarrowViewport, setIsNarrowViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 1023px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => {
      setIsNarrowViewport(mq.matches);
      if (!mq.matches) {
        setMobileRailOpen(false);
      }
    };
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    if (!mobileRailOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileRailOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileRailOpen]);

  return (
    <div className="workbench-root">
      <header className="workbench-header">
        <div className="workbench-brand">
          <button
            type="button"
            className="workbench-mobile-rail-btn"
            aria-expanded={mobileRailOpen}
            aria-controls="corpus-rail"
            onClick={() => setMobileRailOpen((prev) => !prev)}
          >
            {mobileRailOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
            <span>Corpus</span>
          </button>

          <h1 className="workbench-brand-title">Folio</h1>
          <span className="workbench-brand-slash" aria-hidden="true">/</span>
          <span className="workbench-brand-subtitle">Document Intelligence</span>
        </div>

        <nav className="workbench-nav" aria-label="Studio navigation">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-tab-${item.id}`}
                aria-current={active ? 'page' : undefined}
                className={`workbench-nav-tab${active ? ' is-active' : ''}`}
                onClick={() => onSelectSection?.(item.id)}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
                  <span
                    className="mono-tag"
                    style={{
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {item.badge}
                  </span>
                )}
                {active && (
                  <motion.span
                    layoutId="editorial-nav-underline"
                    transition={SPRING_SNAPPY}
                    aria-hidden="true"
                    className="workbench-nav-underline"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="workbench-header-controls">
          <HeartbeatPulse
            state={health.state}
            latencyMs={health.latencyMs}
            environment={health.data?.environment}
            serviceName={health.data?.service}
            compact={true}
            expanded={telemetryExpanded}
            onRefresh={onOpenTelemetry ?? health.refresh}
          />
          {headerActions}
        </div>
      </header>

      <div className="workbench-body">
        {mobileRailOpen && (
          <div
            className="workbench-rail-backdrop is-open"
            onClick={() => setMobileRailOpen(false)}
            aria-hidden="true"
          />
        )}

        <aside
          id="corpus-rail"
          aria-label="Document ingestion and corpus"
          aria-hidden={isNarrowViewport && !mobileRailOpen ? true : undefined}
          inert={isNarrowViewport && !mobileRailOpen ? true : undefined}
          className={`workbench-rail${mobileRailOpen ? ' is-open' : ''}`}
        >
          <div className="workbench-mobile-rail-header">
            <strong style={{ fontSize: '13px', fontWeight: 600 }}>Ingest &amp; Corpus</strong>
            <button
              type="button"
              onClick={() => setMobileRailOpen(false)}
              aria-label="Close corpus rail"
              style={{
                border: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-card-carbon)',
                borderRadius: 'var(--radius-sm)',
                padding: '4px',
                display: 'inline-flex',
              }}
            >
              <X size={14} />
            </button>
          </div>
          <motion.div
            variants={STAGGER_CONTAINER}
            initial="hidden"
            animate="visible"
            style={{ display: 'flex', flexDirection: 'column', gap: '16px', flex: 1, minHeight: 0 }}
          >
            {typeof railContent === 'function'
              ? railContent(() => setMobileRailOpen(false))
              : railContent}
          </motion.div>
        </aside>

        <main className="workbench-main" aria-label="Document inspector and AI studio">
          <motion.div
            key={activeSection}
            variants={STAGGER_ITEM}
            initial="hidden"
            animate="visible"
            style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}
