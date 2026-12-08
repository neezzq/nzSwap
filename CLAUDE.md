# nzSwap — заметки для Claude Code

Поиск NFT-подарков Telegram. Пользователь пишет по-русски — отвечай по-русски.
Текущая задача и всё, что решили раньше, — в `HANDOFF.md`. Прочитай его перед работой.

## Устройство

- `src/` — фронтенд (React 19 + Vite 8, TypeScript). В статической сборке (`VITE_STATIC=1`, GitHub Pages)
  данные читает сам браузер: `src/static/` (`sources.ts` — источники, `search.ts` — поиск, `proxy.ts` — прокси лотов).
- `server/` — серверный режим: Node 22 (`node:http`, `node:sqlite`), API `/api/meta`, `/api/search`, `/api/recent`,
  `/api/lookup`, `/api/nft/:slug`. Запуск: `npm run build && npm start` (порт `PORT`, по умолчанию 8787).
- `shared/` — общие типы и код (`types.ts`, `lottie.ts` — распознавание модели/символа по анимации).
- `scripts/snapshot.ts` — данные для Pages (`data/*.json`), запускается в `.github/workflows/pages.yml`.
- `market/` — свой сервис лотов (Docker): маркет Telegram через MTProto, блокчейн через tonapi.io, Portals;
  контракт как у `proxy/worker.js`. Подробности — `market/README.md`.
- `proxy/` — Cloudflare Worker `nzswap-proxy` (https://nzswap-proxy.neezzyqqe.workers.dev) для партнёрского
  API Swift Gifts. Ключа нет (API платный), сайт без него показывает Portals и Fragment.

Команды: `npm ci`, `npm run typecheck`, `npm run build:static`, `npm run dev`, `npm run snapshot`.
Node ≥ 22.13 (TypeScript запускается напрямую).

## Правила, которые нельзя нарушать

- Видимая благодарность @GiftChanges за api.changes.tg обязательна — не убирать.
- Не использовать приватный API Fragment и не обходить ограничения частоты t.me.
- Tonnel и MRKT — не подключать через их внутренние API: библиотеки `tonnelmp`/`tgmrkts` подделывают
  TLS-отпечаток браузера, `origin`/`user-agent` и защитный токен `wtf` — это обход защиты от ботов.
  Только официальный доступ, если площадки его дадут.
- Не делать поиск/угадывание владельцев («Узнать кто», «Кто это может быть») — пользователь просил, мы отказались.
  Владельца показываем только так, как его показывает Telegram.
- Секреты (`api_id`, `api_hash`, сессия Telegram, ключи) — только в `.env`/секретах на сервере, не в репозитории
  и не в чате. Вход в Telegram пользователь делает сам в терминале.
- Ветка для работы и пушей: `claude/pensive-newton-acdhc1` (она же основная; пуш в неё запускает деплой Pages).
- В коммитах и коде не упоминать идентификаторы моделей.
