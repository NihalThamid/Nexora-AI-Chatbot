import { Download, Plus } from 'lucide-react';
import { useState } from 'react';
import { apiRequest } from '../../api';
import type { BookingRecord, LeadRecord } from '../../types';

interface LeadsBookingViewProps {
  mode: 'leads' | 'booking';
  leads: LeadRecord[];
  bookings: BookingRecord[];
  onRefresh: () => Promise<void>;
}

export function LeadsBookingView({ mode, leads, bookings, onRefresh }: LeadsBookingViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [leadDraft, setLeadDraft] = useState({
    name: '',
    email: '',
    company: '',
    serviceInterest: 'WooCommerce Store Build',
    budgetRange: '$1,000 – $2,500',
    notes: '',
  });
  const [bkDraft, setBkDraft] = useState({
    customerName: '',
    customerEmail: '',
    serviceName: 'Nexora AI Onboarding & RAG Setup',
    requestedDate: '2026-12-30',
    requestedTime: '14:00',
    notes: '',
  });

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiRequest('/leads', { method: 'POST', body: JSON.stringify({ ...leadDraft, consentGranted: true }) });
      setLeadDraft({ ...leadDraft, name: '', email: '', company: '', notes: '' });
      setShowForm(false);
      await onRefresh();
      setFeedback('Lead captured with consent recorded.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save lead.');
    }
  };

  const handleLeadStatus = async (id: string, status: LeadRecord['status']) => {
    await apiRequest(`/leads/${id}`, { method: 'PUT', body: JSON.stringify({ status }) });
    await onRefresh();
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiRequest('/bookings', { method: 'POST', body: JSON.stringify(bkDraft) });
      setBkDraft({ ...bkDraft, customerName: '', customerEmail: '', notes: '' });
      setShowForm(false);
      await onRefresh();
      setFeedback('Booking request created (remains "requested" until confirmed by connected calendar provider).');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to create booking.');
    }
  };

  const handleBookingStatus = async (id: string, status: BookingRecord['status']) => {
    await apiRequest(`/bookings/${id}`, { method: 'PUT', body: JSON.stringify({ status }) });
    await onRefresh();
  };

  if (mode === 'booking') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Booking Assistant</h1>
            <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
              Appointment requests stay marked as <span className="font-medium text-[var(--nx-text)]">requested</span> until confirmed by a connected calendar provider.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Request
          </button>
        </div>

        {feedback && (
          <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
            {feedback}
          </div>
        )}

        {showForm && (
          <form onSubmit={handleCreateBooking} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <input required placeholder="Customer name" value={bkDraft.customerName} onChange={(e) => setBkDraft({ ...bkDraft, customerName: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
              <input required type="email" placeholder="Email" value={bkDraft.customerEmail} onChange={(e) => setBkDraft({ ...bkDraft, customerEmail: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
              <input required placeholder="Service" value={bkDraft.serviceName} onChange={(e) => setBkDraft({ ...bkDraft, serviceName: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
              <input required type="date" value={bkDraft.requestedDate} onChange={(e) => setBkDraft({ ...bkDraft, requestedDate: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
              <input required type="time" value={bkDraft.requestedTime} onChange={(e) => setBkDraft({ ...bkDraft, requestedTime: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
              <input placeholder="Notes" value={bkDraft.notes} onChange={(e) => setBkDraft({ ...bkDraft, notes: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
            </div>
            <button type="submit" className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white">Submit Request</button>
          </form>
        )}

        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--nx-border)] text-[12px] font-medium text-[var(--nx-muted)]">
              <tr>
                <th className="px-5 py-3">Visitor</th>
                <th className="px-5 py-3">Service</th>
                <th className="px-5 py-3">Requested Slot</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {bookings.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-[var(--nx-muted)]">No booking requests yet.</td>
                </tr>
              ) : (
                bookings.map((bk) => (
                  <tr key={bk.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-[var(--nx-text)]">{bk.customerName}</div>
                      <div className="text-[12px] text-[var(--nx-muted)]">{bk.customerEmail}</div>
                    </td>
                    <td className="px-5 py-3.5 text-[var(--nx-text)]">{bk.serviceName}</td>
                    <td className="px-5 py-3.5 tabular-nums text-[var(--nx-text)]">
                      {bk.requestedDate} · {bk.requestedTime} ({bk.timezone})
                    </td>
                    <td className="px-5 py-3.5 capitalize text-[var(--nx-text)]">{bk.status}</td>
                    <td className="px-5 py-3.5 text-right">
                      <select
                        value={bk.status}
                        onChange={(e) => handleBookingStatus(bk.id, e.target.value as BookingRecord['status'])}
                        className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2 py-1 text-[12px] text-[var(--nx-text)]"
                      >
                        <option value="requested">Requested</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="rescheduled">Rescheduled</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Leads & CRM</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Consent-aware lead capture, automatic duplicate detection, scoring, and formula-safe CSV export.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/api/leads/export"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)] whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </a>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#674399] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Lead
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
          {feedback}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreateLead} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <input required placeholder="Full name" value={leadDraft.name} onChange={(e) => setLeadDraft({ ...leadDraft, name: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
            <input required type="email" placeholder="Work email" value={leadDraft.email} onChange={(e) => setLeadDraft({ ...leadDraft, email: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
            <input placeholder="Company" value={leadDraft.company} onChange={(e) => setLeadDraft({ ...leadDraft, company: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
            <input required placeholder="Service interest" value={leadDraft.serviceInterest} onChange={(e) => setLeadDraft({ ...leadDraft, serviceInterest: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
            <input placeholder="Budget range" value={leadDraft.budgetRange} onChange={(e) => setLeadDraft({ ...leadDraft, budgetRange: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
            <input placeholder="Notes" value={leadDraft.notes} onChange={(e) => setLeadDraft({ ...leadDraft, notes: e.target.value })} className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
          </div>
          <button type="submit" className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white">Save Lead</button>
        </form>
      )}

      <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[var(--nx-border)] text-[12px] font-medium text-[var(--nx-muted)]">
            <tr>
              <th className="px-5 py-3">Lead</th>
              <th className="px-5 py-3">Interest & Budget</th>
              <th className="px-5 py-3 text-right">Score</th>
              <th className="px-5 py-3">Source</th>
              <th className="px-5 py-3 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--nx-border)]">
            {leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center text-[var(--nx-muted)]">No leads captured yet.</td>
              </tr>
            ) : (
              leads.map((l) => (
                <tr key={l.id} className="hover:bg-[var(--nx-surface-subtle)]/40">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[var(--nx-text)]">{l.name}</div>
                    <div className="text-[12px] text-[var(--nx-muted)]">
                      {l.email}{l.company ? ` · ${l.company}` : ''}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="text-[var(--nx-text)]">{l.serviceInterest}</div>
                    <div className="text-[12px] text-[var(--nx-muted)]">{l.budgetRange}</div>
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums font-medium text-[#7F54B3] dark:text-[#C4A8EE]">
                    {l.score}
                  </td>
                  <td className="px-5 py-3.5 text-[12px] text-[var(--nx-muted)]">{l.source}</td>
                  <td className="px-5 py-3.5 text-right">
                    <select
                      value={l.status}
                      onChange={(e) => handleLeadStatus(l.id, e.target.value as LeadRecord['status'])}
                      className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2 py-1 text-[12px] text-[var(--nx-text)]"
                    >
                      <option value="new">New</option>
                      <option value="qualified">Qualified</option>
                      <option value="contacted">Contacted</option>
                      <option value="converted">Converted</option>
                      <option value="archived">Archived</option>
                    </select>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
