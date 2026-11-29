import type { Locale } from '@ehson/shared';

const labels = {
  language: ['Tilni tanlang', 'Тилни танланг', 'Выберите язык'],
  saved: ['Til tanlandi', 'Тил танланди', 'Язык выбран'],
  urgent: ['Shoshilinch ehsonlar', 'Шошилинч эҳсонлар', 'Срочные сборы'],
  empty: [
    'Hozir shoshilinch e’lonlar yo‘q.',
    'Ҳозир шошилинч эълонлар йўқ.',
    'Сейчас срочных сборов нет.',
  ],
  offline: [
    'Xizmat vaqtincha ishlamayapti.',
    'Хизмат вақтинча ишламаяпти.',
    'Сервис временно недоступен.',
  ],
  city: [
    'Shaharni aniq yozing. Masalan, /namoz Samarqand.',
    'Шаҳарни аниқ ёзинг. Масалан, /namoz Самарқанд.',
    'Укажите город. Например, /namoz Самарканд.',
  ],
  fajr: ['Bomdod', 'Бомдод', 'Фаджр'],
  sunrise: ['Quyosh chiqishi', 'Қуёш чиқиши', 'Восход'],
  dhuhr: ['Peshin', 'Пешин', 'Зухр'],
  asr: ['Asr', 'Аср', 'Аср'],
  maghrib: ['Shom', 'Шом', 'Магриб'],
  isha: ['Xufton', 'Хуфтон', 'Иша'],
  official: ['Rasmiy taqvim', 'Расмий тақвим', 'Официальное расписание'],
  estimate: ['Hisoblangan vaqt', 'Ҳисобланган вақт', 'Расчётное время'],
  zakat: ['Zakot hisoblagichi', 'Закот ҳисоблагичи', 'Калькулятор закята'],
  khatm: ['Jamoaviy xatm', 'Жамоавий хатм', 'Совместный хатм'],
  privateChat: [
    'Mini App’ni bot bilan shaxsiy chatda oching.',
    'Mini App’ни бот билан шахсий чатда очинг.',
    'Откройте мини-приложение в личном чате с ботом.',
  ],
  share: ['Raqamni ulashish', 'Рақамни улашиш', 'Поделиться номером'],
  shareOwn: [
    'Hisobni bog‘lash uchun o‘z raqamingizni ulashing.',
    'Ҳисобни боғлаш учун ўз рақамингизни улашинг.',
    'Для привязки поделитесь своим номером телефона.',
  ],
  linked: [
    'Hisob bog‘landi. Mini App’ni qayta oching.',
    'Ҳисоб боғланди. Mini App’ни қайта очинг.',
    'Аккаунт привязан. Откройте мини-приложение снова.',
  ],
  unlinked: [
    'Raqamingiz uchun ehson.uz hisobi topilmadi.',
    'Рақамингиз учун ehson.uz ҳисоби топилмади.',
    'Для этого номера не найден аккаунт ehson.uz.',
  ],
  help: [
    '/ehson — shoshilinch e’lonlar\n/namoz <shahar> — bugungi namoz vaqtlari\n/zakot — hisoblagich\n/xatm — jamoaviy xatm\n/start — til',
    '/ehson — шошилинч эълонлар\n/namoz <шаҳар> — бугунги намоз вақтлари\n/zakot — ҳисоблагич\n/xatm — жамоавий хатм\n/start — тил',
    '/ehson — срочные сборы\n/namoz <город> — расписание на сегодня\n/zakot — калькулятор\n/xatm — совместный хатм\n/start — язык',
  ],
} as const;

export function copy(locale: Locale, key: keyof typeof labels) {
  return labels[key][locale === 'ru' ? 2 : locale === 'uz-Cyrl' ? 1 : 0];
}
