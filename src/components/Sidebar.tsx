import {
  BarChart3,
  BookOpen,
  Bot,
  Calendar,
  Cpu,
  CreditCard,
  Database,
  FileCode2,
  GitBranch,
  Headphones,
  LayoutDashboard,
  MessageSquare,
  Package,
  Palette,
  Plug,
  Settings,
  ShoppingBag,
  Users,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { NavSection } from '../types';

interface NavGroup {
  label: string;
  items: Array<{ id: NavSection; label: string; icon: ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'assistants', label: 'AI Assistants', icon: Bot },
      { id: 'conversations', label: 'Conversations', icon: MessageSquare },
      { id: 'knowledge', label: 'Knowledge Base', icon: Database },
    ],
  },
  {
    label: 'Commerce & Growth',
    items: [
      { id: 'sales', label: 'Sales Intelligence', icon: ShoppingBag },
      { id: 'products', label: 'Products', icon: Package },
      { id: 'leads', label: 'Leads & CRM', icon: Users },
      { id: 'booking', label: 'Booking', icon: Calendar },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'automation', label: 'Automation', icon: GitBranch },
      { id: 'live_agents', label: 'Live Agents', icon: Headphones },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'design_studio', label: 'Design Studio', icon: Palette },
    ],
  },
  {
    label: 'Platform',
    items: [
      { id: 'integrations', label: 'Integrations', icon: Plug },
      { id: 'providers', label: 'AI Providers', icon: Cpu },
      { id: 'usage', label: 'Usage & Credits', icon: CreditCard },
      { id: 'licensing', label: 'Licensing', icon: FileCode2 },
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'docs', label: 'Documentation', icon: BookOpen },
    ],
  },
];

interface SidebarProps {
  active: NavSection;
  onSelect: (id: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  openCount: number;
  gapCount: number;
}

export function Sidebar({
  active,
  onSelect,
  mobileOpen,
  onCloseMobile,
  openCount,
  gapCount,
}: SidebarProps) {
  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={onCloseMobile}
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[248px] shrink-0 flex-col border-r border-[var(--nx-border)] bg-[var(--nx-surface)] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-3 border-b border-[var(--nx-border)] px-5">
          <img
            src="/src/assets/images/nexora_avatar_1798065914775.jpg"
            alt="Nexora emblem"
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-lg object-cover border border-[var(--nx-border)]"
          />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold tracking-tight text-[var(--nx-text)]">
              Nexora AI
            </div>
            <div className="truncate text-[11px] text-[var(--nx-muted)]">
              by Nihal Thamid
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Primary">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="mb-5 last:mb-0">
              <div className="px-3 pb-1.5 text-[11px] font-medium text-[var(--nx-muted)]">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = active === item.id;
                  const count =
                    item.id === 'conversations' && openCount > 0
                      ? openCount
                      : item.id === 'knowledge' && gapCount > 0
                      ? gapCount
                      : 0;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(item.id);
                          onCloseMobile();
                        }}
                        className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-[#F7F2FC] text-[#674399] dark:bg-[#2A2040] dark:text-[#EDE4F7]'
                            : 'text-[var(--nx-muted)] hover:bg-[#F7F2FC]/60 hover:text-[var(--nx-text)] dark:hover:bg-[#201A2E]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? 'text-[#7F54B3] dark:text-[#B996E8]' : ''
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {count > 0 && (
                          <span className="tabular-nums text-[11px] font-semibold text-[#7F54B3] dark:text-[#C4A8EE]">
                            {count}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-[var(--nx-border)] px-5 py-3.5 text-[11px] text-[var(--nx-muted)]">
          <div className="font-medium text-[var(--nx-text)]">WordPress Plugin v1.0.0</div>
          <a
            href="/api/plugin/download"
            className="mt-1 inline-block font-medium text-[#7F54B3] hover:text-[#674399] dark:text-[#C4A8EE]"
          >
            Download plugin zip
          </a>
        </div>
      </aside>
    </>
  );
}
