'use client';

import { useState, useEffect } from 'react';
import {
  Plus,
  Smartphone,
  Activity,
  TrendingUp,
  Copy,
  FileText,
  RefreshCw,
  Edit2,
  Wifi,
  WifiOff,
  PauseCircle
} from 'lucide-react';
import Link from 'next/link';
import {
  AdminPage,
  AdminDataTable,
  AdminColumn,
  AdminStatCard,
  AdminModal,
  AdminConfirmationDialog
} from '@/components/admin';
import { formatRelativeDate } from '@/components/admin/admin-utils';
import NeumorphButton from '@/components/ui/neumorph-button';
import { WalletTeacherPicker } from './WalletTeacherPicker';
import { walletService, type WalletTeacher, type WalletTeacherScope, type WalletDto, type CreateWalletDto, type UpdateWalletLimitsDto } from '@/services/wallet-service';
import toast from 'react-hot-toast';

const SMS_SENDER_OPTIONS = [
  { value: 'VF-Cash', label: 'VF-Cash', hint: 'فودافون كاش، الاسم الظاهر في الرسائل غالباً' },
  { value: 'VodafoneCash', label: 'VodafoneCash', hint: 'فودافون كاش، اسم بديل لبعض الأجهزة' },
  { value: 'EtisalatCash', label: 'EtisalatCash', hint: 'اتصالات كاش' },
  { value: 'OrangeCash', label: 'OrangeCash', hint: 'أورنج كاش' },
  { value: 'InstaPay', label: 'InstaPay', hint: 'إنستاباي' },
];

const DEFAULT_RECHARGE_PAUSE_MESSAGE = 'التحويل متوقف مؤقتًا لحين تفعيل رقم التحويل الجديد. متوقع رجوع الخدمة خلال 24 ساعة. يرجى المحاولة لاحقًا.';

