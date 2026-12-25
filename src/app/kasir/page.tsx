'use client';

import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { getPatients, createPatient } from '@/actions/patient';
import { getDoctors, getTherapists } from '@/actions/employee';
import { addToQueue } from '@/actions/queue';
import { formatDate, getInitials } from '@/lib/utils';
import { formatServiceItemsSummary, resolveTransactionHandlers } from '@/lib/transaction-utils';
import { AppModal } from '@/components/ui/AppModal';
import { AppSelect } from '@/components/ui/AppSelect';
import { AppDatePicker } from '@/components/ui/AppDatePicker';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { DraftBanner } from '@/components/ui/DraftBanner';
import { clearDraft, loadDraft, saveDraft } from '@/lib/modal-draft';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import type { PatientStatus } from '@/generated/prisma/client';

// Define the mapped type for the UI
type MappedPatient = {
  id: string;
  name: string;
  initials: string;
  age: number;
  gender: string;
  phone: string;
  dob: string;
  allergies: string;
  registeredDate: string;
  status: string;
  lastVisitDate: string;
  lastVisitTreatment: string;
  lastVisitDoctor: string;
  medicalHistory: { date: string; doctor: string; diagnosis: string; notes: string }[];
  noRM: string;
  nik: string;
  namaWali?: string;
  pekerjaan?: string;
};

