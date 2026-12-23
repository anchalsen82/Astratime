import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Trash2, Upload, X } from 'lucide-react';
import {
  formatDateRangeLabel,
  getDefaultEmojiForEvent,
  getEventBadgeTextClasses,
  parseAcademicCalendarFile,
  type AcademicEventType,
  type ParsedAcademicEventDraft,
  type SavedAcademicCalendar,
} from '../lib/academicCalendar';

interface AcademicCalendarUploadProps {
  academicCalendars: SavedAcademicCalendar[];
  onSaveCalendar: (calendar: SavedAcademicCalendar) => void;
  onDeleteCalendar: (calendarId: string) => void;
  onNotify?: (message: string) => void;
}

export const AcademicCalendarUpload: React.FC<AcademicCalendarUploadProps> = ({
  academicCalendars,
  onSaveCalendar,
  onDeleteCalendar,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftYear, setDraftYear] = useState('');
  const [draftFileName, setDraftFileName] = useState('');
  const [draftEvents, setDraftEvents] = useState<ParsedAcademicEventDraft[]>([]);

  const closePreview = () => {
    setPreviewOpen(false);
    setDraftEvents([]);
    setDraftTitle('');
    setDraftYear('');
    setDraftFileName('');
  };

  useEffect(() => {
    if (!previewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePreview();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setIsParsing(true);
    try {
      const result = await parseAcademicCalendarFile(file);
      if (result.events.length === 0) {
        setError('No holidays, exams, or academic events were detected in that file. Try a clearer image or PDF.');
        return;
      }

      const baseId = `evt-${Date.now().toString(36)}`;
      setDraftTitle(result.calendarTitle);
      setDraftYear(result.academicYear);
      setDraftFileName(file.name);
      setDraftEvents(
        result.events.map((ev, idx) => ({
          id: `${baseId}-${idx}`,
          selected: true,
          date: ev.date,
          endDate: ev.endDate,
          name: ev.name,
          emoji: ev.emoji || getDefaultEmojiForEvent(ev.type, ev.name),
          type: ev.type,
          replacesClasses: ev.replacesClasses,
          disableNotifications: ev.disableNotifications,
          notes: ev.notes,
        }))
      );
      setPreviewOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze the uploaded calendar.');
    } finally {
      setIsParsing(false);
    }
  };

  const updateDraftEvent = (id: string, patch: Partial<ParsedAcademicEventDraft>) => {
    setDraftEvents((prev) => prev.map((ev) => (ev.id === id ? { ...ev, ...patch } : ev)));
  };

  const removeDraftEvent = (id: string) => {
    setDraftEvents((prev) => prev.filter((ev) => ev.id !== id));
  };

  const selectedCount = draftEvents.filter((ev) => ev.selected && ev.name.trim()).length;

  const handleConfirmSave = () => {
    const calendarId = `cal-${Date.now().toString(36)}`;
    const confirmedEvents = draftEvents
      .filter((ev) => ev.selected && ev.name.trim())
      .map((ev, idx) => ({
        id: `${calendarId}-${idx}`,
        date: ev.date,
        ...(ev.endDate ? { endDate: ev.endDate } : {}),
        name: ev.name.trim(),
        emoji: ev.emoji.trim() || getDefaultEmojiForEvent(ev.type, ev.name),
        type: ev.type,
        replacesClasses: false,
        disableNotifications: false,
        ...(ev.notes ? { notes: ev.notes } : {}),
        calendarId,
      }));

    if (confirmedEvents.length === 0) return;

    const title = draftTitle.trim() || draftFileName.replace(/\.[^.]+$/, '') || 'Academic Calendar';
    onSaveCalendar({
      id: calendarId,
      title,
      academicYear: draftYear.trim(),
      fileName: draftFileName,
      uploadedAt: new Date().toISOString(),
      events: confirmedEvents,
    });
    closePreview();
    onNotify?.(`Saved ${confirmedEvents.length} calendar events offline`);
  };

  return (
    <div className="mt-6 pt-6 border-t border-[#eef0f6] dark:border-[#232745] space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
            Academic calendar sync
          </h3>
          <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
            Upload a college academic calendar image or PDF to show holidays, exams, and events as informational reminders inside the Daily Summary. Weekday classes and notifications stay active.
          </p>
        </div>

        <div className="shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
            aria-label="Upload academic calendar image or PDF"
          />
          <button
            type="button"
            disabled={isParsing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-[#f8f9fd] dark:bg-[#1f2340] px-4 py-2.5 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#eef0f8] dark:hover:bg-[#272c4d] disabled:opacity-60 transition-colors min-h-[42px] whitespace-nowrap"
          >
            {isParsing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Scanning calendar…</span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" />
                <span>Upload image / PDF</span>
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-[#ffc9c9] dark:border-[#6e2a2e] bg-[#fff5f5] dark:bg-[#3a1a1d] px-3 py-2 text-xs text-[#c92a2a] dark:text-[#ff8787]">
          {error}
        </p>
      )}

      {academicCalendars.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {academicCalendars.map((cal) => (
            <div
              key={cal.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-[#eef0f6] dark:border-[#232745] bg-[#f8f9fd] dark:bg-[#131629] px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-medium text-[#131629] dark:text-[#eef0fa] truncate">
                  {cal.title}
                  {cal.academicYear ? ` (${cal.academicYear})` : ''}
                </p>
                <p className="text-[11px] text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
                  {cal.events.length} {cal.events.length === 1 ? 'event' : 'events'} saved offline
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onDeleteCalendar(cal.id);
                  onNotify?.(`Removed "${cal.title}"`);
                }}
                aria-label={`Remove ${cal.title}`}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#c92a2a] dark:hover:text-[#ff8787] hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="calendar-preview-title"
          onClick={closePreview}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] shadow-xl pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-4 border-b border-[#eef0f6] dark:border-[#232745]">
              <div className="min-w-0">
                <h2
                  id="calendar-preview-title"
                  className="text-lg font-bold text-[#131629] dark:text-[#eef0fa]"
                >
                  Confirm recognized calendar events
                </h2>
                <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                  Review and adjust events before saving them offline as informational reminders.
                </p>
              </div>
              <button
                type="button"
                onClick={closePreview}
                aria-label="Close preview"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#585e7a] dark:text-[#9ba1bf] hover:bg-[#f5f6fa] dark:hover:bg-[#232745] shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="cal-preview-name"
                    className="block text-[11px] font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                  >
                    Calendar title
                  </label>
                  <input
                    id="cal-preview-name"
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="e.g. Even Semester Academic Calendar"
                    className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cal-preview-year"
                    className="block text-[11px] font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                  >
                    Academic year / term
                  </label>
                  <input
                    id="cal-preview-year"
                    type="text"
                    value={draftYear}
                    onChange={(e) => setDraftYear(e.target.value)}
                    placeholder="e.g. 2026–2027"
                    className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                  />
                </div>
              </div>

              <div className="divide-y divide-[#eef0f6] dark:divide-[#232745] rounded-xl border border-[#e4e7f0] dark:border-[#262a47]">
                {draftEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className={`p-3 space-y-2.5 ${ev.selected ? '' : 'opacity-55'}`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={ev.selected}
                        onChange={(e) => updateDraftEvent(ev.id, { selected: e.target.checked })}
                        aria-label={`Include ${ev.name}`}
                        className="mt-2 h-4 w-4 rounded border-[#cfd4e6] accent-[#2f5ee0] shrink-0"
                      />
                      <input
                        type="text"
                        value={ev.emoji}
                        onChange={(e) => updateDraftEvent(ev.id, { emoji: e.target.value })}
                        aria-label="Event emoji"
                        className="w-10 rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-1.5 py-1.5 text-center text-sm focus:outline-none focus:border-[#2f5ee0] shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <input
                          type="text"
                          value={ev.name}
                          onChange={(e) => updateDraftEvent(ev.id, { name: e.target.value })}
                          aria-label="Event name"
                          className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2.5 py-1.5 text-sm font-medium text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                        />
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#585e7a] dark:text-[#9ba1bf]">
                          <span className="font-mono tabular-nums">
                            {formatDateRangeLabel(ev.date, ev.endDate)}
                          </span>
                          <span className={`inline-flex items-center gap-1 font-medium ${getEventBadgeTextClasses(ev.type)}`}>
                            <span>{ev.emoji}</span>
                            <span>{ev.name || 'Preview'}</span>
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDraftEvent(ev.id)}
                        aria-label={`Remove ${ev.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#c92a2a] dark:hover:text-[#ff8787] shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="pl-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#434863] dark:text-[#c7cbe0]">
                      <select
                        value={ev.type}
                        onChange={(e) => {
                          const nextType = e.target.value as AcademicEventType;
                          updateDraftEvent(ev.id, { type: nextType });
                        }}
                        aria-label="Event type"
                        className="rounded-md border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2 py-1 text-xs focus:outline-none focus:border-[#2f5ee0]"
                      >
                        <option value="holiday">Holiday</option>
                        <option value="exam">Exam</option>
                        <option value="event">University event</option>
                        <option value="other">Activity</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-4 border-t border-[#eef0f6] dark:border-[#232745]">
              <span className="text-xs text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
                {selectedCount} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closePreview}
                  className="rounded-lg border border-[#d6dae8] dark:border-[#313659] px-4 py-2 text-sm font-medium text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] min-h-[42px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={handleConfirmSave}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f5ee0] px-4 py-2 text-sm font-medium text-white hover:bg-[#244ec4] disabled:opacity-45 disabled:cursor-not-allowed transition-colors min-h-[42px]"
                >
                  <Check className="h-4 w-4" />
                  <span>Confirm &amp; save offline</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
