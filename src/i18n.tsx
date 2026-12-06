import { type ReactNode, Fragment, createContext, useContext } from 'react';

export type Lang = 'ru' | 'en';

const ru = {
  'app.title': 'Поиск NFT',
  'app.paste': 'Вставить коллекцию',
  'app.settings': 'Настройки',
  'app.pasteShort': 'Вставить',
  'app.filters': 'Фильтры',
  'app.close': 'Закрыть',
  'app.hideNote': 'Скрыть подсказку',
  'tabs.gifts': 'Подарки',
  'tabs.sales': 'Продажи',
  'found.gifts': ['Найден {n} подарок', 'Найдено {n} подарка', 'Найдено {n} подарков'],
  'found.sales': ['Найден {n} лот', 'Найдено {n} лота', 'Найдено {n} лотов'],
  'found.many': 'Найдено {n}+',
  'found.searching': 'Ищем…',
  'found.none': 'Ничего не найдено',
  'found.recent': 'Только что улучшены',
  'found.lookup': ['{n} подарок из ссылок', '{n} подарка из ссылок', '{n} подарков из ссылок'],
  'sort.number': 'По номеру',
  'sort.name': 'По названию',
  'sort.price': 'По цене',
  'sort.score': 'По оценке',
  'sort.date': 'По дате',
  'sort.asc': 'По возрастанию',
  'sort.desc': 'По убыванию',
  'sort.save': 'Сохранить выбор',
  'sort.saveHint': 'Запомнить на этом устройстве',
  'sort.scoreHint': 'Редкость: модель × фон × узор',
  'view.grid': 'Плитка',
  'view.list': 'Список',
  'preview.emptyTitle': 'Задайте фильтры ниже',
  'preview.emptyText': 'Выберите подарок, модель, фон или узор, и превью появится здесь.',
  'preview.thanks': 'Спасибо {link} за {api}',
  'filters.gift': 'Подарок',
  'filters.model': 'Модель',
  'filters.backdrop': 'Фон',
  'filters.symbol': 'Узор',
  'filters.number': 'Номер',
  'filters.allGifts': 'Все подарки',
  'filters.allModels': 'Все модели',
  'filters.allBackdrops': 'Все фоны',
  'filters.allSymbols': 'Все узоры',
  'filters.pickGiftFirst': 'Сначала выберите подарок',
  'filters.numberPlaceholder': '1 или 1-5',
  'filters.more': 'Ещё фильтры',
  'filters.find': 'Найти',
  'filters.reset': 'Сбросить',
  'filters.search': 'Поиск',
  'filters.nothing': 'Ничего не нашлось',
  'filters.issued': 'выпущено {n}',
  'presets.title': 'Подборки',
  'presets.recent': 'Только что улучшены',
  'presets.recentHint': 'Подарки, улучшенные сейчас',
  'presets.listed': 'Только что выставлены',
  'presets.listedHint': 'Новые лоты на продажу, лента обновляется сама',
  'live.on': 'Обновляется в реальном времени',
  'live.newListings': ['{n} новый лот', '{n} новых лота', '{n} новых лотов'],
  'live.newGifts': ['{n} новый подарок', '{n} новых подарка', '{n} новых подарков'],
  'more.title': 'Ещё фильтры',
  'more.cancel': 'Отмена',
  'more.apply': 'Применить',
  'more.forSale': 'Только продающиеся',
  'more.markets': 'Площадки',
  'more.keepOne': 'Оставить одну',
  'more.selectAll': 'Выбрать все',
  'more.noData': 'нет данных',
  'more.marketUnavailable': 'Нет открытых данных этой площадки',
  'more.price': 'Цена',
  'more.currency': 'Валюта',
  'more.from': 'от',
  'more.to': 'до',
  'more.any': 'Любая',
  'more.priceHint': 'Сравниваем в TON по текущему курсу. Диапазон 1–100 TON поймает и цену в {stars} звёзд, и в {usdt} USDT.',
  'more.payWith': 'Чем оплатить',
  'more.crafted': 'Скрафченные',
  'more.burned': 'Сожжённые',
  'more.mono': 'Только монохромы',
  'more.monoMatch': 'Совпадение с фоном',
  'more.comment': 'Только с комментом',
  'more.stale': 'Залежавшиеся',
  'more.staleHint': 'На продаже дольше 30 дней.',
  'more.copies': 'Только копии',
  'more.copiesHint': 'Есть ещё хотя бы один подарок с той же моделью, фоном и узором.',
  'more.unique': 'Только уникальные',
  'more.uniqueHint': 'Никто больше в коллекции не носит эту модель на этом фоне. Узор не в счёт: с ним уникален почти каждый подарок.',
  'more.chain': 'Блокчейн',
  'more.chainYes': 'Сейчас в блокчейне',
  'more.chainNo': 'Не в блокчейне',
  'more.owner': 'Тип владельца',
  'more.ownerAccount': 'Пользователи и каналы',
  'more.ownerHidden': 'Скрытые',
  'more.ownerChain': 'Блокчейн',
  'settings.subtitle': 'Язык и оформление',
  'settings.language': 'Язык',
  'settings.browser': 'Как в браузере',
  'settings.theme': 'Тема',
  'settings.light': 'Светлая',
  'settings.dark': 'Тёмная',
  'settings.animations': 'Анимации',
  'settings.noAnim': 'Отключить анимации',
  'settings.noAnimHint': 'Статичные подарки и модели',
  'settings.saved': 'Изменения сохраняются автоматически',
  'paste.title': 'Вставить коллекцию',
  'paste.hint': 'Ссылки или названия, по одному в строке: t.me/nft/PlushPepe-1, PlushPepe-1, Plush Pepe #1. До 100 штук.',
  'paste.show': 'Показать',
  'nft.owner': 'Владелец',
  'nft.model': 'Модель',
  'nft.backdrop': 'Фон',
  'nft.symbol': 'Узор',
  'nft.issued': 'Выпущено',
  'nft.price': 'Цена',
  'nft.listedAt': 'Выставлен',
  'nft.hidden': 'Скрыт',
  'nft.ownerLater': 'Telegram ограничивает запросы — откройте подарок в Telegram или попробуйте через минуту',
  'nft.ownerStatic': 'Владельца показывает Telegram — нажмите «Открыть в Telegram»',
  'nft.unknown': 'Неизвестно',
  'nft.loading': 'Загружаем…',
  'nft.openTelegram': 'Открыть в Telegram',
  'nft.openMarket': 'Открыть на {market}',
  'nft.crafted': 'Скрафчен',
  'nft.copy': 'Скопировать ссылку',
  'nft.copied': 'Скопировано',
  'nft.missing': 'Такого номера пока нет',
  'time.now': 'сейчас',
  'time.min': '{n} мин. назад',
  'time.hour': '{n} ч. назад',
  'time.day': '{n} дн. назад',
  'list.gift': 'Подарок',
  'list.attrs': 'Модель · Фон · Узор',
  'list.price': 'Цена',
  'more.loading': 'Загружаем ещё…',
  'error.load': 'Не удалось загрузить. Попробуйте ещё раз.',
  'error.retry': 'Повторить',
  'note.indexPartial':
    'Фильтры по модели, фону и узору работают по нашему индексу: в нём {indexed} из {total} подарков ({pct}). Индекс пополняется в фоне. Для полного поиска среди лотов включите «Только продающиеся».',
  'note.ownerSparse': 'Владельца мы знаем только у подарков, которые уже открывали: Telegram отдаёт эти данные медленно.',
  'note.monoHeuristic': 'Монохромность считаем по цвету модели и фона, это приблизительная оценка.',
  'note.marketsUnavailable': 'Telegram, Tonnel, Getgems и MRKT не дают открытых данных — показаны лоты Portals и Fragment.',
  'note.fragmentNoDate': 'Fragment не сообщает время выставления, поэтому в сортировке по дате его лотов нет.',
  'note.fragmentFailed': 'Fragment сейчас не ответил, показаны только лоты Portals.',
  'note.onlyTon': 'Все лоты Portals и Fragment продаются за TON.',
  'note.countsLoading': 'Ещё считаем выпущенные подарки в некоторых коллекциях.',
  'note.recentWarmup': 'Следим за новыми номерами каждую минуту. Свежие улучшения появятся здесь вскоре после запуска сервера.',
  'note.recentStatic': 'Новых номеров пока не видно. Проверяем их при открытии страницы и каждые полчаса.',
  'note.staticAttrs': 'Без сервера нет индекса всех подарков: по модели, фону и узору ищем среди подарков на Portals, включая не выставленные на продажу.',
  'note.staticUnsupported': 'Фильтры «Копии», «Уникальные», «Блокчейн» и «Тип владельца» в этой версии сайта недоступны.',
  'note.fragmentNoAttrs': 'Fragment не сообщает модель, фон и узор в списке лотов, поэтому в поиске по ним его лотов нет.',
  'footer.credits': 'Данные: {changes} — каталог, модели, фоны и узоры; t.me/nft и Fragment — номера и атрибуты; Portals и Fragment — лоты; курс TON — tonapi.io.',
  'footer.thanks': 'Спасибо {link} за API.',
  'footer.disclaimer': 'Неофициальный сайт, не связан с Telegram.',
};

