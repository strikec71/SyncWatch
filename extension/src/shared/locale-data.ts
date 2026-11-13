import en from './locales/en.json';
import ru from './locales/ru.json';
import es from './locales/es.json';
import ptBR from './locales/pt-BR.json';
import de from './locales/de.json';
import fr from './locales/fr.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import tr from './locales/tr.json';
import pl from './locales/pl.json';
import uk from './locales/uk.json';
import it from './locales/it.json';
import id from './locales/id.json';
import vi from './locales/vi.json';
import th from './locales/th.json';
import hi from './locales/hi.json';
import ar from './locales/ar.json';
import zhCN from './locales/zh-CN.json';
import zhTW from './locales/zh-TW.json';
import type { Language } from './languages';
export type TranslationKey = keyof typeof en;
export type Dictionary = Record<TranslationKey, string>;
export const DICTIONARIES: Record<Language, Dictionary> = {
  en, ru, es, 'pt-BR': ptBR, de, fr, ja, ko, tr, pl, uk, it, id, vi, th, hi, ar, 'zh-CN': zhCN, 'zh-TW': zhTW,
};
