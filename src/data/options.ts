export interface CountryOption {
  iso: string;
  flag: string;
  nameEn: string;
  nameAr: string;
  nationalityEn: string;
  nationalityAr: string;
  dialCode: string;
}

/**
 * Curated countries & nationalities ordered for Oman car rental operations (Oman first, GCC next, then common visitor & resident origins).
 */
export const COUNTRIES: CountryOption[] = [
  { iso: 'OM', flag: '🇴🇲', nameEn: 'Oman', nameAr: 'سلطنة عمان', nationalityEn: 'Omani', nationalityAr: 'عماني', dialCode: '+968' },
  { iso: 'AE', flag: '🇦🇪', nameEn: 'United Arab Emirates', nameAr: 'الإمارات', nationalityEn: 'Emirati', nationalityAr: 'إماراتي', dialCode: '+971' },
  { iso: 'SA', flag: '🇸🇦', nameEn: 'Saudi Arabia', nameAr: 'السعودية', nationalityEn: 'Saudi', nationalityAr: 'سعودي', dialCode: '+966' },
  { iso: 'QA', flag: '🇶🇦', nameEn: 'Qatar', nameAr: 'قطر', nationalityEn: 'Qatari', nationalityAr: 'قطري', dialCode: '+974' },
  { iso: 'KW', flag: '🇰🇼', nameEn: 'Kuwait', nameAr: 'الكويت', nationalityEn: 'Kuwaiti', nationalityAr: 'كويتي', dialCode: '+965' },
  { iso: 'BH', flag: '🇧🇭', nameEn: 'Bahrain', nameAr: 'البحرين', nationalityEn: 'Bahraini', nationalityAr: 'بحريني', dialCode: '+973' },
  { iso: 'YE', flag: '🇾🇪', nameEn: 'Yemen', nameAr: 'اليمن', nationalityEn: 'Yemeni', nationalityAr: 'يمني', dialCode: '+967' },
  { iso: 'JO', flag: '🇯🇴', nameEn: 'Jordan', nameAr: 'الأردن', nationalityEn: 'Jordanian', nationalityAr: 'أردني', dialCode: '+962' },
  { iso: 'EG', flag: '🇪🇬', nameEn: 'Egypt', nameAr: 'مصر', nationalityEn: 'Egyptian', nationalityAr: 'مصري', dialCode: '+20' },
  { iso: 'LB', flag: '🇱🇧', nameEn: 'Lebanon', nameAr: 'لبنان', nationalityEn: 'Lebanese', nationalityAr: 'لبناني', dialCode: '+961' },
  { iso: 'SY', flag: '🇸🇾', nameEn: 'Syria', nameAr: 'سوريا', nationalityEn: 'Syrian', nationalityAr: 'سوري', dialCode: '+963' },
  { iso: 'IQ', flag: '🇮🇶', nameEn: 'Iraq', nameAr: 'العراق', nationalityEn: 'Iraqi', nationalityAr: 'عراقي', dialCode: '+964' },
  { iso: 'PS', flag: '🇵🇸', nameEn: 'Palestine', nameAr: 'فلسطين', nationalityEn: 'Palestinian', nationalityAr: 'فلسطيني', dialCode: '+970' },
  { iso: 'SD', flag: '🇸🇩', nameEn: 'Sudan', nameAr: 'السودان', nationalityEn: 'Sudanese', nationalityAr: 'سوداني', dialCode: '+249' },
  { iso: 'MA', flag: '🇲🇦', nameEn: 'Morocco', nameAr: 'المغرب', nationalityEn: 'Moroccan', nationalityAr: 'مغربي', dialCode: '+212' },
  { iso: 'TN', flag: '🇹🇳', nameEn: 'Tunisia', nameAr: 'تونس', nationalityEn: 'Tunisian', nationalityAr: 'تونسي', dialCode: '+216' },
  { iso: 'DZ', flag: '🇩🇿', nameEn: 'Algeria', nameAr: 'الجزائر', nationalityEn: 'Algerian', nationalityAr: 'جزائري', dialCode: '+213' },
  { iso: 'IN', flag: '🇮🇳', nameEn: 'India', nameAr: 'الهند', nationalityEn: 'Indian', nationalityAr: 'هندي', dialCode: '+91' },
  { iso: 'PK', flag: '🇵🇰', nameEn: 'Pakistan', nameAr: 'باكستان', nationalityEn: 'Pakistani', nationalityAr: 'باكستاني', dialCode: '+92' },
  { iso: 'BD', flag: '🇧🇩', nameEn: 'Bangladesh', nameAr: 'بنغلاديش', nationalityEn: 'Bangladeshi', nationalityAr: 'بنغلاديشي', dialCode: '+880' },
  { iso: 'LK', flag: '🇱🇰', nameEn: 'Sri Lanka', nameAr: 'سريلانكا', nationalityEn: 'Sri Lankan', nationalityAr: 'سريلانكي', dialCode: '+94' },
  { iso: 'NP', flag: '🇳🇵', nameEn: 'Nepal', nameAr: 'نيبال', nationalityEn: 'Nepali', nationalityAr: 'نيبالي', dialCode: '+977' },
  { iso: 'PH', flag: '🇵🇭', nameEn: 'Philippines', nameAr: 'الفلبين', nationalityEn: 'Filipino', nationalityAr: 'فلبيني', dialCode: '+63' },
  { iso: 'ID', flag: '🇮🇩', nameEn: 'Indonesia', nameAr: 'إندونيسيا', nationalityEn: 'Indonesian', nationalityAr: 'إندونيسي', dialCode: '+62' },
  { iso: 'MY', flag: '🇲🇾', nameEn: 'Malaysia', nameAr: 'ماليزيا', nationalityEn: 'Malaysian', nationalityAr: 'ماليزي', dialCode: '+60' },
  { iso: 'IR', flag: '🇮🇷', nameEn: 'Iran', nameAr: 'إيران', nationalityEn: 'Iranian', nationalityAr: 'إيراني', dialCode: '+98' },
  { iso: 'TR', flag: '🇹🇷', nameEn: 'Turkey', nameAr: 'تركيا', nationalityEn: 'Turkish', nationalityAr: 'تركي', dialCode: '+90' },
  { iso: 'GB', flag: '🇬🇧', nameEn: 'United Kingdom', nameAr: 'المملكة المتحدة', nationalityEn: 'British', nationalityAr: 'بريطاني', dialCode: '+44' },
  { iso: 'US', flag: '🇺🇸', nameEn: 'United States', nameAr: 'الولايات المتحدة', nationalityEn: 'American', nationalityAr: 'أمريكي', dialCode: '+1' },
  { iso: 'CA', flag: '🇨🇦', nameEn: 'Canada', nameAr: 'كندا', nationalityEn: 'Canadian', nationalityAr: 'كندي', dialCode: '+1' },
  { iso: 'DE', flag: '🇩🇪', nameEn: 'Germany', nameAr: 'ألمانيا', nationalityEn: 'German', nationalityAr: 'ألماني', dialCode: '+49' },
  { iso: 'FR', flag: '🇫🇷', nameEn: 'France', nameAr: 'فرنسا', nationalityEn: 'French', nationalityAr: 'فرنسي', dialCode: '+33' },
  { iso: 'IT', flag: '🇮🇹', nameEn: 'Italy', nameAr: 'إيطاليا', nationalityEn: 'Italian', nationalityAr: 'إيطالي', dialCode: '+39' },
  { iso: 'ES', flag: '🇪🇸', nameEn: 'Spain', nameAr: 'إسبانيا', nationalityEn: 'Spanish', nationalityAr: 'إسباني', dialCode: '+34' },
  { iso: 'NL', flag: '🇳🇱', nameEn: 'Netherlands', nameAr: 'هولندا', nationalityEn: 'Dutch', nationalityAr: 'هولندي', dialCode: '+31' },
  { iso: 'CH', flag: '🇨🇭', nameEn: 'Switzerland', nameAr: 'سويسرا', nationalityEn: 'Swiss', nationalityAr: 'سويسري', dialCode: '+41' },
  { iso: 'SE', flag: '🇸🇪', nameEn: 'Sweden', nameAr: 'السويد', nationalityEn: 'Swedish', nationalityAr: 'سويدي', dialCode: '+46' },
  { iso: 'RU', flag: '🇷🇺', nameEn: 'Russia', nameAr: 'روسيا', nationalityEn: 'Russian', nationalityAr: 'روسي', dialCode: '+7' },
  { iso: 'AU', flag: '🇦🇺', nameEn: 'Australia', nameAr: 'أستراليا', nationalityEn: 'Australian', nationalityAr: 'أسترالي', dialCode: '+61' },
  { iso: 'CN', flag: '🇨🇳', nameEn: 'China', nameAr: 'الصين', nationalityEn: 'Chinese', nationalityAr: 'صيني', dialCode: '+86' },
  { iso: 'JP', flag: '🇯🇵', nameEn: 'Japan', nameAr: 'اليابان', nationalityEn: 'Japanese', nationalityAr: 'ياباني', dialCode: '+81' },
  { iso: 'KR', flag: '🇰🇷', nameEn: 'South Korea', nameAr: 'كوريا الجنوبية', nationalityEn: 'Korean', nationalityAr: 'كوري', dialCode: '+82' },
  { iso: 'ZA', flag: '🇿🇦', nameEn: 'South Africa', nameAr: 'جنوب أفريقيا', nationalityEn: 'South African', nationalityAr: 'جنوب أفريقي', dialCode: '+27' },
  { iso: 'KE', flag: '🇰🇪', nameEn: 'Kenya', nameAr: 'كينيا', nationalityEn: 'Kenyan', nationalityAr: 'كيني', dialCode: '+254' },
  { iso: 'NG', flag: '🇳🇬', nameEn: 'Nigeria', nameAr: 'نيجيريا', nationalityEn: 'Nigerian', nationalityAr: 'نيجيري', dialCode: '+234' },
  { iso: 'BR', flag: '🇧🇷', nameEn: 'Brazil', nameAr: 'البرازيل', nationalityEn: 'Brazilian', nationalityAr: 'برازيلي', dialCode: '+55' },
];

