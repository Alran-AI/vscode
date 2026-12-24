import { translator } from '../shared/i18n';

/** The host writes the editor's display language into the document. */
export const t = translator(typeof document === 'undefined' ? 'en' : document.documentElement.lang);
