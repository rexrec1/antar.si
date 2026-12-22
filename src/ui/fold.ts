import { lower } from '@/i18n'

/** For searching: lower case without accents, so "lamba" finds "Lâmba" and "cafe" finds "Café"; the dotless i matches i */
export const fold = (text: string) =>
  lower(text)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\u0131/g, 'i')