export interface SimpleOption {
  value: string;
  labelEn: string;
  labelAr: string;
  swatch?: string;
}

export const OMAN_LOCATIONS: SimpleOption[] = [
  { value: 'Muscat', labelEn: 'Muscat', labelAr: 'مسقط' },
  { value: 'Seeb', labelEn: 'Seeb', labelAr: 'السيب' },
  { value: 'Al Khoud', labelEn: 'Al Khoud', labelAr: 'الخوض' },
  { value: 'Mawaleh', labelEn: 'Mawaleh', labelAr: 'الموالح' },
  { value: 'Al Hail', labelEn: 'Al Hail', labelAr: 'الحيل' },
  { value: 'Al Mouj', labelEn: 'Al Mouj Muscat', labelAr: 'الموج مسقط' },
  { value: 'Bousher', labelEn: 'Bousher', labelAr: 'بوشر' },
  { value: 'Al Ghubrah', labelEn: 'Al Ghubrah', labelAr: 'الغبرة' },
  { value: 'Al Khuwair', labelEn: 'Al Khuwair', labelAr: 'الخوير' },
  { value: 'Qurum', labelEn: 'Qurum', labelAr: 'القرم' },
  { value: 'Ruwi', labelEn: 'Ruwi', labelAr: 'روي' },
  { value: 'Muttrah', labelEn: 'Muttrah', labelAr: 'مطرح' },
  { value: 'Al Amerat', labelEn: 'Al Amerat', labelAr: 'العامرات' },
  { value: 'Barka', labelEn: 'Barka', labelAr: 'بركاء' },
  { value: 'Sohar', labelEn: 'Sohar', labelAr: 'صحار' },
  { value: 'Salalah', labelEn: 'Salalah', labelAr: 'صلالة' },
  { value: 'Nizwa', labelEn: 'Nizwa', labelAr: 'نزوى' },
  { value: 'Sur', labelEn: 'Sur', labelAr: 'صور' },
  { value: 'Ibri', labelEn: 'Ibri', labelAr: 'عبري' },
  { value: 'Rustaq', labelEn: 'Rustaq', labelAr: 'الرستاق' },
  { value: 'Al Buraimi', labelEn: 'Al Buraimi', labelAr: 'البريمي' },
  { value: 'Khasab', labelEn: 'Khasab', labelAr: 'خصب' },
  { value: 'Duqm', labelEn: 'Duqm', labelAr: 'الدقم' },
  { value: 'Muscat Airport', labelEn: 'Muscat Int. Airport', labelAr: 'مطار مسقط الدولي' },
];

