'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { getPatientsWithMedicalRecords, getMedicalRecordsByPatient, saveMedicalRecord } from '@/actions/medical-record';
import { formatDate } from '@/lib/utils';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { PageHeader } from '@/components/layout/PageHeader';

export default function InputRekamMedisPage() {
  const [patients, setPatients] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);

  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [selectedRecordId, setSelectedRecordId] = useState<string>('');

  // Searchable patient combobox state
  const [patientQuery, setPatientQuery] = useState<string>('');
  const [isPatientDropdownOpen, setIsPatientDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const comboboxRef = useRef<HTMLDivElement>(null);

  const [formData, setFormData] = useState({
    anamnesis: '',
    diagnosis: '',
    treatment: ''
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    async function loadPatients() {
      try {
        const data = await getPatientsWithMedicalRecords();
        setPatients(data);
      } catch (error) {
        toast.error('Gagal memuat daftar pasien');
      } finally {
        setIsLoading(false);
      }
    }
    loadPatients();
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (comboboxRef.current && !comboboxRef.current.contains(event.target as Node)) {
        setIsPatientDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    async function loadRecords() {
      if (!selectedPatientId) {
        setRecords([]);
        setSelectedRecordId('');
        return;
      }
      try {
        const data = await getMedicalRecordsByPatient(selectedPatientId);
        setRecords(data);
        if (data.length > 0) {
          setSelectedRecordId(data[0].id);
        } else {
          setSelectedRecordId('');
        }
      } catch (error) {
        toast.error('Gagal memuat rekam medis pasien');
      }
    }
    loadRecords();
  }, [selectedPatientId]);

  useEffect(() => {
    const record = records.find(r => r.id === selectedRecordId);
    if (record) {
      setFormData({
        anamnesis: record.anamnesis || '',
        diagnosis: record.diagnosis || '',
        treatment: record.treatment || ''
      });
    } else {
      setFormData({ anamnesis: '', diagnosis: '', treatment: '' });
    }
  }, [selectedRecordId, records]);

  const selectedPatient = useMemo(
    () => patients.find(p => p.id === selectedPatientId) || null,
    [patients, selectedPatientId]
  );

  const filteredPatients = useMemo(() => {
    const q = patientQuery.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(p =>
      p.name?.toLowerCase().includes(q) ||
      p.noRM?.toLowerCase().includes(q) ||
      p.nik?.toLowerCase().includes(q)
    );
  }, [patients, patientQuery]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [patientQuery, isPatientDropdownOpen]);

  const handleSelectPatient = (patient: any) => {
    setSelectedPatientId(patient.id);
    setPatientQuery(`${patient.name} (${patient.noRM})`);
    setIsPatientDropdownOpen(false);
  };

  const handleClearPatient = () => {
    setSelectedPatientId('');
    setPatientQuery('');
    setRecords([]);
    setSelectedRecordId('');
    setIsPatientDropdownOpen(true);
  };

  const handlePatientInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isPatientDropdownOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsPatientDropdownOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => Math.min(prev + 1, Math.max(filteredPatients.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredPatients[highlightedIndex];
      if (target) handleSelectPatient(target);
    } else if (e.key === 'Escape') {
      setIsPatientDropdownOpen(false);
    }
  };

  const handleSave = async () => {
    if (!selectedRecordId || !selectedPatientId) return;
    setIsSaving(true);
    try {
      await saveMedicalRecord({
        transactionId: selectedRecordId,
        patientId: selectedPatientId,
        ...formData
      });
      toast.success('Rekam medis berhasil disimpan');
      setRecords(prev => prev.map(r => r.id === selectedRecordId ? { ...r, ...formData, hasRecord: true } : r));
    } catch (error) {
      toast.error('Gagal menyimpan rekam medis');
    } finally {
      setIsSaving(false);
    }
  };

  const selectedRecord = records.find(r => r.id === selectedRecordId);

  return (
    <div className="flex flex-col lg:h-screen lg:overflow-hidden w-full">
      <PageHeader
        icon="medical_information"
        title="Input Rekam Medis"
        subtitle="Lengkapi data rekam medis pasien berdasarkan kunjungan layanan lunas."
      />

      <div className="flex-1 min-h-0 p-5 md:p-6 grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch overflow-hidden">
        {/* Left Column: Searchable Patient & Visit Selection */}
        <div className="md:col-span-4 flex flex-col min-h-0">
          <div className="bento-card rounded-2xl p-6 space-y-5 flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Searchable Patient Input */}
            <div ref={comboboxRef} className="relative shrink-0">
              <label className="font-label-md text-[11.5px] font-bold text-on-surface-variant uppercase tracking-wider block mb-2">
                Cari & Pilih Pasien
              </label>
              {isLoading ? (
                <div className="animate-pulse h-12 bg-surface-container-high rounded-xl" />
              ) : (
                <>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px] pointer-events-none">
                      search
                    </span>
                    <input
                      type="text"
                      value={patientQuery}
                      placeholder="Ketik nama pasien, No. RM, atau NIK..."
                      className="w-full py-3 pl-11 pr-10 bg-white border border-outline-variant/60 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-body-sm text-on-surface placeholder:text-outline/70"
                      onFocus={() => setIsPatientDropdownOpen(true)}
                      onChange={e => {
                        setPatientQuery(e.target.value);
                        setIsPatientDropdownOpen(true);
                        if (selectedPatientId) {
                          setSelectedPatientId('');
                        }
                      }}
                      onKeyDown={handlePatientInputKeyDown}
                    />
                    {(patientQuery || selectedPatientId) && (
                      <button
                        type="button"
                        onClick={handleClearPatient}
                        title="Hapus pilihan"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px]">close</span>
                      </button>
                    )}
                  </div>

                  {/* Dropdown Results */}
                  {isPatientDropdownOpen && patients.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-outline-variant/60 rounded-xl shadow-lg z-30 max-h-64 overflow-y-auto divide-y divide-outline-variant/15">
                      {filteredPatients.length === 0 ? (
                        <div className="px-4 py-5 text-center text-[13px] text-on-surface-variant">
                          Pasien &ldquo;{patientQuery}&rdquo; tidak ditemukan.
                        </div>
                      ) : (
                        filteredPatients.map((p, idx) => {
                          const isSelected = selectedPatientId === p.id;
                          const isHighlighted = idx === highlightedIndex;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onMouseEnter={() => setHighlightedIndex(idx)}
                              onClick={() => handleSelectPatient(p)}
                              className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                                isSelected
                                  ? 'bg-primary text-white'
                                  : isHighlighted
                                  ? 'bg-primary-container/35 text-on-surface'
                                  : 'bg-white text-on-surface hover:bg-primary-container/20'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className={`text-[13.5px] font-semibold truncate ${isSelected ? 'text-white' : 'text-on-surface'}`}>
                                  {p.name}
                                </p>
                                <p className={`text-[11px] font-mono mt-0.5 truncate ${isSelected ? 'text-white/85' : 'text-on-surface-variant'}`}>
                                  RM: {p.noRM}{p.nik ? ` • NIK: ${p.nik}` : ''}
                                </p>
                              </div>
                              {isSelected && (
                                <span className="material-symbols-outlined text-[18px] text-white shrink-0">
                                  check_circle
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Selected Patient Badge (Theme Brown/Gold) */}
            {selectedPatient && (
              <div className="shrink-0 p-3.5 rounded-xl bg-primary text-white shadow-sm flex items-center justify-between gap-3 animate-in fade-in duration-200">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px] text-white">person</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/80">
                      Pasien Terpilih
                    </p>
                    <p className="text-[14px] font-bold truncate">{selectedPatient.name}</p>
                    <p className="text-[11px] font-mono text-white/85 truncate">
                      RM: {selectedPatient.noRM}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearPatient}
                  className="p-1.5 rounded-lg hover:bg-white/20 transition-colors shrink-0"
                  title="Ganti pasien"
                >
                  <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
                </button>
              </div>
            )}

            {/* Visit / Transaction Selector */}
            {selectedPatientId && records.length > 0 && (
              <div className="flex-1 min-h-0 flex flex-col animate-in fade-in slide-in-from-top-2 duration-200">
                <label className="font-label-md text-[11.5px] font-bold text-on-surface-variant uppercase tracking-wider block mb-2 shrink-0">
                  Kunjungan / Transaksi ({records.length})
                </label>
                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
                  {records.map(r => {
                    const isSelectedVisit = selectedRecordId === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRecordId(r.id)}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                          isSelectedVisit
                            ? 'bg-primary text-white border-primary shadow-sm'
                            : 'bg-white border-outline-variant/50 text-on-surface hover:border-primary/50 hover:bg-primary-container/15'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[12px] font-bold ${isSelectedVisit ? 'text-white' : 'text-primary'}`}>
                            {formatDate(r.visitDate)}
                          </span>
                          <span
                            className={`text-[9.5px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              isSelectedVisit
                                ? 'bg-white/20 text-white'
                                : r.hasRecord
                                ? 'bg-green-100 text-green-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {r.hasRecord ? 'Terisi' : 'Belum Diisi'}
                          </span>
                        </div>
                        <p className={`text-[12.5px] mt-1 line-clamp-2 ${isSelectedVisit ? 'text-white/95' : 'text-on-surface-variant'}`}>
                          {r.transactionDesc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!isLoading && patients.length === 0 && (
              <EmptyStateCard
                compact
                icon="folder_open"
                title="Belum Ada Kunjungan Selesai"
                description="Daftar pasien akan muncul di sini setelah ada transaksi layanan yang berstatus Lunas."
              />
            )}

            {selectedPatientId && records.length === 0 && (
              <EmptyStateCard
                compact
                icon="event_busy"
                title="Belum Ada Kunjungan"
                description="Pasien ini belum memiliki transaksi layanan berstatus Lunas."
              />
            )}
          </div>
        </div>

        {/* Right Column: Input Form */}
        <div className="md:col-span-8 flex flex-col min-h-0">
          <div className="bento-card rounded-2xl p-6 flex-1 min-h-0 flex flex-col overflow-y-auto">
            {!selectedPatientId ? (
              <EmptyStateCard
                icon="person_search"
                title="Pilih Pasien Terlebih Dahulu"
                description="Ketik nama pasien, No. RM, atau NIK di kolom pencarian sebelah kiri untuk membuka catatan rekam medisnya."
              />
            ) : !selectedRecordId ? (
              <EmptyStateCard
                icon="event_note"
                title="Pilih Kunjungan Pasien"
                description="Pilih salah satu tanggal kunjungan / transaksi layanan untuk membuka formulir rekam medis."
              />
            ) : (
              <div className="space-y-5 animate-in fade-in duration-300">
                {/* Info Bar */}
                <div className="flex flex-wrap gap-4 p-4 rounded-xl bg-primary-container/25 border border-primary/25">
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[11px] text-on-surface-variant uppercase tracking-wider mb-1">Tanggal Kunjungan</p>
                    <p className="font-body-md font-semibold text-on-primary-container">
                      {selectedRecord ? new Date(selectedRecord.visitDate).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '-'}
                    </p>
                  </div>
                  {selectedRecord?.handledBy && (
                    <div className="flex-1 min-w-[180px]">
                      <p className="text-[11px] text-on-surface-variant uppercase tracking-wider mb-1">Ditangani Oleh</p>
                      <p className="font-body-md font-semibold text-on-primary-container flex items-center gap-2">
                        <span className="material-symbols-outlined text-[16px] text-primary">stethoscope</span>
                        {selectedRecord.handledBy}
                      </p>
                    </div>
                  )}
                </div>

                {/* Forms */}
                <div>
                  <label className="font-label-md text-[11.5px] font-bold text-on-surface-variant uppercase tracking-wider block mb-2">
                    Anamnesis dan Pemeriksaan Fisik
                  </label>
                  <textarea
                    className="w-full p-4 bg-white border border-outline-variant/60 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-body-sm text-on-surface placeholder:text-outline/70 min-h-[120px]"
                    placeholder="Masukkan hasil anamnesis dan pemeriksaan fisik..."
                    value={formData.anamnesis}
                    onChange={e => setFormData({ ...formData, anamnesis: e.target.value })}
                  />
                </div>

                <div>
                  <label className="font-label-md text-[11.5px] font-bold text-on-surface-variant uppercase tracking-wider block mb-2">
                    Diagnosa
                  </label>
                  <textarea
                    className="w-full p-4 bg-white border border-outline-variant/60 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-body-sm text-on-surface placeholder:text-outline/70 min-h-[100px]"
                    placeholder="Masukkan diagnosa..."
                    value={formData.diagnosis}
                    onChange={e => setFormData({ ...formData, diagnosis: e.target.value })}
                  />
                </div>

                <div>
                  <label className="font-label-md text-[11.5px] font-bold text-on-surface-variant uppercase tracking-wider block mb-2">
                    Terapi
                  </label>
                  <textarea
                    className="w-full p-4 bg-white border border-outline-variant/60 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-body-sm text-on-surface placeholder:text-outline/70 min-h-[100px]"
                    placeholder="Masukkan rincian terapi..."
                    value={formData.treatment}
                    onChange={e => setFormData({ ...formData, treatment: e.target.value })}
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    onClick={handleSave}
                    disabled={isSaving}
                    className="bg-primary text-white px-7 py-3 rounded-xl font-label-md text-[13.5px] flex items-center gap-2 hover:opacity-95 hover:shadow-lg transition-all active:scale-95 disabled:opacity-70"
                  >
                    {isSaving ? (
                      <span className="material-symbols-outlined animate-spin text-[18px]">refresh</span>
                    ) : (
                      <span className="material-symbols-outlined text-[18px]">save</span>
                    )}
                    {isSaving ? 'Menyimpan...' : 'Simpan Rekam Medis'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
