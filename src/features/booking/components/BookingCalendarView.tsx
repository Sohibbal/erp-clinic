'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { AppModal } from '@/components/ui/AppModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AppSelect } from '@/components/ui/AppSelect';
import { AppDatePicker } from '@/components/ui/AppDatePicker';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { DraftBanner } from '@/components/ui/DraftBanner';
import { clearDraft, loadDraft, saveDraft } from '@/lib/modal-draft';
import { useRouter } from 'next/navigation';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import {
  getBookings,
  getPendingChatbotBookings,
  createBooking,
  updateBooking,
  checkInBookingToQueue,
  deleteBooking,
} from '@/actions/booking';
import { getPatients, createPatient } from '@/actions/patient';
import { getDoctors, getTherapists } from '@/actions/employee';
import { getServices } from '@/actions/service';
import { getClinicProfile } from '@/actions/clinic';
import {
  BOOKING_STATUS_META,
  buildBookingWhatsAppUrl,
  DAY_NAMES_ID,
  generateTimeSlots,
  getIndonesianDayName,
  toDateKey,
} from '@/lib/booking-utils';
import type { BookingSource, BookingStatus } from '@/generated/prisma/client';

const SOURCE_LABELS: Record<string, string> = {
  WALK_IN: 'Walk-In',
  WHATSAPP: 'WhatsApp',
  PHONE: 'Telepon',
  CHATBOT: 'Chatbot',
};

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export function BookingCalendarView({ role }: { role: 'kasir' | 'owner' }) {
  const router = useRouter();
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth()); // 0-indexed
  const [selectedDate, setSelectedDate] = useState(toDateKey(now));
  const [viewMode, setViewMode] = useState<'month' | 'day'>('month');

  const [bookings, setBookings] = useState<any[]>([]);
  const [pendingChatbot, setPendingChatbot] = useState<{
    count: number;
    items: { id: string; displayName: string; serviceName: string; bookingDate: string; startTime: string }[];
  }>({ count: 0, items: [] });
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [therapists, setTherapists] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [operatingHours, setOperatingHours] = useState<any[]>([]);
  const [clinicName, setClinicName] = useState('Sunrise Healthy Skin & Anti Aging');
  const [isLoading, setIsLoading] = useState(true);

  // Filters
  const [doctorFilter, setDoctorFilter] = useState('ALL');
  const [therapistFilter, setTherapistFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<BookingStatus | 'ALL'>('ALL');

  // Create / Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [patientType, setPatientType] = useState<'registered' | 'guest'>('registered');
  const [form, setForm] = useState({
    patientId: '',
    guestName: '',
    guestPhone: '',
    serviceId: '',
    doctorId: '',
    therapistId: '',
    bookingDate: toDateKey(now),
    startTime: '10:00',
    estimatedDuration: 60,
    source: 'WHATSAPP' as BookingSource,
    notes: '',
    feedbackNote: '',
  });

  // Status Update + Public Reply + Optional WA Modal
  const [statusModalTarget, setStatusModalTarget] = useState<{
    booking: any;
    targetStatus: BookingStatus;
  } | null>(null);
  const [statusFeedbackNote, setStatusFeedbackNote] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Check-in Guest Link / Quick Register Modal
  const [checkInTarget, setCheckInTarget] = useState<any | null>(null);
  const [checkInMode, setCheckInMode] = useState<'existing' | 'new'>('existing');
  const [linkPatientId, setLinkPatientId] = useState('');
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    label: string;
    schedule: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [guestRegForm, setGuestRegForm] = useState({
    name: '',
    phone: '',
    nik: '',
    dob: '',
    gender: 'FEMALE' as 'MALE' | 'FEMALE',
    address: '',
    allergies: '',
  });

  const monthKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;

  const loadBookings = useCallback(async () => {
    try {
      const [data, chatbotPending] = await Promise.all([
        getBookings({
          month: monthKey,
          doctorId: doctorFilter,
          therapistId: therapistFilter,
          status: statusFilter,
        }),
        getPendingChatbotBookings().catch(() => ({ count: 0, items: [] })),
      ]);
      setBookings(data);
      setPendingChatbot(chatbotPending);
      window.dispatchEvent(new Event('sunrise:booking-updated'));
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal memuat jadwal booking.'));
    }
  }, [monthKey, doctorFilter, therapistFilter, statusFilter]);

  useEffect(() => {
    async function loadMasterData() {
      setIsLoading(true);
      try {
        const [pData, dData, tData, sData, clinicData] = await Promise.all([
          getPatients(),
          getDoctors(),
          getTherapists(),
          getServices(),
          getClinicProfile(),
        ]);
        setPatients(pData);
        setDoctors(dData);
        setTherapists(tData);
        setServices(sData);
        setOperatingHours(clinicData.operatingHours || []);
        if (clinicData.name) setClinicName(clinicData.name);
      } catch (error) {
        toast.error('Gagal memuat data master booking');
      } finally {
        setIsLoading(false);
      }
    }
    loadMasterData();
  }, []);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, any[]>();
    bookings.forEach((b) => {
      const key = toDateKey(b.bookingDate);
      const list = map.get(key) || [];
      list.push(b);
      map.set(key, list);
    });
    return map;
  }, [bookings]);

  const selectedDayBookings = useMemo(() => {
    return (bookingsByDate.get(selectedDate) || []).sort((a, b) =>
      a.startTime.localeCompare(b.startTime)
    );
  }, [bookingsByDate, selectedDate]);

  const getOperatingRule = (dateStr: string) => {
    const dayName = getIndonesianDayName(dateStr);
    return operatingHours.find((h) => h.dayOfWeek.toLowerCase() === dayName.toLowerCase());
  };

  const selectedDayRule = getOperatingRule(selectedDate);
  const selectedDaySlots = useMemo(() => {
    if (selectedDayRule && !selectedDayRule.isOpen) return [];
    return generateTimeSlots(
      selectedDayRule?.openTime || '09:00',
      selectedDayRule?.closeTime || '18:00',
      30
    );
  }, [selectedDayRule]);

  // Build calendar cells for month grid (starts on Monday)
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // JS getDay: 0=Sun..6=Sat -> convert to Mon=0..Sun=6
    const leadingBlanks = (firstOfMonth.getDay() + 6) % 7;
    const cells: { dateKey: string | null; day: number | null }[] = [];

    for (let i = 0; i < leadingBlanks; i++) cells.push({ dateKey: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateKey: `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const bookingDraftKey = editingId ? `booking:edit:${editingId}` : 'booking:create';

  // Auto-save booking modal draft whenever user edits inputs while modal is open
  useEffect(() => {
    if (showModal) {
      saveDraft(bookingDraftKey, { patientType, form });
    }
  }, [showModal, bookingDraftKey, patientType, form]);

  const buildDefaultBookingForm = (dateStr = selectedDate, startTime = '10:00') => ({
    patientId: '',
    guestName: '',
    guestPhone: '',
    serviceId: services[0]?.id || '',
    doctorId: doctors[0]?.id || '',
    therapistId: '',
    bookingDate: dateStr,
    startTime,
    estimatedDuration: 60,
    source: 'WHATSAPP' as BookingSource,
    notes: '',
    feedbackNote: '',
  });

  const openCreateModal = (dateStr = selectedDate, startTime = '10:00') => {
    setEditingId(null);
    const saved = loadDraft<{ patientType: 'registered' | 'guest'; form: typeof form }>('booking:create');
    if (saved?.form) {
      setPatientType(saved.patientType || 'registered');
      setForm({
        ...saved.form,
        bookingDate: saved.form.bookingDate || dateStr,
        startTime: saved.form.startTime || startTime,
      });
      setDraftRestored(true);
    } else {
      setPatientType('registered');
      setForm(buildDefaultBookingForm(dateStr, startTime));
      setDraftRestored(false);
    }
    setShowModal(true);
  };

  const openEditModal = (booking: any) => {
    setEditingId(booking.id);
    const saved = loadDraft<{ patientType: 'registered' | 'guest'; form: typeof form }>(`booking:edit:${booking.id}`);
    if (saved?.form) {
      setPatientType(saved.patientType || (booking.patientId ? 'registered' : 'guest'));
      setForm(saved.form);
      setDraftRestored(true);
    } else {
      setPatientType(booking.patientId ? 'registered' : 'guest');
      setForm({
        patientId: booking.patientId || '',
        guestName: booking.guestName || '',
        guestPhone: booking.guestPhone || '',
        serviceId: booking.serviceId || '',
        doctorId: booking.doctorId || '',
        therapistId: booking.therapistId || '',
        bookingDate: toDateKey(booking.bookingDate),
        startTime: booking.startTime,
        estimatedDuration: booking.estimatedDuration || 60,
        source: booking.source || 'WHATSAPP',
        notes: booking.notes || '',
        feedbackNote: booking.feedbackNote || '',
      });
      setDraftRestored(false);
    }
    setShowModal(true);
  };

  const handleClearBookingDraft = () => {
    clearDraft(bookingDraftKey);
    setDraftRestored(false);
    setPatientType('registered');
    setForm(buildDefaultBookingForm(selectedDate, '10:00'));
  };

  const handleSaveBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (patientType === 'registered' && !form.patientId) {
      toast.error('Silakan pilih pasien terdaftar atau ubah ke Tamu Baru.');
      return;
    }
    if (patientType === 'guest' && !form.guestName.trim()) {
      toast.error('Nama tamu wajib diisi.');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        patientId: patientType === 'registered' ? form.patientId : undefined,
        guestName: patientType === 'guest' ? form.guestName : undefined,
        guestPhone: patientType === 'guest' ? form.guestPhone : undefined,
        serviceId: form.serviceId || undefined,
        doctorId: form.doctorId || undefined,
        therapistId: form.therapistId || undefined,
        bookingDate: form.bookingDate,
        startTime: form.startTime,
        estimatedDuration: Number(form.estimatedDuration || 60),
        source: form.source,
        notes: form.notes || undefined,
        feedbackNote: editingId ? form.feedbackNote : undefined,
      };

      if (editingId) {
        await updateBooking(editingId, payload);
        toast.success('Jadwal booking berhasil diperbarui!');
      } else {
        await createBooking(payload);
        toast.success('Booking baru berhasil ditambahkan!');
      }
      clearDraft(bookingDraftKey);
      setDraftRestored(false);
      setShowModal(false);
      setSelectedDate(form.bookingDate);
      await loadBookings();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menyimpan booking.'));
    } finally {
      setIsSaving(false);
    }
  };

  const openStatusFeedbackModal = (booking: any, targetStatus: BookingStatus) => {
    setStatusModalTarget({ booking, targetStatus });
    if (booking.feedbackNote) {
      setStatusFeedbackNote(booking.feedbackNote);
    } else if (targetStatus === 'CONFIRMED') {
      setStatusFeedbackNote('Jadwal Anda sudah kami konfirmasi. Mohon hadir 10 menit sebelum jam mulai.');
    } else if (targetStatus === 'CANCELLED') {
      setStatusFeedbackNote('Mohon maaf jadwal ini belum bisa dipenuhi. Silakan pilih waktu lain atau hubungi WA kami.');
    } else if (targetStatus === 'NO_SHOW') {
      setStatusFeedbackNote('Jadwal tercatat tidak hadir. Hubungi kami kapan saja jika ingin reschedule.');
    } else {
      setStatusFeedbackNote('');
    }
  };

  const handleConfirmStatusUpdate = async (openWhatsApp: boolean) => {
    if (!statusModalTarget) return;
    const { booking, targetStatus } = statusModalTarget;
    setIsUpdatingStatus(true);
    try {
      await updateBooking(booking.id, {
        status: targetStatus,
        feedbackNote: statusFeedbackNote.trim() || null,
      });
      toast.success(
        `Status booking diperbarui menjadi ${BOOKING_STATUS_META[targetStatus]?.label || targetStatus}.`
      );
      if (openWhatsApp) {
        const waUrl = buildBookingWhatsAppUrl({
          phone: booking.patient?.phone || booking.guestPhone,
          name: booking.patient?.name || booking.guestName || 'Kak',
          bookingCode: booking.bookingCode,
          serviceName: booking.service?.name,
          bookingDate: toDateKey(booking.bookingDate),
          startTime: booking.startTime,
          endTime: booking.endTime,
          staffName: [booking.doctor?.name, booking.therapist?.name].filter(Boolean).join(' & '),
          status: targetStatus,
          feedbackNote: statusFeedbackNote.trim() || null,
          clinicName,
        });
        if (waUrl) {
          window.open(waUrl, '_blank', 'noopener,noreferrer');
        }
      }
      setStatusModalTarget(null);
      setStatusFeedbackNote('');
      await loadBookings();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal memperbarui status booking.'));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleCheckIn = async (booking: any, overridePatientId?: string) => {
    if (!booking.patientId && !overridePatientId) {
      setCheckInTarget(booking);
      setLinkPatientId('');
      setGuestRegForm({
        name: booking.guestName || '',
        phone: booking.guestPhone || '',
        nik: '',
        dob: '',
        gender: 'FEMALE',
        address: '',
        allergies: '',
      });
      // Always refresh patient list when opening check-in modal
      try {
        const latestPatients = await getPatients();
        setPatients(latestPatients);
        setCheckInMode(latestPatients.length > 0 ? 'existing' : 'new');
      } catch {
        setCheckInMode(patients.length > 0 ? 'existing' : 'new');
      }
      return;
    }
    setIsCheckingIn(true);
    try {
      await checkInBookingToQueue(booking.id, overridePatientId);
      toast.success('Check-in berhasil! Pasien masuk antrean & tagihan pending sudah dibuat.');
      setCheckInTarget(null);
      await loadBookings();
      if (role === 'kasir') {
        router.push('/kasir/billing');
      }
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal melakukan check-in booking.'));
    } finally {
      setIsCheckingIn(false);
    }
  };

  const handleRegisterAndCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInTarget) return;
    if (
      !guestRegForm.name.trim() ||
      !guestRegForm.nik.trim() ||
      !guestRegForm.phone.trim() ||
      !guestRegForm.dob ||
      !guestRegForm.address.trim()
    ) {
      toast.error('Nama, NIK, No. HP, Tanggal Lahir, dan Alamat wajib diisi.');
      return;
    }

    setIsCheckingIn(true);
    try {
      const createdPatient = await createPatient({
        name: guestRegForm.name,
        nik: guestRegForm.nik,
        phone: guestRegForm.phone,
        dateOfBirth: guestRegForm.dob,
        gender: guestRegForm.gender,
        address: guestRegForm.address,
        allergies: guestRegForm.allergies || undefined,
      });
      setPatients((prev) => [createdPatient, ...prev]);
      await checkInBookingToQueue(checkInTarget.id, createdPatient.id);
      toast.success(`Pasien ${createdPatient.name} (${createdPatient.noRM}) terdaftar & berhasil check-in!`);
      setCheckInTarget(null);
      await loadBookings();
      if (role === 'kasir') {
        router.push('/kasir/billing');
      }
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal mendaftarkan dan check-in pasien.'));
    } finally {
      setIsCheckingIn(false);
    }
  };

  const confirmDeleteBooking = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteBooking(deleteTarget.id);
      toast.success('Jadwal booking berhasil dihapus.');
      setDeleteTarget(null);
      await loadBookings();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menghapus booking.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const t = new Date();
    setViewYear(t.getFullYear());
    setViewMonth(t.getMonth());
    setSelectedDate(toDateKey(t));
  };

  const todayKey = toDateKey(new Date());
  const monthActiveCount = bookings.filter((b) =>
    ['BOOKED', 'CONFIRMED', 'CHECKED_IN'].includes(b.status)
  ).length;
  const todayCount = (bookingsByDate.get(todayKey) || []).filter((b) =>
    ['BOOKED', 'CONFIRMED', 'CHECKED_IN'].includes(b.status)
  ).length;
  const completedCount = bookings.filter((b) => b.status === 'COMPLETED').length;

  const calendarWeekRows = Math.max(5, Math.ceil(calendarCells.length / 7));

  return (
    <div className="flex flex-col lg:h-screen lg:overflow-hidden w-full">
      {/* Continuous 64px Header matching sidebar divider */}
      <PageHeader
        icon="calendar_month"
        title="Jadwal Booking & Kalender"
        subtitle={
          role === 'owner'
            ? 'Pantau seluruh jadwal booking pasien, dokter, dan terapis secara real-time.'
            : 'Kelola reservasi pasien, cek bentrok jadwal, dan check-in langsung ke antrean.'
        }
        actions={
          <>
            <div className="flex bg-surface-container-low rounded-xl border border-outline-variant/30 overflow-hidden">
              <button
                onClick={() => setViewMode('month')}
                className={`px-3 py-1.5 font-label-md text-[12px] transition-colors ${
                  viewMode === 'month'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-high'
                }`}
              >
                Bulanan
              </button>
              <button
                onClick={() => setViewMode('day')}
                className={`px-3 py-1.5 font-label-md text-[12px] transition-colors ${
                  viewMode === 'day'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-high'
                }`}
              >
                Timeline
              </button>
            </div>
            <button
              onClick={() => openCreateModal(selectedDate, '10:00')}
              className="bg-primary text-white px-3.5 py-2 rounded-xl font-label-md text-[12.5px] flex items-center gap-1.5 hover:opacity-95 shadow-sm active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-[17px]">event_available</span>
              Tambah Booking
            </button>
          </>
        }
      />

      {/* Full-viewport compact Bento Workspace (zero outer scroll on desktop) */}
      <div className="flex-1 min-h-0 flex flex-col gap-4 p-5 md:px-6 overflow-hidden">
        {/* Compact Single-Row KPI Pills + Month Nav + Filters */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 bento-card px-4 py-2.5 rounded-2xl">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary-container/40 text-primary text-[11.5px] font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-primary" />
              Hari Ini: {todayCount}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-container-low text-on-surface text-[11.5px] font-semibold">
              Aktif Bulan Ini: {monthActiveCount}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-green-50 text-green-700 text-[11.5px] font-semibold">
              Selesai: {completedCount}
            </span>
            {pendingChatbot.count > 0 && (
              <button
                type="button"
                onClick={() => {
                  const first = pendingChatbot.items[0];
                  if (first?.bookingDate) {
                    const [y, m] = first.bookingDate.split('-').map(Number);
                    setViewYear(y);
                    setViewMonth(m - 1);
                    setSelectedDate(first.bookingDate);
                    setStatusFilter('ALL');
                    setDoctorFilter('ALL');
                    setTherapistFilter('ALL');
                  }
                }}
                title="Klik untuk langsung membuka jadwal booking Chatbot terdekat"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-[11.5px] font-bold hover:bg-amber-200 transition-colors cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                <span className="material-symbols-outlined text-[14px]">smart_toy</span>
                {pendingChatbot.count} Booking Baru dari Chatbot
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={goPrevMonth}
              className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors"
              title="Bulan Sebelumnya"
            >
              <span className="material-symbols-outlined text-[18px]">chevron_left</span>
            </button>
            <span className="font-headline-sm text-[14px] font-bold text-primary min-w-[130px] text-center">
              {MONTH_NAMES_ID[viewMonth]} {viewYear}
            </span>
            <button
              onClick={goNextMonth}
              className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors"
              title="Bulan Berikutnya"
            >
              <span className="material-symbols-outlined text-[18px]">chevron_right</span>
            </button>
            <button
              onClick={goToday}
              className="ml-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-outline-variant/50 hover:bg-surface-container-high"
            >
              Hari Ini
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              className="bg-white border border-outline-variant/50 rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
            >
              <option value="ALL">Semua Dokter</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={therapistFilter}
              onChange={(e) => setTherapistFilter(e.target.value)}
              className="bg-white border border-outline-variant/50 rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
            >
              <option value="ALL">Semua Terapis</option>
              {therapists.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as BookingStatus | 'ALL')}
              className="bg-white border border-outline-variant/50 rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
            >
              <option value="ALL">Semua Status</option>
              {Object.entries(BOOKING_STATUS_META).map(([key, meta]) => (
                <option key={key} value={key}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Main Content: locked to remaining viewport height; ONLY right agenda list scrolls */}
        <div className="flex-1 min-h-0 grid grid-cols-12 gap-5 items-stretch overflow-hidden">
          {/* Left: Month Grid OR Day Timeline */}
          <div className={`${viewMode === 'month' ? 'col-span-12 lg:col-span-8' : 'col-span-12 lg:col-span-7'} flex flex-col min-h-0`}>
            {viewMode === 'month' ? (
              <div className="bento-card rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
                <div className="grid grid-cols-7 bg-primary-container/20 border-b border-outline-variant/30 shrink-0">
                  {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((dayLabel) => (
                    <div
                      key={dayLabel}
                      className="py-2 text-center text-[11px] font-bold uppercase tracking-wider text-on-surface-variant"
                    >
                      {dayLabel}
                    </div>
                  ))}
                </div>
                <div
                  className={`grid grid-cols-7 divide-x divide-y divide-outline-variant/20 flex-1 min-h-0 ${
                    calendarWeekRows === 6 ? 'grid-rows-6' : 'grid-rows-5'
                  }`}
                >
                  {calendarCells.map((cell, idx) => {
                    if (!cell.dateKey) {
                      return <div key={`empty-${idx}`} className="bg-surface-container-low/30 min-h-0" />;
                    }
                    const dayBookings = bookingsByDate.get(cell.dateKey) || [];
                    const isToday = cell.dateKey === todayKey;
                    const isSelected = cell.dateKey === selectedDate;
                    const rule = getOperatingRule(cell.dateKey);
                    const isClosed = rule && !rule.isOpen;

                    return (
                      <button
                        type="button"
                        key={cell.dateKey}
                        onClick={() => setSelectedDate(cell.dateKey!)}
                        className={`p-2 text-left flex flex-col min-h-0 overflow-hidden transition-all ${
                          isSelected
                            ? 'bg-primary-container/25 ring-2 ring-inset ring-primary'
                            : isClosed
                            ? 'bg-stone-100/80 hover:bg-stone-100'
                            : 'bg-white hover:bg-primary-container/10'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-0.5 shrink-0">
                          <span
                            className={`text-[11px] font-bold w-5 h-5 rounded-full flex items-center justify-center ${
                              isToday
                                ? 'bg-primary text-white'
                                : isSelected
                                ? 'text-primary'
                                : 'text-on-surface'
                            }`}
                          >
                            {cell.day}
                          </span>
                          {isClosed && (
                            <span className="text-[8.5px] font-bold uppercase text-stone-500">
                              Tutup
                            </span>
                          )}
                        </div>
                        <div className="space-y-0.5 w-full overflow-hidden flex-1 min-h-0">
                          {dayBookings.slice(0, 2).map((b) => {
                            const meta = BOOKING_STATUS_META[b.status] || BOOKING_STATUS_META.BOOKED;
                            const name = b.patient?.name || b.guestName || 'Tamu';
                            return (
                              <div
                                key={b.id}
                                className={`text-[9.5px] leading-tight px-1 py-0.5 rounded truncate font-medium ${meta.bg} ${meta.text}`}
                              >
                                {b.startTime} {name}
                              </div>
                            );
                          })}
                          {dayBookings.length > 2 && (
                            <div className="text-[9.5px] font-bold text-primary px-0.5">
                              +{dayBookings.length - 2} lainnya
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
          ) : (
            <div className="glass-card ambient-shadow rounded-2xl overflow-hidden flex-1 flex flex-col">
              <div className="p-4 bg-primary-container/15 border-b border-outline-variant/30 flex justify-between items-center">
                <div>
                  <h3 className="font-headline-sm font-bold text-primary">
                    Slot Jam • {getIndonesianDayName(selectedDate)}, {selectedDate}
                  </h3>
                  <p className="text-[11px] text-on-surface-variant">
                    {selectedDayRule && !selectedDayRule.isOpen
                      ? 'Klinik tutup pada hari ini.'
                      : `Jam buka: ${selectedDayRule?.openTime || '09:00'} – ${
                          selectedDayRule?.closeTime || '18:00'
                        }`}
                  </p>
                </div>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSelectedDate(e.target.value);
                      const [y, m] = e.target.value.split('-').map(Number);
                      setViewYear(y);
                      setViewMonth(m - 1);
                    }
                  }}
                  className="bg-white border border-outline-variant/60 rounded-xl px-3 py-1.5 text-[13px]"
                />
              </div>

              <div className="divide-y divide-outline-variant/20 overflow-y-auto flex-1 min-h-0">
                {selectedDaySlots.length === 0 ? (
                  <div className="p-8 text-center text-on-surface-variant">
                    Tidak ada slot tersedia karena klinik tutup.
                  </div>
                ) : (
                  selectedDaySlots.map((slot) => {
                    const slotBookings = selectedDayBookings.filter(
                      (b) => b.startTime <= slot && slot < b.endTime
                    );
                    return (
                      <div key={slot} className="flex items-stretch min-h-[52px]">
                        <div className="w-20 shrink-0 px-3 py-3 text-[12px] font-mono font-bold text-on-surface-variant bg-surface-container-low/40 border-r border-outline-variant/20">
                          {slot}
                        </div>
                        <div className="flex-1 p-2 flex flex-wrap items-center gap-2">
                          {slotBookings.length > 0 ? (
                            slotBookings.map((b) => {
                              const meta = BOOKING_STATUS_META[b.status] || BOOKING_STATUS_META.BOOKED;
                              return (
                                <button
                                  type="button"
                                  key={b.id}
                                  onClick={() => openEditModal(b)}
                                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-2 ${meta.bg} ${meta.text}`}
                                >
                                  <span>
                                    {b.startTime}–{b.endTime} • {b.patient?.name || b.guestName}
                                  </span>
                                  {b.service?.name && (
                                    <span className="opacity-75">({b.service.name})</span>
                                  )}
                                </button>
                              );
                            })
                          ) : (
                            <button
                              type="button"
                              onClick={() => openCreateModal(selectedDate, slot)}
                              className="text-[11px] text-on-surface-variant/70 hover:text-primary hover:bg-primary-container/15 px-3 py-1.5 rounded-lg border border-dashed border-outline-variant/40 transition-colors"
                            >
                              + Kosong — Klik untuk booking jam {slot}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Selected Day Detail Agenda */}
        <div className={`${viewMode === 'month' ? 'col-span-12 lg:col-span-4' : 'col-span-12 lg:col-span-5'} flex flex-col min-h-0 overflow-hidden`}>
          <div className="bento-card rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
            <div className="px-5 py-3.5 bg-primary/5 border-b border-outline-variant/30 flex justify-between items-center shrink-0">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Agenda Tanggal Terpilih
                </p>
                <h3 className="font-headline-sm text-[17px] font-bold text-primary">
                  {getIndonesianDayName(selectedDate)}, {selectedDate}
                </h3>
              </div>
              <button
                onClick={() => openCreateModal(selectedDate, '10:00')}
                className="p-2 rounded-xl bg-primary text-white hover:opacity-90 transition-all"
                title="Tambah Booking di Tanggal Ini"
              >
                <span className="material-symbols-outlined text-[20px]">add</span>
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0 flex flex-col">
              {isLoading ? (
                <p className="text-center text-on-surface-variant py-8 text-body-sm">
                  Memuat jadwal...
                </p>
              ) : selectedDayBookings.length === 0 ? (
                <EmptyStateCard
                  icon="event_busy"
                  title="Belum Ada Jadwal Booking"
                  description="Belum ada jadwal pada tanggal ini. Klik tombol + di kanan atas atau pilih slot jam kosong untuk menambah booking."
                />
              ) : (
                selectedDayBookings.map((b) => {
                  const meta = BOOKING_STATUS_META[b.status] || BOOKING_STATUS_META.BOOKED;
                  const displayName = b.patient?.name || b.guestName || 'Tamu';
                  const rawPhone = b.patient?.phone || b.guestPhone || '';
                  const phone = rawPhone || '-';
                  const staff = [b.doctor?.name, b.therapist?.name].filter(Boolean).join(' & ') || 'Belum ditentukan';
                  const waUrl = buildBookingWhatsAppUrl({
                    phone: rawPhone,
                    name: displayName,
                    bookingCode: b.bookingCode,
                    serviceName: b.service?.name,
                    bookingDate: toDateKey(b.bookingDate),
                    startTime: b.startTime,
                    endTime: b.endTime,
                    staffName: [b.doctor?.name, b.therapist?.name].filter(Boolean).join(' & '),
                    status: b.status,
                    feedbackNote: b.feedbackNote,
                    clinicName,
                  });

                  return (
                    <div
                      key={b.id}
                      className="p-4 rounded-xl bg-white border border-outline-variant/30 shadow-sm space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[12px] font-bold text-primary">
                              {b.startTime} – {b.endTime}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${meta.bg} ${meta.text}`}
                            >
                              {meta.label}
                            </span>
                            {b.bookingCode && (
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(b.bookingCode).catch(() => {});
                                  toast.success(`Kode ${b.bookingCode} disalin!`);
                                }}
                                title="Klik untuk menyalin kode booking"
                                className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-surface-container text-primary border border-outline-variant/40 hover:bg-primary/10 transition-colors"
                              >
                                {b.bookingCode}
                              </button>
                            )}
                          </div>
                          <h4 className="font-body-md font-bold text-on-surface mt-1">
                            {displayName}{' '}
                            {!b.patientId && (
                              <span className="text-[10px] font-semibold bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded border border-amber-200 ml-1">
                                Tamu Baru
                              </span>
                            )}
                          </h4>
                          <p className="text-[11px] text-on-surface-variant">
                            {b.service?.name || 'Konsultasi / Treatment'} • {phone}
                          </p>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-semibold shrink-0">
                          {SOURCE_LABELS[b.source] || b.source}
                        </span>
                      </div>

                      <div className="text-[11px] text-on-surface-variant flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[14px] text-primary">
                          stethoscope
                        </span>
                        <span>{staff}</span>
                      </div>

                      {b.notes && (
                        <p className="text-[11px] italic bg-surface-container-lowest p-2 rounded-lg text-on-surface-variant border border-outline-variant/20">
                          <span className="not-italic font-semibold text-on-surface/80">Catatan internal:</span>{' '}
                          &ldquo;{b.notes}&rdquo;
                        </p>
                      )}

                      {b.feedbackNote && (
                        <p className="text-[11px] bg-emerald-50/80 p-2 rounded-lg text-emerald-900 border border-emerald-200/80">
                          <span className="font-bold">Balasan ke pasien:</span> {b.feedbackNote}
                        </p>
                      )}

                      {b.queue?.transaction?.invoiceId && (
                        <div className="text-[11px] text-green-700 font-semibold flex items-center gap-1">
                          <span className="material-symbols-outlined text-[14px]">receipt_long</span>
                          Terhubung: {b.queue.transaction.invoiceId} ({b.queue.transaction.status})
                        </div>
                      )}

                      {/* Quick Actions */}
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-outline-variant/20">
                        {b.status === 'BOOKED' && (
                          <button
                            onClick={() => openStatusFeedbackModal(b, 'CONFIRMED')}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"
                          >
                            Konfirmasi
                          </button>
                        )}
                        {waUrl ? (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 inline-flex items-center gap-1"
                            title="Kirim balasan via WhatsApp dengan template otomatis"
                          >
                            <span className="material-symbols-outlined text-[14px]">chat</span>
                            Balas WA
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditModal(b)}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 inline-flex items-center gap-1"
                            title="Nomor WhatsApp belum diisi — klik untuk melengkapi agar bisa membalas via WA"
                          >
                            <span className="material-symbols-outlined text-[14px]">phone_enabled</span>
                            Isi No. WA
                          </button>
                        )}
                        {(b.status === 'BOOKED' || b.status === 'CONFIRMED') && !b.queueId && (
                          <button
                            onClick={() => handleCheckIn(b)}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-primary text-white hover:opacity-90"
                          >
                            Check-In ke Antrean
                          </button>
                        )}
                        {['BOOKED', 'CONFIRMED'].includes(b.status) && (
                          <>
                            <button
                              onClick={() => openEditModal(b)}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high"
                            >
                              Ubah / Reschedule
                            </button>
                            <button
                              onClick={() => openStatusFeedbackModal(b, 'NO_SHOW')}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-stone-100 text-stone-700 hover:bg-stone-200"
                            >
                              No-Show
                            </button>
                            <button
                              onClick={() => openStatusFeedbackModal(b, 'CANCELLED')}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-red-50 text-red-700 hover:bg-red-100"
                            >
                              Batal
                            </button>
                          </>
                        )}
                        {!b.queueId && (
                          <button
                            onClick={() =>
                              setDeleteTarget({
                                id: b.id,
                                label: displayName,
                                schedule: `${b.startTime}–${b.endTime}`,
                              })
                            }
                            className="ml-auto px-2 py-1 text-[11px] font-semibold rounded-lg text-error hover:bg-red-50"
                            title="Hapus"
                          >
                            <span className="material-symbols-outlined text-[16px]">delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* Add / Edit Booking Modal */}
      {showModal && (
        <AppModal
          title={editingId ? 'Ubah Jadwal Booking' : 'Tambah Booking Baru'}
          subtitle="Atur jadwal pasien, layanan, dokter/terapis, dan catatan reservasi."
          icon="event_available"
          maxWidth="4xl"
          disableClose={isSaving}
          onClose={() => setShowModal(false)}
          footer={
            <>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setShowModal(false)}
                className={MODAL_BTN_SECONDARY_CLS}
              >
                Batal
              </button>
              <button
                type="submit"
                form="booking-form"
                disabled={isSaving}
                className={MODAL_BTN_PRIMARY_CLS}
              >
                <span className="material-symbols-outlined text-[18px]">
                  {editingId ? 'save' : 'event_available'}
                </span>
                {isSaving ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Simpan Booking'}
              </button>
            </>
          }
        >
            <form id="booking-form" onSubmit={handleSaveBooking} className="space-y-4">
              {draftRestored && (
                <DraftBanner onClear={handleClearBookingDraft} />
              )}
              {/* Patient Type Toggle */}
              <div className="flex bg-surface-container-low p-1 rounded-xl border border-outline-variant/30">
                <button
                  type="button"
                  onClick={() => setPatientType('registered')}
                  className={`flex-1 py-2 text-[13px] font-semibold rounded-lg transition-colors ${
                    patientType === 'registered'
                      ? 'bg-white text-primary shadow-sm'
                      : 'text-on-surface-variant'
                  }`}
                >
                  Pasien Terdaftar
                </button>
                <button
                  type="button"
                  onClick={() => setPatientType('guest')}
                  className={`flex-1 py-2 text-[13px] font-semibold rounded-lg transition-colors ${
                    patientType === 'guest'
                      ? 'bg-white text-primary shadow-sm'
                      : 'text-on-surface-variant'
                  }`}
                >
                  Tamu Baru (Belum Punya RM)
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              {/* LEFT: Patient + Service + Staff */}
              <div className="space-y-4">
              {patientType === 'registered' ? (
                <div>
                  <label className={MODAL_LABEL_CLS}>Pilih Pasien *</label>
                  <AppSelect
                    searchable
                    value={form.patientId}
                    onChange={(val) => setForm({ ...form, patientId: val })}
                    placeholder="Cari nama pasien atau No. RM..."
                    searchPlaceholder="Ketik nama atau No. RM..."
                    options={patients.map((p) => ({
                      value: p.id,
                      label: p.name,
                      sublabel: `RM: ${p.noRM}${p.phone ? ` • ${p.phone}` : ''}`,
                    }))}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={MODAL_LABEL_CLS}>Nama Tamu *</label>
                    <input
                      value={form.guestName}
                      onChange={(e) => setForm({ ...form, guestName: e.target.value })}
                      placeholder="Contoh: Ibu Rina Dewi"
                      className={MODAL_INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={MODAL_LABEL_CLS}>No. WhatsApp / HP</label>
                    <input
                      value={form.guestPhone}
                      onChange={(e) => setForm({ ...form, guestPhone: e.target.value })}
                      placeholder="Contoh: 081234567890"
                      className={MODAL_INPUT_CLS}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={MODAL_LABEL_CLS}>Layanan</label>
                  <AppSelect
                    searchable
                    value={form.serviceId}
                    onChange={(val) => setForm({ ...form, serviceId: val })}
                    placeholder="Konsultasi Umum"
                    options={[
                      { value: '', label: 'Konsultasi Umum' },
                      ...services.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                  />
                </div>
                <div>
                  <label className={MODAL_LABEL_CLS}>Sumber Booking</label>
                  <AppSelect
                    value={form.source}
                    onChange={(val) => setForm({ ...form, source: val as BookingSource })}
                    options={Object.entries(SOURCE_LABELS).map(([k, v]) => ({
                      value: k,
                      label: v,
                    }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={MODAL_LABEL_CLS}>Dokter</label>
                  <AppSelect
                    value={form.doctorId}
                    onChange={(val) => setForm({ ...form, doctorId: val })}
                    placeholder="Tanpa Dokter"
                    options={[
                      { value: '', label: 'Tanpa Dokter' },
                      ...doctors.map((d) => ({ value: d.id, label: d.name })),
                    ]}
                  />
                </div>
                <div>
                  <label className={MODAL_LABEL_CLS}>Terapis</label>
                  <AppSelect
                    value={form.therapistId}
                    onChange={(val) => setForm({ ...form, therapistId: val })}
                    placeholder="Tanpa Terapis"
                    options={[
                      { value: '', label: 'Tanpa Terapis' },
                      ...therapists.map((t) => ({ value: t.id, label: t.name })),
                    ]}
                  />
                </div>
              </div>
              </div>

              {/* RIGHT: Date, Time, Duration & Notes */}
              <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={MODAL_LABEL_CLS}>Tanggal *</label>
                  <AppDatePicker
                    value={form.bookingDate}
                    onChange={(val) => setForm({ ...form, bookingDate: val })}
                    placeholder="Pilih tanggal"
                    clearable={false}
                    minYear={2024}
                    maxYear={new Date().getFullYear() + 2}
                  />
                </div>
                <div>
                  <label className={MODAL_LABEL_CLS}>Jam Mulai *</label>
                  <input
                    type="time"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className={MODAL_INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={MODAL_LABEL_CLS}>Durasi</label>
                  <AppSelect
                    value={String(form.estimatedDuration)}
                    onChange={(val) => setForm({ ...form, estimatedDuration: Number(val) })}
                    options={[30, 45, 60, 90, 120].map((m) => ({
                      value: String(m),
                      label: `${m} menit`,
                    }))}
                  />
                </div>
              </div>

              <div>
                <label className={MODAL_LABEL_CLS}>Catatan Internal Klinik (Opsional)</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Contoh: Request ruang tenang (tidak tampil ke pasien)"
                  className={MODAL_INPUT_CLS}
                />
              </div>
              {editingId && (
                <div>
                  <label className={MODAL_LABEL_CLS}>
                    Balasan untuk Pasien (Tampil di Cek Status Chatbot)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={form.feedbackNote}
                    onChange={(e) => setForm({ ...form, feedbackNote: e.target.value })}
                    placeholder="Contoh: Jadwal sudah dikonfirmasi, silakan hadir 10 menit lebih awal (opsional)"
                    className={MODAL_INPUT_CLS}
                  />
                </div>
              )}
              </div>
              </div>
            </form>
        </AppModal>
      )}

      {/* Link Guest Patient or Register New Patient Modal before Check-In */}
      {checkInTarget && (
        <AppModal
          title={`Check-In Tamu: ${checkInTarget.guestName}`}
          subtitle="Hubungkan ke pasien terdaftar atau daftarkan pasien baru untuk masuk antrean."
          icon="how_to_reg"
          maxWidth="3xl"
          disableClose={isCheckingIn}
          onClose={() => setCheckInTarget(null)}
          footer={
            <>
              <button
                type="button"
                disabled={isCheckingIn}
                onClick={() => setCheckInTarget(null)}
                className={MODAL_BTN_SECONDARY_CLS}
              >
                Batal
              </button>
              {checkInMode === 'existing' ? (
                <button
                  type="button"
                  disabled={!linkPatientId || isCheckingIn}
                  onClick={() => handleCheckIn(checkInTarget, linkPatientId)}
                  className={MODAL_BTN_PRIMARY_CLS}
                >
                  <span className="material-symbols-outlined text-[18px]">check_circle</span>
                  {isCheckingIn ? 'Memproses...' : 'Check-In Sekarang'}
                </button>
              ) : (
                <button
                  type="submit"
                  form="guest-checkin-form"
                  disabled={isCheckingIn}
                  className={MODAL_BTN_PRIMARY_CLS}
                >
                  <span className="material-symbols-outlined text-[18px]">person_add</span>
                  {isCheckingIn ? 'Menyimpan...' : 'Daftar & Check-In'}
                </button>
              )}
            </>
          }
        >
            {/* Mode Toggle */}
            <div className="flex bg-surface-container-low p-1 rounded-xl border border-outline-variant/30">
              <button
                type="button"
                onClick={() => setCheckInMode('existing')}
                className={`flex-1 py-2 text-[12.5px] font-semibold rounded-lg transition-colors ${
                  checkInMode === 'existing'
                    ? 'bg-white text-primary shadow-sm'
                    : 'text-on-surface-variant'
                }`}
              >
                Pilih Pasien Terdaftar ({patients.length})
              </button>
              <button
                type="button"
                onClick={() => setCheckInMode('new')}
                className={`flex-1 py-2 text-[12.5px] font-semibold rounded-lg transition-colors ${
                  checkInMode === 'new'
                    ? 'bg-white text-primary shadow-sm'
                    : 'text-on-surface-variant'
                }`}
              >
                Daftarkan Pasien Baru
              </button>
            </div>

            {checkInMode === 'existing' ? (
              <div className="space-y-3">
                <p className="text-[13px] text-on-surface-variant">
                  Hubungkan booking atas nama <strong>{checkInTarget.guestName}</strong> ke pasien
                  yang sudah memiliki No. RM:
                </p>
                <AppSelect
                  searchable
                  value={linkPatientId}
                  onChange={(val) => setLinkPatientId(val)}
                  placeholder="Cari nama pasien atau No. RM..."
                  searchPlaceholder="Ketik nama, No. RM, atau HP..."
                  options={patients.map((p) => ({
                    value: p.id,
                    label: p.name,
                    sublabel: `RM: ${p.noRM}${p.phone ? ` • ${p.phone}` : ''}`,
                  }))}
                />
              </div>
            ) : (
              <form id="guest-checkin-form" onSubmit={handleRegisterAndCheckIn} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className={MODAL_LABEL_CLS}>Nama Lengkap *</label>
                    <input
                      value={guestRegForm.name}
                      onChange={(e) => setGuestRegForm({ ...guestRegForm, name: e.target.value })}
                      placeholder="Contoh: Ibu Rina Dewi"
                      className={MODAL_INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={MODAL_LABEL_CLS}>NIK *</label>
                    <input
                      value={guestRegForm.nik}
                      onChange={(e) => setGuestRegForm({ ...guestRegForm, nik: e.target.value })}
                      placeholder="Masukkan 16 digit NIK"
                      className={MODAL_INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={MODAL_LABEL_CLS}>No. HP / WA *</label>
                    <input
                      value={guestRegForm.phone}
                      onChange={(e) => setGuestRegForm({ ...guestRegForm, phone: e.target.value })}
                      placeholder="Contoh: 081234567890"
                      className={MODAL_INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={MODAL_LABEL_CLS}>Tanggal Lahir *</label>
                    <AppDatePicker
                      value={guestRegForm.dob}
                      onChange={(val) => setGuestRegForm({ ...guestRegForm, dob: val })}
                      placeholder="Pilih tanggal lahir"
                      minYear={1930}
                      maxYear={new Date().getFullYear()}
                    />
                  </div>
                  <div>
                    <label className={MODAL_LABEL_CLS}>Jenis Kelamin *</label>
                    <AppSelect
                      value={guestRegForm.gender}
                      onChange={(val) =>
                        setGuestRegForm({
                          ...guestRegForm,
                          gender: val as 'MALE' | 'FEMALE',
                        })
                      }
                      options={[
                        { value: 'FEMALE', label: 'Perempuan' },
                        { value: 'MALE', label: 'Laki-laki' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className={MODAL_LABEL_CLS}>Alergi</label>
                    <input
                      value={guestRegForm.allergies}
                      onChange={(e) =>
                        setGuestRegForm({ ...guestRegForm, allergies: e.target.value })
                      }
                      placeholder="Contoh: Tidak ada (opsional)"
                      className={MODAL_INPUT_CLS}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={MODAL_LABEL_CLS}>Alamat Lengkap *</label>
                    <input
                      value={guestRegForm.address}
                      onChange={(e) => setGuestRegForm({ ...guestRegForm, address: e.target.value })}
                      placeholder="Masukkan alamat lengkap"
                      className={MODAL_INPUT_CLS}
                    />
                  </div>
                </div>
              </form>
            )}
        </AppModal>
      )}
      {statusModalTarget && (() => {
        const { booking, targetStatus } = statusModalTarget;
        const meta = BOOKING_STATUS_META[targetStatus] || BOOKING_STATUS_META.BOOKED;
        const hasPhone = Boolean(
          buildBookingWhatsAppUrl({
            phone: booking.patient?.phone || booking.guestPhone,
            name: booking.patient?.name || booking.guestName || 'Kak',
            bookingCode: booking.bookingCode,
            bookingDate: toDateKey(booking.bookingDate),
            startTime: booking.startTime,
            endTime: booking.endTime,
            status: targetStatus,
            clinicName,
          })
        );
        const quickReplies =
          targetStatus === 'CONFIRMED'
            ? [
                'Jadwal Anda sudah kami konfirmasi. Mohon hadir 10 menit sebelum jam mulai.',
                'Slot tersedia bersama dr. Popi Novia. Silakan langsung lapor ke kasir saat tiba.',
              ]
            : targetStatus === 'CANCELLED'
            ? [
                'Mohon maaf slot pada jam tersebut sudah penuh. Silakan ajukan jadwal alternatif.',
                'Jadwal dibatalkan sesuai permintaan Anda. Terima kasih telah mengabari.',
              ]
            : [
                'Jadwal tercatat tidak hadir. Hubungi kami kapan saja jika ingin reschedule.',
              ];

        return (
          <AppModal
            title={`Ubah Status: ${meta.label}`}
            subtitle={`${booking.patient?.name || booking.guestName || 'Tamu'}${
              booking.bookingCode ? ` • ${booking.bookingCode}` : ''
            } • ${toDateKey(booking.bookingDate)} (${booking.startTime}–${booking.endTime})`}
            icon={targetStatus === 'CONFIRMED' ? 'check_circle' : targetStatus === 'CANCELLED' ? 'cancel' : 'event_busy'}
            maxWidth="lg"
            disableClose={isUpdatingStatus}
            onClose={() => setStatusModalTarget(null)}
            footer={
              <>
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => setStatusModalTarget(null)}
                  className={MODAL_BTN_SECONDARY_CLS}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleConfirmStatusUpdate(false)}
                  className={MODAL_BTN_PRIMARY_CLS}
                >
                  {isUpdatingStatus ? 'Menyimpan...' : `Simpan (${meta.label})`}
                </button>
                {hasPhone && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() => handleConfirmStatusUpdate(true)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-[13px] font-bold inline-flex items-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[17px]">chat</span>
                    Simpan & Balas WA
                  </button>
                )}
              </>
            }
          >
            <div className="space-y-3">
              <div>
                <label className={MODAL_LABEL_CLS}>
                  Balasan untuk Pasien (Tampil saat Cek Status di Chatbot)
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={statusFeedbackNote}
                  onChange={(e) => setStatusFeedbackNote(e.target.value)}
                  placeholder="Tulis pesan singkat untuk pasien (opsional)..."
                  className={MODAL_INPUT_CLS}
                />
                <p className="text-[11px] text-on-surface-variant mt-1">
                  Pesan ini aman ditampilkan ke pengunjung saat mengecek kode booking. Catatan internal klinik tetap tersembunyi.
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-on-surface-variant">
                  Pilih template balasan cepat:
                </p>
                <div className="flex flex-col gap-1.5">
                  {quickReplies.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setStatusFeedbackNote(tpl)}
                      className="text-left text-[11.5px] px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface hover:bg-primary/10 hover:border-primary/40 transition-colors"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </AppModal>
        );
      })()}

      {deleteTarget && (
        <ConfirmDialog
          title="Hapus Jadwal Booking?"
          description={
            <>
              Jadwal booking atas nama <strong>{deleteTarget.label}</strong> pukul{' '}
              <strong>{deleteTarget.schedule}</strong> akan dihapus permanen.
            </>
          }
          confirmLabel="Ya, Hapus"
          isLoading={isDeleting}
          onConfirm={confirmDeleteBooking}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