export const VEHICLE_COLOURS: SimpleOption[] = [
  { value: 'White', labelEn: 'White', labelAr: 'أبيض', swatch: '#FFFFFF' },
  { value: 'Pearl White', labelEn: 'Pearl White', labelAr: 'أبيض لؤلؤي', swatch: '#F5F5F0' },
  { value: 'Black', labelEn: 'Black', labelAr: 'أسود', swatch: '#141414' },
  { value: 'Silver', labelEn: 'Silver', labelAr: 'فضي', swatch: '#CBD5E1' },
  { value: 'Grey', labelEn: 'Grey', labelAr: 'رمادي', swatch: '#64748B' },
  { value: 'Dark Blue', labelEn: 'Dark Blue', labelAr: 'أزرق داكن', swatch: '#1E3A5F' },
  { value: 'Blue', labelEn: 'Blue', labelAr: 'أزرق', swatch: '#2563EB' },
  { value: 'Red', labelEn: 'Red', labelAr: 'أحمر', swatch: '#DC2626' },
  { value: 'Maroon', labelEn: 'Maroon', labelAr: 'عنابي', swatch: '#7F1D1D' },
  { value: 'Gold', labelEn: 'Gold', labelAr: 'ذهبي', swatch: '#C9A253' },
  { value: 'Beige', labelEn: 'Beige', labelAr: 'بيج', swatch: '#D6C7B2' },
  { value: 'Brown', labelEn: 'Brown', labelAr: 'بني', swatch: '#78350F' },
  { value: 'Green', labelEn: 'Green', labelAr: 'أخضر', swatch: '#166534' },
];

