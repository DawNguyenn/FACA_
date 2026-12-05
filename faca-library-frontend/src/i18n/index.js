import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import vi from './vi';
import en from './en';
import ko from './ko';

export const LANGUAGES = [
    { code: 'vi', flag: '🇻🇳', label: 'Tiếng Việt' },
    { code: 'en', flag: '🇬🇧', label: 'English' },
    { code: 'ko', flag: '🇰🇷', label: '한국어' },
];

i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
        resources: {
            vi: vi,
            en: en,
            ko: ko,
        },
        fallbackLng: 'vi',
        supportedLngs: ['vi', 'en', 'ko'],
        detection: {
            order: ['localStorage'],
            lookupLocalStorage: 'app_language',
            caches: ['localStorage'],
        },
        interpolation: { escapeValue: false },
        returnNull: false,
        returnEmptyString: false,
        parseMissingKeyHandler: (key) => key,
    });

export default i18n;
