import {
  ArrowLeft,
  BookOpen,
  BookOpenText,
  KeyRound,
  Layers3,
  MessageSquareText,
  Shield,
  Sparkles,
  Star,
  UserCog,
  Users,
  Wrench,
  GraduationCap,
  Library,
  Coins,
  Briefcase,
  Headphones,
  Wallet,
  Gift,
  BadgePercent,
  BarChart3,
  Bot,
  Tags,
  Settings,
  MessageSquarePlus,
  ScrollText,
  MonitorCog,
  type LucideIcon,
} from 'lucide-react';

export interface AdminRootLink {
  href: string;
  title: string;
  body: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

export const adminMenuItems = [
  { label: 'امتحاناتك', href: '/admin/emthntak', icon: <BookOpen className="h-4 w-4" /> },
  { label: 'ملخص الحسابات', href: '/admin/platform-profits', icon: <Coins className="h-4 w-4" />, adminOnly: true },
  { label: 'التقييم والمتابعة', href: '/admin/learning-center', icon: <BarChart3 className="h-4 w-4" />, adminOnly: true },
  { label: 'وكيل الإدارة AI', href: '/admin/ai-agent', icon: <Bot className="h-4 w-4" />, adminOnly: true },
  { label: 'المستندات والمواد', href: '/admin/subjects', icon: <Library className="h-4 w-4" />, permission: 'content.manage' },
  { label: 'المعلمين', href: '/admin/teachers', icon: <GraduationCap className="h-4 w-4" />, permission: 'users.manage' },
  { label: 'الطلاب', href: '/admin/students', icon: <Users className="h-4 w-4" />, permission: 'users.manage' },
  { label: 'متابعة الطلاب', href: '/admin/student-follow-up', icon: <BarChart3 className="h-4 w-4" />, permission: 'users.manage' },
  { label: 'الموظفون والمساعدون', href: '/admin/assistants', icon: <Briefcase className="h-4 w-4" />, permission: 'users.manage' },
  { label: 'المديرين', href: '/admin/admins', icon: <UserCog className="h-4 w-4" />, permission: 'users.manage' },
  { label: 'المحتوى', href: '/admin/content', icon: <BookOpen className="h-4 w-4" />, permission: 'content.manage' },
  { label: 'المجتمع', href: '/admin/community', icon: <MessageSquareText className="h-4 w-4" />, permission: 'community.manage' },
  { label: 'تحليل AI', href: '/admin/ai-monitor', icon: <Sparkles className="h-4 w-4" />, permission: 'reports.manage' },
  { label: 'أكواد الوصول', href: '/admin/codes', icon: <KeyRound className="h-4 w-4" />, permission: 'codes.manage' },
  { label: 'الهدايا', href: '/admin/gifts', icon: <Gift className="h-4 w-4" />, permission: 'gifts.manage' },
  { label: 'الخصومات', href: '/admin/sales', icon: <BadgePercent className="h-4 w-4" />, permission: 'sales.manage' },
  { label: 'الامتحانات العامة', href: '/admin/public-exams', icon: <Shield className="h-4 w-4" />, permission: 'public_exams.manage' },
  { label: 'أنواع الفيديو', href: '/admin/content/video-types', icon: <Tags className="h-4 w-4" />, permission: 'content.manage', adminOnly: true },
  { label: 'بنك الأسئلة', href: '/admin/questions', icon: <Shield className="h-4 w-4" />, permission: 'exams.manage' },
  { label: 'التعديلات', href: '/admin/overrides', icon: <Wrench className="h-4 w-4" />, permission: 'users.manage' },
  { label: 'المالية والرواتب', href: '/admin/finance', icon: <Coins className="h-4 w-4" />, permission: 'users.manage' },
  { label: 'محافظ الشحن', href: '/admin/wallets', icon: <Wallet className="h-4 w-4" />, permission: 'payments.manage' },
  { label: 'مطابقة الشحن', href: '/admin/recharge-verification', icon: <Shield className="h-4 w-4" />, permission: 'payments.manage' },
  { label: 'التواصل الداخلي', href: '/admin/chat', icon: <MessageSquareText className="h-4 w-4" /> },
  { label: 'واتساب', href: '/admin/whatsapp', icon: <MessageSquareText className="h-4 w-4" />, adminOnly: true },
  { label: 'الدعم المباشر', href: '/admin/live-support', icon: <Headphones className="h-4 w-4" />, permission: 'live_support.manage' },
  { label: 'تقييمات الدعم', href: '/admin/live-support/ratings', icon: <Star className="h-4 w-4" />, permission: 'live_support.manage' },
  { label: 'مساعد الدعم الذكي', href: '/admin/live-support/ai', icon: <Sparkles className="h-4 w-4" />, permission: 'live_support.manage' },
  { label: 'مركز التقارير', href: '/admin/reports', icon: <BarChart3 className="h-4 w-4" />, permission: 'reports.manage' },
  { label: 'الإصلاح التلقائي', href: '/admin/auto-repair', icon: <ScrollText className="h-4 w-4" />, adminOnly: true },
  { label: 'سجل النظام', href: '/admin/system-logs', icon: <ScrollText className="h-4 w-4" />, adminOnly: true },
  { label: 'برنامج السنتر', href: '/admin/center-desktop', icon: <MonitorCog className="h-4 w-4" />, adminOnly: true },
  { label: 'الإعدادات', href: '/admin/settings', icon: <Settings className="h-4 w-4" />, permission: 'settings.manage' },
  { label: 'Popup المنصة', href: '/admin/popup', icon: <MessageSquarePlus className="h-4 w-4" />, permission: 'settings.manage' },
];

export const adminNavigationRoutePermissions = adminMenuItems.map(({ href, permission, adminOnly }) => ({
  pattern: href,
  permission,
  adminOnly,
}));

// The platform-finance workspace has its own navigation tree, but these routes
// still belong to the shared admin authorization inventory so permitted staff
// can open them directly from the shell.
export const adminFinanceRoutePermissions = [
  { pattern: '/admin/platform-finance', permission: 'finance.dashboard.view' },
  { pattern: '/admin/platform-finance/operations', permission: 'finance.dashboard.view' },
  { pattern: '/admin/platform-finance/planning', permission: 'finance.budgets.manage' },
  { pattern: '/admin/platform-finance/expenses', permission: 'finance.expenses.view' },
  { pattern: '/admin/platform-finance/refunds', permission: 'finance.refunds.view' },
  { pattern: '/admin/platform-finance/reports', permission: 'finance.dashboard.view' },
  { pattern: '/admin/platform-finance/wallets', permission: 'finance.dashboard.view' },
  { pattern: '/admin/platform-finance/treasury', permission: 'finance.treasury.manage' },
  { pattern: '/admin/platform-finance/migration', permission: 'finance.migration.manage' },
  { pattern: '/admin/platform-finance/teachers', permission: 'finance.teacher-summary.view' },
];

export const adminAllNavigationRoutePermissions = [
  ...adminNavigationRoutePermissions,
  ...adminFinanceRoutePermissions,
];

export const adminRootLinks: AdminRootLink[] = [
  { href: '/admin/center-desktop', title: 'برنامج السنتر', body: 'النسخ المرفوعة من السنتر، سجل المشاكل وإصدارات البرنامج.', icon: MonitorCog, adminOnly: true },
  { href: '/admin/emthntak', title: 'امتحاناتك', body: 'إدارة التطبيق: المدرسون والكتب والامتحانات والاشتراكات.', icon: BookOpen },
  { href: '/admin/platform-profits', title: 'ملخص الحسابات', body: 'المنصّة كسبت كام، وكل مدرس باقي له كام.', icon: Coins, adminOnly: true },
  { href: '/admin/learning-center', title: 'التقييم والمتابعة', body: 'خريطة فهم المنهج ومتابعة الطلاب وبنك الأسئلة المنظم.', icon: BarChart3, adminOnly: true },
  {
    href: '/admin/ai-agent',
    title: 'وكيل الإدارة AI',
    body: 'اسأل عن بيانات المنصة، وراجع أي إجراء مقترح قبل تأكيده وتنفيذه.',
    icon: Bot,
    adminOnly: true,
  },
  {
    href: '/admin/subjects',
    title: 'المواد الدراسية',
    body: 'إدارة المواد والوصف التوضيحي لكل مادة.',
    icon: Library,
  },
  {
    href: '/admin/teachers',
    title: 'إدارة المعلمين',
    body: 'إدارة ملفات المعلمين وتعيين المواد والنسب المئوية ونقاط الاتصال.',
    icon: GraduationCap,
  },
  {
    href: '/admin/students',
    title: 'إدارة الطلاب',
    body: 'الحسابات والصلاحيات والحالات والأجهزة للطلاب.',
    icon: Users,
  },
  {
    href: '/admin/student-follow-up',
    title: 'متابعة الطلاب',
    body: 'متابعة مشاهدة الحصص والتأخير حسب المدرس والصف، مع كشف إكسيل.',
    icon: BarChart3,
  },
  {
    href: '/admin/assistants',
    title: 'إدارة الموظفين والمساعدين',
    body: 'إدارة حسابات Staff والموظفين وأدوارهم وشيفتاتهم والوصول.',
    icon: Briefcase,
  },
  {
    href: '/admin/admins',
    title: 'إدارة المديرين',
    body: 'إدارة حسابات مديري النظام وصلاحياتهم.',
    icon: UserCog,
  },
  {
    href: '/admin/content',
    title: 'إدارة المحتوى',
    body: 'الباقات والأقسام والدروس والفيديوهات.',
    icon: BookOpenText,
  },
  {
    href: '/admin/codes',
    title: 'أكواد الوصول',
    body: 'توليد الأكواد وتتبع استخدامها وتصديرها.',
    icon: KeyRound,
  },
  {
    href: '/admin/sales',
    title: 'الخصومات',
    body: 'الكوبونات وسياسات دمج الخصومات واستهدافها.',
    icon: BadgePercent,
  },
  {
    href: '/admin/public-exams',
    title: 'الامتحانات العامة',
    body: 'إنشاء امتحانات مستقلة، إضافة الأسئلة، نشرها، ومراجعة النتائج.',
    icon: Shield,
  },
  {
    href: '/admin/questions',
    title: 'بنك الأسئلة',
    body: 'الأسئلة والاختيارات والنقاط والتصنيفات.',
    icon: Shield,
  },
  {
    href: '/admin/overrides',
    title: 'التعديلات اليدوية',
    body: 'فتح الدروس وتصفير المشاهدات للحالات الخاصة.',
    icon: Wrench,
  },
  {
    href: '/admin/finance',
    title: 'المالية والحسابات',
    body: 'إدارة رواتب الموظفين والزيادات والخصومات، ومراجعة أرباح المعلمين وتسوية سحوباتهم.',
    icon: Coins,
  },
  {
    href: '/admin/platform-finance',
    title: 'الأرصدة والمحافظ',
    body: 'الفلوس الموجودة، وأرصدة الطلاب، والمبالغ الباقية للمدرسين والموردين.',
    icon: Wallet,
  },
  {
    href: '/admin/platform-finance/refunds',
    title: 'استردادات الطلاب',
    body: 'تسجيل المبلغ المسترد ومراجعة من نفذه وسببه.',
    icon: Coins,
    adminOnly: true,
  },
  {
    href: '/admin/wallets',
    title: 'محافظ الشحن',
    body: 'إدارة المحافظ الرقمية وتطبيقات الاستماع وحدود المطابقة الآلية.',
    icon: Wallet,
  },
  {
    href: '/admin/recharge-verification',
    title: 'مطابقة الشحن',
    body: 'مراجعة طلبات الشحن ومطابقتها برسائل التحويل غير المطابقة تلقائياً.',
    icon: Shield,
  },
  { href: '/admin/whatsapp', title: 'واتساب', body: 'متابعة محادثات الأرقام المرتبطة في تابات مشتركة للأدمن.', icon: MessageSquareText, adminOnly: true },
  {
    href: '/admin/live-support',
    title: 'الدعم المباشر',
    body: 'إدارة خدمة الدعم المباشر والمحادثات الجارية مع الطلاب.',
    icon: Headphones,
  },
  {
    href: '/admin/live-support/ai',
    title: 'مساعد الدعم الذكي',
    body: 'تخصيص سياسة وتدريب وإشراف وكيل الدعم الذكي (AI).',
    icon: Sparkles,
  },
  {
    href: '/admin/settings',
    title: 'الإعدادات',
    body: 'إعدادات المنصة والصلاحيات وتجارب رسائل WhatsApp الرسمية.',
    icon: Settings,
  },
  {
    href: '/admin/popup',
    title: 'Popup المنصة',
    body: 'إنشاء رسالة تظهر لزوار اللاندنج وللطلاب عند فتح المنصة.',
    icon: MessageSquarePlus,
  },
];

export const adminRootStats = {
  structure: Layers3,
  ready: Sparkles,
  route: ArrowLeft,
};
