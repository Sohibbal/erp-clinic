'use client';

import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { AppModal } from '@/components/ui/AppModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AppSelect } from '@/components/ui/AppSelect';
import { AppDatePicker } from '@/components/ui/AppDatePicker';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { DraftBanner } from '@/components/ui/DraftBanner';
import { ProfileImageUploader } from '@/components/ui/ProfileImageUploader';
import { clearDraft, loadDraft, saveDraft } from '@/lib/modal-draft';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import { getEmployees, createEmployee, updateEmployee, toggleEmployeeStatus, deleteEmployee } from '@/actions/employee';
import type { EmployeeRole, EmployeeStatus } from '@/generated/prisma/client';

type FilterRole = 'All' | EmployeeRole;

export default function OwnerEmployeesPage() {
  const [staff, setStaff] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<FilterRole>('All');
  const [isLoading, setIsLoading] = useState(true);
  
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [empDraftRestored, setEmpDraftRestored] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formData, setFormData] = useState({ name: '', role: 'DOCTOR' as EmployeeRole, specialty: '', joinDate: '', imageUrl: '', imageKey: '' });

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      setIsLoading(true);
      const data = await getEmployees();
      setStaff(data);
      if (data.length > 0 && !selectedId) {
        setSelectedId(data[0].id);
      }
    } catch (error) {
      toast.error('Gagal memuat data karyawan');
    } finally {
      setIsLoading(false);
    }
  }

  const selected = staff.find(s => s.id === selectedId);
  const filtered = staff.filter(s => roleFilter === 'All' || s.role === roleFilter);

  useEffect(() => {
    if (showModal) {
      saveDraft(editingId ? `employee:edit:${editingId}` : 'employee:create', formData);
    }
  }, [showModal, editingId, formData]);

  const toggleStatus = async (id: string) => {
    try {
      await toggleEmployeeStatus(id);
      const emp = staff.find(s => s.id === id);
      const newStatus = emp.status === 'ACTIVE' ? 'ON_LEAVE' : 'ACTIVE';
      toast.success(`Status ${emp.name} diperbarui menjadi ${newStatus === 'ACTIVE' ? 'Aktif' : 'Cuti'}.`);
      await loadData();
    } catch (error) {
      toast.error('Gagal mengubah status');
    }
  };

  const handleSave = async () => {
    if (isUploadingImage) {
      toast.error('Tunggu hingga proses unggah foto selesai.');
      return;
    }
    if (!formData.name.trim() || !formData.specialty.trim() || !formData.joinDate) {
      toast.error('Nama lengkap, spesialisasi, dan tanggal bergabung wajib diisi.');
      return;
    }
    try {
      if (editingId) {
        await updateEmployee(editingId, {
          ...formData,
          name: formData.name.trim(),
          specialty: formData.specialty.trim(),
          imageUrl: formData.imageUrl || null,
          imageKey: formData.imageKey || null,
        });
        toast.success('Profil karyawan berhasil diperbarui!');
      } else {
        await createEmployee({
          ...formData,
          name: formData.name.trim(),
          specialty: formData.specialty.trim(),
          imageUrl: formData.imageUrl || null,
          imageKey: formData.imageKey || null,
        });
        toast.success('Karyawan baru berhasil ditambahkan!');
      }
      clearDraft(editingId ? `employee:edit:${editingId}` : 'employee:create');
      setEmpDraftRestored(false);
      setShowModal(false);
      setFormData({ name: '', role: 'DOCTOR', specialty: '', joinDate: '', imageUrl: '', imageKey: '' });
      setEditingId(null);
      await loadData();
      window.dispatchEvent(new Event('sunrise:profile-updated'));
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menyimpan data karyawan.'));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteEmployee(deleteTarget.id);
      if (selectedId === deleteTarget.id) setSelectedId(null);
      toast.success('Karyawan berhasil dihapus.');
      setDeleteTarget(null);
      await loadData();
      window.dispatchEvent(new Event('sunrise:profile-updated'));
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menghapus karyawan.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const getRoleColor = (role: EmployeeRole) => {
    switch(role) {
      case 'DOCTOR': return 'bg-blue-100 text-blue-700 border-blue-200';
      case 'PHARMACIST': return 'bg-purple-100 text-purple-700 border-purple-200';
      case 'RECEPTIONIST': return 'bg-amber-100 text-amber-700 border-amber-200';
      case 'THERAPIST': return 'bg-teal-100 text-teal-700 border-teal-200';
      default: return 'bg-gray-100 text-gray-700 border-gray-200';
    }
  };

  const formatRole = (role: EmployeeRole) => {
    switch(role) {
      case 'DOCTOR': return 'Dokter';
      case 'PHARMACIST': return 'Apoteker';
      case 'RECEPTIONIST': return 'Staf';
      case 'THERAPIST': return 'Terapis';
      default: return role;
    }
  }

  const getInitials = (name: string) => (name || '??').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Memuat karyawan...</div>;
  }

  return (
    <div className="flex flex-col lg:h-screen lg:overflow-hidden w-full">
      <PageHeader
        icon="groups"
        title="Manajemen Karyawan"
        subtitle="Direktori staf, metrik performa, dan manajemen peran."
        actions={
          <>
            <div className="hidden xl:flex items-center gap-1 bg-surface-container-low p-1 rounded-xl border border-outline-variant/30">
              {(['All', 'DOCTOR', 'PHARMACIST', 'RECEPTIONIST', 'THERAPIST'] as const).map((r) => (
                <button
                  key={r}
                  className={`px-2.5 py-1 rounded-lg font-label-md text-[11.5px] transition-colors ${
                    roleFilter === r
                      ? 'bg-white shadow-sm text-primary'
                      : 'text-on-surface-variant hover:bg-white/60'
                  }`}
                  onClick={() => setRoleFilter(r as FilterRole)}
                >
                  {r === 'All' ? 'Semua' : formatRole(r as EmployeeRole)}
                </button>
              ))}
            </div>
            <button
              className="bg-primary text-white px-3.5 py-2 rounded-xl font-label-md text-[12.5px] flex items-center gap-1.5 hover:opacity-95 shadow-sm active:scale-95 transition-all"
              onClick={() => {
                setEditingId(null);
                const saved = loadDraft<typeof formData>('employee:create');
                if (saved && (saved.name || saved.specialty)) {
                  setFormData({ ...saved, imageKey: saved.imageKey || '' });
                  setEmpDraftRestored(true);
                } else {
                  setFormData({
                    name: '',
                    role: 'THERAPIST',
                    specialty: '',
                    joinDate: new Date().toISOString().split('T')[0],
                    imageUrl: '',
                    imageKey: '',
                  });
                  setEmpDraftRestored(false);
                }
                setShowModal(true);
              }}
            >
              <span className="material-symbols-outlined text-[17px]">person_add</span>
              Tambah Karyawan
            </button>
          </>
        }
      />

      <div className="flex-1 min-h-0 flex flex-col gap-5 p-5 md:p-6 overflow-hidden">
      {/* Compact Summary Bento Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-5 shrink-0">
        <div className="glass-card ambient-shadow p-6 rounded-2xl flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <span className="material-symbols-outlined text-blue-600">stethoscope</span>
          </div>
          <div>
            <p className="text-[28px] font-bold text-on-surface leading-none">{staff.filter(s => s.role === 'DOCTOR').length}</p>
            <p className="text-[11px] font-bold uppercase text-on-surface-variant tracking-wider mt-1">Dokter</p>
          </div>
        </div>
        <div className="glass-card ambient-shadow p-6 rounded-2xl flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-purple-100 flex items-center justify-center">
            <span className="material-symbols-outlined text-purple-600">medication</span>
          </div>
          <div>
            <p className="text-[28px] font-bold text-on-surface leading-none">{staff.filter(s => s.role === 'PHARMACIST').length}</p>
            <p className="text-[11px] font-bold uppercase text-on-surface-variant tracking-wider mt-1">Apoteker</p>
          </div>
        </div>
        <div className="glass-card ambient-shadow p-6 rounded-2xl flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-100 flex items-center justify-center">
            <span className="material-symbols-outlined text-amber-600">support_agent</span>
          </div>
          <div>
            <p className="text-[28px] font-bold text-on-surface leading-none">{staff.filter(s => s.role === 'RECEPTIONIST').length}</p>
            <p className="text-[11px] font-bold uppercase text-on-surface-variant tracking-wider mt-1">Staf (Resepsionis)</p>
          </div>
        </div>
        <div className="glass-card ambient-shadow p-6 rounded-2xl flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-teal-100 flex items-center justify-center">
            <span className="material-symbols-outlined text-teal-600">spa</span>
          </div>
          <div>
            <p className="text-[28px] font-bold text-on-surface leading-none">{staff.filter(s => s.role === 'THERAPIST').length}</p>
            <p className="text-[11px] font-bold uppercase text-on-surface-variant tracking-wider mt-1">Terapis</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-5 items-stretch flex-1 min-h-0 overflow-hidden">
        {/* Staff List */}
        <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
          <div className="bento-card rounded-2xl p-4 space-y-3 flex-1 min-h-0 flex flex-col overflow-y-auto">
            {filtered.map(s => (
              <div
                key={s.id}
                className={`flex items-center gap-4 p-4 rounded-2xl cursor-pointer transition-all ${selectedId === s.id ? 'bg-primary-container/25 border-l-4 border-primary shadow-sm' : 'bg-white border border-outline-variant/20 hover:shadow-md'}`}
                onClick={() => setSelectedId(s.id)}
              >
                {s.imageUrl ? (
                  <img alt={s.name} className="w-12 h-12 rounded-full object-cover" src={s.imageUrl} />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-primary-container flex items-center justify-center text-primary font-bold">{getInitials(s.name)}</div>
                )}
                <div className="flex-1 min-w-0">
                  <h4 className="font-body-md font-bold text-on-surface truncate">{s.name}</h4>
                  <p className="text-[11px] text-on-surface-variant">{s.specialty}</p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border ${getRoleColor(s.role)}`}>{formatRole(s.role)}</span>
                  <span className={`w-2 h-2 rounded-full ${s.status === 'ACTIVE' ? 'bg-green-500' : 'bg-orange-400'}`}></span>
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <EmptyStateCard
                icon="group_off"
                title="Belum Ada Karyawan"
                description="Belum ada karyawan pada filter peran ini. Tambahkan karyawan baru untuk memulai."
              />
            )}
          </div>
        </div>

        {/* Detail Panel */}
        <div className="col-span-12 lg:col-span-7 flex flex-col min-h-0">
          {selected ? (
            <div className="bento-card rounded-2xl overflow-y-auto flex-1 min-h-0 flex flex-col">
              {/* Profile Header */}
              <div className="bg-gradient-to-br from-[#FFFDF9] to-[#F9F4E8] p-8 border-b border-[#D4AF37]/20 flex items-center gap-6 relative overflow-hidden rounded-t-2xl">
                {/* Subtle gold gradient accent in background */}
                <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37]/10 rounded-full blur-[80px] -mr-10 -mt-10"></div>
                
                {selected.imageUrl ? (
                  <img alt={selected.name} className="w-24 h-24 rounded-2xl object-cover shadow-[0_10px_30px_rgba(212,175,55,0.15)] border border-[#D4AF37]/30 relative z-10" src={selected.imageUrl} />
                ) : (
                  <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-[#FFF5D1] to-[#FBE4A0] flex items-center justify-center text-[#B28B22] font-display-md text-[32px] shadow-sm border border-[#D4AF37]/30 relative z-10">{getInitials(selected.name)}</div>
                )}
                <div className="flex-1 relative z-10">
                  <h3 className="font-display-md text-[28px] font-bold text-[#3E3626]">{selected.name}</h3>
                  <p className="font-body-md text-[#7D7058] mt-1">{selected.specialty}</p>
                  <div className="flex items-center gap-3 mt-3">
                    <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${getRoleColor(selected.role)}`}>{formatRole(selected.role)}</span>
                    <span className={`flex items-center gap-1.5 text-[11px] font-bold ${selected.status === 'ACTIVE' ? 'text-[#2D6A4F]' : 'text-[#9C6644]'}`}>
                      <span className={`w-2 h-2 rounded-full ${selected.status === 'ACTIVE' ? 'bg-[#40916C]' : 'bg-[#D4A373]'}`}></span>
                      {selected.status === 'ACTIVE' ? 'Aktif' : 'Cuti / Nonaktif'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-8 space-y-8 bg-white flex-1 flex flex-col justify-between">
                {/* Stats */}
                <div className={`grid ${['DOCTOR', 'THERAPIST'].includes(selected.role) ? 'grid-cols-2' : 'grid-cols-1'} gap-6`}>
                  <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#D4AF37]/20 shadow-[0_4px_20px_rgba(212,175,55,0.05)] flex flex-col justify-center relative overflow-hidden group hover:border-[#D4AF37]/50 transition-colors">
                    <div className="absolute right-0 top-0 w-16 h-16 bg-[#D4AF37]/5 rounded-bl-full group-hover:scale-110 transition-transform"></div>
                    <p className="text-[11px] font-bold uppercase text-[#A89467] tracking-wider">Bergabung Sejak</p>
                    <p className="font-headline-md text-[#3E3626] mt-2">{new Date(selected.joinDate).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}</p>
                  </div>
                  {['DOCTOR', 'THERAPIST'].includes(selected.role) && (
                    <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#D4AF37]/20 shadow-[0_4px_20px_rgba(212,175,55,0.05)] flex flex-col justify-center relative overflow-hidden group hover:border-[#D4AF37]/50 transition-colors">
                      <div className="absolute right-0 top-0 w-16 h-16 bg-[#D4AF37]/5 rounded-bl-full group-hover:scale-110 transition-transform"></div>
                      <p className="text-[11px] font-bold uppercase text-[#A89467] tracking-wider">Pasien Ditangani</p>
                      <p className="font-headline-md text-[#3E3626] mt-2">
                        {selected.role === 'DOCTOR' ? (selected._count?.medicalRecords || selected._count?.doctorQueues || 0) : (selected._count?.therapistQueues || 0)}
                      </p>
                    </div>
                  )}
                </div>

                <div className="border-t border-[#D4AF37]/20 pt-8 flex flex-wrap gap-4">
                  <button 
                    className="flex-1 py-3 bg-[#3E3626] text-[#F9F4E8] rounded-xl font-label-md hover:bg-[#2A2419] transition-all flex items-center justify-center gap-2 shadow-md hover:-translate-y-0.5"
                    onClick={() => {
                      setEditingId(selected.id);
                      setFormData({ 
                        name: selected.name, 
                        role: selected.role, 
                        specialty: selected.specialty, 
                        joinDate: new Date(selected.joinDate).toISOString().split('T')[0], 
                        imageUrl: selected.imageUrl || '',
                        imageKey: selected.imageKey || '',
                      });
                      setShowModal(true);
                    }}
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                    Edit Profil
                  </button>
                  <button 
                    className={`flex-1 py-3 rounded-xl font-label-md transition-all flex items-center justify-center gap-2 shadow-sm hover:-translate-y-0.5 ${selected.status === 'ACTIVE' ? 'bg-white text-[#A89467] border border-[#D4AF37]/40 hover:bg-[#F9F4E8]' : 'bg-[#3E3626] text-white border border-[#3E3626] hover:bg-[#2A2419]'}`}
                    onClick={() => toggleStatus(selected.id)}
                  >
                    <span className="material-symbols-outlined text-[18px]">{selected.status === 'ACTIVE' ? 'event_busy' : 'event_available'}</span>
                    {selected.status === 'ACTIVE' ? 'Set Cuti' : 'Set Aktif'}
                  </button>
                  <button 
                    className="w-14 h-12 flex items-center justify-center rounded-xl bg-white text-[#B76E79] hover:bg-[#FFF5F6] border border-[#B76E79]/40 transition-all shadow-sm hover:-translate-y-0.5"
                    onClick={() => setDeleteTarget({ id: selected.id, name: selected.name })}
                    title="Hapus Karyawan"
                  >
                    <span className="material-symbols-outlined text-[20px]">delete</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="glass-card ambient-shadow rounded-2xl flex-1 flex flex-col">
              <EmptyStateCard
                icon="person_search"
                title="Pilih Karyawan"
                description="Pilih salah satu karyawan di samping untuk melihat detail profil, peran, dan status aktif."
              />
            </div>
          )}
        </div>
      </div>

      {/* Modal Tambah/Edit */}
      {showModal && (
        <AppModal
          title={editingId ? 'Edit Karyawan' : 'Tambah Karyawan Baru'}
          subtitle="Lengkapi profil dan peran staf klinik."
          icon="badge"
          maxWidth="3xl"
          onClose={() => setShowModal(false)}
          disableClose={isUploadingImage}
          footer={
            <>
              <button
                type="button"
                className={MODAL_BTN_SECONDARY_CLS}
                onClick={() => setShowModal(false)}
                disabled={isUploadingImage}
              >
                Batal
              </button>
              <button
                type="button"
                className={MODAL_BTN_PRIMARY_CLS}
                onClick={handleSave}
                disabled={isUploadingImage}
              >
                <span className="material-symbols-outlined text-[18px]">
                  {editingId ? 'save' : 'person_add'}
                </span>
                {editingId ? 'Simpan Perubahan' : 'Tambah Karyawan'}
              </button>
            </>
          }
        >
          {empDraftRestored && (
            <DraftBanner
              onClear={() => {
                clearDraft(editingId ? `employee:edit:${editingId}` : 'employee:create');
                setEmpDraftRestored(false);
                if (!editingId) {
                  setFormData({
                    name: '',
                    role: 'THERAPIST',
                    specialty: '',
                    joinDate: new Date().toISOString().split('T')[0],
                    imageUrl: '',
                    imageKey: '',
                  });
                }
              }}
            />
          )}

          <ProfileImageUploader
            imageUrl={formData.imageUrl}
            imageKey={formData.imageKey}
            initials={formData.name ? getInitials(formData.name) : undefined}
            onUploadingChange={setIsUploadingImage}
            onChange={({ imageUrl, imageKey }) =>
              setFormData((prev) => ({ ...prev, imageUrl, imageKey }))
            }
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={MODAL_LABEL_CLS}>Nama Lengkap *</label>
              <input
                type="text"
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: dr. Budi Santoso"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Spesialisasi / Deskripsi Peran *</label>
              <input
                type="text"
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: Beauty Doctor / Terapis Facial / Compounding"
                value={formData.specialty}
                onChange={(e) => setFormData({ ...formData, specialty: e.target.value })}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Peran *</label>
              <AppSelect
                value={formData.role}
                onChange={(val) => setFormData({ ...formData, role: val as EmployeeRole })}
                options={[
                  { value: 'DOCTOR', label: 'Dokter' },
                  { value: 'THERAPIST', label: 'Terapis' },
                  { value: 'PHARMACIST', label: 'Apoteker' },
                  { value: 'RECEPTIONIST', label: 'Kasir / Resepsionis' },
                ]}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Tanggal Bergabung *</label>
              <AppDatePicker
                value={formData.joinDate}
                onChange={(val) => setFormData({ ...formData, joinDate: val })}
                placeholder="Pilih tanggal bergabung"
                minYear={2010}
                maxYear={new Date().getFullYear() + 1}
              />
            </div>
          </div>
        </AppModal>
      )}
      {deleteTarget && (
        <ConfirmDialog
          title="Hapus Karyawan?"
          description={
            <>
              Data karyawan <strong>{deleteTarget.name}</strong> akan dihapus permanen dari sistem.
              Tindakan ini tidak dapat dibatalkan.
            </>
          }
          confirmLabel="Ya, Hapus"
          isLoading={isDeleting}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
      </div>
    </div>
  );
}
