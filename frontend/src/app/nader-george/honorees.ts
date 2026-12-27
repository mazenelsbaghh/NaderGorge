type Student = {
  image: string;
  name: string;
  area?: string;
  rank: string;
  year: string;
  original?: string;
};

// Names follow the supplied cover. The 2024 ministry album (pp. 23–24)
// and the teacher's post t.me/theroqdsenior2/1957 both place Nada in 2024.
export const students: Student[] = [
  {
    image: 'malak.jpg',
    name: 'ملك علي السيد',
    area: 'الجيزة',
    year: '٢٠٢٤',
    rank: 'الأولى على الجمهورية مكرر',
  },
  {
    image: 'nada.jpg',
    name: 'ندى أحمد حسن',
    area: 'الإسكندرية',
    year: '٢٠٢٤',
    rank: 'الأولى على الجمهورية مكرر',
  },
  {
    image: 'eyad.jpg',
    name: 'إياد عادل زكي',
    area: 'الإسكندرية',
    year: '٢٠٢٤',
    rank: 'الرابع على الجمهورية',
  },
  {
    image: 'mennaG.jpg',
    name: 'منة الله غريب',
    area: 'السويس',
    year: '٢٠٢٤',
    rank: 'السادسة على الجمهورية مكرر',
  },
  {
    image: 'raghda.jpg',
    name: 'رغدة سمير إبراهيم',
    area: 'القاهرة',
    year: '٢٠٢٤',
    rank: 'العاشرة على الجمهورية مكرر',
  },
  {
    image: 'fayza.jpg',
    name: 'فايزة علي محمد',
    area: 'الجيزة',
    year: '٢٠٢٣',
    rank: 'الأولى على الجمهورية',
  },
  {
    image: 'farah.jpg',
    name: 'فرح محمد قدري',
    area: 'الإسكندرية',
    year: '٢٠٢٣',
    rank: 'الثالثة على الجمهورية مكرر',
  },
  {
    image: 'ezz.jpg',
    name: 'عز الدين أحمد',
    area: 'القاهرة',
    year: '٢٠٢٣',
    rank: 'الخامس على الجمهورية',
  },
  {
    image: 'nadaO.jpg',
    name: 'ندى عمر السيد',
    area: 'الجيزة',
    year: '٢٠٢٣',
    rank: 'الثامنة على الجمهورية',
  },
  {
    image: 'moaz.jpg',
    name: 'معاذ عبد الرحيم',
    area: 'الجيزة',
    year: '٢٠٢٣',
    rank: 'التاسع على الجمهورية',
  },
  {
    image: 'zeinab.webp',
    name: 'زينب أكرم حسن',
    area: 'الفيوم',
    year: '٢٠٢٢',
    rank: 'الأولى على الجمهورية',
  },
  {
    image: 'tasneem.webp',
    name: 'تسنيم محمد',
    area: 'الإسكندرية',
    year: '٢٠٢١',
    rank: 'السادسة على الجمهورية مكرر',
  },
  {
    image: 'hadeer-restored.webp',
    original: 'hadeer.webp',
    name: 'هدير رضا',
    year: '٢٠٢١',
    rank: 'من أوائل الجمهورية',
  },
  {
    image: 'menna-restored.webp',
    original: 'menna.webp',
    name: 'منة جاد',
    year: '٢٠٢٠',
    rank: 'من أوائل الجمهورية',
  },
];
