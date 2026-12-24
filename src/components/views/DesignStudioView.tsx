import { useState } from 'react';
import { apiRequest } from '../../api';
import type { CartState, WidgetSettings } from '../../types';
import { ChatWidget } from '../ChatWidget';

interface DesignStudioViewProps {
  settings: WidgetSettings;
  botId?: string;
  sessionId: string;
  onChange: (next: WidgetSettings) => void;
  onCartChange: (cart: CartState) => void;
  onRefresh: () => Promise<void>;
}

const PRESETS = [
  { name: 'Nexora Purple', primaryColor: '#7F54B3', secondaryColor: '#674399', themeMode: 'light' as const, headerStyle: 'solid' as const },
  { name: 'Royal Gradient', primaryColor: '#7F54B3', secondaryColor: '#9656D6', themeMode: 'light' as const, headerStyle: 'gradient' as const },
  { name: 'Midnight Dark', primaryColor: '#9656D6', secondaryColor: '#674399', themeMode: 'dark' as const, headerStyle: 'solid' as const },
  { name: 'Minimal White', primaryColor: '#24212B', secondaryColor: '#7F54B3', themeMode: 'light' as const, headerStyle: 'minimal' as const },
];

export function DesignStudioView({
  settings,
  botId,
  sessionId,
  onChange,
  onCartChange,
  onRefresh,
}: DesignStudioViewProps) {
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const handleSave = async () => {
    setSaving(true);
    setMsg('');
    try {
      const saved = await apiRequest<WidgetSettings>('/widget-settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      onChange(saved);
      setMsg('Widget design saved and applied to live launcher.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to save widget settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Widget Design Studio</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Customize colors, theme, layout, welcome prompts, voice controls, and sanitized custom CSS with live preview.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] disabled:opacity-50 whitespace-nowrap"
        >
          {saving ? 'Saving...' : 'Save Design'}
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-12">
        <div className="xl:col-span-7 space-y-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <div>
            <div className="text-[12px] font-medium text-[var(--nx-muted)] mb-2">Theme Presets</div>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...settings,
                      primaryColor: preset.primaryColor,
                      secondaryColor: preset.secondaryColor,
                      themeMode: preset.themeMode,
                      headerStyle: preset.headerStyle,
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--nx-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
                >
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: preset.primaryColor }} />
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Brand Name</span>
              <input
                value={settings.brandName}
                onChange={(e) => onChange({ ...settings, brandName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Primary Color</span>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  value={settings.primaryColor}
                  onChange={(e) => onChange({ ...settings, primaryColor: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded border border-[var(--nx-border)] bg-transparent"
                />
                <input
                  value={settings.primaryColor}
                  onChange={(e) => onChange({ ...settings, primaryColor: e.target.value })}
                  className="flex-1 rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 font-mono text-[13px] text-[var(--nx-text)]"
                />
              </div>
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Header Style</span>
              <select
                value={settings.headerStyle}
                onChange={(e) => onChange({ ...settings, headerStyle: e.target.value as WidgetSettings['headerStyle'] })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
              >
                <option value="solid">Solid</option>
                <option value="gradient">Gradient</option>
                <option value="minimal">Minimal</option>
              </select>
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Widget Theme</span>
              <select
                value={settings.themeMode}
                onChange={(e) => onChange({ ...settings, themeMode: e.target.value as WidgetSettings['themeMode'] })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Corner Radius</span>
              <select
                value={settings.borderRadius}
                onChange={(e) => onChange({ ...settings, borderRadius: e.target.value as WidgetSettings['borderRadius'] })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
              >
                <option value="sharp">Sharp</option>
                <option value="rounded">Rounded</option>
                <option value="soft">Soft</option>
              </select>
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Launcher Position</span>
              <select
                value={settings.launcherPosition}
                onChange={(e) => onChange({ ...settings, launcherPosition: e.target.value as WidgetSettings['launcherPosition'] })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
              >
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
              </select>
            </label>
          </div>

          <label className="block text-[12px]">
            <span className="font-medium text-[var(--nx-muted)]">Welcome Headline</span>
            <input
              value={settings.welcomeTitle}
              onChange={(e) => onChange({ ...settings, welcomeTitle: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
          </label>
          <label className="block text-[12px]">
            <span className="font-medium text-[var(--nx-muted)]">Welcome Subtitle</span>
            <input
              value={settings.welcomeSubtitle}
              onChange={(e) => onChange({ ...settings, welcomeSubtitle: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
          </label>

          <div className="flex flex-wrap gap-6 text-[13px]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enableVoiceInput}
                onChange={(e) => onChange({ ...settings, enableVoiceInput: e.target.checked })}
                className="accent-[#7F54B3]"
              />
              Voice input
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enableTTS}
                onChange={(e) => onChange({ ...settings, enableTTS: e.target.checked })}
                className="accent-[#7F54B3]"
              />
              Text-to-speech button
            </label>
          </div>

          <label className="block text-[12px]">
            <span className="font-medium text-[var(--nx-muted)]">Custom CSS (sanitized inside Shadow DOM)</span>
            <textarea
              rows={3}
              value={settings.customCss}
              onChange={(e) => onChange({ ...settings, customCss: e.target.value })}
              placeholder=".nexora-bubble { letter-spacing: 0.01em; }"
              className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 font-mono text-[12px] text-[var(--nx-text)]"
            />
          </label>
        </div>

        <div className="xl:col-span-5 flex flex-col items-center justify-center rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] p-6">
          <div className="mb-3 text-[12px] font-medium text-[var(--nx-muted)]">Interactive Live Preview</div>
          <ChatWidget
            settings={settings}
            botId={botId}
            sessionId={sessionId}
            open={true}
            inlinePreview={true}
            onToggleOpen={() => {}}
            onCartChange={onCartChange}
            onConversationUpdated={onRefresh}
          />
        </div>
      </div>
    </div>
  );
}