type Dict = { [K in keyof typeof ru]: (typeof ru)[K] extends string[] ? string[] : string };

const en: Dict = {
  'app.title': 'NFT search',
  'app.paste': 'Paste collection',
  'app.settings': 'Settings',
  'app.pasteShort': 'Paste',
  'app.filters': 'Filters',
  'app.close': 'Close',
  'app.hideNote': 'Hide this note',
  'tabs.gifts': 'Gifts',
  'tabs.sales': 'Sales',
  'found.gifts': ['{n} gift found', '{n} gifts found', '{n} gifts found'],
  'found.sales': ['{n} listing found', '{n} listings found', '{n} listings found'],
  'found.many': '{n}+ found',
  'found.searching': 'Searching…',
  'found.none': 'Nothing found',
  'found.recent': 'Just upgraded',
  'found.lookup': ['{n} gift from links', '{n} gifts from links', '{n} gifts from links'],
  'sort.number': 'By number',
  'sort.name': 'By name',
  'sort.price': 'By price',
  'sort.score': 'By rarity',
  'sort.date': 'By date',
  'sort.asc': 'Ascending',
  'sort.desc': 'Descending',
  'sort.save': 'Remember choice',
  'sort.saveHint': 'Keep it on this device',
  'sort.scoreHint': 'Rarity: model × backdrop × pattern',
  'view.grid': 'Grid',
  'view.list': 'List',
  'preview.emptyTitle': 'Set the filters below',
  'preview.emptyText': 'Pick a gift, model, backdrop or pattern and the preview appears here.',
  'preview.thanks': 'Thanks to {link} for the {api}',
  'filters.gift': 'Gift',
  'filters.model': 'Model',
  'filters.backdrop': 'Backdrop',
  'filters.symbol': 'Pattern',
  'filters.number': 'Number',
  'filters.allGifts': 'All gifts',
  'filters.allModels': 'All models',
  'filters.allBackdrops': 'All backdrops',
  'filters.allSymbols': 'All patterns',
  'filters.pickGiftFirst': 'Pick a gift first',
  'filters.numberPlaceholder': '1 or 1-5',
  'filters.more': 'More filters',
  'filters.find': 'Search',
  'filters.reset': 'Reset',
  'filters.search': 'Search',
  'filters.nothing': 'Nothing matches',
  'filters.issued': '{n} issued',
  'presets.title': 'Collections',
  'presets.recent': 'Just upgraded',
  'presets.recentHint': 'Gifts upgraded right now',
  'presets.listed': 'Just listed',
  'presets.listedHint': 'New listings for sale, updates by itself',
  'live.on': 'Updates in real time',
  'live.newListings': ['{n} new listing', '{n} new listings', '{n} new listings'],
  'live.newGifts': ['{n} new gift', '{n} new gifts', '{n} new gifts'],
  'more.title': 'More filters',
  'more.cancel': 'Cancel',
  'more.apply': 'Apply',
  'more.forSale': 'For sale only',
  'more.markets': 'Marketplaces',
  'more.keepOne': 'Keep one',
  'more.selectAll': 'Select all',
  'more.noData': 'no data',
  'more.marketUnavailable': 'This marketplace has no open data',
  'more.price': 'Price',
  'more.currency': 'Currency',
  'more.from': 'from',
  'more.to': 'to',
  'more.any': 'Any',
  'more.priceHint': 'Compared in TON at the current rate. 1–100 TON also catches {stars} Stars and {usdt} USDT.',
  'more.payWith': 'Pay with',
  'more.crafted': 'Crafted',
  'more.burned': 'Burned',
  'more.mono': 'Monochrome only',
  'more.monoMatch': 'Match with backdrop',
  'more.comment': 'With comment only',
  'more.stale': 'Stale listings',
  'more.staleHint': 'Listed for more than 30 days.',
  'more.copies': 'Copies only',
  'more.copiesHint': 'At least one other gift has the same model, backdrop and pattern.',
  'more.unique': 'Unique only',
  'more.uniqueHint': 'No other gift in the collection has this model on this backdrop. Patterns are ignored: with them almost every gift is unique.',
  'more.chain': 'Blockchain',
  'more.chainYes': 'On the blockchain now',
  'more.chainNo': 'Not on the blockchain',
  'more.owner': 'Owner type',
  'more.ownerAccount': 'Users and channels',
  'more.ownerHidden': 'Hidden',
  'more.ownerChain': 'Blockchain',
  'settings.subtitle': 'Language and appearance',
  'settings.language': 'Language',
  'settings.browser': 'Same as browser',
  'settings.theme': 'Theme',
  'settings.light': 'Light',
  'settings.dark': 'Dark',
  'settings.animations': 'Animations',
  'settings.noAnim': 'Turn off animations',
  'settings.noAnimHint': 'Static gifts and models',
  'settings.saved': 'Changes are saved automatically',
  'paste.title': 'Paste collection',
  'paste.hint': 'Links or names, one per line: t.me/nft/PlushPepe-1, PlushPepe-1, Plush Pepe #1. Up to 100.',
  'paste.show': 'Show',
  'nft.owner': 'Owner',
  'nft.model': 'Model',
  'nft.backdrop': 'Backdrop',
  'nft.symbol': 'Pattern',
  'nft.issued': 'Issued',
  'nft.price': 'Price',
  'nft.listedAt': 'Listed',
  'nft.hidden': 'Hidden',
  'nft.ownerLater': 'Telegram limits requests — open the gift in Telegram or try again in a minute',
  'nft.ownerStatic': 'Telegram shows the owner — tap “Open in Telegram”',
  'nft.unknown': 'Unknown',
  'nft.loading': 'Loading…',
  'nft.openTelegram': 'Open in Telegram',
  'nft.openMarket': 'Open on {market}',
  'nft.crafted': 'Crafted',
  'nft.copy': 'Copy link',
  'nft.copied': 'Copied',
  'nft.missing': 'This number does not exist yet',
  'time.now': 'now',
  'time.min': '{n} min ago',
  'time.hour': '{n} h ago',
  'time.day': '{n} d ago',
  'list.gift': 'Gift',
  'list.attrs': 'Model · Backdrop · Pattern',
  'list.price': 'Price',
  'more.loading': 'Loading more…',
  'error.load': 'Could not load. Please try again.',
  'error.retry': 'Retry',
  'note.indexPartial':
    'Model, backdrop and pattern filters run over our index: it has {indexed} of {total} gifts ({pct}) and grows in the background. Turn on “For sale only” for a full search of listings.',
  'note.ownerSparse': 'We know the owner only for gifts that were opened before: Telegram serves this data slowly.',
  'note.monoHeuristic': 'Monochrome is estimated from model and backdrop colours.',
  'note.marketsUnavailable': 'Telegram, Tonnel, Getgems and MRKT have no open data — showing Portals and Fragment listings.',
  'note.fragmentNoDate': 'Fragment does not publish listing times, so its listings are left out of the date sort.',
  'note.fragmentFailed': 'Fragment did not respond; showing Portals listings only.',
  'note.onlyTon': 'All Portals and Fragment listings are priced in TON.',
  'note.countsLoading': 'Still counting issued gifts in some collections.',
  'note.recentWarmup': 'New numbers are checked every minute. Fresh upgrades show up here shortly after the server starts.',
  'note.recentStatic': 'No new numbers yet. They are checked when the page opens and every half hour.',
  'note.staticAttrs': 'Without a server there is no index of every gift: model, backdrop and pattern are searched among gifts on Portals, including unlisted ones.',
  'note.staticUnsupported': 'The Copies, Unique, Blockchain and Owner type filters are not available in this version of the site.',
  'note.fragmentNoAttrs': 'Fragment does not list model, backdrop and pattern for its lots, so they are left out of this search.',
  'footer.credits': 'Data: {changes} — catalog, models, backdrops and patterns; t.me/nft and Fragment — numbers and attributes; Portals and Fragment — listings; TON rate — tonapi.io.',
  'footer.thanks': 'Thanks to {link} for the API.',
  'footer.disclaimer': 'Unofficial site, not affiliated with Telegram.',
};

