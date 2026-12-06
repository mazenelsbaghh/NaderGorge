'use client';

import { StudentWelcomeStats } from '@/components/admin/StudentWelcomeStats';
import { ExamGradeMessagesSettings } from '@/components/admin/ExamGradeMessagesSettings';
import { WatermarkSettingsEditor } from '@/components/admin/WatermarkSettingsEditor';
import { WhatsAppQrSettings } from '@/components/live-support/admin/WhatsAppQrSettings';
import { ParentWhatsAppPrioritySettings, defaultParentWhatsAppPriority } from '@/components/admin/ParentWhatsAppPrioritySettings';
import { watermarkDefaults } from '@/lib/video-watermark';
import { permissionsForRefundPage } from '@/lib/refund-role-permissions';
import { useAuthStore } from '@/stores/auth-store';
import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Save,
  Info,
  Plus,
  Edit2,
  Trash2,
  X,
  Activity,
  Phone,
  Globe,
  Play,
  Send,
  MessageSquare,
  LockKeyhole,
  Check,
  AlertCircle,
  SlidersHorizontal,
  ChevronDown
} from 'lucide-react';
import { AdminPage, ConfirmDialog } from '@/components/admin';
import { translateRole } from '@/packages/brand/platform-identity';
import { adminService } from '@/services/admin-service';
import toast from 'react-hot-toast';
import { devConsole } from '@/utils/dev-console';
import { BunnyLibraryManager } from '@/components/admin/BunnyLibraryManager';
import { FacebookMessengerSettingsPanel } from '@/components/admin/FacebookMessengerSettingsPanel';
import { parseBunnyVideoReference } from '@/lib/bunny-video-reference';
import { YouTubeQualityCoverPreview } from '@/components/admin/YouTubeQualityCoverPreview';

interface RoleDto {
  id: string;
  name: string;
  type: string;
  permissions: string[];
  allowedDomain: string;
  allowedNavbarItems: string[];
}

const PERMISSION_DEFINITIONS = [
  { key: 'center_students.view', label: 'عرض طلاب السنتر', desc: 'البحث في طلاب السنتر وسجل الحضور والدرجات وتنزيل تقرير الطالب فقط' },
  { key: 'emthntak.content', label: 'محتوى امتحاناتك', desc: 'المدرسون والكتب والفصول والأسئلة' },
  { key: 'emthntak.review', label: 'مراجعة امتحاناتك', desc: 'مراجعة المحتوى وتصحيح الإجابات' },
  { key: 'emthntak.publish', label: 'نشر امتحاناتك', desc: 'نشر وإيقاف المحتوى' },
  { key: 'emthntak.finance', label: 'مالية امتحاناتك', desc: 'الأسعار والباقات والأكواد' },
  { key: 'emthntak.support', label: 'دعم امتحاناتك', desc: 'الطلاب والبلاغات' },
  { key: 'emthntak.settings', label: 'إعدادات امتحاناتك', desc: 'إعدادات التطبيق المستقل' },

  { key: 'users.manage', label: 'إدارة الطلاب والمستخدمين', desc: 'تنشيط وتعليق حسابات الطلاب والمشرفين وإضافتهم' },
  { key: 'content.manage', label: 'إدارة المحتوى والمحاضرات', desc: 'إضافة وتعديل وحذف الباقات، الدروس، الفيديوهات، والملفات' },
  { key: 'exams.manage', label: 'إدارة الامتحانات والأسئلة', desc: 'إنشاء وتعديل الامتحانات وبنوك الأسئلة وتصحيح المقالي' },
  { key: 'codes.manage', label: 'إدارة الأكواد والاشتراكات', desc: 'توليد الأكواد شحن الرصيد والاشتراكات وإدارة مجموعات الأكواد' },
  { key: 'gifts.manage', label: 'إدارة الهدايا والوصول المجاني', desc: 'إصدار هدايا المحتوى والرصيد الترويجي ومراجعة الاستخدام وإلغاء المتبقي' },
  { key: 'sales.manage', label: 'إدارة البيع والخصومات', desc: 'إنشاء كوبونات الخصم والأكواد المطبوعة وقواعد الاستهداف' },
  { key: 'sales.templates.manage', label: 'تصميم قوالب الأكواد', desc: 'إدارة قوالب الطباعة البسيطة للـ QR والسيريال' },
  { key: 'public_exams.manage', label: 'إدارة الامتحانات العامة', desc: 'نشر وتعطيل وتسعير الامتحانات المستقلة عن الحصص' },
  { key: 'watch_requests.manage', label: 'إدارة طلبات إعادة المشاهدة', desc: 'الموافقة أو الرفض على طلبات زيادة مرات مشاهدة الفيديوهات' },
  { key: 'comments.manage', label: 'إدارة تعليقات الدروس', desc: 'الرد على أسئلة الطلاب على الدروس وحذف التعليقات غير اللائقة' },
  { key: 'community.manage', label: 'إدارة مجتمع الطلاب', desc: 'نشر منشورات عامة في مجتمع المنصة وإدارتها' },
  { key: 'settings.manage', label: 'إعدادات المنصة والأدوار', desc: 'التحكم باللوحة الفنية، الصيانة، الصلاحيات، وإعدادات الفيديو العامة' },
  { key: 'hr.manage', label: 'إدارة الموارد البشرية والموظفين', desc: 'تسجيل الحضور والانصراف، مراجعة الإجازات، والتحكم بملفات الموظفين' },
  { key: 'tasks.manage', label: 'إدارة العمليات والمهام المساعدة', desc: 'إسناد المهام للمساعدين، ومتابعة التنفيذ، واعتماد الطلبات التشغيلية' },
  { key: 'chat.manage', label: 'إدارة غرف المحادثات الداخلية', desc: 'التواصل الفوري بين الموظفين وفريق الإنتاج وإرسال الإشعارات والـ Mentions' },
  { key: 'crm.manage', label: 'إدارة علاقات الطلاب والمكالمات', desc: 'توزيع قوائم الطلاب على موظفي الكول سنتر، وتسجيل نتائج المكالمات والمتابعات' },
  { key: 'payments.manage', label: 'مطابقة شحن رصيد الطلاب تلقائياً', desc: 'استلام وقراءة رسائل الـ SMS، شحن أرصدة الطلاب، ومعالجة الحالات المعلقة' },
  { key: 'media.manage', label: 'إدارة خط إنتاج ونشر المحتوى', desc: 'متابعة مراحل تصوير ومونتاج ورفع المحاضرات وجدولة النشر على السوشيال ميديا' },
  { key: 'finance.manage', label: 'الحسابات المالية للمدرسين والموظفين', desc: 'حساب أرباح وعمولات المدرسين وأكواد التفعيل وصرف رواتب الموظفين' },
  { key: 'reports.manage', label: 'مركز التقارير وسجل المراقبة', desc: 'إنشاء التقارير متعددة الفلاتر وتصديرها، وعرض مؤشرات وسجلات المنصة' },
  { key: 'live_support.manage', label: 'إدارة الدعم المباشر', desc: 'تسمح بإدارة الخدمة والسعات والجداول ولا تُدخل صاحب الدور في التوزيع' },
  { key: 'whatsapp_campaigns.manage', label: 'إدارة حملات واتساب', desc: 'بناء جمهور بموافقات موثقة، إدارة تفضيلات التواصل، وتأكيد الإرسال؛ تظهر داخل صفحة الدعم لمن لديه صلاحيتا الدعم والحملات' },
  { key: 'live_support.route', label: 'استقبال محادثات الدعم', desc: 'يضيف أصحاب هذا الدور إلى توزيع المحادثات تلقائياً بسعة افتراضية، ويمكن تعديل كل موظف لاحقاً' }
];

interface NavOption {
  key: string;
  label: string;
  subItems?: Array<{ key: string; label: string }>;
}

const PERMISSION_TO_NAV_MAP: Record<string, string[]> = {
  'center_students.view': ['/assistant/center-students'],
  'emthntak.content': ['/admin/emthntak'],
  'emthntak.review': ['/admin/emthntak'],
  'emthntak.publish': ['/admin/emthntak'],
  'emthntak.support': ['/admin/emthntak'],
  'emthntak.finance': ['/admin/emthntak'],
  'emthntak.settings': ['/admin/emthntak'],

  'finance.refunds.view': ['/admin/platform-finance/refunds', '/assistant/refunds'],
  'finance.refunds.create': ['/admin/platform-finance/refunds', '/assistant/refunds'],
  'users.manage': [
    '/admin/students',
    '/admin/overrides',
    '/admin/watch-requests',
    '/admin/assistants',
    '/admin/admins',
    '/admin/teachers',
    '/admin/finance',
    '/assistant/students'
  ],
  'content.manage': [
    '/admin/content',
    '/admin/content/packages',
    '/admin/content/sections',
    '/admin/content/lessons',
    '/admin/subjects',
    '/admin/forms',
    '/assistant/content'
  ],
  'exams.manage': [
    '/admin/questions',
    '/admin/content/exams',
    '/admin/content/homework',
    '/assistant/questions'
  ],
  'codes.manage': [
    '/admin/codes',
    '/assistant/codes'
  ],
  'gifts.manage': [
    '/admin/gifts',
    '/assistant/gifts'
  ],
  'sales.manage': [
    '/admin/sales'
  ],
  'sales.templates.manage': [
    '/admin/codes/templates'
  ],
  'public_exams.manage': [
    '/admin/public-exams',
    '/assistant/public-exams'
  ],
  'watch_requests.manage': [
    '/admin/watch-requests',
    '/assistant/watch-requests'
  ],
  'comments.manage': [
    '/admin/comments'
  ],
  'community.manage': [
    '/admin/community',
    '/assistant/community'
  ],
  'reports.manage': [
    '/admin/ai-monitor',
    '/admin/reports',
    '/assistant/reports'
  ],
  'hr.manage': [
    '/admin/hr',
    '/admin/operations',
    '/assistant/attendance',
    '/assistant/vacations'
  ],
  'tasks.manage': [
    '/assistant/tasks'
  ],
  'chat.manage': [
    '/admin/chat',
    '/assistant/chat'
  ],
  'crm.manage': [
    '/admin/crm',
    '/assistant/crm'
  ],
  'payments.manage': [
    '/admin/wallets',
    '/admin/recharge-verification',
    '/admin/wallet-messages',
    '/admin/recharge-shift-review',
    '/admin/recharge-conflicts',
    '/assistant/recharge-verification',
    '/assistant/wallet-messages',
    '/assistant/recharge-shift-review',
    '/assistant/recharge-conflicts'
  ],
  'finance.manage': [
    '/admin/finance',
    '/admin/teacher-finance'
  ],
  'media.manage': [
    '/admin/media'
  ],
  'live_support.manage': [
    '/admin/live-support',
    '/admin/live-support/ai',
    '/assistant/live-support'
  ],
  'whatsapp_campaigns.manage': [],
  'live_support.route': [
    '/assistant/live-support'
  ]
};

