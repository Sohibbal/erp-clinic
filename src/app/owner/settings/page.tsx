'use client';

import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { getClinicProfile, updateClinicProfile, updateOperatingHours } from '@/actions/clinic';
import { getSystemAccounts, resetPassword } from '@/actions/auth';
import { PageHeader } from '@/components/layout/PageHeader';
import { AppModal } from '@/components/ui/AppModal';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { sortOperatingHours } from '@/lib/booking-utils';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import type { UserRole } from '@/generated/prisma/client';

export default function OwnerSettingsPage() {
  const [profile, setProfile] = useState<any>({
    name: '',
    address: '',
    phone: '',
    email: '',
    licenseNumber: '',
  });
  const [originalProfile, setOriginalProfile] = useState<any>(null);

  const [hours, setHours] = useState<any[]>([]);
  const [originalHours, setOriginalHours] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editingHours, setEditingHours] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isSavingHours, setIsSavingHours] = useState(false);

  // Reset Password Modal State
  const [resetModal, setResetModal] = useState({ isOpen: false, userId: '', email: '', newPass: '' });
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      setIsLoading(true);
      const [clinicData, accData] = await Promise.all([
        getClinicProfile(),
        getSystemAccounts(),
      ]);

      const sortedHours = sortOperatingHours(clinicData.operatingHours || []);
      setProfile(clinicData);
      setOriginalProfile(clinicData);
      setHours(sortedHours);
      setOriginalHours(sortedHours);
      setAccounts(accData);
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal memuat pengaturan sistem.'));
    } finally {
      setIsLoading(false);
    }
  }

  const handleSaveProfile = async () => {
    if (!profile.name?.trim()) {
      toast.error('Nama klinik wajib diisi.');
      return;
    }
    setIsSavingProfile(true);
    try {
      await updateClinicProfile({
        name: profile.name.trim(),
        address: profile.address || '',
        phone: profile.phone || '',
        email: profile.email || '',
      });
      setOriginalProfile(profile);
      toast.success('Profil klinik berhasil disimpan.');
      setEditingProfile(false);
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menyimpan profil klinik.'));
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleCancelProfile = () => {
    if (originalProfile) setProfile(originalProfile);
    setEditingProfile(false);
  };

  const handleSaveHours = async () => {
    setIsSavingHours(true);
    try {
      const updated = await updateOperatingHours(
        hours.map(h => ({
          dayOfWeek: h.dayOfWeek,
          openTime: h.openTime,
          closeTime: h.closeTime,
          isOpen: h.isOpen,
        }))
      );
      const sorted = sortOperatingHours(updated);
      setHours(sorted);
      setOriginalHours(sorted);
      toast.success('Jam operasional berhasil disimpan.');
      setEditingHours(false);
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menyimpan jam operasional.'));
    } finally {
      setIsSavingHours(false);
    }
  };

  const handleCancelHours = () => {
    setHours(originalHours);
    setEditingHours(false);
  };

  const toggleDay = (idx: number) => {
    if (!editingHours) return;
    setHours(prev => prev.map((h, i) => (i === idx ? { ...h, isOpen: !h.isOpen } : h)));
  };

  const updateHoursState = (idx: number, field: 'openTime' | 'closeTime', value: string) => {
    setHours(prev => prev.map((h, i) => (i === idx ? { ...h, [field]: value } : h)));
  };

  const openResetModal = (userId: string, email: string) => {
    setResetModal({ isOpen: true, userId, email, newPass: '' });
  };

  const closeResetModal = () => {
    if (isResetting) return;
    setResetModal({ isOpen: false, userId: '', email: '', newPass: '' });
  };

  const handleConfirmReset = async () => {
    const { userId, email, newPass } = resetModal;

    if (!newPass) {
      toast.error('Kata sandi tidak boleh kosong.');
      return;
    }

    if (newPass.length < 6) {
      toast.error('Kata sandi harus minimal 6 karakter.');
      return;
    }

    setIsResetting(true);
    try {
      await resetPassword(userId, newPass);
      toast.success(`Kata sandi untuk ${email} berhasil direset.`);
      setResetModal({ isOpen: false, userId: '', email: '', newPass: '' });
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal mereset kata sandi.'));
    } finally {
      setIsResetting(false);
    }
  };

  const getRoleIcon = (role: UserRole) => {
    switch (role) {
      case 'OWNER': return 'shield_person';
      case 'KASIR': return 'point_of_sale';
      case 'APOTEKER': return 'medication';
      default: return 'person';
    }
  };

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Memuat pengaturan...</div>;
  }

  return (
    <div className="flex flex-col min-h-screen w-full">
      <PageHeader
        icon="settings"
        title="Pengaturan Klinik"
        subtitle="Kelola profil klinik, jam operasional, dan kontrol akses sistem."
      />

      <div className="p-5 md:p-6 space-y-5 w-full flex-1 flex flex-col">
        {/* Top Row: Equal-Height Clinic Profile & Operating Hours */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Clinic Profile */}
          <div className="bento-card rounded-2xl overflow-hidden flex flex-col h-full">
            <div className="bg-primary/5 px-6 py-4 border-b border-outline-variant/30 flex justify-between items-center gap-3 shrink-0">
              <h3 className="font-headline-sm text-[16px] font-bold text-primary flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px]">store</span>
                Profil Klinik
              </h3>
              {!editingProfile ? (
                <button
                  className="px-3.5 py-1.5 bg-white border border-outline-variant/70 text-on-surface-variant rounded-xl font-label-md text-[12px] hover:bg-surface-container-low transition-all flex items-center gap-1.5"
                  onClick={() => setEditingProfile(true)}
                >
                  <span className="material-symbols-outlined text-[15px]">edit</span>Ubah
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    className="px-3 py-1.5 bg-white border border-outline-variant/70 text-on-surface-variant rounded-xl font-label-md text-[12px] hover:bg-surface-container-low transition-all"
                    onClick={handleCancelProfile}
                    disabled={isSavingProfile}
                  >
                    Batal
                  </button>
                  <button
                    className="px-3.5 py-1.5 bg-primary text-white rounded-xl font-label-md text-[12px] hover:opacity-90 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                    onClick={handleSaveProfile}
                    disabled={isSavingProfile}
                  >
                    <span className="material-symbols-outlined text-[15px]">check</span>
                    {isSavingProfile ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              )}
            </div>

            <div className="p-6 space-y-5 flex-1">
              <div>
                <label className="font-label-md text-[11px] font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                  Nama Klinik
                </label>
                {editingProfile ? (
                  <input
                    type="text"
                    className="w-full bg-white border border-outline-variant/60 rounded-xl px-4 py-2.5 text-[14px] text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                    value={profile.name}
                    onChange={(e) => setProfile((prev: any) => ({ ...prev, name: e.target.value }))}
                  />
                ) : (
                  <p className="font-body-md text-on-surface font-bold">{profile.name}</p>
                )}
              </div>

              <div>
                <label className="font-label-md text-[11px] font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                  Alamat
                </label>
                {editingProfile ? (
                  <textarea
                    className="w-full bg-white border border-outline-variant/60 rounded-xl px-4 py-2.5 text-[14px] text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all min-h-[76px]"
                    value={profile.address || ''}
                    onChange={(e) => setProfile((prev: any) => ({ ...prev, address: e.target.value }))}
                  />
                ) : (
                  <p className="font-body-sm text-on-surface leading-relaxed">{profile.address || '-'}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-label-md text-[11px] font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                    Telepon
                  </label>
                  {editingProfile ? (
                    <input
                      type="text"
                      className="w-full bg-white border border-outline-variant/60 rounded-xl px-4 py-2.5 text-[14px] text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                      value={profile.phone || ''}
                      onChange={(e) => setProfile((prev: any) => ({ ...prev, phone: e.target.value }))}
                    />
                  ) : (
                    <p className="font-body-sm text-on-surface font-medium">{profile.phone || '-'}</p>
                  )}
                </div>
                <div>
                  <label className="font-label-md text-[11px] font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                    Email
                  </label>
                  {editingProfile ? (
                    <input
                      type="email"
                      className="w-full bg-white border border-outline-variant/60 rounded-xl px-4 py-2.5 text-[14px] text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                      value={profile.email || ''}
                      onChange={(e) => setProfile((prev: any) => ({ ...prev, email: e.target.value }))}
                    />
                  ) : (
                    <p className="font-body-sm text-on-surface font-medium">{profile.email || '-'}</p>
                  )}
                </div>
              </div>

              <div>
                <label className="font-label-md text-[11px] font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                  No. Izin Medis
                </label>
                <p className="text-[13px] text-on-surface font-mono bg-surface-container-low border border-outline-variant/30 px-3 py-1.5 rounded-lg w-fit">
                  {profile.licenseNumber || '-'}
                </p>
              </div>
            </div>
          </div>

          {/* Operating Hours (Senin -> Minggu) */}
          <div className="bento-card rounded-2xl overflow-hidden flex flex-col h-full">
            <div className="bg-primary/5 px-6 py-4 border-b border-outline-variant/30 flex justify-between items-center gap-3 shrink-0">
              <h3 className="font-headline-sm text-[16px] font-bold text-primary flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px]">schedule</span>
                Jam Operasional
              </h3>
              {!editingHours ? (
                <button
                  className="px-3.5 py-1.5 bg-white border border-outline-variant/70 text-on-surface-variant rounded-xl font-label-md text-[12px] hover:bg-surface-container-low transition-all flex items-center gap-1.5"
                  onClick={() => setEditingHours(true)}
                >
                  <span className="material-symbols-outlined text-[15px]">edit</span>Ubah
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    className="px-3 py-1.5 bg-white border border-outline-variant/70 text-on-surface-variant rounded-xl font-label-md text-[12px] hover:bg-surface-container-low transition-all"
                    onClick={handleCancelHours}
                    disabled={isSavingHours}
                  >
                    Batal
                  </button>
                  <button
                    className="px-3.5 py-1.5 bg-primary text-white rounded-xl font-label-md text-[12px] hover:opacity-90 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                    onClick={handleSaveHours}
                    disabled={isSavingHours}
                  >
                    <span className="material-symbols-outlined text-[15px]">check</span>
                    {isSavingHours ? 'Menyimpan...' : 'Simpan Jam'}
                  </button>
                </div>
              )}
            </div>

            <div className="p-6 space-y-2.5 flex-1">
              {hours.map((h, idx) => (
                <div
                  key={h.dayOfWeek}
                  className={`flex items-center gap-4 px-3.5 py-2.5 rounded-xl border transition-all ${
                    h.isOpen
                      ? 'bg-white border-outline-variant/30'
                      : 'bg-surface-container-low/50 border-outline-variant/20 opacity-70'
                  }`}
                >
                  <button
                    type="button"
                    className={`w-10 h-6 rounded-full transition-all relative shrink-0 ${
                      h.isOpen ? 'bg-primary' : 'bg-outline-variant/50'
                    } ${!editingHours ? 'cursor-default' : 'cursor-pointer'}`}
                    onClick={() => toggleDay(idx)}
                    disabled={!editingHours}
                    aria-label={`Status buka hari ${h.dayOfWeek}`}
                  >
                    <span
                      className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-all ${
                        h.isOpen ? 'left-[18px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                  <span className="text-[14px] text-on-surface font-bold w-20 shrink-0">
                    {h.dayOfWeek}
                  </span>
                  {h.isOpen ? (
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <input
                        type="time"
                        className="bg-white border border-outline-variant/60 rounded-lg px-3 py-1.5 text-[13px] text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all disabled:bg-surface-container-low/40 disabled:text-on-surface-variant"
                        value={h.openTime}
                        onChange={(e) => updateHoursState(idx, 'openTime', e.target.value)}
                        disabled={!editingHours}
                      />
                      <span className="text-on-surface-variant text-[12.5px]">s/d</span>
                      <input
                        type="time"
                        className="bg-white border border-outline-variant/60 rounded-lg px-3 py-1.5 text-[13px] text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all disabled:bg-surface-container-low/40 disabled:text-on-surface-variant"
                        value={h.closeTime}
                        onChange={(e) => updateHoursState(idx, 'closeTime', e.target.value)}
                        disabled={!editingHours}
                      />
                    </div>
                  ) : (
                    <span className="text-[13px] text-on-surface-variant italic">Tutup</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Account Access */}
        <div className="bento-card rounded-2xl overflow-hidden">
          <div className="bg-primary/5 px-6 py-4 border-b border-outline-variant/30">
            <h3 className="font-headline-sm text-[16px] font-bold text-primary flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">admin_panel_settings</span>
              Kontrol Akses Sistem
            </h3>
            <p className="text-[12.5px] text-on-surface-variant mt-0.5">
              Kelola kredensial login untuk setiap peran di sistem.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[600px]">
              <thead className="bg-primary-container/10 border-b border-outline-variant/30">
                <tr>
                  <th className="px-6 py-3.5 font-label-md text-[11px] text-on-surface-variant uppercase tracking-wider">Peran</th>
                  <th className="px-6 py-3.5 font-label-md text-[11px] text-on-surface-variant uppercase tracking-wider">Nama Karyawan</th>
                  <th className="px-6 py-3.5 font-label-md text-[11px] text-on-surface-variant uppercase tracking-wider">Email</th>
                  <th className="px-6 py-3.5 font-label-md text-[11px] text-on-surface-variant uppercase tracking-wider">Status</th>
                  <th className="px-6 py-3.5 font-label-md text-[11px] text-on-surface-variant uppercase tracking-wider text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/20">
                {accounts.map(acc => (
                  <tr key={acc.id} className="hover:bg-primary-container/5 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <span className="material-symbols-outlined text-primary text-[20px]">{getRoleIcon(acc.role)}</span>
                        <span className="text-[14px] font-bold text-on-surface">{acc.role}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-[14px] text-on-surface">
                      {acc.employee?.name || '-'}
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-mono text-[12px] text-on-surface-variant bg-surface-container-low border border-outline-variant/30 px-2.5 py-1 rounded-lg">
                        {acc.email}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center gap-1.5 text-[11.5px] font-bold px-2.5 py-1 rounded-full ${acc.isActive ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${acc.isActive ? 'bg-green-500' : 'bg-red-500'}`} />
                        {acc.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        className="px-3.5 py-1.5 bg-white border border-outline-variant/70 text-on-surface-variant rounded-xl font-label-md text-[12px] hover:bg-primary-container/15 hover:text-primary hover:border-primary/50 transition-colors"
                        onClick={() => openResetModal(acc.id, acc.email)}
                      >
                        Reset Kata Sandi
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Standardized Reset Password Modal */}
      {resetModal.isOpen && (
        <AppModal
          title="Reset Kata Sandi"
          subtitle={`Perbarui kata sandi untuk akun ${resetModal.email}`}
          icon="lock_reset"
          maxWidth="md"
          onClose={closeResetModal}
          disableClose={isResetting}
          footer={
            <>
              <button
                type="button"
                className={MODAL_BTN_SECONDARY_CLS}
                onClick={closeResetModal}
                disabled={isResetting}
              >
                Batal
              </button>
              <button
                type="button"
                className={MODAL_BTN_PRIMARY_CLS}
                onClick={handleConfirmReset}
                disabled={isResetting}
              >
                <span className="material-symbols-outlined text-[18px]">check</span>
                {isResetting ? 'Menyimpan...' : 'Simpan'}
              </button>
            </>
          }
        >
          <div>
            <label className={MODAL_LABEL_CLS}>Kata Sandi Baru *</label>
            <input
              type="password"
              className={`${MODAL_INPUT_CLS} bg-white`}
              placeholder="Masukkan minimal 6 karakter"
              value={resetModal.newPass}
              onChange={(e) => setResetModal(prev => ({ ...prev, newPass: e.target.value }))}
              onKeyDown={(e) => e.key === 'Enter' && handleConfirmReset()}
              autoFocus
            />
          </div>
        </AppModal>
      )}
    </div>
  );
}