export default function KasirDashboard() {
  const [patients, setPatients] = useState<MappedPatient[]>([]);
  const [doctors, setDoctors] = useState<{ id: string, name: string }[]>([]);
  const [therapists, setTherapists] = useState<{ id: string, name: string }[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedNoRM, setSelectedNoRM] = useState<string>('');
  const [search, setSearch] = useState('');

  // Pagination
  const [page, setPage] = useState(1);
  const perPage = 5;

  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [patientDraftRestored, setPatientDraftRestored] = useState(false);
  const [showQueueModal, setShowQueueModal] = useState(false);
  const [queueData, setQueueData] = useState({ doctorId: '', therapistId: '' });
  const EMPTY_PATIENT = { name: '', phone: '', dob: '', gender: 'FEMALE' as 'MALE' | 'FEMALE', allergies: '', address: '', nik: '', namaWali: '', pekerjaan: '' };
  const [newPatient, setNewPatient] = useState(EMPTY_PATIENT);

  // Restore saved create-patient draft when reopening modal
  useEffect(() => {
    if (showRegisterModal) {
      const saved = loadDraft<typeof EMPTY_PATIENT>('patient:create');
      if (saved && Object.values(saved).some((v) => v && v !== 'FEMALE')) {
        setNewPatient(saved);
        setPatientDraftRestored(true);
      }
    }
  }, [showRegisterModal]);

  useEffect(() => {
    if (showRegisterModal) {
      saveDraft('patient:create', newPatient);
    }
  }, [showRegisterModal, newPatient]);
  const router = useRouter();

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      try {
        const [patientsData, doctorsData, therapistsData] = await Promise.all([
          getPatients(),
          getDoctors(),
          getTherapists()
        ]);

        const mappedPatients: MappedPatient[] = patientsData.map((p: any) => {
          const lastRecord = p.medicalRecords?.[0];
          const lastTx = p.transactions?.[0];

          let lastVisitDate = 'Belum ada';
          let lastVisitTreatment = '-';
          let lastVisitDoctor = '-';

          if (lastTx) {
            lastVisitDate = formatDate(lastTx.createdAt);
            const services = lastTx.items?.filter((i: any) => i.itemType === 'SERVICE') || [];
            lastVisitTreatment = formatServiceItemsSummary(services, '-');

            const { doctorName, therapistName } = resolveTransactionHandlers({
              ...lastTx,
              patient: { queues: p.queues },
              medicalRecords: lastRecord ? [lastRecord] : [],
            });
            const handlers = [];
            if (doctorName) handlers.push(`Dr. ${doctorName.replace(/^Dr\.\s*/i, '')}`);
            if (therapistName) handlers.push(therapistName);
            lastVisitDoctor = handlers.length > 0 ? handlers.join(' & ') : '-';

          } else if (lastRecord) {
            lastVisitDate = formatDate(lastRecord.visitDate);
            lastVisitTreatment = lastRecord.treatment || '-';
            lastVisitDoctor = lastRecord.doctor?.name ? `Dr. ${lastRecord.doctor.name.replace('Dr. ', '')}` : '-';
          }

          const hasTransactions = p.transactions && p.transactions.length > 0;
          const statusStr = (hasTransactions || p.status !== 'NEW_PATIENT') ? 'Returning' : 'New Patient';

          const age = p.dateOfBirth ? new Date().getFullYear() - new Date(p.dateOfBirth).getFullYear() : 0;
          return {
            id: p.id,
            name: p.name,
            initials: getInitials(p.name),
            age,
            gender: p.gender === 'FEMALE' ? 'Female' : 'Male',
            phone: p.phone || '',
            dob: formatDate(p.dateOfBirth),
            allergies: p.allergies || 'None',
            registeredDate: formatDate(p.registeredAt),
            status: statusStr,
            lastVisitDate,
            lastVisitTreatment,
            lastVisitDoctor,
            medicalHistory: (p.medicalRecords || []).map((r: any) => {
              // Try to find matching queue by visitDate
              const vTime = new Date(r.visitDate).getTime();
              const mQueue = p.queues?.reduce((closest: any, q: any) => {
                const qTime = new Date(q.createdAt).getTime();
                if (!closest || Math.abs(qTime - vTime) < Math.abs(new Date(closest.createdAt).getTime() - vTime)) {
                  return q;
                }
                return closest;
              }, null);
              const dName = r.doctor?.name || mQueue?.doctor?.name;
              const tName = mQueue?.therapist?.name;
              const hnd = [];
              if (dName) hnd.push(`Dr. ${dName.replace('Dr. ', '')}`);
              if (tName) hnd.push(tName);

              return {
                date: formatDate(r.visitDate),
                doctor: hnd.length > 0 ? hnd.join(' & ') : 'Unknown',
                diagnosis: r.diagnosis || '-',
                notes: r.notes || ''
              };
            }),
            noRM: p.noRM,
            nik: p.nik || '',
            namaWali: p.guardianName || undefined,
            pekerjaan: p.occupation || undefined,
          };
        });

        setPatients(mappedPatients);
        setDoctors(doctorsData);
        setTherapists(therapistsData);

        setSelectedNoRM((prev) => prev || (mappedPatients.length > 0 ? mappedPatients[0].noRM : ''));
        if (doctorsData.length > 0) setQueueData(prev => ({ ...prev, doctorId: doctorsData[0].id }));
        if (therapistsData.length > 0) setQueueData(prev => ({ ...prev, therapistId: therapistsData[0].id }));
      } catch (error) {
        toast.error('Gagal memuat data pasien');
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []); // Load once on mount (do NOT re-fetch when clicking another patient row!)

  const selected = patients.find(p => p.noRM === selectedNoRM);
  const filtered = patients.filter(p =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    (p.noRM && p.noRM.toLowerCase().includes(search.toLowerCase())) ||
    (p.nik && p.nik.toLowerCase().includes(search.toLowerCase())) ||
    p.phone.includes(search)
  );

  const totalPages = Math.ceil(filtered.length / perPage);
  const paginated = filtered.slice((page - 1) * perPage, page * perPage);

  const handleRegister = async () => {
    if (!newPatient.name || !newPatient.nik || !newPatient.address || !newPatient.phone || !newPatient.dob || !newPatient.gender) {
      toast.error('Semua kolom yang memiliki tanda (*) wajib diisi.');
      return;
    }

    try {
      const created = await createPatient({
        nik: newPatient.nik,
        name: newPatient.name,
        gender: newPatient.gender,
        phone: newPatient.phone,
        dateOfBirth: newPatient.dob || undefined,
        allergies: newPatient.allergies,
        guardianName: newPatient.namaWali,
        occupation: newPatient.pekerjaan,
        address: newPatient.address || undefined
      });

      const mapped: MappedPatient = {
        id: created.id,
        name: created.name,
        initials: getInitials(created.name),
        age: created.dateOfBirth ? new Date().getFullYear() - new Date(created.dateOfBirth).getFullYear() : 0,
        gender: created.gender === 'FEMALE' ? 'Female' : 'Male',
        phone: created.phone || '',
        dob: formatDate(created.dateOfBirth),
        allergies: created.allergies || 'None',
        registeredDate: formatDate(created.registeredAt),
        status: 'New Patient',
        lastVisitDate: 'Belum ada',
        lastVisitTreatment: '-',
        lastVisitDoctor: '-',
        medicalHistory: [],
        noRM: created.noRM,
        nik: created.nik || '',
        namaWali: created.guardianName || undefined,
        pekerjaan: created.occupation || undefined
      };

      setPatients(prev => [mapped, ...prev]);
      setSelectedNoRM(mapped.noRM);
      clearDraft('patient:create');
      setPatientDraftRestored(false);
      setShowRegisterModal(false);
      setNewPatient(EMPTY_PATIENT);
      toast.success(`Pasien ${mapped.name} berhasil didaftarkan!`);
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal mendaftarkan pasien. Silakan coba lagi.'));
    }
  };

  const handleAddToQueue = async () => {
    if (!selected) return;

    if (!queueData.doctorId && !queueData.therapistId) {
      toast.error('Silakan pilih minimal Dokter atau Terapis');
      return;
    }

    try {
      await addToQueue({
        patientId: selected.id,
        doctorId: queueData.doctorId || undefined,
        therapistId: queueData.therapistId || undefined,
        serviceName: selected.lastVisitTreatment !== '-' ? selected.lastVisitTreatment : 'General Consultation'
      });

      toast.success(`${selected.name} berhasil ditambahkan ke antrean!`);
      setShowQueueModal(false);
      router.push('/kasir/billing');
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menambahkan pasien ke antrean.'));
    }
  };

  return (
    <div className="flex flex-col lg:h-screen lg:overflow-hidden w-full">
      <PageHeader
        icon="dashboard"
        title="Dashboard & Rekam Medis"
        subtitle="Kelola pendaftaran pasien dan lihat rekam medis."
        actions={
          <>
            <div className="relative">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
              <input
                type="text"
                placeholder="Cari nama, No. RM, NIK..."
                className="pl-9 pr-3 py-1.5 bg-surface-container-low border border-outline-variant/60 rounded-xl text-[13px] w-60 focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button
              className="bg-primary text-white px-3.5 py-2 rounded-xl font-label-md text-[12.5px] flex items-center gap-1.5 hover:opacity-95 transition-all shadow-sm active:scale-95"
              onClick={() => setShowRegisterModal(true)}
            >
              <span className="material-symbols-outlined text-[17px]">person_add</span> Daftar Pasien Baru
            </button>
          </>
        }
      />

      <div className="flex-1 min-h-0 p-5 md:p-6 grid grid-cols-12 gap-5 items-stretch overflow-hidden">
        {/* Left Column: Patient List */}
        <div className="col-span-12 lg:col-span-7 flex flex-col min-h-0">
          <div className="bento-card rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
            <div className="flex-1 overflow-auto min-h-0 flex flex-col">
              <table className="w-full text-left">
                <thead className="bg-primary-container/20 border-b border-outline-variant/30">
                  <tr>
                    <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Detail Pasien</th>
                    <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Kontak</th>
                    <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Kunjungan Terakhir</th>
                    <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/20">
                  {paginated.map(p => (
                    <tr
                      key={p.noRM}
                      className={`transition-colors cursor-pointer ${selectedNoRM === p.noRM ? 'bg-primary-container/10 border-l-4 border-l-primary' : 'hover:bg-primary-container/5'}`}
                      onClick={() => setSelectedNoRM(p.noRM)}
                    >
                      <td className="px-6 py-4">
                        <div className="font-body-md font-semibold text-on-surface">{p.name}</div>
                        <div className="font-body-sm text-on-surface-variant">RM: {p.noRM}</div>
                      </td>
                      <td className="px-6 py-4"><div className="font-body-sm text-on-surface">{p.phone}</div></td>
                      <td className="px-6 py-4">
                        <div className="font-body-sm font-bold text-on-surface">{p.lastVisitDate}</div>
                        <div className="font-body-sm text-on-surface-variant line-clamp-1">{p.lastVisitTreatment}</div>
                        {p.lastVisitDoctor !== '-' && (
                          <div className="text-[11px] text-primary font-medium mt-0.5 flex items-center gap-1">
                            <span className="material-symbols-outlined text-[12px]">stethoscope</span>
                            {p.lastVisitDoctor}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <span className={`text-[10px] font-bold px-2 py-1 rounded-full uppercase ${p.status === 'New Patient' ? 'bg-primary-container text-on-primary-container' : 'bg-secondary-container text-on-secondary-container'}`}>{p.status === 'New Patient' ? 'Pasien Baru' : 'Kunjungan Ulang'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length === 0 && (
                <EmptyStateCard
                  icon={search ? 'person_off' : 'groups'}
                  title={search ? 'Pasien Tidak Ditemukan' : 'Belum Ada Data Pasien'}
                  description={
                    search
                      ? `Tidak ada pasien yang cocok dengan pencarian "${search}".`
                      : 'Daftarkan pasien baru untuk mulai mengelola kunjungan, antrean, dan rekam medis.'
                  }
                  action={
                    !search ? (
                      <button
                        type="button"
                        onClick={() => setShowRegisterModal(true)}
                        className="px-4 py-2 rounded-xl bg-primary text-white text-[13px] font-semibold hover:opacity-95 transition-all flex items-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-[16px]">person_add</span>
                        Daftar Pasien Baru
                      </button>
                    ) : undefined
                  }
                />
              )}
            </div>

            {/* Pagination Controls */}
            {filtered.length > 0 && (
              <div className="p-4 border-t border-outline-variant/30 flex items-center justify-between bg-white/50 mt-auto">
                <span className="text-body-sm text-on-surface-variant">
                  Menampilkan {(page - 1) * perPage + 1} - {Math.min(page * perPage, filtered.length)} dari {filtered.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors disabled:opacity-30"
                    onClick={() => setPage(prev => Math.max(prev - 1, 1))}
                    disabled={page === 1}
                  >
                    <span className="material-symbols-outlined text-[20px]">chevron_left</span>
                  </button>
                  <button
                    className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors disabled:opacity-30"
                    onClick={() => setPage(prev => Math.min(prev + 1, totalPages))}
                    disabled={page === totalPages}
                  >
                    <span className="material-symbols-outlined text-[20px]">chevron_right</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Patient Medical Record */}
        <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
          {selected ? (
            <div className="bento-card rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
              <div className="bg-primary-container/30 p-6 border-b border-primary-container flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-primary text-white flex items-center justify-center font-headline-md text-headline-md font-bold shadow-md">{selected.initials}</div>
                <div>
                  <h3 className="font-headline-sm text-[22px] font-bold text-primary">{selected.name}</h3>
                  <p className="font-body-sm text-on-surface-variant">RM: {selected.noRM} • Terdaftar: {selected.registeredDate}</p>
                </div>
              </div>
              <div className="p-6 space-y-5 flex-1 min-h-0 overflow-y-auto flex flex-col">
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-surface-container-low p-3 rounded-xl border border-outline-variant/20">
                    <p className="text-[10px] text-on-surface-variant uppercase tracking-wider mb-1">Tanggal Lahir</p>
                    <p className="font-body-sm font-semibold text-on-surface">{selected.dob} ({selected.age} thn)</p>
                  </div>
                  <div className="bg-surface-container-low p-3 rounded-xl border border-outline-variant/20">
                    <p className="text-[10px] text-on-surface-variant uppercase tracking-wider mb-1">Alergi</p>
                    <p className={`font-body-sm font-semibold ${selected.allergies !== 'None' ? 'text-error' : 'text-on-surface'}`}>{selected.allergies === 'None' ? 'Tidak ada' : selected.allergies}</p>
                  </div>
                </div>
                <div className="flex-1 flex flex-col">
                  <h4 className="font-label-md text-label-md uppercase text-outline mb-3">Riwayat Medis Terakhir</h4>
                  {selected.medicalHistory.length === 0 ? (
                    <EmptyStateCard
                      compact
                      icon="medical_information"
                      title="Belum Ada Riwayat Medis"
                      description="Riwayat kunjungan dan catatan medis akan tampil otomatis setelah pasien menyelesaikan transaksi layanan."
                    />
                  ) : (
                    <div className="space-y-3">
                      {selected.medicalHistory.slice(0, 3).map((record, idx) => (
                        <div key={idx} className={`p-3 rounded-xl border shadow-sm ${idx === 0 ? 'bg-surface-container-lowest border-primary/20' : 'bg-surface-container-lowest border-outline-variant/20 opacity-70'}`}>
                          <div className="flex justify-between items-center mb-1">
                            <span className={`font-label-md ${idx === 0 ? 'text-primary' : 'text-on-surface-variant'}`}>{record.date}</span>
                            <span className="text-[10px] text-on-surface-variant">{record.doctor}</span>
                          </div>
                          <p className="font-body-sm font-bold text-on-surface">{record.diagnosis}</p>
                          <p className="text-[11px] text-on-surface-variant line-clamp-2 mt-1">{record.notes}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="bg-surface-container-low p-6 border-t border-outline-variant/30 mt-auto">
                <button
                  className="w-full bg-primary text-white py-3.5 rounded-xl font-headline-sm text-[15px] hover:shadow-[0_8px_20px_-6px_rgba(194,160,88,0.4)] hover:opacity-95 transition-all shadow-md active:scale-95 flex items-center justify-center gap-2"
                  onClick={() => setShowQueueModal(true)}
                >
                  <span className="material-symbols-outlined text-[20px]">queue</span>
                  Tambah ke Antrean Hari Ini
                </button>
              </div>
            </div>
          ) : (
            <div className="glass-card ambient-shadow rounded-2xl flex-1 flex flex-col">
              <EmptyStateCard
                icon="person_search"
                title="Belum Ada Pasien Dipilih"
                description="Pilih pasien dari daftar di samping untuk melihat detail profil dan riwayat medisnya."
              />
            </div>
          )}
        </div>
      </div>

      {/* Register Modal */}
      {showRegisterModal && (
        <AppModal
          title="Daftar Pasien Baru"
          subtitle="Nomor Rekam Medis (No. RM) akan dibuat otomatis oleh sistem."
          icon="person_add"
          maxWidth="4xl"
          onClose={() => setShowRegisterModal(false)}
          footer={
            <>
              <button
                type="button"
                className={MODAL_BTN_SECONDARY_CLS}
                onClick={() => setShowRegisterModal(false)}
              >
                Batal
              </button>
              <button type="button" className={MODAL_BTN_PRIMARY_CLS} onClick={handleRegister}>
                <span className="material-symbols-outlined text-[18px]">person_add</span>
                Daftar Pasien
              </button>
            </>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {patientDraftRestored && (
              <div className="sm:col-span-3">
                <DraftBanner
                  onClear={() => {
                    clearDraft('patient:create');
                    setNewPatient(EMPTY_PATIENT);
                    setPatientDraftRestored(false);
                  }}
                />
              </div>
            )}
            <div>
              <label className={MODAL_LABEL_CLS}>Nama Lengkap *</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: Ibu Ratna Dewi"
                value={newPatient.name}
                onChange={(e) => setNewPatient((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>NIK *</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Masukkan 16 digit NIK"
                value={newPatient.nik}
                onChange={(e) => setNewPatient((prev) => ({ ...prev, nik: e.target.value }))}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Jenis Kelamin *</label>
              <AppSelect
                value={newPatient.gender}
                onChange={(val) =>
                  setNewPatient((prev) => ({ ...prev, gender: val as 'MALE' | 'FEMALE' }))
                }
                options={[
                  { value: 'FEMALE', label: 'Perempuan' },
                  { value: 'MALE', label: 'Laki-laki' },
                ]}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Telepon / WhatsApp *</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: 081234567890"
                value={newPatient.phone}
                onChange={(e) => setNewPatient((prev) => ({ ...prev, phone: e.target.value }))}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Tanggal Lahir *</label>
              <AppDatePicker
                value={newPatient.dob}
                onChange={(val) => setNewPatient((prev) => ({ ...prev, dob: val }))}
                placeholder="Pilih tanggal lahir"
                minYear={1930}
                maxYear={new Date().getFullYear()}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Nama Wali</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Nama wali jika pasien anak (opsional)"
                value={newPatient.namaWali}
                onChange={(e) => setNewPatient((prev) => ({ ...prev, namaWali: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={MODAL_LABEL_CLS}>Alamat Lengkap *</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Masukkan alamat lengkap"
                value={newPatient.address}
                onChange={(e) => setNewPatient((prev) => ({ ...prev, address: e.target.value }))}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Pekerjaan</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: Karyawan Swasta (opsional)"
                value={newPatient.pekerjaan}
                onChange={(e) => setNewPatient((prev) => ({ ...prev, pekerjaan: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-3">
              <label className={MODAL_LABEL_CLS}>Alergi</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: Tidak ada (opsional)"
                value={newPatient.allergies}
                onChange={(e) => setNewPatient((prev) => ({ ...prev, allergies: e.target.value }))}
              />
            </div>
          </div>
        </AppModal>
      )}
      {/* Queue Modal */}
      {showQueueModal && selected && (
        <AppModal
          title="Tambahkan ke Antrean"
          subtitle="Pilih dokter dan/atau terapis yang menangani kunjungan ini."
          icon="queue"
          maxWidth="md"
          onClose={() => setShowQueueModal(false)}
          footer={
            <>
              <button
                type="button"
                className={MODAL_BTN_SECONDARY_CLS}
                onClick={() => setShowQueueModal(false)}
              >
                Batal
              </button>
              <button type="button" className={MODAL_BTN_PRIMARY_CLS} onClick={handleAddToQueue}>
                <span className="material-symbols-outlined text-[18px]">send</span>
                Konfirmasi Antrean
              </button>
            </>
          }
        >
          <div className="p-4 bg-primary-container/20 rounded-xl border border-primary-container/30">
            <p className="text-[11px] font-bold uppercase text-on-surface-variant mb-0.5">
              Pasien Terpilih
            </p>
            <p className="font-headline-sm font-bold text-primary">
              {selected.name} ({selected.noRM})
            </p>
          </div>
          <div>
            <label className={MODAL_LABEL_CLS}>Pilih Dokter</label>
            <AppSelect
              value={queueData.doctorId}
              onChange={(val) => setQueueData({ ...queueData, doctorId: val })}
              placeholder="Tanpa Dokter"
              options={[
                { value: '', label: 'Tanpa Dokter' },
                ...doctors.map((doc) => ({ value: doc.id, label: doc.name })),
              ]}
            />
          </div>
          <div>
            <label className={MODAL_LABEL_CLS}>Pilih Terapis</label>
            <AppSelect
              value={queueData.therapistId}
              onChange={(val) => setQueueData({ ...queueData, therapistId: val })}
              placeholder="Tanpa Terapis"
              options={[
                { value: '', label: 'Tanpa Terapis' },
                ...therapists.map((therapist) => ({ value: therapist.id, label: therapist.name })),
              ]}
            />
          </div>
        </AppModal>
      )}
    </div>
  );
}