const toLocalDateTimeInput = (dateTimeValue?: string) => {
  if (!dateTimeValue) return '';
  const date = new Date(dateTimeValue);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

export default function AdminWalletsPageClient() {
  const [teachers, setTeachers] = useState<WalletTeacher[] | null>(null);
  const [teacherError, setTeacherError] = useState(false);
  const [scope, setScope] = useState<WalletTeacherScope>({ allTeachers: true, teacherIds: [] });
  const teacherScope = scope.allTeachers ? { allTeachers: true, teacherIds: [] } : scope;
  const [wallets, setWallets] = useState<WalletDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState('');

  // Modals state
  const [activeModal, setActiveModal] = useState<'add' | 'edit' | null>(null);
  const [selectedWallet, setSelectedWallet] = useState<WalletDto | null>(null);
  const [walletPendingTokenReset, setWalletPendingTokenReset] = useState<WalletDto | null>(null);

  // Form states
  const [phoneNumber, setPhoneNumber] = useState('');
  const [label, setLabel] = useState('');
  const [dailyLimit, setDailyLimit] = useState(30000);
  const [monthlyLimit, setMonthlyLimit] = useState(100000);
  const [smsSenderFilters, setSmsSenderFilters] = useState<string[]>(['VF-Cash', 'VodafoneCash']);
  const [isRechargePaused, setIsRechargePaused] = useState(false);
  const [rechargePauseMessage, setRechargePauseMessage] = useState(DEFAULT_RECHARGE_PAUSE_MESSAGE);
  const [rechargeResumeAt, setRechargeResumeAt] = useState('');

  const toggleSmsSenderFilter = (value: string) => {
    setSmsSenderFilters((prev) =>
      prev.includes(value)
        ? prev.filter((item) => item !== value)
        : [...prev, value]
    );
  };

  const loadTeachers = () => {
    setTeacherError(false);
    void walletService.getTeachers().then(setTeachers).catch(() => setTeacherError(true));
  };

  useEffect(() => {
    loadTeachers();
    fetchWallets();
  }, []);

  const fetchWallets = async () => {
    try {
      setLoading(true);
      setError('');
      const data = await walletService.getWallets();
      setWallets(data || []);
    } catch (err: any) {
      console.error(err);
      setError('فشل في تحميل المحافظ الرقمية.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleActive = async (walletId: string, currentStatus: boolean) => {
    setActionLoading(walletId);
    try {
      const newStatus = !currentStatus;
      await walletService.toggleWallet(walletId, newStatus);
      setWallets(prev =>
        prev.map(w => w.id === walletId ? { ...w, isActive: newStatus } : w)
      );
      toast.success(newStatus ? 'تم تفعيل المحفظة بنجاح.' : 'تم إيقاف تفعيل المحفظة.');
    } catch (err) {
      console.error(err);
      toast.error('فشل في تغيير حالة تفعيل المحفظة.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRegenerateToken = async (walletId: string) => {
    setActionLoading(walletId);
    try {
      const response = await walletService.regenerateToken(walletId);
      if (response.success) {
        setWallets(prev =>
          prev.map(w => w.id === walletId ? { ...w, pairingToken: response.data, deviceStatus: 'Disconnected' } : w)
        );
        toast.success('تم إعادة توليد كود الربط بنجاح.');
      } else {
        toast.error(response.message || 'فشل في إعادة توليد كود الربط.');
      }
    } catch (err) {
      console.error(err);
      toast.error('فشل في إعادة توليد كود الربط.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleOpenAddModal = () => {
    setPhoneNumber('');
    setLabel('');
    setDailyLimit(30000);
    setMonthlyLimit(100000);
    setSmsSenderFilters(['VF-Cash', 'VodafoneCash']);
    setIsRechargePaused(false);
    setRechargePauseMessage(DEFAULT_RECHARGE_PAUSE_MESSAGE);
    setRechargeResumeAt('');
    setScope({ allTeachers: true, teacherIds: [] });
    setActiveModal('add');
  };

  const handleOpenEditModal = (wallet: WalletDto) => {
    if (!wallet.teacherScope) {
      toast.error('حدّث الصفحة لتحميل إعدادات ظهور المحفظة قبل التعديل.');
      return;
    }
    setScope(wallet.teacherScope);
    setSelectedWallet(wallet);
    setLabel(wallet.label);
    setDailyLimit(wallet.dailyLimit);
    setMonthlyLimit(wallet.monthlyLimit);
    setSmsSenderFilters(wallet.smsSenderFilters?.length ? wallet.smsSenderFilters : ['VF-Cash', 'VodafoneCash']);
    setIsRechargePaused(wallet.isRechargePaused);
    setRechargePauseMessage(wallet.rechargePauseMessage || DEFAULT_RECHARGE_PAUSE_MESSAGE);
    setRechargeResumeAt(toLocalDateTimeInput(wallet.rechargeResumeAt));
    setActiveModal('edit');
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNumber.trim() || !label.trim()) {
      toast.error('يرجى ملء جميع الحقول المطلوبة.');
      return;
    }

    if (!teacherScope.allTeachers && !teacherScope.teacherIds.length) {
      toast.error('اختر مدرسًا واحدًا على الأقل.');
      return;
    }

    if (smsSenderFilters.length === 0) {
      toast.error('اختر اسم مرسل واحد على الأقل.');
      return;
    }

    const dto: CreateWalletDto = {
      phoneNumber: phoneNumber.trim(),
      label: label.trim(),
      dailyLimit,
      monthlyLimit,
      teacherScope,
      smsSenderFilters,
    };

    try {
      setLoading(true);
      const response = await walletService.createWallet(dto);
      if (response.success && response.data) {
        toast.success('تم إضافة المحفظة الرقمية بنجاح.');
        setActiveModal(null);
        fetchWallets();
      } else {
        toast.error('فشل في إضافة المحفظة.');
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || 'فشل في إضافة المحفظة.');
    } finally {
      setLoading(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWallet) return;

    if (!label.trim()) {
      toast.error('الاسم التعريفي للمحفظة مطلوب.');
      return;
    }

    if (!teacherScope.allTeachers && !teacherScope.teacherIds.length) {
      toast.error('اختر مدرسًا واحدًا على الأقل.');
      return;
    }

    if (smsSenderFilters.length === 0) {
      toast.error('اختر اسم مرسل واحد على الأقل.');
      return;
    }

    const dto: UpdateWalletLimitsDto = {
      label: label.trim(),
      dailyLimit,
      monthlyLimit,
      teacherScope: scope === selectedWallet.teacherScope ? undefined : teacherScope,
      smsSenderFilters,
      isRechargePaused,
      rechargePauseMessage: isRechargePaused ? rechargePauseMessage.trim() : undefined,
      rechargeResumeAt: isRechargePaused && rechargeResumeAt ? new Date(rechargeResumeAt).toISOString() : undefined,
    };

    try {
      setLoading(true);
      const response = await walletService.updateLimits(selectedWallet.id, dto);
      if (response.success) {
        toast.success('تم تحديث إعدادات المحفظة بنجاح.');
        setActiveModal(null);
        fetchWallets();
      } else {
        toast.error('فشل في تحديث المحفظة.');
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || 'فشل في تحديث المحفظة.');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success('تم نسخ كود الربط إلى الحافظة.');
  };

  // Calculations for stats
  const totalWallets = wallets.length;
  const activeWallets = wallets.filter(w => w.isActive).length;
  const connectedDevices = wallets.filter(w => w.deviceStatus === 'Connected').length;
  const totalReceivedToday = wallets.reduce((total, wallet) => total + Number(wallet.dailyReceived), 0);
  const totalReceived = wallets.reduce((total, wallet) => total + Number(wallet.totalReceived), 0);

  const columns: AdminColumn<WalletDto>[] = [
    {
      key: 'walletInfo',
      label: 'المحفظة',
      render: (w) => (
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--admin-primary-15)] text-[var(--admin-primary)] shadow-[inset_0px_-1px_0px_0px_var(--admin-border)]">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <div className="font-bold text-[var(--admin-text)] text-sm">{w.label}</div>
            <div className="text-xs text-[var(--admin-muted)] font-mono mt-0.5">{w.phoneNumber}</div>
            <div className="mt-1 max-w-60 whitespace-normal text-xs font-bold text-[var(--admin-primary)]">
              {!w.teacherScope ? 'تحتاج تحديث الصفحة' : w.teacherScope.allTeachers ? 'كل المدرسين' : teachers
                ? w.teacherScope.teacherIds.map(id => teachers.find(t => t.id === id)?.name ?? 'مدرس غير متاح').join('، ')
                : `عدد المدرسين المحددين ${w.teacherScope.teacherIds.length}`}
            </div>
          </div>
        </div>
      )
    },
    {
      key: 'deviceStatus',
      label: 'اتصال الجهاز',
      render: (w) => {
        const isConnected = w.deviceStatus === 'Connected';
        return (
          <div className="flex flex-col items-start gap-1">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
              isConnected
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-500'
                : 'bg-rose-500/10 text-rose-600 dark:text-rose-500'
            }`}>
              {isConnected ? (
                <>
                  <Wifi className="h-3 w-3 animate-pulse" /> متصل
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" /> غير متصل
                </>
              )}
            </span>
            {w.lastSeenAt && (
              <span className="text-sm text-[var(--admin-muted)]">
                نشط {formatRelativeDate(w.lastSeenAt)}
              </span>
            )}
          </div>
        );
      }
    },
    {
      key: 'dailyReceived',
      label: 'الحد اليومي',
      render: (w) => {
        const ratio = w.dailyLimit > 0 ? (w.dailyReceived / w.dailyLimit) * 100 : 0;
        const isNearLimit = ratio >= 90;
        return (
          <div className="w-40 flex flex-col gap-1.5">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-[var(--admin-text)] font-mono">{w.dailyReceived} ج.م</span>
              <span className="text-[var(--admin-muted)] font-mono">/ {w.dailyLimit} ج.م</span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--admin-card-strong)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-500 ${
                  isNearLimit ? 'bg-rose-500' : 'bg-[var(--admin-primary)]'
                }`}
                style={{ width: `${Math.min(100, ratio)}%` }}
              />
            </div>
          </div>
        );
      }
    },
    {
      key: 'monthlyReceived',
      label: 'الحد الشهري',
      render: (w) => {
        const ratio = w.monthlyLimit > 0 ? (w.monthlyReceived / w.monthlyLimit) * 100 : 0;
        const isNearLimit = ratio >= 90;
        return (
          <div className="w-40 flex flex-col gap-1.5">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-[var(--admin-text)] font-mono">{w.monthlyReceived} ج.م</span>
              <span className="text-[var(--admin-muted)] font-mono">/ {w.monthlyLimit} ج.م</span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--admin-card-strong)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-500 ${
                  isNearLimit ? 'bg-rose-500' : 'bg-[var(--admin-primary)]'
                }`}
                style={{ width: `${Math.min(100, ratio)}%` }}
              />
            </div>
          </div>
        );
      }
    },
    {
      key: 'currentBalance',
      label: 'الرصيد الحالي',
      render: (w) => (
        <span className="font-mono font-bold text-sm text-[var(--admin-text)]">
          {w.currentBalance.toLocaleString('en-US')} ج.م
        </span>
      )
    },
    {
      key: 'pairingToken',
      label: 'كود الربط',
      render: (w) => (
        <div className="flex items-center gap-1.5">
          <code className="bg-[var(--admin-card-strong)] border border-[var(--admin-border)] px-2.5 py-1 rounded-lg text-xs font-mono font-bold text-[var(--admin-primary)] tracking-wider">
            {w.pairingToken}
          </code>
          <button
            type="button"
            onClick={() => copyToClipboard(w.pairingToken)}
            title="نسخ الكود"
            className="p-1.5 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-card)] text-[var(--admin-muted)] hover:text-[var(--admin-primary)] hover:bg-[var(--admin-hover)] transition-colors"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setWalletPendingTokenReset(w)}
            disabled={actionLoading === w.id}
            title="إعادة توليد كود الربط"
            className="p-1.5 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-card)] text-[var(--admin-muted)] hover:text-amber-500 hover:bg-[var(--admin-hover)] transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${actionLoading === w.id ? 'animate-spin' : ''}`} />
          </button>
        </div>
      )
    },
    {
      key: 'rechargeStatus',
      label: 'استقبال الطلاب',
      render: (w) => (
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
          w.isRechargePaused
            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
            : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        }`}>
          {w.isRechargePaused ? <PauseCircle className="h-3.5 w-3.5" /> : <Activity className="h-3.5 w-3.5" />}
          {w.isRechargePaused ? 'متوقف مؤقتًا' : 'متاح'}
        </span>
      )
    },
    {
      key: 'isActive',
      label: 'التفعيل',
      render: (w) => (
        <div className="flex items-center justify-center">
          <label className="relative inline-flex items-center cursor-pointer select-none">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={w.isActive}
              disabled={actionLoading === w.id}
              onChange={() => handleToggleActive(w.id, w.isActive)}
            />
            <div className="w-11 h-6 bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-full peer peer-focus:ring-2 peer-focus:ring-[var(--admin-primary-15)] peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:start-[2px] after:bg-[var(--admin-muted)] peer-checked:after:bg-[var(--admin-primary)] after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-[color,background-color,border-color,opacity,transform,box-shadow] peer-checked:bg-[var(--admin-primary-15)] peer-checked:border-[var(--admin-primary)] disabled:opacity-50"></div>
          </label>
        </div>
      )
    },
    {
      key: 'actions',
      label: 'الإجراءات',
      align: 'left',
      render: (w) => (
        <NeumorphButton
          type="button"
          onClick={() => handleOpenEditModal(w)}
          intent="ghost"
          size="sm"
        >
          <Edit2 className="h-3.5 w-3.5" />
          تعديل
        </NeumorphButton>
      )
    }
  ];

  return (
    <AdminPage
      activePath="/admin/wallets"
      sectionLabel="المالية والمدفوعات"
      pageTitle="إدارة المحافظ الرقمية"
      subtitle="إدارة محافظ Vodafone Cash وتطبيقات الاستماع والحدود اليومية للمطابقة الآلية."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/recharge-verification"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] px-4 text-sm font-black text-[var(--admin-text)] shadow-sm transition hover:bg-[var(--admin-hover)]"
          >
            <FileText className="h-4 w-4" />
            التحويلات وطلبات الشحن
          </Link>
          <NeumorphButton onClick={handleOpenAddModal} intent="primary" size="md">
            <Plus className="h-4 w-4" />
            إضافة محفظة جديدة
          </NeumorphButton>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Stats */}
        {loading && wallets.length === 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-[var(--admin-card)] border border-[var(--admin-border)]" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminStatCard
              variant="light"
              icon={Smartphone}
              label="إجمالي المحافظ"
              value={totalWallets}
              subtitle="المحافظ المسجلة بالنظام"
            />
            <AdminStatCard
              variant="light"
              icon={Activity}
              label="المحافظ النشطة"
              value={activeWallets}
              subtitle="محافظ مفعلة لاستقبل طلبات الطلاب"
            />
            <AdminStatCard
              variant="light"
              icon={Wifi}
              label="الأجهزة المتصلة"
              value={connectedDevices}
              subtitle="أجهزة أندرويد متصلة حالياً"
            />
            <AdminStatCard
              variant="accent"
              icon={TrendingUp}
              label="إجمالي المحصل اليوم"
              value={`${totalReceivedToday.toLocaleString('en-US')} ج.م`}
              subtitle="مجموع التحويلات المعتمدة في كل المحافظ"
            />
            <AdminStatCard
              variant="accent"
              icon={TrendingUp}
              label="إجمالي المحصل الكلي"
              value={`${totalReceived.toLocaleString('en-US')} ج.م`}
              subtitle="كل التحويلات المعتمدة والمطابقة منذ بداية النظام"
            />
          </div>
        )}

        {/* Table/Content */}
        <div className="admin-panel rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-4 sm:p-6 shadow-sm">
          <h2 className="text-xl font-black text-[var(--admin-text)] mb-4">قائمة المحافظ المتصلة</h2>

          <AdminDataTable
            data={wallets}
            columns={columns}
            loading={loading}
            rowKey={(item) => item.id}
            emptyMessage="لا توجد محافظ رقمية مسجلة حالياً. اضغط على 'إضافة محفظة جديدة' للبدء."
            errorMessage={error}
            onRetry={fetchWallets}
          />
        </div>
      </div>

      {/* Add Wallet Modal */}
      <AdminModal
        open={activeModal === 'add'}
        onClose={() => setActiveModal(null)}
        title="إضافة محفظة رقمية جديدة"
        subtitle="أدخل تفاصيل المحفظة والحدود القصوى لاستقبال الأموال."
      >
        <form onSubmit={handleAddSubmit} className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-bold text-[var(--admin-text)]">رقم الهاتف (الخاص بالمحفظة) *</label>
            <input
              type="text"
              required
              placeholder="مثال: 01012345678"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              className="admin-input font-mono text-left direction-ltr"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-bold text-[var(--admin-text)]">الاسم التعريفي للمحفظة *</label>
            <input
              type="text"
              required
              placeholder="مثال: محفظة فودافون كاش الرئيسية"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="admin-input"
            />
          </div>

          <WalletTeacherPicker value={scope} onChange={setScope} teachers={teachers} failed={teacherError} retry={loadTeachers} />

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-bold text-[var(--admin-text)]">الحد اليومي (ج.م)</label>
              <input
                type="number"
                min="0"
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="admin-input font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-bold text-[var(--admin-text)]">الحد الشهري (ج.م)</label>
              <input
                type="number"
                min="0"
                value={monthlyLimit}
                onChange={(e) => setMonthlyLimit(Number(e.target.value))}
                className="admin-input font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm font-bold text-[var(--admin-text)]">أسماء مرسلي الرسائل المستهدفة (SMS Senders)</label>
            <div className="grid gap-2 sm:grid-cols-2">
              {SMS_SENDER_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 transition ${
                    smsSenderFilters.includes(option.value)
                      ? 'border-[var(--admin-primary)] bg-[var(--admin-primary-10)] text-[var(--admin-primary)]'
                      : 'border-[var(--admin-border)] bg-[var(--admin-card-soft)] text-[var(--admin-text)] hover:bg-[var(--admin-hover)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={smsSenderFilters.includes(option.value)}
                    onChange={() => toggleSmsSenderFilter(option.value)}
                    className="mt-1 h-4 w-4 accent-[var(--admin-primary)]"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-black">{option.label}</span>
                    <span className="block text-sm font-medium leading-5 text-[var(--admin-muted)]">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <span className="text-sm text-[var(--admin-muted)] leading-relaxed">
              اختر أسماء الجهات التي تأتي منها رسائل التأكيد. تطبيق الأندرويد يلتقط الرسائل من هذه الأسماء فقط.
            </span>
          </div>

          <div className="mt-6 flex items-center justify-end gap-3">
            <NeumorphButton
              type="button"
              intent="ghost"
              onClick={() => setActiveModal(null)}
              disabled={loading}
            >
              إلغاء
            </NeumorphButton>
            <NeumorphButton
              type="submit"
              intent="primary"
              loading={loading}
            >
              حفظ وإضافة
            </NeumorphButton>
          </div>
        </form>
      </AdminModal>

      {/* Edit Wallet Modal */}
      <AdminModal
        open={activeModal === 'edit'}
        onClose={() => setActiveModal(null)}
        title="تعديل المحفظة الرقمية"
        subtitle={`تعديل تفاصيل وحدود المحفظة رقم: ${selectedWallet?.phoneNumber}`}
      >
        <form onSubmit={handleEditSubmit} className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-bold text-[var(--admin-text)]">الاسم التعريفي للمحفظة *</label>
            <input
              type="text"
              required
              placeholder="مثال: محفظة فودافون كاش الرئيسية"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="admin-input"
            />
          </div>

          <WalletTeacherPicker value={scope} onChange={setScope} teachers={teachers} failed={teacherError} retry={loadTeachers} />

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-bold text-[var(--admin-text)]">الحد اليومي (ج.م)</label>
              <input
                type="number"
                min="0"
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="admin-input font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-bold text-[var(--admin-text)]">الحد الشهري (ج.م)</label>
              <input
                type="number"
                min="0"
                value={monthlyLimit}
                onChange={(e) => setMonthlyLimit(Number(e.target.value))}
                className="admin-input font-mono"
              />
            </div>
          </div>

          <div className={`rounded-2xl border p-4 ${isRechargePaused ? 'border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10' : 'border-[var(--admin-border)] bg-[var(--admin-card-soft)]'}`}>
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
              <span>
                <span className="block text-sm font-black text-[var(--admin-text)]">إيقاف استقبال تحويلات الطلاب مؤقتًا</span>
                <span className="mt-1 block text-sm font-semibold text-[var(--admin-muted)]">المحفظة ستظل مفعلة للرسائل والمراجعة، لكن لن تستقبل طلبات دفع جديدة.</span>
              </span>
              <input type="checkbox" checked={isRechargePaused} onChange={(event) => setIsRechargePaused(event.target.checked)} className="h-5 w-5 shrink-0 accent-amber-600" />
            </label>
            {isRechargePaused && (
              <div className="mt-4 space-y-4 border-t border-amber-300/70 pt-4 dark:border-amber-500/30">
                <label className="block text-sm font-bold text-[var(--admin-text)]">
                  الرسالة التي ستظهر للطالب
                  <textarea required maxLength={500} value={rechargePauseMessage} onChange={(event) => setRechargePauseMessage(event.target.value)} rows={4} className="admin-input mt-2 resize-y" />
                </label>
                <label className="block text-sm font-bold text-[var(--admin-text)]">
                  العودة التلقائية (اختياري)
                  <input type="datetime-local" value={rechargeResumeAt} onChange={(event) => setRechargeResumeAt(event.target.value)} className="admin-input mt-2 font-mono" />
                </label>
                <button type="button" onClick={() => setRechargeResumeAt(toLocalDateTimeInput(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()))} className="min-h-11 rounded-xl border border-amber-400 bg-white px-4 text-sm font-black text-amber-800 hover:bg-amber-100 dark:bg-transparent dark:text-amber-200">
                  ضبط العودة بعد 24 ساعة
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm font-bold text-[var(--admin-text)]">أسماء مرسلي الرسائل المستهدفة (SMS Senders)</label>
            <div className="grid gap-2 sm:grid-cols-2">
              {SMS_SENDER_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 transition ${
                    smsSenderFilters.includes(option.value)
                      ? 'border-[var(--admin-primary)] bg-[var(--admin-primary-10)] text-[var(--admin-primary)]'
                      : 'border-[var(--admin-border)] bg-[var(--admin-card-soft)] text-[var(--admin-text)] hover:bg-[var(--admin-hover)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={smsSenderFilters.includes(option.value)}
                    onChange={() => toggleSmsSenderFilter(option.value)}
                    className="mt-1 h-4 w-4 accent-[var(--admin-primary)]"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-black">{option.label}</span>
                    <span className="block text-sm font-medium leading-5 text-[var(--admin-muted)]">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <span className="text-sm text-[var(--admin-muted)] leading-relaxed">
              اختر أسماء الجهات التي تأتي منها رسائل التأكيد. تطبيق الأندرويد يلتقط الرسائل من هذه الأسماء فقط.
            </span>
          </div>

          <div className="mt-6 flex items-center justify-end gap-3">
            <NeumorphButton
              type="button"
              intent="ghost"
              onClick={() => setActiveModal(null)}
              disabled={loading}
            >
              إلغاء
            </NeumorphButton>
            <NeumorphButton
              type="submit"
              intent="primary"
              loading={loading}
            >
              تحديث الإعدادات
            </NeumorphButton>
          </div>
        </form>
      </AdminModal>
      <AdminConfirmationDialog
        open={walletPendingTokenReset !== null}
        onClose={() => setWalletPendingTokenReset(null)}
        onConfirm={async () => {
          if (!walletPendingTokenReset) return;
          await handleRegenerateToken(walletPendingTokenReset.id);
          setWalletPendingTokenReset(null);
        }}
        title="إعادة توليد كود الربط"
        consequence={`سيتم فصل التطبيق المتصل بمحفظة «${walletPendingTokenReset?.label ?? ''}» فورًا، ولن يعمل مرة أخرى قبل إدخال الكود الجديد.`}
        confirmLabel="إعادة توليد الكود وفصل الجهاز"
        variant="danger"
        isConfirming={actionLoading === walletPendingTokenReset?.id}
      />
    </AdminPage>
  );
}