const ADMIN_NAV_OPTIONS: NavOption[] = [
  { key: '/admin/emthntak', label: 'امتحاناتك — التطبيق المستقل' },
  {
    key: '/admin/gifts',
    label: 'الهدايا والوصول المجاني'
  },
  {
    key: '/admin/students',
    label: 'الطلاب',
    subItems: [
      { key: '/admin/students', label: 'إدارة الطلاب ومجموعاتهم' },
      { key: '/admin/watch-requests', label: 'طلبات إعادة المشاهدة' },
      { key: '/admin/overrides', label: 'التعديلات وتخطي الأجهزة' }
    ]
  },
  {
    key: '/admin/content',
    label: 'المحتوى والتعليم',
    subItems: [
      { key: '/admin/content/packages', label: 'إدارة باقات المحتوى' },
      { key: '/admin/content/sections', label: 'الفصول والأقسام الدراسية' },
      { key: '/admin/content/lessons', label: 'إدارة الدروس والمحاضرات' },
      { key: '/admin/subjects', label: 'إدارة المواد الدراسية' },
      { key: '/admin/questions', label: 'بنك الأسئلة والامتحانات' },
      { key: '/admin/forms', label: 'النماذج والاستمارات العامة' }
    ]
  },
  {
    key: '/admin/assistants',
    label: 'المساعدين والأدوار',
    subItems: [
      { key: '/admin/assistants', label: 'إدارة حسابات المساعدين' },
      { key: '/admin/admins', label: 'إدارة حسابات المديرين' }
    ]
  },
  {
    key: '/admin/teachers',
    label: 'المعلمين والمشرفين',
    subItems: [
      { key: '/admin/teachers', label: 'إدارة حسابات المعلمين' }
    ]
  },
  {
    key: '/admin/hr',
    label: 'الموارد البشرية والعمليات',
    subItems: [
      { key: '/admin/hr', label: 'الموارد البشرية والموظفين' },
      { key: '/admin/operations', label: 'سجلات الحضور والعمليات' }
    ]
  },
  {
    key: '/admin/finance',
    label: 'المالية والرواتب',
    subItems: [
      { key: '/admin/finance', label: 'الرواتب وعمليات المالية العامة' },
      { key: '/admin/teacher-finance', label: 'مركز مالية المدرسين والاتفاقات' }
    ]
  },
  {
    key: '/admin/live-support',
    label: 'الدعم والمساعدة',
    subItems: [
      { key: '/admin/live-support', label: 'شاشة الدعم المباشر' },
      { key: '/admin/live-support/ai', label: 'مراقب الدعم الذكي AI' },
      { key: '/admin/chat', label: 'غرف المحادثات الداخلية' }
    ]
  },
  {
    key: '/admin/crm',
    label: 'الكول سنتر والمبيعات',
    subItems: [
      { key: '/admin/crm', label: 'توزيع ومتابعة الكول سنتر' }
    ]
  },
  {
    key: '/admin/media',
    label: 'الإنتاج والنشر',
    subItems: [
      { key: '/admin/media', label: 'إدارة رفع ونشر المحاضرات' }
    ]
  },
  {
    key: '/admin/reports',
    label: 'التقارير والمراقبة',
    subItems: [
      { key: '/admin/ai-monitor', label: 'سجلات تحليل AI للفيديو' },
      { key: '/admin/reports', label: 'مركز التقارير' }
    ]
  }
];

const ASSISTANT_NAV_OPTIONS: NavOption[] = [
  { key: '/assistant/gifts', label: 'الهدايا والوصول المجاني' },
  { key: '/assistant/public-exams', label: 'الامتحانات العامة' },
  {
    key: '/assistant/dashboard',
    label: 'الرئيسية',
    subItems: [
      { key: '/assistant/dashboard', label: 'لوحة التحكم الرئيسية للمساعد' }
    ]
  },
  {
    key: '/assistant/tasks',
    label: 'المهام والعمليات',
    subItems: [
      { key: '/assistant/tasks', label: 'عرض وإدارة المهام المسندة' }
    ]
  },
  {
    key: '/assistant/content',
    label: 'إدارة المحتوى التعليمي',
    subItems: [
      { key: '/assistant/content', label: 'إدارة باقات ودروس وملفات المحتوى التعليمي' }
    ]
  },
  {
    key: '/assistant/codes',
    label: 'الأكواد',
    subItems: [
      { key: '/assistant/codes', label: 'إدارة مجموعات أكواد الوصول' }
    ]
  },
  {
    key: '/assistant/refunds',
    label: 'استردادات الطلاب',
    subItems: [{ key: '/assistant/refunds', label: 'عرض الاستردادات وتسجيل المبلغ المرتجع للطالب' }]
  },
  {
    key: '/assistant/students',
    label: 'إدارة الطلاب',
    subItems: [
      { key: '/assistant/students', label: 'البحث عن الطلاب وإدارة حساباتهم وبياناتهم' }
    ]
  },
  {
    key: '/assistant/center-students',
    label: 'طلاب السنتر',
    subItems: [{ key: '/assistant/center-students', label: 'البحث وسجل الحضور والدرجات وتقرير PDF للطالب' }]
  },
  {
    key: '/assistant/community',
    label: 'إدارة مجتمع الطلاب',
    subItems: [
      { key: '/assistant/community', label: 'مراقبة وإدارة منشورات مجتمع الطلاب' }
    ]
  },
  {
    key: '/assistant/questions',
    label: 'الامتحانات والأسئلة',
    subItems: [
      { key: '/assistant/questions', label: 'تصحيح الامتحانات المقالية وبنوك الأسئلة' }
    ]
  },
  {
    key: '/assistant/watch-requests',
    label: 'طلبات إعادة المشاهدة',
    subItems: [
      { key: '/assistant/watch-requests', label: 'اعتماد طلبات إعادة المشاهدة للطلاب' }
    ]
  },
  {
    key: '/assistant/crm',
    label: 'الكول سنتر (CRM)',
    subItems: [
      { key: '/assistant/crm', label: 'إجراء مكالمات المتابعة وتسجيل التقارير' }
    ]
  },
  {
    key: '/assistant/recharge-verification',
    label: 'مطابقة الشحن',
    subItems: [
      { key: '/assistant/recharge-verification', label: 'مراجعة ومطابقة طلبات شحن المحافظ' }
    ]
  },
  {
    key: '/assistant/wallet-messages',
    label: 'رسائل المحافظ',
    subItems: [
      { key: '/assistant/wallet-messages', label: 'مراجعة رسائل التحويل الواردة لمحافظ الشحن' }
    ]
  },
  {
    key: '/assistant/recharge-shift-review',
    label: 'مراجعة شحن الشيفت',
    subItems: [
      { key: '/assistant/recharge-shift-review', label: 'مراجعة المقبول يدويًا وآليًا وعكس التكرار' }
    ]
  },
  {
    key: '/assistant/recharge-conflicts',
    label: 'تعارضات الشحن',
    subItems: [
      { key: '/assistant/recharge-conflicts', label: 'مراجعة ونقل رسائل التحويل المرتبطة بطلب غير صحيح' }
    ]
  },
  {
    key: '/assistant/reports',
    label: 'مركز التقارير',
    subItems: [
      { key: '/assistant/reports', label: 'عرض تقارير الأداء والعمليات' }
    ]
  },
  {
    key: '/assistant/live-support',
    label: 'الدعم المباشر',
    subItems: [
      { key: '/assistant/live-support', label: 'محادثات الدعم المباشر مع الطلاب' }
    ]
  },
  {
    key: '/assistant/chat',
    label: 'التواصل الداخلي',
    subItems: [
      { key: '/assistant/chat', label: 'المحادثات الداخلية بين فريق العمل' }
    ]
  },
  {
    key: '/assistant/attendance',
    label: 'سجل الموظف',
    subItems: [
      { key: '/assistant/attendance', label: 'سجل الحضور والانصراف' },
      { key: '/assistant/vacations', label: 'تقديم ومتابعة طلبات الإجازات' }
    ]
  },
  {
    key: '/assistant/payroll',
    label: 'الراتب والطلبات المالية',
    subItems: [
      { key: '/assistant/payroll', label: 'عرض تفاصيل الراتب' },
      { key: '/assistant/financial-requests', label: 'تقديم ومتابعة الطلبات المالية' }
    ]
  },
  {
    key: '/assistant/notifications',
    label: 'الإشعارات والتنبيهات',
    subItems: [
      { key: '/assistant/notifications', label: 'مركز التنبيهات العام للمساعد' }
    ]
  }
];