export const FUEL_LEVELS: Array<{ value: string; labelEn: string; labelAr: string; pct: number }> = [
  { value: 'E', labelEn: 'Empty', labelAr: 'فارغ', pct: 0 },
  { value: '1/4', labelEn: '1/4', labelAr: 'ربع', pct: 25 },
  { value: '1/2', labelEn: '1/2', labelAr: 'نصف', pct: 50 },
  { value: '3/4', labelEn: '3/4', labelAr: 'ثلاثة أرباع', pct: 75 },
  { value: 'F', labelEn: 'Full', labelAr: 'ممتلئ', pct: 100 },
];

export const PAYMENT_METHODS: SimpleOption[] = [
  { value: 'cash', labelEn: 'Cash', labelAr: 'نقداً' },
  { value: 'card', labelEn: 'Card / POS', labelAr: 'بطاقة بنكية' },
  { value: 'bank_transfer', labelEn: 'Bank Transfer / Thawani', labelAr: 'تحويل بنكي' },
  { value: 'pending', labelEn: 'Pay on Return', labelAr: 'الدفع عند الإرجاع' },
];

export const TIME_HOURS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
export const TIME_MINUTES = ['00', '15', '30', '45'];

export const OMAN_PLATE_CODES = ['A', 'B', 'D', 'H', 'M', 'R', 'S', 'W', 'Y', 'AA', 'BB', 'DD', 'HH', 'RR', 'SS', 'YY'];
