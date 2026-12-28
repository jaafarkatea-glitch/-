/*
  إعدادات دَوّرلي العامة.
  ملاحظة أمان: لا تضع هنا إلا رابط Supabase ومفتاح anon العام.
  لا تضع أبداً مفتاح service_role ولا كلمات مرور.
  إذا تركت الحقلين فارغين يعمل التطبيق في الوضع التجريبي المحلي.
*/
window.DAWWERLI_CONFIG = {
  APP_NAME: 'دَوّرلي',
  SLOGAN: 'اطلب اللي تحتاجه، وخلي العروض تجيك',

  SUPABASE_URL: 'https://iyukrbsdogctostrmhhs.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_nA6knYPd6oo_V8C5kHhWDw_RxWJOSeK',

  CATEGORIES: [
    'هواتف وإلكترونيات',
    'قطع غيار سيارات',
    'مواد بناء',
    'أثاث وأجهزة مستعملة',
    'خدمات وفنيون',
    'منتجات نادرة',
    'أخرى'
  ],

  COUNTRIES: [
    { code: 'EG', name: 'مصر', currency: 'ج.م', cities: ['القاهرة', 'الجيزة', 'الإسكندرية'] },
    { code: 'SA', name: 'السعودية', currency: 'ر.س', cities: ['الرياض', 'جدة', 'الدمام'] },
    { code: 'AE', name: 'الإمارات', currency: 'د.إ', cities: ['دبي', 'أبوظبي', 'الشارقة'] },
    { code: 'JO', name: 'الأردن', currency: 'د.أ', cities: ['عمّان', 'إربد', 'الزرقاء'] },
    { code: 'MA', name: 'المغرب', currency: 'د.م', cities: ['الدار البيضاء', 'الرباط', 'مراكش'] },
    { code: 'IQ', name: 'العراق', currency: 'د.ع', cities: ['بغداد', 'البصرة', 'أربيل'] }
  ]
};