export default function AdminSettingsPageClient() {
  const isAdmin = useAuthStore(state => state.user?.roles.includes('Admin') ?? false);
  const [activeTab, setActiveTab] = useState<'settings' | 'bunny-libraries' | 'player' | 'whatsapp' | 'messenger' | 'roles' | 'welcome' | 'exams'>('settings');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // Settings States
  const [settings, setSettings] = useState<Record<string, string>>({
    ParentWhatsAppPhonePriority: defaultParentWhatsAppPriority,
    VideoWatchThresholdPercentage: '30',
    YouTubeWatchThresholdPercentage: '30',
    BunnyWatchThresholdPercentage: '30',
    MaxExtraWatchRequestsPerVideo: '1',
    HintPenaltyPercentage: '20',
    PlatformName: 'منصة مسار',
    SupportPhoneNumber: '',
    SupportWhatsAppUrl: '',
    LiveSupportEnabled: 'false',
    ShowSupportOutsideAccount: 'false',
    GuestSupportWhatsAppNumber: '',
    YouTubeChannelUrl: '',
    TelegramChannelUrl: '',
    MaxActiveDevicesPerStudent: '2',
    ...watermarkDefaults,
    MaintenanceMode: 'false',
    MaintenanceMessage: 'المنصة في أعمال صيانة مجدولة. سنعود قريباً!',
    ParentAppUpdateRequired: 'false',
    ParentAppUpdateUrl: '',
    ParentAppUpdateMessage: 'يوجد تحديث جديد لتطبيق ولي الأمر. برجاء تحديث التطبيق للمتابعة.',
    BunnyStreamStorageRateUsdPerGb: '0.01',
    BunnyStreamBandwidthRateUsdPerGb: '0.005',
    PlayerShadowTopOpacity: '0.70',
    PlayerShadowBottomOpacity: '0.98',
    YouTubePlayerShadowHideDelaySeconds: '5',
    BunnyPlayerShadowHideDelaySeconds: '5',
    PlayerShadowTopCoverage: '40',
    PlayerShadowBottomCoverage: '38',
    EnabledPlayerShadowProviders: 'youtube,bunny,vk,telegram,telegram-direct,rutube,google-drive,vcdn',
    PlayerShadowTopSolid: '10',
    PlayerShadowBottomSolid: '12',
    YouTubeQualityBottomCoverPercent: '0',
    YouTubeQualityMobileBottomCoverPercent: '0'
  });
  const [previewProvider, setPreviewProvider] = useState<'youtube' | 'bunny'>('youtube');
  const [previewVideo, setPreviewVideo] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [previewQualityCover, setPreviewQualityCover] = useState(true);

  // Roles States
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [currentRole, setCurrentRole] = useState<RoleDto | null>(null);
  const [roleName, setRoleName] = useState('');
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [allowedDomain, setAllowedDomain] = useState<string>('assistant');
  const [allowedNavbarItems, setAllowedNavbarItems] = useState<string[]>([]);
  const [expandedNavPermissionGroups, setExpandedNavPermissionGroups] = useState<Record<string, boolean>>({});
  const [roleToDelete, setRoleToDelete] = useState<RoleDto | null>(null);

  const toggleParentNavbarItem = (item: NavOption) => {
    const subKeys = item.subItems ? item.subItems.map(s => s.key) : [];
    const allKeys = [item.key, ...subKeys];

    const hasAnyChecked = allKeys.some(k => allowedNavbarItems.includes(k));

    if (hasAnyChecked) {
      setAllowedNavbarItems(prev => prev.filter(k => !allKeys.includes(k)));
    } else {
      setAllowedNavbarItems(prev => {
        const unique = new Set([...prev, ...allKeys]);
        return Array.from(unique);
      });
    }
  };

  const toggleSubNavbarItem = (subKey: string, parentKey: string) => {
    setAllowedNavbarItems(prev => {
      let next = prev.includes(subKey) ? prev.filter(k => k !== subKey) : [...prev, subKey];

      const parentOption = (allowedDomain === 'admin' ? ADMIN_NAV_OPTIONS : ASSISTANT_NAV_OPTIONS).find(o => o.key === parentKey);
      if (parentOption && parentOption.subItems) {
        const anySubChecked = parentOption.subItems.some(sub => next.includes(sub.key));
        if (anySubChecked && !next.includes(parentKey)) {
          next.push(parentKey);
        } else if (!anySubChecked && next.includes(parentKey)) {
          next = next.filter(k => k !== parentKey);
        }
      }
      return next;
    });
  };

  const handleDomainChange = (domain: string) => {
    setAllowedDomain(domain);
    setAllowedNavbarItems([]);
    setExpandedNavPermissionGroups({});
  };

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setSettingsLoaded(false);
    try {
      const settingsData = await adminService.getPlatformSettings();
      if (settingsData && Array.isArray(settingsData)) {
        const settingsRecord: Record<string, string> = {};
        settingsData.forEach((s: any) => {
          settingsRecord[s.key] = s.value;
        });
        setSettings(prev => ({ ...prev, ...settingsRecord }));
        setSettingsLoaded(true);
      }

      const rolesData = await adminService.listRoles();
      if (rolesData) {
        setRoles(rolesData);
      }
    } catch (err) {
      devConsole.error(err);
      toast.error('حدث خطأ أثناء تحميل البيانات');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    loadData().finally(() => { if (!isMounted) return; });
    return () => { isMounted = false; };
  }, [loadData]);

  const handleSettingChange = (key: string, value: string) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  const handleWelcomeEnabledChange = async (enabled: boolean) => {
    const saved = await adminService.updatePlatformSettings({ StudentWelcomeEnabled: String(enabled) });
    if (!saved.success) throw new Error(saved.message || 'تعذر حفظ إعداد ترحيب ميم.');
    handleSettingChange('StudentWelcomeEnabled', String(enabled));
    toast.success(enabled ? 'تم تشغيل ترحيب ميم' : 'تم إيقاف ترحيب ميم');
  };

  const handleSaveSettings = async () => {
    if (settings.ShowSupportOutsideAccount === 'true' && !/^20\d{10,13}$/.test(settings.GuestSupportWhatsAppNumber)) {
      toast.error('أدخل رقم واتساب صحيحاً بصيغة دولية، مثال: 2010xxxxxxxx.');
      return;
    }

    setIsSaving(true);
    try {
      const saved = await adminService.updatePlatformSettings(settings);
      if (!saved.success) throw new Error(saved.message || 'تعذر حفظ الإعدادات.');
      toast.success('تم حفظ إعدادات المنصة بنجاح ✅');
    } catch (err) {
      devConsole.error(err);
      toast.error('فشل في حفظ إعدادات المنصة');
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenRoleModal = (role: RoleDto | null = null) => {
    if (role) {
      setCurrentRole(role);
      setRoleName(role.name);
      setSelectedPermissions(role.permissions);
      setAllowedDomain(role.allowedDomain === 'admin' ? 'admin' : 'assistant');
      setAllowedNavbarItems(role.allowedNavbarItems || []);
    } else {
      setCurrentRole(null);
      setRoleName('');
      setSelectedPermissions([]);
      setAllowedDomain('assistant');
      setAllowedNavbarItems([]);
    }
    setIsRoleModalOpen(true);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleName.trim()) {
      toast.error('يرجى إدخال اسم الدور');
      return;
    }

    const rolePermissions = permissionsForRefundPage(selectedPermissions, allowedDomain, allowedNavbarItems);
    try {
      if (currentRole) {
        // Edit Role
        await adminService.updateRole(currentRole.id, {
          name: roleName.trim(),
          permissions: rolePermissions,
          allowedDomain,
          allowedNavbarItems
        });
        toast.success(`تم تحديث دور "${roleName}" بنجاح ✅`);
      } else {
        // Create Role
        await adminService.createRole({
          name: roleName.trim(),
          permissions: rolePermissions,
          allowedDomain,
          allowedNavbarItems
        });
        toast.success(`تم إنشاء دور "${roleName}" بنجاح ✅`);
      }
      setIsRoleModalOpen(false);
      const rolesData = await adminService.listRoles();
      if (rolesData) setRoles(rolesData);
    } catch (err) {
      devConsole.error(err);
      toast.error('حدث خطأ أثناء حفظ الدور');
    }
  };

  const handleDeleteRole = async () => {
    if (!roleToDelete) return;
    try {
      await adminService.deleteRole(roleToDelete.id);
      toast.success(`تم حذف الدور "${roleToDelete.name}" بنجاح`);
      setRoleToDelete(null);
      const rolesData = await adminService.listRoles();
      if (rolesData) setRoles(rolesData);
    } catch (err) {
      devConsole.error(err);
      toast.error('فشل في حذف الدور');
    }
  };

  const getNavbarItemsForPermissions = (perms: string[], domain: string): string[] => {
    const keysSet = new Set<string>();

    if (domain === 'assistant') {
      keysSet.add('/assistant/dashboard');
      keysSet.add('/assistant/notifications');
    }

    perms.forEach(p => {
      const mapped = PERMISSION_TO_NAV_MAP[p];
      if (mapped) {
        mapped.forEach(k => {
          if (domain === 'admin' && k.startsWith('/admin')) {
            keysSet.add(k);
          } else if (domain === 'assistant' && k.startsWith('/assistant')) {
            keysSet.add(k);
          }
        });
      }
    });

    return Array.from(keysSet);
  };

  const togglePermission = (permKey: string) => {
    setSelectedPermissions(prev => {
      const next = prev.includes(permKey) ? prev.filter(p => p !== permKey) : [...prev, permKey];
      // Sync navbar items automatically based on active domain portal
      const newNavbarItems = getNavbarItemsForPermissions(next, allowedDomain);
      setAllowedNavbarItems(newNavbarItems);
      return next;
    });
  };

  return (
    <AdminPage
      activePath="/admin/settings"
      sectionLabel="الإعدادات"
      pageTitle="الإعدادات والصلاحيات"
      subtitle="تخصيص عام للمنصة وإدارة أدوار المساعدين وصلاحياتهم الفنية."
    >
      {/* Dynamic Tab Switcher */}
      <div className="mb-8 w-full overflow-x-auto pb-1">
        <div className="mx-auto flex w-max min-w-max gap-1 rounded-full border border-[var(--admin-border)] bg-[var(--admin-card)]/90 p-1.5 shadow-sm backdrop-blur-md">
          <button
            onClick={() => setActiveTab('settings')}
            className={`rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'settings'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)] shadow-sm'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >
            إعدادات المنصة
          </button>
          {isAdmin && <button type="button" aria-pressed={activeTab === 'exams'}
            onClick={() => setActiveTab('exams')}
            className={`min-h-11 rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'exams'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)] shadow-sm'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >الامتحانات</button>}
          <button
            onClick={() => setActiveTab('welcome')}
            className={`rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'welcome'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)]'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >ترحيب البداية</button>
          <button
            onClick={() => setActiveTab('bunny-libraries')}
            className={`rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'bunny-libraries'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)] shadow-sm'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >
            مكتبات Bunny
          </button>
          <button
            onClick={() => setActiveTab('player')}
            className={`rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'player'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)]'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >
            معاينة المشغل
          </button>
          <button
            onClick={() => setActiveTab('roles')}
            className={`rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'roles'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)] shadow-sm'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >
            الأدوار والصلاحيات
          </button>
          <button
            onClick={() => setActiveTab('whatsapp')}
            className={`rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'whatsapp'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)] shadow-sm'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >
            WhatsApp
          </button>
          <button
            onClick={() => setActiveTab('messenger')}
            className={`rounded-full px-6 py-2.5 text-sm font-bold transition ${activeTab === 'messenger'
              ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)] shadow-sm'
              : 'bg-[var(--admin-card-soft)] text-[var(--admin-muted)] hover:text-[var(--admin-text)]'
            }`}
          >
            Facebook Messenger
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="h-64 flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-[var(--admin-primary)] border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : (
        <div className="max-w-4xl mx-auto space-y-6">
          <AnimatePresence mode="wait">
            {activeTab === 'settings' ? (
              <motion.div
                key="settings-tab"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.2 }}
                className="space-y-6"
                dir="rtl"
              >
                {/* Panel 1: General & Communication */}
                <div className="bg-[var(--admin-card)] rounded-3xl border border-[var(--admin-border)] shadow-sm p-6 sm:p-8 space-y-6">
                  <h2 className="text-lg font-black text-[var(--admin-text)] flex items-center gap-2 text-right">
                    <Globe className="w-5 h-5 text-[var(--admin-primary)]" />
                    <span>إعدادات عامة وتواصل الدعم</span>
                  </h2>
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                    {([['YouTubeWatchThresholdPercentage', 'نسبة احتساب مشاهدة YouTube'], ['BunnyWatchThresholdPercentage', 'نسبة احتساب مشاهدة Bunny']] as const).map(([key, label]) => <div key={key} className="space-y-2 text-right"><label className="block text-sm font-bold text-[var(--admin-text)]">{label}</label><div className="relative"><input type="number" min="1" max="100" value={settings[key]} onChange={(e) => handleSettingChange(key, e.target.value)} className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-10 pr-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] font-mono text-left" dir="ltr"/><span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--admin-muted)]">%</span></div></div>)}
                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">اسم المنصة</label>
                      <input
                        type="text"
                        value={settings.PlatformName}
                        onChange={(e) => handleSettingChange('PlatformName', e.target.value)}
                        className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)]"
                        placeholder="مثال: منصة نادير جورج"
                      />
                    </div>
                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">هاتف الدعم الفني</label>
                      <div className="relative">
                        <input
                          type="tel"
                          value={settings.SupportPhoneNumber}
                          onChange={(e) => handleSettingChange('SupportPhoneNumber', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-4 pr-10 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] text-left font-mono"
                          placeholder="01xxxxxxxxx"
                          dir="ltr"
                        />
                        <Phone className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--admin-muted)]" />
                      </div>
                    </div>
                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">رابط واتساب الدعم</label>
                      <div className="relative">
                        <input
                          type="url"
                          value={settings.SupportWhatsAppUrl}
                          onChange={(e) => handleSettingChange('SupportWhatsAppUrl', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-4 pr-10 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] text-left font-mono"
                          placeholder="https://wa.me/..."
                          dir="ltr"
                        />
                        <MessageSquare className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--admin-muted)]" />
                      </div>
                    </div>
                    <div className="sm:col-span-2 rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card-soft)] p-4 space-y-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-black text-[var(--admin-text)]">الدعم المباشر للحسابات المسجلة</p>
                          <p className="mt-1 text-xs font-semibold leading-5 text-[var(--admin-muted)]">عند تفعيله يظهر زر المحادثة للطلاب بعد تسجيل الدخول فقط.</p>
                        </div>
                        <button type="button" role="switch" aria-checked={settings.LiveSupportEnabled === 'true'} onClick={() => handleSettingChange('LiveSupportEnabled', settings.LiveSupportEnabled === 'true' ? 'false' : 'true')} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${settings.LiveSupportEnabled === 'true' ? 'bg-[var(--admin-primary)]' : 'bg-[var(--admin-border)]'}`}>
                          <span className={`absolute top-1 size-5 rounded-full bg-white shadow-sm transition-transform ${settings.LiveSupportEnabled === 'true' ? 'translate-x-1' : 'translate-x-6'}`} />
                        </button>
                      </div>
                      <div className="border-t border-[var(--admin-border)] pt-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="text-sm font-black text-[var(--admin-text)]">زر واتساب للزوار</p>
                            <p className="mt-1 text-xs font-semibold leading-5 text-[var(--admin-muted)]">يخفي زر الدعم المباشر عن غير المسجلين، ويعرض بدلًا منه زر واتساب بالرقم المحدد هنا.</p>
                          </div>
                          <button type="button" role="switch" aria-checked={settings.ShowSupportOutsideAccount === 'true'} onClick={() => handleSettingChange('ShowSupportOutsideAccount', settings.ShowSupportOutsideAccount === 'true' ? 'false' : 'true')} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${settings.ShowSupportOutsideAccount === 'true' ? 'bg-[var(--admin-primary)]' : 'bg-[var(--admin-border)]'}`}>
                            <span className={`absolute top-1 size-5 rounded-full bg-white shadow-sm transition-transform ${settings.ShowSupportOutsideAccount === 'true' ? 'translate-x-1' : 'translate-x-6'}`} />
                          </button>
                        </div>
                        <div className="mt-4 space-y-2">
                          <label className="block text-sm font-bold text-[var(--admin-text)]">رقم واتساب للزوار</label>
                          <input type="tel" value={settings.GuestSupportWhatsAppNumber} onChange={(e) => handleSettingChange('GuestSupportWhatsAppNumber', e.target.value.replace(/\D/g, '').slice(0, 15))} placeholder="2010xxxxxxxx" dir="ltr" className="w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card-strong)] px-4 py-3 font-mono text-sm font-bold text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] disabled:cursor-not-allowed disabled:opacity-60" />
                          <p className="text-xs font-semibold text-[var(--admin-muted)]">اكتب الرقم بصيغة دولية، مثال: 2010xxxxxxxx، ثم فعّل الزر أعلاه واحفظ الإعدادات. يظهر التغيير فورًا للزوار الجدد.</p>
                          {settings.GuestSupportWhatsAppNumber && <a href={`https://wa.me/${settings.GuestSupportWhatsAppNumber.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" dir="ltr" className="inline-flex text-xs font-bold text-[var(--admin-primary)] underline underline-offset-4">wa.me/{settings.GuestSupportWhatsAppNumber.replace(/\D/g, '')}</a>}
                        </div>
                      </div>
                    </div>
                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">قناة اليوتيوب</label>
                      <div className="relative">
                        <input
                          type="url"
                          value={settings.YouTubeChannelUrl}
                          onChange={(e) => handleSettingChange('YouTubeChannelUrl', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-4 pr-10 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] text-left font-mono"
                          placeholder="https://youtube.com/..."
                          dir="ltr"
                        />
                        <Play className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--admin-muted)]" />
                      </div>
                    </div>
                    <div className="space-y-2 sm:col-span-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">قناة التليجرام</label>
                      <div className="relative">
                        <input
                          type="url"
                          value={settings.TelegramChannelUrl}
                          onChange={(e) => handleSettingChange('TelegramChannelUrl', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-4 pr-10 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] text-left font-mono"
                          placeholder="https://t.me/..."
                          dir="ltr"
                        />
                        <Globe className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--admin-muted)]" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Panel 2: Video Settings & Device Limits */}
                <div className="bg-[var(--admin-card)] rounded-3xl border border-[var(--admin-border)] shadow-sm p-6 sm:p-8 space-y-6">
                  <h2 className="text-lg font-black text-[var(--admin-text)] flex items-center gap-2 text-right">
                    <LockKeyhole className="w-5 h-5 text-[var(--admin-primary)]" />
                    <span>الحماية وإعدادات الفيديو</span>
                  </h2>
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">نسبة مشاهدة الفيديو لاحتسابه</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={settings.VideoWatchThresholdPercentage}
                          onChange={(e) => handleSettingChange('VideoWatchThresholdPercentage', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-10 pr-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] font-mono text-left"
                          dir="ltr"
                        />
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--admin-muted)]">%</span>
                      </div>
                      <p className="text-xs text-[var(--admin-muted)]">النسبة التي يتم بعدها قفل أو إنقاص رصيد المحاضرة للطالب.</p>
                    </div>

                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">الحد الأقصى لأجهزة الطالب النشطة</label>
                      <input
                        type="number"
                        min="1"
                        value={settings.MaxActiveDevicesPerStudent}
                        onChange={(e) => handleSettingChange('MaxActiveDevicesPerStudent', e.target.value)}
                        className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] font-mono text-left"
                        dir="ltr"
                      />
                      <p className="text-xs text-[var(--admin-muted)]">الحد الأقصى لعدد الأجهزة المسجلة للطالب الواحد لمنع تشارك الحسابات.</p>
                    </div>

                    <div className="space-y-3 sm:col-span-2 bg-[var(--admin-card-soft)] p-4 rounded-2xl border border-[var(--admin-border)] text-right">
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => handleSettingChange('EnableWatermark', settings.EnableWatermark === 'true' ? 'false' : 'true')}
                          aria-label="تفعيل العلامة المائية"
                          aria-pressed={settings.EnableWatermark === 'true'}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            settings.EnableWatermark === 'true' ? 'bg-[var(--admin-primary)]' : 'bg-[var(--admin-border)] dark:bg-[var(--admin-card-strong)]'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              settings.EnableWatermark === 'true' ? '-translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <div>
                          <label className="block text-sm font-bold text-[var(--admin-text)]">تفعيل العلامة المائية</label>
                          <span className="text-xs text-[var(--admin-muted)]">إظهار اسم ورقم هاتف الطالب متحركاً على مشغل الفيديو لمنع التسريب.</span>
                        </div>
                      </div>

                      <WatermarkSettingsEditor settings={settings} onChange={handleSettingChange} />
                    </div>

                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">سعر تخزين Bunny لكل GB</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          step="0.000001"
                          value={settings.BunnyStreamStorageRateUsdPerGb}
                          onChange={(e) => handleSettingChange('BunnyStreamStorageRateUsdPerGb', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-10 pr-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] font-mono text-left"
                          dir="ltr"
                        />
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--admin-muted)]">$</span>
                      </div>
                      <p className="text-xs text-[var(--admin-muted)]">القيمة الافتراضية من Bunny Stream: 0.01 دولار لكل GB.</p>
                    </div>

                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">سعر باندويث Bunny لكل GB</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          step="0.000001"
                          value={settings.BunnyStreamBandwidthRateUsdPerGb}
                          onChange={(e) => handleSettingChange('BunnyStreamBandwidthRateUsdPerGb', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-10 pr-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] font-mono text-left"
                          dir="ltr"
                        />
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--admin-muted)]">$</span>
                      </div>
                      <p className="text-xs text-[var(--admin-muted)]">القيمة الافتراضية من Bunny Stream: 0.005 دولار لكل GB.</p>
                    </div>
                  </div>
                </div>

                {/* Panel 3: Watch Requests & Hint Penalty */}
                <div className="bg-[var(--admin-card)] rounded-3xl border border-[var(--admin-border)] shadow-sm p-6 sm:p-8 space-y-6">
                  <h2 className="text-lg font-black text-[var(--admin-text)] flex items-center gap-2 text-right">
                    <Info className="w-5 h-5 text-[var(--admin-primary)]" />
                    <span>إعدادات الطلبات والمكافآت</span>
                  </h2>
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">أقصى طلبات زيادة مشاهدة إضافية</label>
                      <input
                        type="number"
                        min="0"
                        value={settings.MaxExtraWatchRequestsPerVideo}
                        onChange={(e) => handleSettingChange('MaxExtraWatchRequestsPerVideo', e.target.value)}
                        className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] font-mono text-left"
                        dir="ltr"
                      />
                      <p className="text-xs text-[var(--admin-muted)]">الحد الأقصى للمرات التي يمكن للطالب طلب مشاهدة إضافية للفيديو الواحد.</p>
                    </div>

                    <div className="space-y-2 text-right">
                      <label className="block text-sm font-bold text-[var(--admin-text)]">نسبة عقوبة استخدام التلميحات</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={settings.HintPenaltyPercentage}
                          onChange={(e) => handleSettingChange('HintPenaltyPercentage', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 pl-10 pr-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] font-mono text-left"
                          dir="ltr"
                        />
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--admin-muted)]">%</span>
                      </div>
                      <p className="text-xs text-[var(--admin-muted)]">نسبة خصم النقاط من درجة السؤال عند عرض التلميح للطالب.</p>
                    </div>
                  </div>
                </div>

                {/* Panel 4: Maintenance Mode */}
                <div className="bg-[var(--admin-card)] rounded-3xl border border-[var(--admin-border)] shadow-sm p-6 sm:p-8 space-y-6">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => handleSettingChange('MaintenanceMode', settings.MaintenanceMode === 'true' ? 'false' : 'true')}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        settings.MaintenanceMode === 'true' ? 'bg-amber-500' : 'bg-[var(--admin-border)] dark:bg-[var(--admin-card-strong)]'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                          settings.MaintenanceMode === 'true' ? '-translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <h2 className="text-lg font-black text-[var(--admin-text)] flex items-center gap-2">
                      <Activity className="w-5 h-5 text-amber-500" />
                      <span>وضع الصيانة</span>
                    </h2>
                  </div>

                  {settings.MaintenanceMode === 'true' && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="space-y-4 pt-4 border-t border-[var(--admin-border)]"
                    >
                      <div className="flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 p-4 text-amber-800 dark:text-amber-300 text-sm text-right">
                        <AlertCircle className="w-5 h-5 shrink-0" />
                        <span>عند تفعيل وضع الصيانة، سيتم توجيه جميع الطلاب تلقائياً إلى صفحة الصيانة الفورية بشكل كامل ومنع وصولهم لأي محتوى دراسي.</span>
                      </div>

                      <div className="space-y-2 text-right">
                        <label className="block text-sm font-bold text-[var(--admin-text)]">رسالة وضع الصيانة للطلاب</label>
                        <textarea
                          rows={3}
                          value={settings.MaintenanceMessage}
                          onChange={(e) => handleSettingChange('MaintenanceMessage', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] resize-none"
                          placeholder="اكتب هنا الرسالة التي تظهر للطالب في شاشة الصيانة..."
                        />
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* Panel 5: Parent App Update Gate */}
                <div className="bg-[var(--admin-card)] rounded-3xl border border-[var(--admin-border)] shadow-sm p-6 sm:p-8 space-y-6">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => handleSettingChange('ParentAppUpdateRequired', settings.ParentAppUpdateRequired === 'true' ? 'false' : 'true')}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        settings.ParentAppUpdateRequired === 'true' ? 'bg-[var(--admin-primary)]' : 'bg-[var(--admin-border)] dark:bg-[var(--admin-card-strong)]'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                          settings.ParentAppUpdateRequired === 'true' ? '-translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <h2 className="text-lg font-black text-[var(--admin-text)] flex items-center gap-2">
                      <AlertCircle className="w-5 h-5 text-[var(--admin-primary)]" />
                      <span>تحديث تطبيق ولي الأمر</span>
                    </h2>
                  </div>

                  {settings.ParentAppUpdateRequired === 'true' && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="space-y-4 pt-4 border-t border-[var(--admin-border)]"
                    >
                      <div className="space-y-2 text-right">
                        <label className="block text-sm font-bold text-[var(--admin-text)]">رابط النسخة الجديدة</label>
                        <input
                          type="url"
                          value={settings.ParentAppUpdateUrl}
                          onChange={(e) => handleSettingChange('ParentAppUpdateUrl', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] text-left font-mono"
                          placeholder="https://..."
                          dir="ltr"
                        />
                      </div>

                      <div className="space-y-2 text-right">
                        <label className="block text-sm font-bold text-[var(--admin-text)]">رسالة تظهر في تطبيق ولي الأمر</label>
                        <textarea
                          rows={3}
                          value={settings.ParentAppUpdateMessage}
                          onChange={(e) => handleSettingChange('ParentAppUpdateMessage', e.target.value)}
                          className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] resize-none"
                          placeholder="اكتب الرسالة التي تظهر قبل زر اذهب للتحديث..."
                        />
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* Save Button */}
                <div className="flex justify-end pt-4">
                  <button
                    onClick={handleSaveSettings}
                    disabled={isSaving}
                    className="flex items-center gap-2 px-8 py-3.5 bg-[var(--admin-primary)] text-white font-bold rounded-2xl hover:bg-[var(--admin-primary-strong)] transition-[color,background-color,border-color,opacity,transform,box-shadow] shadow-[0_4px_15px_var(--admin-shadow)] disabled:opacity-50"
                  >
                    {isSaving ? (
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <Save className="w-5 h-5" />
                    )}
                    <span>{isSaving ? 'جاري حفظ التغييرات...' : 'حفظ الإعدادات الفنية'}</span>
                  </button>
                </div>
              </motion.div>
            ) : activeTab === 'welcome' ? (
              <StudentWelcomeStats key="welcome-stats"
                enabled={settingsLoaded ? settings.StudentWelcomeEnabled?.trim().toLowerCase() !== 'false' : null}
                onEnabledChange={handleWelcomeEnabledChange} />
            ) : activeTab === 'bunny-libraries' ? (
              <motion.div
                key="bunny-libraries-tab"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.2 }}
              >
                <BunnyLibraryManager />
              </motion.div>
            ) : activeTab === 'player' ? (
              <motion.div
                key="player-tab"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.2 }}
                className="space-y-6"
                dir="rtl"
              >
                <section className="rounded-2xl bg-[var(--admin-card)] p-5 sm:p-7">
                  <div className="mb-5 flex items-start gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--admin-primary-15)] text-[var(--admin-primary)]"><SlidersHorizontal size={20} /></span>
                    <div><h2 className="text-lg font-black text-[var(--admin-text)]">شكل مشغل الفيديو</h2><p className="mt-1 text-sm text-[var(--admin-muted)]">عاين الظل ووقت اختفائه على فيديو YouTube أو Bunny قبل الحفظ.</p></div>
                  </div>

                  <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,.65fr)]">
                    <div className="space-y-4">
                      <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
                        <select value={previewProvider} onChange={(event) => { setPreviewProvider(event.target.value as 'youtube' | 'bunny'); setPreviewVideo(''); }} className="h-12 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card-strong)] px-3 font-bold text-[var(--admin-text)]">
                          <option value="youtube">YouTube</option><option value="bunny">Bunny</option>
                        </select>
                        <input value={previewVideo} onChange={(event) => setPreviewVideo(event.target.value)} placeholder={previewProvider === 'youtube' ? 'رابط YouTube أو Video ID' : 'رابط Bunny الكامل أو Video GUID'} dir="ltr" className="h-12 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card-strong)] px-4 text-left font-mono text-sm text-[var(--admin-text)] outline-none focus:border-[var(--admin-primary)]" />
                      </div>
                      <p className="text-xs text-[var(--admin-muted)]">انسخ رابط أو معرّف أي فيديو موجود. المعاينة لا تُحسب مشاهدة ولا تغيّر رصيد أي طالب.</p>
                      {previewProvider === 'youtube' && <div className="flex flex-wrap gap-2">
                        <button type="button" aria-pressed={previewQualityCover} onClick={() => setPreviewQualityCover(true)} className="admin-btn-ghost min-h-11 aria-pressed:bg-[var(--admin-primary-15)]">معاينة الشريط الأسود</button>
                        <button type="button" aria-pressed={!previewQualityCover} onClick={() => setPreviewQualityCover(false)} className="admin-btn-ghost min-h-11 aria-pressed:bg-[var(--admin-primary-15)]">معاينة الظلال</button>
                      </div>}
                      {previewProvider === 'youtube' && previewQualityCover ? <>
                        <div className="flex gap-2" aria-label="جهاز المعاينة">
                          <button type="button" aria-pressed={previewDevice === 'mobile'} onClick={() => setPreviewDevice('mobile')} className="admin-btn-ghost min-h-11 aria-pressed:bg-[var(--admin-primary-15)]">موبايل</button>
                          <button type="button" aria-pressed={previewDevice === 'desktop'} onClick={() => setPreviewDevice('desktop')} className="admin-btn-ghost min-h-11 aria-pressed:bg-[var(--admin-primary-15)]">كمبيوتر</button>
                        </div>
                        <YouTubeQualityCoverPreview videoId={extractYouTubeId(previewVideo)} device={previewDevice} coverPercent={Number(settings[previewDevice === 'mobile' ? 'YouTubeQualityMobileBottomCoverPercent' : 'YouTubeQualityBottomCoverPercent'] || 0)} />
                      </> : <PlayerPreview provider={previewProvider} value={previewVideo} settings={settings} />}
                    </div>

                    <div className="space-y-5 rounded-2xl bg-[var(--admin-card-soft)] p-5">
                      <div className="space-y-3 border-b border-[var(--admin-border)] pb-5">
                        <RangeSettingPercentage label="رفع الشريط الأسود — الموبايل" max={40} value={settings.YouTubeQualityMobileBottomCoverPercent} onChange={(value) => { handleSettingChange('YouTubeQualityMobileBottomCoverPercent', value); setPreviewDevice('mobile'); setPreviewQualityCover(true); setPreviewProvider('youtube'); }} />
                        <RangeSettingPercentage label="رفع الشريط الأسود — الكمبيوتر" max={40} value={settings.YouTubeQualityBottomCoverPercent} onChange={(value) => { handleSettingChange('YouTubeQualityBottomCoverPercent', value); setPreviewDevice('desktop'); setPreviewQualityCover(true); setPreviewProvider('youtube'); }} />
                        <p className="text-xs leading-6 text-[var(--admin-muted)]">زِد القيمة لتمديد الشريط لأعلى فوق الفيديو. يطبّق على فيديوهات يوتيوب المفعّل لها تغيير الجودة بعد إعادة فتح الفيديو. تظل مساحة قائمة الجودة متاحة أثناء الاختيار، بما فيها «تلقائي».</p>
                      </div>
                      <RangeSetting label="شدة الظل العلوي" value={settings.PlayerShadowTopOpacity} onChange={(value) => handleSettingChange('PlayerShadowTopOpacity', value)} />
                      <RangeSetting label="شدة الظل السفلي" value={settings.PlayerShadowBottomOpacity} onChange={(value) => handleSettingChange('PlayerShadowBottomOpacity', value)} />
                      <RangeSettingPercentage label="مدى انتشار الظل العلوي (التغطية)" value={settings.PlayerShadowTopCoverage} onChange={(value) => handleSettingChange('PlayerShadowTopCoverage', value)} />
                      <RangeSettingPercentage label="نقطة التعتيم الكامل للظل العلوي" value={settings.PlayerShadowTopSolid} onChange={(value) => handleSettingChange('PlayerShadowTopSolid', value)} />
                      <RangeSettingPercentage label="مدى انتشار الظل السفلي (التغطية)" value={settings.PlayerShadowBottomCoverage} onChange={(value) => handleSettingChange('PlayerShadowBottomCoverage', value)} />
                      <RangeSettingPercentage label="نقطة التعتيم الكامل للظل السفلي" value={settings.PlayerShadowBottomSolid} onChange={(value) => handleSettingChange('PlayerShadowBottomSolid', value)} />
                      <NumberSetting label="اختفاء الظل في YouTube بعد" value={settings.YouTubePlayerShadowHideDelaySeconds} onChange={(value) => handleSettingChange('YouTubePlayerShadowHideDelaySeconds', value)} />
                      <NumberSetting label="اختفاء الظل في Bunny بعد" value={settings.BunnyPlayerShadowHideDelaySeconds} onChange={(value) => handleSettingChange('BunnyPlayerShadowHideDelaySeconds', value)} />

                      <div className="space-y-3 pt-3 border-t border-[var(--admin-border)]">
                        <span className="block text-sm font-bold text-[var(--admin-text)]">تفعيل الظل على المزودين:</span>
                        <div className="grid grid-cols-2 gap-2 text-right">
                          {(['youtube', 'bunny', 'vk', 'telegram', 'rutube', 'google-drive', 'vcdn'] as const).map((prov) => {
                            const enabledProviders = (settings.EnabledPlayerShadowProviders || '')
                              .toLowerCase()
                              .split(',')
                              .map(p => p.trim())
                              .filter(Boolean);
                            const isChecked = enabledProviders.includes(prov);

                            const labelMap: Record<string, string> = {
                              'youtube': 'YouTube',
                              'bunny': 'Bunny Stream',
                              'vk': 'VK Video',
                              'telegram': 'Telegram',
                              'rutube': 'Rutube',
                              'google-drive': 'Google Drive',
                              'vcdn': 'VCDN'
                            };

                            const handleToggle = () => {
                              let updated: string[];
                              if (isChecked) {
                                updated = enabledProviders.filter(p => p !== prov);
                                if (prov === 'telegram') updated = updated.filter(p => p !== 'telegram-direct');
                              } else {
                                updated = [...enabledProviders, prov];
                                if (prov === 'telegram') updated.push('telegram-direct');
                              }
                              handleSettingChange('EnabledPlayerShadowProviders', updated.join(','));
                            };

                            return (
                              <label key={prov} className="flex items-center gap-2 cursor-pointer select-none text-sm font-semibold text-[var(--admin-text)]">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={handleToggle}
                                  className="w-4 h-4 rounded border-[var(--admin-border)] bg-[var(--admin-card)] text-[var(--admin-primary)] focus:ring-[var(--admin-primary)] cursor-pointer"
                                />
                                <span>{labelMap[prov] || prov}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
                <div className="flex justify-end"><button onClick={handleSaveSettings} disabled={isSaving} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[var(--admin-primary)] px-7 font-bold text-white disabled:opacity-50"><Save size={18}/>{isSaving ? 'جاري الحفظ...' : 'حفظ إعدادات المشغل'}</button></div>
              </motion.div>
            ) : activeTab === 'exams' ? (
              <ExamGradeMessagesSettings />
            ) : activeTab === 'whatsapp' ? (
              <div className="space-y-6">
                <ParentWhatsAppPrioritySettings value={settings.ParentWhatsAppPhonePriority} onChange={priority => handleSettingChange('ParentWhatsAppPhonePriority', priority)} disabled={isSaving} />
                <div className="flex justify-end"><button type="button" onClick={handleSaveSettings} disabled={isSaving} className="admin-btn-primary min-h-11 px-5">{isSaving ? 'جاري الحفظ...' : 'حفظ ترتيب أرقام ولي الأمر'}</button></div>
                <WhatsAppQrSettings />
                <WhatsAppSettingsTab />
              </div>
            ) : activeTab === 'messenger' ? (
              <motion.div
                key="messenger-tab"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.2 }}
              >
                <FacebookMessengerSettingsPanel />
              </motion.div>
            ) : (
              <motion.div
                key="roles-tab"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.2 }}
                className="space-y-6"
                dir="rtl"
              >
                {/* Header Action */}
                <div className="flex justify-between items-center text-right">
                  <div>
                    <h3 className="text-xl font-black text-[var(--admin-text)]">الأدوار المخصصة للمشرفين</h3>
                    <p className="text-xs text-[var(--admin-muted)]">قم بإنشاء أدوار فنية مخصصة بمجموعة فرعية من الصلاحيات للمساعدين.</p>
                  </div>
                  <button
                    onClick={() => handleOpenRoleModal(null)}
                    className="flex items-center gap-2 px-5 py-2.5 bg-[var(--admin-primary)] text-white font-bold rounded-full hover:bg-[var(--admin-primary-strong)] transition-[color,background-color,border-color,opacity,transform,box-shadow] shadow-[0_4px_15px_var(--admin-shadow)]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة دور جديد</span>
                  </button>
                </div>

                {/* Roles Grid List */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-right">
                  {roles.map((role) => {
                    const isSystemRole = role.name === 'Admin' || role.name === 'Student' || role.name === 'Teacher';
                    return (
                      <div
                        key={role.id}
                        className="bg-[var(--admin-card)] rounded-3xl border border-[var(--admin-border)] shadow-sm p-6 flex flex-col justify-between hover:shadow-md transition-shadow relative overflow-hidden"
                      >
                        <div className="space-y-4">
                          <div className="flex justify-between items-start">
                            {isSystemRole ? (
                              <span className="bg-[var(--admin-primary-15)] text-[var(--admin-primary)] text-xs font-bold px-2.5 py-1 rounded-full border border-[var(--admin-primary)]/15">
                                دور نظام أساسي
                              </span>
                            ) : (
                              <span className="bg-[var(--admin-card-strong)] text-[var(--admin-muted)] text-xs font-bold px-2.5 py-1 rounded-full">
                                دور مخصص
                              </span>
                            )}
                            <div>
                              <h4 className="text-base font-extrabold text-[var(--admin-text)]">{translateRole(role.name)}</h4>
                              <span className="text-xs text-[var(--admin-muted)]">النوع في قاعدة البيانات: {translateRole(role.type)}</span>
                            </div>
                          </div>

                          {/* Permissions Preview Tags */}
                          <div className="space-y-2">
                            <span className="text-xs font-bold text-[var(--admin-muted)]">الصلاحيات الممنوحة:</span>
                            {role.name === 'Admin' || role.name === 'Teacher' ? (
                              <div className="text-xs text-emerald-600 font-semibold bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-150 p-2.5 rounded-xl">
                                وصول فوري وكامل لجميع الخصائص والمميزات (تخطي الصلاحيات)
                              </div>
                            ) : role.permissions.length === 0 ? (
                              <div className="text-xs text-[var(--admin-muted)] italic">لا توجد صلاحيات مخصصة مسجلة</div>
                            ) : (
                              <div className="flex flex-wrap gap-1.5 justify-end">
                                {role.permissions.map(p => {
                                  const def = PERMISSION_DEFINITIONS.find(d => d.key === p);
                                  return (
                                    <span key={p} className="bg-[var(--admin-card-strong)] text-[var(--admin-text)] text-xs font-medium px-2 py-1 rounded-lg border border-[var(--admin-border)] shadow-2xs">
                                      {def ? def.label : p}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Actions */}
                        {!isSystemRole && (
                          <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-[var(--admin-border)]">
                            <button
                              onClick={() => handleOpenRoleModal(role)}
                              className="p-2 text-[var(--admin-muted)] hover:text-[var(--admin-primary)] transition-colors rounded-lg bg-[var(--admin-bg)] border border-[var(--admin-border)]"
                              title="تعديل صلاحيات الدور"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setRoleToDelete(role)}
                              className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors rounded-lg bg-[var(--admin-bg)] border border-[var(--admin-border)]"
                              title="حذف الدور"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Role Add/Edit Modal (Glassmorphic Drawer) */}
      <AnimatePresence>
        {isRoleModalOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs"
              onClick={() => setIsRoleModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="fixed inset-0 m-auto z-50 w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-[var(--admin-bg)] border border-[var(--admin-border)] shadow-2xl p-6 sm:p-8"
              dir="rtl"
            >
              <div className="flex justify-between items-center pb-4 mb-6 border-b border-[var(--admin-border)] text-right">
                <button
                  onClick={() => setIsRoleModalOpen(false)}
                  className="p-2 rounded-xl bg-[var(--admin-card-strong)] text-[var(--admin-muted)] hover:text-[var(--admin-text)] transition-colors border border-[var(--admin-border)]"
                >
                  <X className="w-4 h-4" />
                </button>
                <div>
                  <h3 className="text-lg font-black text-[var(--admin-text)]">
                    {currentRole ? `تعديل صلاحيات الدور: ${translateRole(currentRole.name)}` : 'إضافة دور فني جديد'}
                  </h3>
                  <p className="text-xs text-[var(--admin-muted)]">حدد اسم الدور وصلاحياته الفنية التي يحق له تنفيذها.</p>
                </div>
              </div>

              <form onSubmit={handleSaveRole} className="space-y-6 text-right">
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--admin-text)]">اسم الدور</label>
                  <input
                    type="text"
                    required
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    placeholder="مثال: مصحح لغة عربية، مساعد دعم"
                    className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] text-right"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--admin-text)]">النطاق المسموح (Allowed Domain)</label>
                  <select
                    value={allowedDomain}
                    onChange={(e) => handleDomainChange(e.target.value)}
                    className="w-full bg-[var(--admin-card-strong)] border border-[var(--admin-border)] rounded-xl py-3 px-4 text-[var(--admin-text)] focus:outline-none focus:border-[var(--admin-primary)] text-right"
                  >
                    <option value="admin">بوابة المدير (Admin portal)</option>
                    <option value="assistant">بوابة المساعد (Assistant portal)</option>
                  </select>
                </div>

                {(allowedDomain === 'admin' || allowedDomain === 'assistant') && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-sm font-bold text-[var(--admin-text)]">
                        الصفحات المتاحة للدور
                      </label>
                      <p className="mt-1 text-xs leading-5 text-[var(--admin-muted)]">
                        فعّل المجموعة كاملة، أو افتحها واختر الصفحات التي يستطيع الموظف رؤيتها فقط.
                      </p>
                      {allowedDomain === 'assistant' && allowedNavbarItems.includes('/assistant/refunds') ? <p className="mt-1 text-xs leading-5 text-[var(--admin-muted)]">تفعيل استردادات الطلاب يمنح صلاحية عرض الاستردادات وتسجيل المبلغ المرتجع وإلغاء الباقة عند حفظ الدور. لا يمنح صلاحية عكس الاسترداد.</p> : null}
                    </div>
                    <div className="space-y-4 max-h-[35vh] overflow-y-auto pr-1 border border-[var(--admin-border)] rounded-2xl p-4 bg-[var(--admin-card-soft)]/50">
                      {(allowedDomain === 'admin' ? ADMIN_NAV_OPTIONS : ASSISTANT_NAV_OPTIONS).map((item) => {
                        const isParentChecked = allowedNavbarItems.includes(item.key) || (item.subItems && item.subItems.some(sub => allowedNavbarItems.includes(sub.key)));
                        const selectedSubItems = item.subItems?.filter((sub) => allowedNavbarItems.includes(sub.key)).length ?? 0;
                        const isExpanded = expandedNavPermissionGroups[item.key] ?? isParentChecked;

                        return (
                          <div key={item.key} className="space-y-2 border-b border-[var(--admin-border)]/50 pb-3 last:border-0 last:pb-0">
                            <div
                              onClick={() => toggleParentNavbarItem(item)}
                              className={`flex items-center gap-3 p-2.5 rounded-xl border transition-[color,background-color,border-color,opacity,transform,box-shadow] cursor-pointer select-none text-right ${
                                isParentChecked
                                  ? 'bg-[var(--admin-primary-15)] border-[var(--admin-primary)]/40 text-[var(--admin-primary)]'
                                  : 'bg-[var(--admin-card-strong)] border-[var(--admin-border)] text-[var(--admin-text)] hover:bg-[var(--admin-hover)]'
                              }`}
                            >
                              <div className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                                isParentChecked ? 'bg-[var(--admin-primary)] border-[var(--admin-primary)] text-white' : 'border-[var(--admin-border)] bg-[var(--admin-card)]'
                              }`}>
                                {isParentChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="block text-sm font-black">{item.label}</span>
                                <span className="mt-0.5 block text-xs font-medium text-[var(--admin-muted)]">
                                  {item.subItems?.length ? `${selectedSubItems} من ${item.subItems.length} صفحة مفعّلة` : 'صفحة واحدة'}
                                </span>
                              </div>
                              {item.subItems && item.subItems.length > 0 && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setExpandedNavPermissionGroups((current) => ({ ...current, [item.key]: !isExpanded }));
                                  }}
                                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--admin-muted)] hover:bg-[var(--admin-card)] hover:text-[var(--admin-text)]"
                                  aria-label={`${isExpanded ? 'إخفاء' : 'عرض'} صفحات ${item.label}`}
                                  aria-expanded={isExpanded}
                                >
                                  <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
                                </button>
                              )}
                            </div>

                            {item.subItems && isExpanded && (
                              <div className="mr-8 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                {item.subItems.map((sub) => {
                                  const isSubChecked = allowedNavbarItems.includes(sub.key);
                                  return (
                                    <div
                                      key={sub.key}
                                      onClick={() => toggleSubNavbarItem(sub.key, item.key)}
                                      className={`flex items-center gap-2.5 p-2 rounded-lg border transition-[color,background-color,border-color,opacity,transform,box-shadow] cursor-pointer select-none text-right ${
                                        isSubChecked
                                          ? 'bg-[var(--admin-primary-5)] border-[var(--admin-primary)]/20 text-[var(--admin-primary)]'
                                          : 'bg-[var(--admin-card)] border-[var(--admin-border)]/50 text-[var(--admin-muted)] hover:text-[var(--admin-text)] hover:bg-[var(--admin-hover)]'
                                      }`}
                                    >
                                      <div className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                                        isSubChecked ? 'bg-[var(--admin-primary)] border-[var(--admin-primary)] text-white' : 'border-[var(--admin-border)] bg-[var(--admin-card)]'
                                      }`}>
                                        {isSubChecked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                      </div>
                                      <span className="text-xs font-bold">{sub.label}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <label className="block text-sm font-bold text-[var(--admin-text)]">تحديد الصلاحيات الممنوحة</label>
                  <div className="space-y-2 max-h-[40vh] overflow-y-auto pr-1">
                    {PERMISSION_DEFINITIONS.map((perm) => {
                      const isChecked = selectedPermissions.includes(perm.key);
                      return (
                        <div
                          key={perm.key}
                          onClick={() => togglePermission(perm.key)}
                          className={`flex items-start gap-3 p-3 rounded-2xl border transition-[color,background-color,border-color,opacity,transform,box-shadow] cursor-pointer select-none text-right ${
                            isChecked
                              ? 'bg-[var(--admin-primary-15)] border-[var(--admin-primary)] text-[var(--admin-primary)]'
                              : 'bg-[var(--admin-card-soft)] border-[var(--admin-border)] text-[var(--admin-text)] hover:bg-[var(--admin-hover)]'
                          }`}
                        >
                          <div className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                            isChecked ? 'bg-[var(--admin-primary)] border-[var(--admin-primary)] text-white' : 'border-[var(--admin-border)] bg-[var(--admin-card)]'
                          }`}>
                            {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </div>
                          <div className="flex-1">
                            <span className="block text-sm font-bold">{perm.label}</span>
                            <span className="block text-xs opacity-75 mt-0.5">{perm.desc}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t border-[var(--admin-border)]">
                  <button
                    type="button"
                    onClick={() => setIsRoleModalOpen(false)}
                    className="px-6 py-3 border border-[var(--admin-border)] rounded-xl text-sm font-bold hover:bg-[var(--admin-hover)] text-[var(--admin-text)] transition-colors"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-3 bg-[var(--admin-primary)] hover:bg-[var(--admin-primary-strong)] text-white text-sm font-bold rounded-xl shadow-md transition-colors"
                  >
                    {currentRole ? 'تحديث الدور' : 'إنشاء الدور'}
                  </button>
                </div>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Delete Role Dialog */}
      <ConfirmDialog
        open={!!roleToDelete}
        title="حذف الدور المخصص؟"
        description={`هل أنت متأكد من رغبتك في حذف دور "${roleToDelete ? translateRole(roleToDelete.name) : ''}" نهائياً؟ هذا الإجراء غير قابل للتراجع وسيؤدي لإزالة كافة الصلاحيات الممنوحة للمشرفين التابعين له.`}
        confirmLabel="نعم، حذف الدور"
        cancelLabel="إلغاء"
        variant="danger"
        onConfirm={handleDeleteRole}
        onCancel={() => setRoleToDelete(null)}
      />
    </AdminPage>
  );
}

function WhatsAppSettingsTab() {
  const [workflow, setWorkflow] = useState<'exam-solution'>('exam-solution');
  const [attemptId, setAttemptId] = useState('');
  const [recipientPhoneNumber, setRecipientPhoneNumber] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [recoveryPreview, setRecoveryPreview] = useState<Awaited<ReturnType<typeof adminService.previewAssessmentParentRecovery>> | null>(null);
  const [recoveryStatus, setRecoveryStatus] = useState<Awaited<ReturnType<typeof adminService.getAssessmentParentRecoveryStatus>> | null>(null);
  const [recoveryOperationId, setRecoveryOperationId] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [lastResult, setLastResult] = useState<{
    success: boolean;
    message: string;
    recipientPhoneNumber: string;
    metaMessageId?: string | null;
    preview?: {
      parentName: string;
      studentName: string;
      score: string;
      totalScore: string;
      subject: string;
      lecture: string;
    } | null;
  } | null>(null);

  const handleSend = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!attemptId.trim()) {
      toast.error('اكتب معرف محاولة الامتحان أولاً');
      return;
    }

    setIsSending(true);
    setLastResult(null);
    try {
      const result = await adminService.sendWhatsAppExamResultMessage({
        attemptId: attemptId.trim(),
        recipientPhoneNumber: recipientPhoneNumber.trim() || undefined,
      });

      setLastResult(result);
      toast.success('تم إرسال رسالة WhatsApp الخاصة بحل الامتحان');
    } catch (err: any) {
      devConsole.error(err);
      const data = err?.response?.data;
      setLastResult({
        success: false,
        message: data?.message || 'تعذر إرسال رسالة WhatsApp الخاصة بحل الامتحان',
        recipientPhoneNumber: data?.recipientPhoneNumber || data?.preview?.recipientPhoneNumber || recipientPhoneNumber,
        metaMessageId: null,
        preview: data?.preview || null,
      });
    } finally {
      setIsSending(false);
    }
  };

  const recoveryInFlight = (recoveryStatus?.pending ?? 0) > 0 || (recoveryStatus?.sending ?? 0) > 0;
  const recoveryStopped = (recoveryStatus?.failed ?? 0) > 0 || (recoveryStatus?.uncertain ?? 0) > 0;

  const refreshRecoveryStatus = useCallback(async (operationId: string) => {
    try {
      setRecoveryStatus(await adminService.getAssessmentParentRecoveryStatus(operationId));
    } catch (err) {
      devConsole.error(err);
      toast.error('تعذر تحديث حالة دفعة الاسترداد');
    }
  }, []);

  useEffect(() => {
    if (!recoveryOperationId || !recoveryInFlight) return;
    const timer = window.setInterval(() => {
      void refreshRecoveryStatus(recoveryOperationId);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [recoveryInFlight, recoveryOperationId, refreshRecoveryStatus]);

  const handleRecoveryPreview = async () => {
    setRecoveryBusy(true);
    try {
      setRecoveryPreview(await adminService.previewAssessmentParentRecovery(10));
      toast.success('تم تحديث معاينة دفعة الاسترداد');
    } catch (err: any) {
      devConsole.error(err);
      toast.error(err?.response?.data?.message || 'تعذر تجهيز معاينة الاسترداد');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleRecoveryApply = async () => {
    if (!recoveryPreview || recoveryPreview.eligibleCount === 0 || recoveryInFlight || recoveryStopped) return;
    const operationId = crypto.randomUUID();
    setRecoveryBusy(true);
    try {
      await adminService.applyAssessmentParentRecovery({
        operationId,
        expectedCohortFingerprint: recoveryPreview.cohortFingerprint,
        maxBatchSize: 10,
      });
      setRecoveryOperationId(operationId);
      setRecoveryPreview(null);
      await refreshRecoveryStatus(operationId);
      toast.success('تم إنشاء دفعة الاسترداد؛ تجري متابعة حالتها الآن');
    } catch (err: any) {
      devConsole.error(err);
      toast.error(err?.response?.data?.message || 'تعذر إنشاء دفعة الاسترداد');
    } finally {
      setRecoveryBusy(false);
    }
  };

  return (
    <motion.div
      key="whatsapp-tab"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.2 }}
      className="space-y-6"
      dir="rtl"
    >
      <section className="rounded-2xl border border-amber-300/70 bg-amber-50/70 p-5 text-right dark:border-amber-800/50 dark:bg-amber-950/20 sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
              <Activity size={20} />
            </span>
            <div>
              <h2 className="text-lg font-black text-[var(--admin-text)]">استرداد إشعارات نتيجة الامتحان المتأثرة</h2>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--admin-muted)]">
                أداة مقيدة بالواقعة المعتمدة فقط. المعاينة لا ترسل رسائل، والتطبيق ينشئ دفعة بحد أقصى 10 مستلمين باستخدام الدرجات الحالية المصححة.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRecoveryPreview}
              disabled={recoveryBusy || recoveryInFlight || recoveryStopped}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] px-5 text-sm font-bold text-[var(--admin-text)] disabled:opacity-50"
            >
              {recoveryBusy ? 'جارٍ التنفيذ...' : 'معاينة الدفعة التالية'}
            </button>
            <button
              type="button"
              onClick={handleRecoveryApply}
              disabled={recoveryBusy || recoveryInFlight || recoveryStopped || !recoveryPreview || recoveryPreview.eligibleCount === 0 || recoveryPreview.alreadyApplied}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 text-sm font-black text-white transition hover:bg-amber-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              تطبيق وإرسال الدفعة
            </button>
          </div>
        </div>

        {recoveryPreview && (
          <div className="mt-5 grid gap-3 rounded-xl border border-amber-300/60 bg-[var(--admin-card)] p-4 md:grid-cols-3">
            <div><p className="text-xs text-[var(--admin-muted)]">المؤهلون</p><p className="mt-1 text-2xl font-black text-[var(--admin-text)]">{recoveryPreview.eligibleCount}</p></div>
            <div className="md:col-span-2"><p className="text-xs text-[var(--admin-muted)]">بصمة المجموعة</p><p dir="ltr" className="mt-1 break-all font-mono text-xs text-[var(--admin-text)]">{recoveryPreview.cohortFingerprint}</p></div>
            <div className="md:col-span-3"><p className="text-xs text-[var(--admin-muted)]">المستبعدون حسب السبب</p><p className="mt-1 text-sm text-[var(--admin-text)]">{Object.entries(recoveryPreview.excludedByReason).map(([reason, count]) => `${reason}: ${count}`).join(' · ') || 'لا يوجد'}</p></div>
          </div>
        )}

        {recoveryStatus && (
          <div className="mt-5 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-black text-[var(--admin-text)]">حالة الدفعة</p>
              <p dir="ltr" className="break-all font-mono text-xs text-[var(--admin-muted)]">operation: {recoveryStatus.operationId}</p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {[
                ['الإجمالي', recoveryStatus.total], ['معلق', recoveryStatus.pending], ['قيد الإرسال', recoveryStatus.sending],
                ['تم', recoveryStatus.sent], ['فشل', recoveryStatus.failed], ['تم التخطي', recoveryStatus.skipped], ['غير مؤكد', recoveryStatus.uncertain],
              ].map(([label, value]) => <div key={label} className="rounded-lg bg-[var(--admin-card-soft)] p-3"><p className="text-xs text-[var(--admin-muted)]">{label}</p><p className="mt-1 text-xl font-black text-[var(--admin-text)]">{value}</p></div>)}
            </div>
            {recoveryStopped && <p className="mt-4 rounded-lg bg-red-500/10 p-3 text-sm font-bold text-red-700 dark:text-red-300">توقفت الدفعات التالية لوجود حالة فشل أو نتيجة غير مؤكدة. راجع العملية قبل المتابعة.</p>}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-5 sm:p-7">
        <div className="mb-6 flex items-start gap-3 text-right">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--admin-primary-15)] text-[var(--admin-primary)]">
            <MessageSquare size={20} />
          </span>
          <div>
            <h2 className="text-lg font-black text-[var(--admin-text)]">WhatsApp Cloud API</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--admin-muted)]">
              إرسال رسائل واتساب الرسمية من بيانات المنصة. أول اختيار مفعّل هو نتيجة حل الامتحانات بقالب Meta المعتمد.
            </p>
          </div>
        </div>

        <form onSubmit={handleSend} className="space-y-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
            <div className="space-y-2 text-right">
              <label className="block text-sm font-bold text-[var(--admin-text)]">الاختيار</label>
              <select
                value={workflow}
                onChange={(event) => setWorkflow(event.target.value as 'exam-solution')}
                className="h-12 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card-strong)] px-4 font-bold text-[var(--admin-text)] outline-none focus:border-[var(--admin-primary)]"
              >
                <option value="exam-solution">حل الامتحانات</option>
              </select>
            </div>

            <div className="space-y-2 text-right">
              <label className="block text-sm font-bold text-[var(--admin-text)]">معرف محاولة الامتحان</label>
              <input
                type="text"
                required
                value={attemptId}
                onChange={(event) => setAttemptId(event.target.value)}
                placeholder="AttemptId"
                dir="ltr"
                className="h-12 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card-strong)] px-4 text-left font-mono text-[var(--admin-text)] outline-none focus:border-[var(--admin-primary)]"
              />
            </div>
          </div>

          <div className="grid gap-5 rounded-2xl bg-[var(--admin-card-soft)] p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="space-y-2 text-right">
              <label className="block text-sm font-bold text-[var(--admin-text)]">رقم مستلم تجريبي</label>
              <div className="relative">
                <input
                  type="tel"
                  value={recipientPhoneNumber}
                  onChange={(event) => setRecipientPhoneNumber(event.target.value)}
                  placeholder="اتركه فاضي لاستخدام رقم ولي الأمر"
                  dir="ltr"
                  className="h-12 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] px-4 pr-10 text-left font-mono text-[var(--admin-text)] outline-none focus:border-[var(--admin-primary)]"
                />
                <Phone className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-muted)]" />
              </div>
            </div>
            <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-4 text-sm leading-7 text-[var(--admin-muted)]">
              <p className="font-bold text-[var(--admin-text)]">الداتا الديناميكية</p>
              <p>ولي الأمر: رقم الأب ثم الرقم البديل ثم رقم الأم. الطالب: اسم الحساب. الدرجة: نتيجة المحاولة. المادة والمحاضرة: من الدرس المرتبط بالامتحان.</p>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-[var(--admin-border)] pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-6 text-[var(--admin-muted)]">
              الإرسال يستخدم القالب الافتراضي student_result_2 باللغة ar_EG من إعدادات البيئة.
            </p>
            <button
              type="submit"
              disabled={isSending}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--admin-primary)] px-6 font-bold text-white transition hover:bg-[var(--admin-primary-strong)] disabled:opacity-50"
            >
              {isSending ? (
                <span className="h-5 w-5 rounded-full border-2 border-white border-t-transparent animate-spin" />
              ) : (
                <Send className="h-5 w-5" />
              )}
              <span>{isSending ? 'جاري الإرسال...' : 'إرسال نتيجة الامتحان'}</span>
            </button>
          </div>
        </form>
      </section>

      {lastResult && (
        <section className={`rounded-2xl border p-5 text-right ${
          lastResult.success
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-200'
            : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-200'
        }`}>
          <div className="flex items-start gap-3">
            {lastResult.success ? <Check className="mt-0.5 h-5 w-5 shrink-0" /> : <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />}
            <div className="min-w-0">
              <h3 className="font-black">{lastResult.success ? 'تم الإرسال' : 'فشل الإرسال'}</h3>
              <p className="mt-1 text-sm leading-6">{lastResult.message}</p>
              <p className="mt-2 break-all font-mono text-xs" dir="ltr">
                to: {lastResult.recipientPhoneNumber}
                {lastResult.metaMessageId ? ` | message: ${lastResult.metaMessageId}` : ''}
              </p>
              {lastResult.preview && (
                <p className="mt-3 text-xs leading-6 text-current/80">
                  {lastResult.preview.studentName} | {lastResult.preview.score}/{lastResult.preview.totalScore} | {lastResult.preview.subject} | {lastResult.preview.lecture}
                </p>
              )}
            </div>
          </div>
        </section>
      )}
    </motion.div>
  );
}

function RangeSetting({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const numericValue = Number(value || 0);
  return <label className="block"><span className="mb-2 flex justify-between text-sm font-bold text-[var(--admin-text)]"><span>{label}</span><span dir="ltr" className="font-mono">{Math.round(numericValue * 100)}%</span></span><input type="range" min="0" max="1" step="0.05" value={value} onChange={(event) => onChange(event.target.value)} className="w-full accent-[var(--admin-primary)]" /></label>;
}

function NumberSetting({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block text-sm font-bold text-[var(--admin-text)]">{label}<div className="relative mt-2"><input type="number" min="0" max="60" step="1" value={value} onChange={(event) => onChange(event.target.value)} dir="ltr" className="h-11 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] px-3 pl-14 text-left font-mono outline-none focus:border-[var(--admin-primary)]"/><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--admin-muted)]">ثانية</span></div></label>;
}

function PlayerPreview({ provider, value, settings }: { provider: 'youtube' | 'bunny'; value: string; settings: Record<string, string> }) {
  const [shadowVisible, setShadowVisible] = useState(true);
  const shadowDelaySeconds = provider === 'youtube'
    ? settings.YouTubePlayerShadowHideDelaySeconds
    : settings.BunnyPlayerShadowHideDelaySeconds;
  useEffect(() => {
    setShadowVisible(true);
    const timeout = window.setTimeout(() => setShadowVisible(false), Math.max(0, Number(shadowDelaySeconds || 5)) * 1000);
    return () => window.clearTimeout(timeout);
  }, [provider, value, shadowDelaySeconds]);

  const bunnyReference = provider === 'bunny' ? parseBunnyVideoReference(value) : undefined;
  const videoId = provider === 'youtube'
    ? extractYouTubeId(value)
    : bunnyReference?.videoGuid ?? value.trim();
  const libraryQuery = bunnyReference?.libraryId
    ? `&libraryId=${encodeURIComponent(bunnyReference.libraryId)}`
    : '';
  const src = `/api/video/preview?provider=${provider}&id=${encodeURIComponent(videoId)}${libraryQuery}`;
  const top = Math.min(1, Math.max(0, Number(settings.PlayerShadowTopOpacity || .7)));
  const bottom = Math.min(1, Math.max(0, Number(settings.PlayerShadowBottomOpacity || .98)));
  const topCoverage = Math.min(100, Math.max(0, Number(settings.PlayerShadowTopCoverage || 40)));
  const bottomCoverage = Math.min(100, Math.max(0, Number(settings.PlayerShadowBottomCoverage || 38)));
  const topSolid = Math.min(100, Math.max(0, Number(settings.PlayerShadowTopSolid || 10)));
  const bottomSolid = Math.min(100, Math.max(0, Number(settings.PlayerShadowBottomSolid || 12)));

  const enabledProviders = (settings.EnabledPlayerShadowProviders || '')
    .toLowerCase()
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);
  const isShadowEnabled = enabledProviders.includes(provider.toLowerCase());

  const effectiveTopSolid = Math.min(topSolid, topCoverage);
  const effectiveBottomSolid = Math.min(bottomSolid, bottomCoverage);

  const backgroundGradient = isShadowEnabled
    ? `linear-gradient(to bottom, rgba(0,0,0,${top}) 0%, rgba(0,0,0,${top}) ${effectiveTopSolid}%, transparent ${topCoverage}%, transparent ${100 - bottomCoverage}%, rgba(0,0,0,${bottom}) ${100 - effectiveBottomSolid}%, rgba(0,0,0,${bottom}) 100%)`
    : 'none';

  return <div className="relative aspect-video overflow-hidden rounded-xl bg-black" onMouseMove={() => setShadowVisible(true)}>
    {videoId ? <iframe key={src} src={src} title="معاينة مشغل الفيديو" className="absolute inset-0 size-full border-0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /> : <div className="grid size-full place-items-center text-sm text-white/70">أدخل رابط الفيديو أو المعرّف للمعاينة</div>}
    <AnimatePresence>{shadowVisible && isShadowEnabled && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pointer-events-none absolute inset-0 z-[var(--z-overlay)]" style={{ background: backgroundGradient }} />}</AnimatePresence>
    <button type="button" onClick={() => setShadowVisible(true)} className="absolute bottom-3 right-3 z-10 rounded-lg bg-black/70 px-3 py-2 text-xs font-bold text-white">إظهار الظل مجددًا</button>
  </div>;
}

function RangeSettingPercentage({ label, value, onChange, max = 100 }: { label: string; value: string; onChange: (value: string) => void; max?: number }) {
  const numericValue = Number(value || 0);
  return (
    <label className="block">
      <span className="mb-2 flex justify-between text-sm font-bold text-[var(--admin-text)]">
        <span>{label}</span>
        <span dir="ltr" className="font-mono">{numericValue}%</span>
      </span>
      <input
        type="range"
        min="0"
        max={max}
        step="1"
        value={numericValue}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full accent-[var(--admin-primary)]"
      />
    </label>
  );
}

function extractYouTubeId(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  try { const url = new URL(trimmed); return url.searchParams.get('v') || url.pathname.split('/').filter(Boolean).pop() || trimmed; } catch { return trimmed; }
}