export const dictionaries: Record<Lang, Dict> = { ru: ru as Dict, en };
export type Key = keyof Dict;

export interface I18n {
  lang: Lang;
  t: (key: Key, vars?: Record<string, string | number>) => string;
  /** Plural form for keys holding [one, few, many]. */
  tn: (key: Key, n: number, vars?: Record<string, string | number>) => string;
  fmt: (n: number, digits?: number) => string;
}

function fill(s: string, vars?: Record<string, string | number>) {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

function pluralIndex(lang: Lang, n: number) {
  if (lang === 'en') return n === 1 ? 0 : 1;
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 0;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
  return 2;
}

export function makeI18n(lang: Lang): I18n {
  const dict = dictionaries[lang];
  const nf = new Map<number, Intl.NumberFormat>();
  const fmt = (n: number, digits = 0) => {
    let f = nf.get(digits);
    if (!f) {
      f = new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: digits });
      nf.set(digits, f);
    }
    return f.format(n);
  };
  return {
    lang,
    fmt,
    t: (key, vars) => {
      const v = dict[key];
      return fill(Array.isArray(v) ? v[0] : v, vars);
    },
    tn: (key, n, vars) => {
      const v = dict[key];
      const s = Array.isArray(v) ? v[pluralIndex(lang, n)] : v;
      return fill(s, { n: fmt(n), ...vars });
    },
  };
}

export function browserLang(): Lang {
  const l = (navigator.languages?.[0] ?? navigator.language ?? 'ru').toLowerCase();
  return l.startsWith('ru') || l.startsWith('uk') || l.startsWith('be') || l.startsWith('kk') ? 'ru' : 'en';
}

export const I18nContext = createContext<I18n>(makeI18n('ru'));
export const useI18n = () => useContext(I18nContext);

/** Renders a translated string, replacing {name} placeholders with React nodes. */
export function Rich({ text, parts }: { text: string; parts: Record<string, ReactNode> }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{(\w+)\}/g)) {
    out.push(text.slice(last, m.index));
    out.push(<Fragment key={m.index}>{parts[m[1]] ?? m[0]}</Fragment>);
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}
